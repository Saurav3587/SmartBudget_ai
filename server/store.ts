import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export type RecordId = number | string;
export const sameId = (a: unknown, b: unknown) => String(a) === String(b);

export interface UserRecord {
  id: RecordId;
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  email_verified?: boolean;
  pending_email?: string | null;
  pending_email_expires_at?: string | null;
  phone_verified?: boolean;
  pending_phone?: string | null;
  pending_phone_expires_at?: string | null;
  password_hash: string;
  profile_photo: string | null;
  token_version?: number;
  refresh_sessions?: unknown[];
  refresh_used_jtis?: unknown[];
  revoked_access_jtis?: unknown[];
  active_autotrack_jti?: {
    jti_hash: string;
    expires_at: string;
    family?: string | null;
    access_jti_hash?: string | null;
  } | null;
  active_autotrack_jtis?: Array<{
    jti_hash: string;
    expires_at: string;
    family?: string | null;
    access_jti_hash?: string | null;
  }>;
  otp_budget?: unknown;
  ai_usage?: unknown;
  created_at: string;
}

export interface IncomeRecord {
  id: RecordId;
  user_id: string;
  amount: number;
  source: string;
  note?: string | null;
  created_at: string;
}

export interface ExpenseRecord {
  id: RecordId;
  user_id: string;
  amount: number;
  category: string;
  description: string | null;
  created_at: string;
}

export interface WatchlistRecord {
  id: RecordId;
  user_id: string;
  asset_name: string;
  asset_type: string;
  asset_symbol: string | null;
  created_at: string;
}

export interface HoldingRecord {
  id: RecordId;
  user_id: string;
  asset_name: string;
  asset_symbol: string;
  asset_type: string;
  asset_currency?: string;
  quantity: number;
  average_buy_price: number;
  created_at: string;
}

export interface CapturedNotificationRecord {
  id: RecordId;
  user_id: string;
  package_name: string;
  app_name: string;
  source_kind: string;
  title: string | null;
  raw_text: string;
  fingerprint: string;
  utr_ref: string | null;
  tx_type: string;
  amount: number | null;
  category: string | null;
  counterparty: string | null;
  status: string;
  dedup_reason: string | null;
  linked_tx_id: RecordId | null;
  linked_capture_id: RecordId | null;
  received_at: string;
}

export interface PasswordResetOtpRecord {
  id: RecordId;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  used: boolean;
  expires_at: string;
  created_at: string;
}

export interface EmailVerificationOtpRecord {
  id: RecordId;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  used: boolean;
  expires_at: string;
  created_at: string;
}

export interface UserBudgetRecord {
  id: RecordId;
  user_id: string;
  overall_limit: number | null;
  category_limits: Record<string, number | null>;
  custom_categories: string[];
  updated_at: string;
}

export interface StoreSnapshot {
  users: UserRecord[];
  incomes: IncomeRecord[];
  expenses: ExpenseRecord[];
  watchlist: WatchlistRecord[];
  holdings: HoldingRecord[];
  notifications: CapturedNotificationRecord[];
  passwordResetOtps: PasswordResetOtpRecord[];
  emailVerificationOtps: EmailVerificationOtpRecord[];
  budgets: UserBudgetRecord[];
  nextIds: {
    user: number;
    income: number;
    expense: number;
    watchlist: number;
    holding: number;
    notification: number;
    otp: number;
    emailOtp: number;
    budget: number;
  };
}

interface IdempotencyEntry {
  status: number;
  body: unknown;
  expiresAt: number;
}

const idempotencyCache = new Map<string, IdempotencyEntry>();

export function getIdempotentResponse(scopeKey: string): { status: number; body: unknown } | null {
  const entry = idempotencyCache.get(scopeKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idempotencyCache.delete(scopeKey);
    return null;
  }
  return { status: entry.status, body: entry.body };
}

export function saveIdempotentResponse(
  scopeKey: string,
  status: number,
  body: unknown,
  ttlMs = 24 * 60 * 60 * 1000,
): void {
  if (idempotencyCache.size > 5000) {
    const now = Date.now();
    for (const [k, v] of idempotencyCache.entries()) {
      if (now > v.expiresAt) idempotencyCache.delete(k);
    }
  }
  idempotencyCache.set(scopeKey, { status, body, expiresAt: Date.now() + ttlMs });
}

export class InMemoryStore {
  users: UserRecord[] = [];
  incomes: IncomeRecord[] = [];
  expenses: ExpenseRecord[] = [];
  watchlist: WatchlistRecord[] = [];
  holdings: HoldingRecord[] = [];
  notifications: CapturedNotificationRecord[] = [];
  passwordResetOtps: PasswordResetOtpRecord[] = [];
  emailVerificationOtps: EmailVerificationOtpRecord[] = [];
  budgets: UserBudgetRecord[] = [];

  private nextIds = {
    user: 1,
    income: 1,
    expense: 1,
    watchlist: 1,
    holding: 1,
    notification: 1,
    otp: 1,
    emailOtp: 1,
    budget: 1,
  };

  nextId(_kind: keyof InMemoryStore['nextIds']): string {
    // UUIDs: collision-free across instances/restarts; legacy numeric IDs stay valid.
    return crypto.randomUUID();
  }

  snapshot(): StoreSnapshot {
    return {
      users: this.users,
      incomes: this.incomes,
      expenses: this.expenses,
      watchlist: this.watchlist,
      holdings: this.holdings,
      notifications: this.notifications,
      passwordResetOtps: this.passwordResetOtps,
      emailVerificationOtps: this.emailVerificationOtps,
      budgets: this.budgets,
      nextIds: { ...this.nextIds },
    };
  }

  recomputeNextIds(): void {
    const maxOf = (rows: Array<{ id: RecordId }>) =>
      rows.reduce((max, r) => (typeof r.id === 'number' && r.id > max ? r.id : max), 0) + 1;
    this.nextIds = {
      user: Math.max(this.nextIds.user, maxOf(this.users)),
      income: Math.max(this.nextIds.income, maxOf(this.incomes)),
      expense: Math.max(this.nextIds.expense, maxOf(this.expenses)),
      watchlist: Math.max(this.nextIds.watchlist, maxOf(this.watchlist)),
      holding: Math.max(this.nextIds.holding, maxOf(this.holdings)),
      notification: Math.max(this.nextIds.notification, maxOf(this.notifications)),
      otp: Math.max(this.nextIds.otp, maxOf(this.passwordResetOtps)),
      emailOtp: Math.max(this.nextIds.emailOtp, maxOf(this.emailVerificationOtps)),
      budget: Math.max(this.nextIds.budget, maxOf(this.budgets)),
    };
  }

  restore(data: Partial<StoreSnapshot>): void {
    if (Array.isArray(data.users)) this.users = data.users;
    if (Array.isArray(data.incomes)) this.incomes = data.incomes;
    if (Array.isArray(data.expenses)) this.expenses = data.expenses;
    if (Array.isArray(data.watchlist)) this.watchlist = data.watchlist;
    if (Array.isArray(data.holdings)) this.holdings = data.holdings;
    if (Array.isArray(data.notifications)) this.notifications = data.notifications;
    if (Array.isArray(data.passwordResetOtps)) this.passwordResetOtps = data.passwordResetOtps;
    if (Array.isArray(data.emailVerificationOtps)) this.emailVerificationOtps = data.emailVerificationOtps;
    if (Array.isArray(data.budgets)) this.budgets = data.budgets;
    if (data.nextIds && typeof data.nextIds === 'object') {
      (Object.keys(this.nextIds) as Array<keyof InMemoryStore['nextIds']>).forEach((key) => {
        const value = (data.nextIds as Record<string, unknown>)[key];
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          this.nextIds[key] = Math.floor(value);
        }
      });
    }
    this.sanitize();
    this.recomputeNextIds();
  }

  /** Dedupe IDs (reassign UUID on collision) and drop orphan rows referencing missing users. */
  sanitize(): void {
    const dedupe = <T extends { id: RecordId }>(rows: T[]): T[] => {
      const seen = new Set<string>();
      return rows.filter((r) => r && typeof r === 'object').map((r) => {
        if (r.id === undefined || r.id === null || seen.has(String(r.id))) r.id = crypto.randomUUID();
        seen.add(String(r.id));
        return r;
      });
    };
    this.users = dedupe(this.users);
    const userIds = new Set(this.users.map((u) => u.user_id));
    const owned = <T extends { id: RecordId; user_id: string }>(rows: T[]) =>
      dedupe(rows.filter((r) => userIds.has(r.user_id)));
    this.incomes = owned(this.incomes);
    this.expenses = owned(this.expenses);
    this.watchlist = owned(this.watchlist);
    this.holdings = owned(this.holdings);
    this.notifications = owned(this.notifications);
    this.passwordResetOtps = owned(this.passwordResetOtps);
    this.emailVerificationOtps = owned(this.emailVerificationOtps);
    this.budgets = owned(this.budgets);
    const txIds = new Set([...this.incomes, ...this.expenses].map((r) => String(r.id)));
    const capIds = new Set(this.notifications.map((r) => String(r.id)));
    for (const n of this.notifications) {
      if (n.linked_tx_id !== null && n.linked_tx_id !== undefined && !txIds.has(String(n.linked_tx_id))) n.linked_tx_id = null;
      if (n.linked_capture_id !== null && n.linked_capture_id !== undefined && !capIds.has(String(n.linked_capture_id))) n.linked_capture_id = null;
    }
  }

  reset(): void {
    this.users = [];
    this.incomes = [];
    this.expenses = [];
    this.watchlist = [];
    this.holdings = [];
    this.notifications = [];
    this.passwordResetOtps = [];
    this.emailVerificationOtps = [];
    this.budgets = [];
    lastSyncedRows.clear();
    idempotencyCache.clear();
    this.nextIds = {
      user: 1,
      income: 1,
      expense: 1,
      watchlist: 1,
      holding: 1,
      notification: 1,
      otp: 1,
      emailOtp: 1,
      budget: 1,
    };
  }
}

export const store = new InMemoryStore();

export function toPublicUser(user: UserRecord, opts: { includePhoto?: boolean } = {}) {
  return {
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    email_verified: Boolean(user.email_verified),
    pending_email: user.pending_email ?? null,
    phone_verified: Boolean(user.phone_verified),
    pending_phone: user.pending_phone ?? null,
    has_profile_photo: Boolean(user.profile_photo),
    ...(opts.includePhoto ? { profile_photo: user.profile_photo } : {}),
    created_at: user.created_at,
  };
}

export function parseMonthRange(month?: string | null): { start: Date; end: Date } | null {
  if (!month) return null;
  const trimmed = month.trim();
  if (!/^\d{4}-\d{2}$/.test(trimmed)) return null;
  const [yearStr, monthStr] = trimmed.split('-');
  const year = Number(yearStr);
  const mon = Number(monthStr);
  if (mon < 1 || mon > 12) return null;
  const start = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(mon === 12 ? year + 1 : year, mon === 12 ? 0 : mon, 1, 0, 0, 0));
  return { start, end };
}

export function isInDateRange(isoDate: string, range: { start: Date; end: Date } | null): boolean {
  if (!range) return true;
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return false;
  return dt >= range.start && dt < range.end;
}

// ---------------------------------------------------------------------------
// TiDB Cloud / MySQL + Atomic JSON File Persistence Layer
// ---------------------------------------------------------------------------
export interface StoreStatus {
  enabled: boolean;
  backend: 'tidb' | 'file' | 'memory';
  target: string | null;
  reason: string;
  users: number;
  transactions: number;
  ready: boolean;
  degraded: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
}

interface RowSyncMeta {
  digest: string;
  photoRef?: string | null;
  userId?: string;
}

let dbPool: Pool | null = null;
let dataFilePath: string | null = null;
let lastKnownFileMtimeMs: number | null = null;
let persistenceMode: 'tidb' | 'file' | 'memory' = 'memory';
let persistenceReason = 'in-memory store';
let lastSavedFileJson: string | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;
let flushMutex: Promise<void> = Promise.resolve();
let mutationMutex: Promise<void> = Promise.resolve();
let lastSyncedRows = new Map<string, Map<string, RowSyncMeta>>();
let lastSyncAt: string | null = null;
let lastSyncError: string | null = null;
let healthProbePromise: Promise<void> | null = null;
let healthProbeLastAtMs = 0;

type SyncOutcome = 'committed' | 'reconciled' | 'failed';

function cloneStoreSnapshot(snap: StoreSnapshot = store.snapshot()): StoreSnapshot {
  return {
    users: snap.users.map((u) => structuredClone(u)),
    incomes: snap.incomes.map((i) => ({ ...i })),
    expenses: snap.expenses.map((e) => ({ ...e })),
    watchlist: snap.watchlist.map((w) => ({ ...w })),
    holdings: snap.holdings.map((h) => ({ ...h })),
    notifications: snap.notifications.map((n) => ({ ...n })),
    passwordResetOtps: snap.passwordResetOtps.map((o) => ({ ...o })),
    emailVerificationOtps: snap.emailVerificationOtps.map((o) => ({ ...o })),
    budgets: snap.budgets.map((b) => ({
      ...b,
      category_limits: { ...b.category_limits },
      custom_categories: [...b.custom_categories],
    })),
    nextIds: { ...snap.nextIds },
  };
}

function pruneStaleStoreRecords(): void {
  const cutoffOtpMs = Date.now() - 24 * 60 * 60 * 1000;
  store.passwordResetOtps = store.passwordResetOtps.filter((o) => {
    const expMs = new Date(o.expires_at).getTime();
    return (!o.used && expMs > cutoffOtpMs) || new Date(o.created_at).getTime() > cutoffOtpMs;
  });
  store.emailVerificationOtps = store.emailVerificationOtps.filter((o) => {
    const expMs = new Date(o.expires_at).getTime();
    return (!o.used && expMs > cutoffOtpMs) || new Date(o.created_at).getTime() > cutoffOtpMs;
  });

  const cutoffIgnoredMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const cutoffNotifMs = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const perUserCounts = new Map<string, number>();
  const kept: CapturedNotificationRecord[] = [];
  const desc = [...store.notifications].sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)));
  for (const row of desc) {
    const recMs = new Date(row.received_at).getTime();
    if (!Number.isNaN(recMs)) {
      if (row.status === 'ignored' && recMs < cutoffIgnoredMs) continue;
      if (recMs < cutoffNotifMs) continue;
    }
    const count = perUserCounts.get(row.user_id) || 0;
    if (count >= 300) continue;
    perUserCounts.set(row.user_id, count + 1);
    kept.push(row);
  }
  if (kept.length !== store.notifications.length) {
    store.notifications = kept.reverse();
  }
}

export function deleteUserRecords(userId: string): void {
  store.users = store.users.filter((u) => u.user_id !== userId);
  store.incomes = store.incomes.filter((i) => i.user_id !== userId);
  store.expenses = store.expenses.filter((e) => e.user_id !== userId);
  store.watchlist = store.watchlist.filter((w) => w.user_id !== userId);
  store.holdings = store.holdings.filter((h) => h.user_id !== userId);
  store.notifications = store.notifications.filter((n) => n.user_id !== userId);
  store.passwordResetOtps = store.passwordResetOtps.filter((o) => o.user_id !== userId);
  store.emailVerificationOtps = store.emailVerificationOtps.filter((o) => o.user_id !== userId);
  store.budgets = store.budgets.filter((b) => b.user_id !== userId);
}

function toMysqlDatetime(iso: string | null | undefined): string {
  const dt = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
  return safe.toISOString().slice(0, 19).replace('T', ' ');
}

function fromMysqlDatetime(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const str = String(val).trim();
  if (str.includes('T') && str.endsWith('Z')) return str;
  const parsed = new Date(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export function parseMysqlUrl(rawUrl: string): {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: mysql.SslOptions;
} {
  const cleaned = rawUrl.trim().replace(/^mysql\+pymysql:\/\//i, 'mysql://');
  const parsed = new URL(cleaned);
  const database = parsed.pathname.replace(/^\/+/, '');
  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 4000;
  const user = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);

  let needsTls = true;
  let caPath = (process.env.DATABASE_SSL_CA || '').trim();
  const sslMode = (parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('ssl_mode') || '').toLowerCase();
  const qCa = (parsed.searchParams.get('ssl_ca') || '').trim();
  if (qCa && fs.existsSync(qCa)) caPath = qCa;
  if (sslMode && ['disabled', 'false', '0', 'no'].includes(sslMode)) {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_INSECURE_DB_TLS !== '1') {
      throw new Error('Refusing disabled MySQL/TiDB TLS (ssl-mode=disabled) in production.');
    }
    needsTls = false;
  }

  let ssl: mysql.SslOptions | undefined;
  if (needsTls || caPath) {
    if (!caPath) {
      for (const candidate of [
        '/etc/ssl/certs/ca-certificates.crt',
        '/etc/pki/tls/certs/ca-bundle.crt',
        '/etc/ssl/cert.pem',
      ]) {
        if (fs.existsSync(candidate)) {
          caPath = candidate;
          break;
        }
      }
    }
    ssl = caPath && fs.existsSync(caPath)
      ? { ca: fs.readFileSync(caPath, 'utf8'), minVersion: 'TLSv1.2', rejectUnauthorized: true }
      : { minVersion: 'TLSv1.2', rejectUnauthorized: true };
  }

  return { host, port, user, password, database, ssl };
}

const CREATE_TABLE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NULL,
    phone VARCHAR(20) UNIQUE NULL,
    email_verified TINYINT(1) NOT NULL DEFAULT 0,
    pending_email VARCHAR(150) NULL,
    password_hash VARCHAR(255) NOT NULL,
    profile_photo MEDIUMTEXT NULL,
    token_version INT NOT NULL DEFAULT 1,
    auth_state_json MEDIUMTEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DECIMAL(19,2) NOT NULL,
    source VARCHAR(100) NOT NULL DEFAULT 'Salary',
    note VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_incomes_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DECIMAL(19,2) NOT NULL,
    category VARCHAR(100) NOT NULL,
    description VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_expenses_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS watchlist_items (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    asset_name VARCHAR(100) NOT NULL,
    asset_type VARCHAR(50) NOT NULL,
    asset_symbol VARCHAR(50) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_watchlist_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS holdings (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    asset_name VARCHAR(150) NOT NULL,
    asset_symbol VARCHAR(50) NOT NULL,
    asset_type VARCHAR(50) NOT NULL DEFAULT 'Stock',
    asset_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    quantity DECIMAL(19,8) NOT NULL,
    average_buy_price DECIMAL(19,2) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_holdings_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS captured_notifications (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    package_name VARCHAR(150) NOT NULL DEFAULT 'unknown',
    app_name VARCHAR(100) NOT NULL DEFAULT 'Notification',
    source_kind VARCHAR(30) NOT NULL DEFAULT 'other',
    title VARCHAR(255) NULL,
    raw_text TEXT NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    utr_ref VARCHAR(64) NULL,
    tx_type VARCHAR(20) NOT NULL DEFAULT 'ignored',
    amount DECIMAL(19,2) NULL,
    category VARCHAR(100) NULL,
    counterparty VARCHAR(150) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'ignored',
    dedup_reason VARCHAR(255) NULL,
    linked_tx_id VARCHAR(64) NULL,
    linked_capture_id VARCHAR(64) NULL,
    received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notif_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS password_reset_otps (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    email VARCHAR(150) NOT NULL,
    otp_hash VARCHAR(64) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    used TINYINT(1) NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_otp_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS email_verification_otps (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    email VARCHAR(150) NOT NULL,
    otp_hash VARCHAR(64) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    used TINYINT(1) NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_otp_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS user_budgets (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL UNIQUE,
    overall_limit DECIMAL(19,2) NULL,
    category_limits_json TEXT NOT NULL,
    custom_categories_json TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
];

const TABLE_V2_SPECS: ReadonlyArray<{
  table: string;
  ddl: string;
  columns: string[];
}> = [
  {
    table: 'users',
    ddl: CREATE_TABLE_STATEMENTS[0],
    columns: [
      'id',
      'user_id',
      'name',
      'email',
      'phone',
      'email_verified',
      'pending_email',
      'password_hash',
      'profile_photo',
      'token_version',
      'auth_state_json',
      'created_at',
    ],
  },
  {
    table: 'incomes',
    ddl: CREATE_TABLE_STATEMENTS[1],
    columns: ['id', 'user_id', 'amount', 'source', 'note', 'created_at'],
  },
  {
    table: 'expenses',
    ddl: CREATE_TABLE_STATEMENTS[2],
    columns: ['id', 'user_id', 'amount', 'category', 'description', 'created_at'],
  },
  {
    table: 'watchlist_items',
    ddl: CREATE_TABLE_STATEMENTS[3],
    columns: ['id', 'user_id', 'asset_name', 'asset_type', 'asset_symbol', 'created_at'],
  },
  {
    table: 'holdings',
    ddl: CREATE_TABLE_STATEMENTS[4],
    columns: [
      'id',
      'user_id',
      'asset_name',
      'asset_symbol',
      'asset_type',
      'asset_currency',
      'quantity',
      'average_buy_price',
      'created_at',
    ],
  },
  {
    table: 'captured_notifications',
    ddl: CREATE_TABLE_STATEMENTS[5],
    columns: [
      'id',
      'user_id',
      'package_name',
      'app_name',
      'source_kind',
      'title',
      'raw_text',
      'fingerprint',
      'utr_ref',
      'tx_type',
      'amount',
      'category',
      'counterparty',
      'status',
      'dedup_reason',
      'linked_tx_id',
      'linked_capture_id',
      'received_at',
    ],
  },
  {
    table: 'password_reset_otps',
    ddl: CREATE_TABLE_STATEMENTS[6],
    columns: ['id', 'user_id', 'email', 'otp_hash', 'attempts', 'used', 'expires_at', 'created_at'],
  },
  {
    table: 'email_verification_otps',
    ddl: CREATE_TABLE_STATEMENTS[7],
    columns: ['id', 'user_id', 'email', 'otp_hash', 'attempts', 'used', 'expires_at', 'created_at'],
  },
  {
    table: 'user_budgets',
    ddl: CREATE_TABLE_STATEMENTS[8],
    columns: ['id', 'user_id', 'overall_limit', 'category_limits_json', 'custom_categories_json', 'updated_at'],
  },
];

export const TIDB_MIGRATION_LOCK_NAME = 'kuberix_schema_migration_v2';

type MigrationLockConnection = {
  query: (sql: string, params?: unknown[]) => Promise<unknown>;
};

/**
 * Serialize schema migration across instances/deploy overlap with a MySQL
 * advisory lock held on one dedicated connection. GET_LOCK returns 1 when
 * acquired, 0 on timeout and NULL on error; anything but 1 is fatal so two
 * migrators can never race shadow-table swaps.
 */
export async function withTiDbMigrationLock<T>(
  conn: MigrationLockConnection,
  fn: () => Promise<T>,
  timeoutSeconds = 60,
): Promise<T> {
  const result = (await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
    TIDB_MIGRATION_LOCK_NAME,
    timeoutSeconds,
  ])) as [Array<{ acquired?: unknown }>, unknown] | Array<{ acquired?: unknown }>;
  const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as Array<{
    acquired?: unknown;
  }>;
  if (Number(rows?.[0]?.acquired) !== 1) {
    throw new Error('Could not acquire TiDB schema migration lock; another instance may be migrating');
  }
  try {
    return await fn();
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [TIDB_MIGRATION_LOCK_NAME]).catch(() => {});
  }
}

async function migrateTablesToV2(pool: Pool): Promise<void> {
  const migConn = await pool.getConnection();
  try {
    await withTiDbMigrationLock(migConn as unknown as MigrationLockConnection, async () => {
      // Re-check inside the lock: a concurrent instance may have finished
      // the migration while this one waited to acquire it.
      await migConn.query(
        `CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
      );
      const [mig] = await migConn.query<RowDataPacket[]>('SELECT version FROM schema_migrations WHERE version = 2');
      if (Array.isArray(mig) && mig.length > 0) return;

      await migConn.query('SET FOREIGN_KEY_CHECKS = 0');
      try {
        for (const spec of TABLE_V2_SPECS) {
          const [idCols] = await migConn.query<RowDataPacket[]>(`SHOW COLUMNS FROM \`${spec.table}\` LIKE 'id'`);
          const idType = String(idCols[0]?.Type || '').toLowerCase();
          if (idType.startsWith('varchar(64)')) {
            continue;
          }

          const shadowTable = `${spec.table}_v2_mig`;
          const backupTable = `${spec.table}_v2_old`;
          // Only the shadow table is disposable. A retained _v2_old backup
          // from an earlier attempt is preserved under a timestamped name
          // instead of being dropped, so rollback data is never destroyed
          // by a retry.
          await migConn.query(`DROP TABLE IF EXISTS \`${shadowTable}\``);
          const [existingBackup] = await migConn.query<RowDataPacket[]>(
            'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
            [backupTable],
          );
          if (Array.isArray(existingBackup) && existingBackup.length > 0) {
            const retained = `${backupTable}_${Math.floor(Date.now() / 1000)}`.slice(0, 64);
            await migConn.query(`RENAME TABLE \`${backupTable}\` TO \`${retained}\``);
            console.log(`[store] Retained earlier migration backup as ${retained}`);
          }
          const shadowDdl = spec.ddl.replace(
            new RegExp(`CREATE TABLE IF NOT EXISTS ${spec.table}\\b`),
            `CREATE TABLE \`${shadowTable}\``,
          );
          await migConn.query(shadowDdl);

          const colList = spec.columns.map((c) => `\`${c}\``).join(', ');
          const selectExprs = spec.columns
            .map((c) => {
              if (c === 'id') return 'CAST(`id` AS CHAR(64))';
              if (c === 'linked_tx_id' || c === 'linked_capture_id') {
                return `CASE WHEN \`${c}\` IS NULL THEN NULL ELSE CAST(\`${c}\` AS CHAR(64)) END`;
              }
              return `\`${c}\``;
            })
            .join(', ');

          await migConn.query(`INSERT INTO \`${shadowTable}\` (${colList}) SELECT ${selectExprs} FROM \`${spec.table}\``);
          await migConn.query(`RENAME TABLE \`${spec.table}\` TO \`${backupTable}\`, \`${shadowTable}\` TO \`${spec.table}\``);
          // Backup table is intentionally retained (not dropped in the same
          // run) so a bad migration can be rolled back manually. Drop
          // *_v2_old tables only after verifying production data.
          console.log(`[store] Migration backup retained as ${backupTable}`);
        }

        await migConn.query('ALTER TABLE captured_notifications MODIFY linked_tx_id VARCHAR(64) NULL, MODIFY linked_capture_id VARCHAR(64) NULL');
        await migConn.query('ALTER TABLE incomes MODIFY amount DECIMAL(19,2) NOT NULL');
        await migConn.query('ALTER TABLE expenses MODIFY amount DECIMAL(19,2) NOT NULL');
        await migConn.query('ALTER TABLE holdings MODIFY quantity DECIMAL(19,8) NOT NULL, MODIFY average_buy_price DECIMAL(19,2) NOT NULL');
        await migConn.query('ALTER TABLE captured_notifications MODIFY amount DECIMAL(19,2) NULL');
        await migConn.query('ALTER TABLE user_budgets MODIFY overall_limit DECIMAL(19,2) NULL');
        await migConn.query('INSERT INTO schema_migrations (version) VALUES (2)');
      } finally {
        await migConn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
      }
    });
  } finally {
    migConn.release();
  }
}

/**
 * Retained pre-migration backup tables (`*_v2_old`, incl. timestamped
 * retries). They hold a full pre-v2 copy of every row — including any legacy
 * OTP text — and the OTP cleanup scrubber does NOT touch them. Operators
 * must drop them manually after verifying v2 data + a separate backup
 * (see docs/OTP_CLEANUP_RUNBOOK.md). Returns [] outside TiDB mode.
 */
export async function listLegacyMigrationBackupTables(): Promise<string[]> {
  if (!dbPool) return [];
  const [rows] = await q<RowDataPacket[]>(
    dbPool as never,
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '%\\_v2\\_old%'
      ORDER BY TABLE_NAME`,
  );
  return (rows as RowDataPacket[])
    .map((r) => String(r.name || ''))
    .filter((name) => /^[A-Za-z0-9_]+_v2_old(_\d+)?$/.test(name));
}

/** DROP statements for validated legacy backup table names (guidance only; never executed here). */
export function legacyMigrationBackupDropSql(names: string[]): string[] {
  return names
    .filter((name) => /^[A-Za-z0-9_]+_v2_old(_\d+)?$/.test(name))
    .map((name) => `DROP TABLE \`${name}\`;`);
}

function authStateOf(u: UserRecord): Record<string, unknown> {
  return {
    refresh_sessions: u.refresh_sessions ?? [],
    refresh_used_jtis: u.refresh_used_jtis ?? [],
    revoked_access_jtis: u.revoked_access_jtis ?? [],
    active_autotrack_jti: u.active_autotrack_jti ?? null,
    active_autotrack_jtis: u.active_autotrack_jtis ?? [],
    pending_email_expires_at: u.pending_email_expires_at ?? null,
    phone_verified: Boolean(u.phone_verified),
    pending_phone: u.pending_phone ?? null,
    pending_phone_expires_at: u.pending_phone_expires_at ?? null,
    otp_budget: u.otp_budget ?? {},
    ai_usage: u.ai_usage ?? {},
  };
}
function parseId(v: unknown): RecordId {
  const str = String(v);
  return /^\d+$/.test(str) && Number.isSafeInteger(Number(str)) ? Number(str) : str;
}
async function q<T = unknown>(executor: { query: (...a: never[]) => Promise<T> }, sql: string, params?: unknown[]): Promise<T> {
  // mysql2 query timeout: a hung TiDB query must not hang the request forever.
  return (executor.query as (o: unknown, p?: unknown[]) => Promise<T>)({ sql, timeout: 10_000 }, params);
}

function computeRowSyncMeta(tableName: string, row: Record<string, unknown>): RowSyncMeta {
  if (tableName === 'users') {
    const u = row as unknown as UserRecord;
    const metaDigest = JSON.stringify({
      id: u.id,
      user_id: u.user_id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      email_verified: Boolean(u.email_verified),
      pending_email: u.pending_email ?? null,
      password_hash: u.password_hash,
      token_version: u.token_version ?? 1,
      auth_state: authStateOf(u),
      created_at: u.created_at,
    });
    return { digest: crypto.createHash('sha256').update(metaDigest).digest('hex'), photoRef: u.profile_photo, userId: u.user_id };
  }
  return {
    digest: crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex'),
    userId: typeof row.user_id === 'string' ? row.user_id : undefined,
  };
}

function buildSnapshotHashes(
  snap: Pick<
    StoreSnapshot,
    | 'users'
    | 'incomes'
    | 'expenses'
    | 'watchlist'
    | 'holdings'
    | 'notifications'
    | 'passwordResetOtps'
    | 'emailVerificationOtps'
    | 'budgets'
  >,
): Map<string, Map<string, RowSyncMeta>> {
  const tables: Array<[string, Array<{ id: RecordId }>]> = [
    ['users', snap.users],
    ['incomes', snap.incomes],
    ['expenses', snap.expenses],
    ['watchlist_items', snap.watchlist],
    ['holdings', snap.holdings],
    ['captured_notifications', snap.notifications],
    ['password_reset_otps', snap.passwordResetOtps],
    ['email_verification_otps', snap.emailVerificationOtps],
    ['user_budgets', snap.budgets],
  ];
  const next = new Map<string, Map<string, RowSyncMeta>>();
  for (const [name, rows] of tables) {
    const map = new Map<string, RowSyncMeta>();
    for (const r of rows) {
      map.set(String(r.id), computeRowSyncMeta(name, r as unknown as Record<string, unknown>));
    }
    next.set(name, map);
  }
  return next;
}

function recordSnapshotHashes(
  snap: Pick<
    StoreSnapshot,
    | 'users'
    | 'incomes'
    | 'expenses'
    | 'watchlist'
    | 'holdings'
    | 'notifications'
    | 'passwordResetOtps'
    | 'emailVerificationOtps'
    | 'budgets'
  > = store,
): void {
  lastSyncedRows = buildSnapshotHashes(snap);
}

function parseAuthState(raw: unknown): Partial<UserRecord> {
  try {
    const o = typeof raw === 'string' && raw ? JSON.parse(raw) : {};
    const parseAutoTrackRec = (rec: unknown) => {
      if (!rec || typeof rec !== 'object') return null;
      const r = rec as Record<string, unknown>;
      if (typeof r.jti_hash !== 'string' || !r.jti_hash) return null;
      return {
        jti_hash: String(r.jti_hash),
        expires_at: String(r.expires_at || ''),
        family: typeof r.family === 'string' ? r.family : null,
        access_jti_hash: typeof r.access_jti_hash === 'string' ? r.access_jti_hash : null,
      };
    };
    const legacySingle = parseAutoTrackRec(o.active_autotrack_jti);
    const parsedList = Array.isArray(o.active_autotrack_jtis)
      ? (o.active_autotrack_jtis as unknown[])
          .map(parseAutoTrackRec)
          .filter((v): v is NonNullable<ReturnType<typeof parseAutoTrackRec>> => v !== null)
      : legacySingle
        ? [legacySingle]
        : [];
    return {
      refresh_sessions: Array.isArray(o.refresh_sessions) ? o.refresh_sessions : [],
      refresh_used_jtis: Array.isArray(o.refresh_used_jtis) ? o.refresh_used_jtis : [],
      revoked_access_jtis: Array.isArray(o.revoked_access_jtis) ? o.revoked_access_jtis : [],
      active_autotrack_jti: legacySingle,
      active_autotrack_jtis: parsedList,
      pending_email_expires_at: typeof o.pending_email_expires_at === 'string' ? o.pending_email_expires_at : null,
      phone_verified: Boolean(o.phone_verified),
      pending_phone: typeof o.pending_phone === 'string' ? o.pending_phone : null,
      pending_phone_expires_at: typeof o.pending_phone_expires_at === 'string' ? o.pending_phone_expires_at : null,
      otp_budget: o.otp_budget && typeof o.otp_budget === 'object' ? o.otp_budget : {},
      ai_usage: o.ai_usage && typeof o.ai_usage === 'object' ? o.ai_usage : {},
    };
  } catch { return {}; }
}

async function loadFromMysql(pool: Pool): Promise<void> {
  const [userRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM users ORDER BY id ASC');
  const [incRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM incomes ORDER BY id ASC');
  const [expRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM expenses ORDER BY id ASC');
  const [wlRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM watchlist_items ORDER BY id ASC');
  const [holdRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM holdings ORDER BY id ASC');
  const [notifRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM captured_notifications ORDER BY id ASC');
  const [otpRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM password_reset_otps ORDER BY id ASC');
  const [emailOtpRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM email_verification_otps ORDER BY id ASC');
  const [budgetRows] = await q<RowDataPacket[]>(pool as never, 'SELECT * FROM user_budgets ORDER BY id ASC');

  store.restore({
    users: userRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      name: String(r.name),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      email_verified: Boolean(r.email_verified),
      pending_email: r.pending_email ? String(r.pending_email) : null,
      password_hash: String(r.password_hash),
      profile_photo: r.profile_photo ? String(r.profile_photo) : null,
      token_version: r.token_version !== undefined && r.token_version !== null ? Number(r.token_version) : 1,
      ...parseAuthState(r.auth_state_json),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    incomes: incRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      amount: Number(r.amount),
      source: String(r.source || 'Salary'),
      note: r.note ? String(r.note) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    expenses: expRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      amount: Number(r.amount),
      category: String(r.category),
      description: r.description ? String(r.description) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    watchlist: wlRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      asset_name: String(r.asset_name),
      asset_type: String(r.asset_type),
      asset_symbol: r.asset_symbol ? String(r.asset_symbol) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    holdings: holdRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      asset_name: String(r.asset_name),
      asset_symbol: String(r.asset_symbol),
      asset_type: String(r.asset_type || 'Stock'),
      asset_currency: r.asset_currency ? String(r.asset_currency).toUpperCase() : 'INR',
      quantity: Number(r.quantity),
      average_buy_price: Number(r.average_buy_price),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    notifications: notifRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      package_name: String(r.package_name || 'unknown'),
      app_name: String(r.app_name || 'Notification'),
      source_kind: String(r.source_kind || 'other'),
      title: r.title ? String(r.title) : null,
      raw_text: String(r.raw_text || ''),
      fingerprint: String(r.fingerprint || ''),
      utr_ref: r.utr_ref ? String(r.utr_ref) : null,
      tx_type: String(r.tx_type || 'ignored'),
      amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
      category: r.category ? String(r.category) : null,
      counterparty: r.counterparty ? String(r.counterparty) : null,
      status: String(r.status || 'ignored'),
      dedup_reason: r.dedup_reason ? String(r.dedup_reason) : null,
      linked_tx_id: r.linked_tx_id === null || r.linked_tx_id === undefined ? null : parseId(r.linked_tx_id),
      linked_capture_id:
        r.linked_capture_id === null || r.linked_capture_id === undefined ? null : parseId(r.linked_capture_id),
      received_at: fromMysqlDatetime(r.received_at),
    })),
    passwordResetOtps: otpRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      email: String(r.email),
      otp_hash: String(r.otp_hash),
      attempts: Number(r.attempts || 0),
      used: Boolean(r.used),
      expires_at: fromMysqlDatetime(r.expires_at),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    emailVerificationOtps: emailOtpRows.map((r: RowDataPacket) => ({
      id: parseId(r.id),
      user_id: String(r.user_id),
      email: String(r.email),
      otp_hash: String(r.otp_hash),
      attempts: Number(r.attempts || 0),
      used: Boolean(r.used),
      expires_at: fromMysqlDatetime(r.expires_at),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    budgets: budgetRows.map((r: RowDataPacket) => {
      let categoryLimits: Record<string, number | null> = {};
      let customCategories: string[] = [];
      try {
        categoryLimits = JSON.parse(String(r.category_limits_json || '{}')) as Record<string, number | null>;
      } catch {
        categoryLimits = {};
      }
      try {
        const parsedCats = JSON.parse(String(r.custom_categories_json || '[]'));
        if (Array.isArray(parsedCats)) customCategories = parsedCats.map((c) => String(c));
      } catch {
        customCategories = [];
      }
      return {
        id: parseId(r.id),
        user_id: String(r.user_id),
        overall_limit: r.overall_limit === null || r.overall_limit === undefined ? null : Number(r.overall_limit),
        category_limits: categoryLimits,
        custom_categories: customCategories,
        updated_at: fromMysqlDatetime(r.updated_at),
      };
    }),
  });
  recordSnapshotHashes();
}

async function syncTableDiff<T extends { id: RecordId; user_id?: string }>(
  conn: mysql.PoolConnection,
  tableName: string,
  rows: T[],
  ops: {
    insertSql: string;
    insertParams: (row: T) => unknown[];
    updateSql: string;
    updateParams: (row: T) => unknown[];
    updateWithPhotoSql?: string;
    updateWithPhotoParams?: (row: T) => unknown[];
  },
  precomputedRows?: Map<string, RowSyncMeta>,
): Promise<boolean> {
  const prev = lastSyncedRows.get(tableName) || new Map<string, RowSyncMeta>();
  const currentIds = new Set(rows.map((r) => String(r.id)));
  const deletedIds: string[] = [];
  for (const prevId of prev.keys()) {
    if (!currentIds.has(prevId)) deletedIds.push(prevId);
  }

  let changed = false;
  for (const deletedId of deletedIds) {
    const owner = prev.get(deletedId)?.userId;
    // User-checked delete: a stale instance must not delete another user's row.
    if (owner) await q(conn as never, `DELETE FROM ${tableName} WHERE id = ? AND user_id = ?`, [deletedId, owner]);
    else await q(conn as never, `DELETE FROM ${tableName} WHERE id = ?`, [deletedId]);
    changed = true;
  }

  for (const row of rows) {
    const idStr = String(row.id);
    const nextMeta =
      precomputedRows?.get(idStr) ??
      computeRowSyncMeta(tableName, row as unknown as Record<string, unknown>);
    const prevMeta = prev.get(idStr);
    if (!prevMeta) {
      // Explicit INSERT (never ON DUPLICATE KEY UPDATE) prevents silently overwriting another instance's row on ID collision
      await q(conn as never, ops.insertSql, ops.insertParams(row));
      changed = true;
    } else {
      const metaChanged = prevMeta.digest !== nextMeta.digest;
      const photoChanged = tableName === 'users' && prevMeta.photoRef !== nextMeta.photoRef;
      if (photoChanged && ops.updateWithPhotoSql && ops.updateWithPhotoParams) {
        await checkedUpdate(conn, ops.updateWithPhotoSql, ops.updateWithPhotoParams(row));
        changed = true;
      } else if (metaChanged) {
        await checkedUpdate(conn, ops.updateSql, ops.updateParams(row));
        changed = true;
      }
    }
  }
  return changed;
}

async function checkedUpdate(conn: mysql.PoolConnection, sql: string, params: unknown[]): Promise<void> {
  const [res] = await q<[{ affectedRows?: number }]>(conn as never, sql, params);
  if (res && typeof res.affectedRows === 'number' && res.affectedRows === 0) {
    throw new Error('Concurrent modification conflict: row changed or deleted by another instance.');
  }
}

function isAmbiguousCommitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { sqlState?: unknown; code?: unknown; errno?: unknown; fatal?: unknown };
  // A SQLSTATE or explicit transaction/constraint/lock error from MySQL/TiDB means
  // the server definitively rolled back the COMMIT. Only treat transport drops
  // without sqlState as ambiguous.
  if (typeof e.sqlState === 'string' && e.sqlState.length > 0) return false;
  const code = typeof e.code === 'string' ? e.code : '';
  if (
    code === 'ER_LOCK_DEADLOCK' ||
    code === 'ER_LOCK_WAIT_TIMEOUT' ||
    code === 'ER_DUP_ENTRY' ||
    code === 'ER_DATA_TOO_LONG'
  ) {
    return false;
  }
  return (
    code === 'PROTOCOL_CONNECTION_LOST' ||
    code === 'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    Boolean(e.fatal) ||
    !code
  );
}

async function syncStoreToMysql(frozen: StoreSnapshot): Promise<SyncOutcome> {
  if (!dbPool) return 'failed';
  const nextHashes = buildSnapshotHashes(frozen);
  const conn = await dbPool.getConnection();
  let commitStarted = false;
  try {
    await conn.beginTransaction();
    await syncTableDiff(conn, 'users', frozen.users, {
      insertSql: `INSERT INTO users (id, user_id, name, email, phone, email_verified, pending_email, password_hash, profile_photo, token_version, auth_state_json, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (u) => [
        u.id,
        u.user_id,
        u.name,
        u.email,
        u.phone,
        u.email_verified ? 1 : 0,
        u.pending_email ?? null,
        u.password_hash,
        u.profile_photo,
        u.token_version ?? 1,
        JSON.stringify(authStateOf(u)),
        toMysqlDatetime(u.created_at),
      ],
      updateSql: `UPDATE users
                  SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, token_version = ?, auth_state_json = ?, created_at = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (u) => [
        u.name,
        u.email,
        u.phone,
        u.email_verified ? 1 : 0,
        u.pending_email ?? null,
        u.password_hash,
        u.token_version ?? 1,
        JSON.stringify(authStateOf(u)),
        toMysqlDatetime(u.created_at),
        u.id,
        u.user_id,
      ],
      updateWithPhotoSql: `UPDATE users
                           SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, profile_photo = ?, token_version = ?, auth_state_json = ?, created_at = ?
                           WHERE id = ? AND user_id = ?`,
      updateWithPhotoParams: (u) => [
        u.name,
        u.email,
        u.phone,
        u.email_verified ? 1 : 0,
        u.pending_email ?? null,
        u.password_hash,
        u.profile_photo,
        u.token_version ?? 1,
        JSON.stringify(authStateOf(u)),
        toMysqlDatetime(u.created_at),
        u.id,
        u.user_id,
      ],
    }, nextHashes.get('users'));
    await syncTableDiff(conn, 'incomes', frozen.incomes, {
      insertSql: `INSERT INTO incomes (id, user_id, amount, source, note, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (i) => [i.id, i.user_id, i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at)],
      updateSql: `UPDATE incomes SET amount = ?, source = ?, note = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (i) => [i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at), i.id, i.user_id],
    }, nextHashes.get('incomes'));
    await syncTableDiff(conn, 'expenses', frozen.expenses, {
      insertSql: `INSERT INTO expenses (id, user_id, amount, category, description, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (e) => [e.id, e.user_id, e.amount, e.category, e.description, toMysqlDatetime(e.created_at)],
      updateSql: `UPDATE expenses SET amount = ?, category = ?, description = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (e) => [e.amount, e.category, e.description, toMysqlDatetime(e.created_at), e.id, e.user_id],
    }, nextHashes.get('expenses'));
    await syncTableDiff(conn, 'watchlist_items', frozen.watchlist, {
      insertSql: `INSERT INTO watchlist_items (id, user_id, asset_name, asset_type, asset_symbol, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (w) => [w.id, w.user_id, w.asset_name, w.asset_type, w.asset_symbol, toMysqlDatetime(w.created_at)],
      updateSql: `UPDATE watchlist_items SET asset_name = ?, asset_type = ?, asset_symbol = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (w) => [w.asset_name, w.asset_type, w.asset_symbol, toMysqlDatetime(w.created_at), w.id, w.user_id],
    }, nextHashes.get('watchlist_items'));
    await syncTableDiff(conn, 'holdings', frozen.holdings, {
      insertSql: `INSERT INTO holdings (id, user_id, asset_name, asset_symbol, asset_type, asset_currency, quantity, average_buy_price, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (h) => [
        h.id,
        h.user_id,
        h.asset_name,
        h.asset_symbol,
        h.asset_type,
        h.asset_currency || 'INR',
        h.quantity,
        h.average_buy_price,
        toMysqlDatetime(h.created_at),
      ],
      updateSql: `UPDATE holdings
                  SET asset_name = ?, asset_symbol = ?, asset_type = ?, asset_currency = ?, quantity = ?, average_buy_price = ?, created_at = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (h) => [
        h.asset_name,
        h.asset_symbol,
        h.asset_type,
        h.asset_currency || 'INR',
        h.quantity,
        h.average_buy_price,
        toMysqlDatetime(h.created_at),
        h.id,
        h.user_id,
      ],
    }, nextHashes.get('holdings'));
    await syncTableDiff(conn, 'captured_notifications', frozen.notifications, {
      insertSql: `INSERT INTO captured_notifications (
                    id, user_id, package_name, app_name, source_kind, title, raw_text, fingerprint,
                    utr_ref, tx_type, amount, category, counterparty, status, dedup_reason, linked_tx_id, linked_capture_id, received_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (n) => [
        n.id, n.user_id, n.package_name, n.app_name, n.source_kind, n.title, n.raw_text, n.fingerprint,
        n.utr_ref, n.tx_type, n.amount, n.category, n.counterparty, n.status, n.dedup_reason,
        n.linked_tx_id, n.linked_capture_id, toMysqlDatetime(n.received_at),
      ],
      updateSql: `UPDATE captured_notifications
                  SET package_name = ?, app_name = ?, source_kind = ?, title = ?, raw_text = ?, fingerprint = ?,
                      utr_ref = ?, tx_type = ?, amount = ?, category = ?, counterparty = ?, status = ?,
                      dedup_reason = ?, linked_tx_id = ?, linked_capture_id = ?, received_at = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (n) => [
        n.package_name, n.app_name, n.source_kind, n.title, n.raw_text, n.fingerprint,
        n.utr_ref, n.tx_type, n.amount, n.category, n.counterparty, n.status,
        n.dedup_reason, n.linked_tx_id, n.linked_capture_id, toMysqlDatetime(n.received_at), n.id, n.user_id,
      ],
    }, nextHashes.get('captured_notifications'));
    await syncTableDiff(conn, 'password_reset_otps', frozen.passwordResetOtps, {
      insertSql: `INSERT INTO password_reset_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (o) => [
        o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at),
      ],
      updateSql: `UPDATE password_reset_otps SET email = ?, otp_hash = ?, attempts = ?, used = ?, expires_at = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (o) => [o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at), o.id, o.user_id],
    }, nextHashes.get('password_reset_otps'));
    await syncTableDiff(conn, 'email_verification_otps', frozen.emailVerificationOtps, {
      insertSql: `INSERT INTO email_verification_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (o) => [
        o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at),
      ],
      updateSql: `UPDATE email_verification_otps SET email = ?, otp_hash = ?, attempts = ?, used = ?, expires_at = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (o) => [o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at), o.id, o.user_id],
    }, nextHashes.get('email_verification_otps'));
    await syncTableDiff(conn, 'user_budgets', frozen.budgets, {
      insertSql: `INSERT INTO user_budgets (id, user_id, overall_limit, category_limits_json, custom_categories_json, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (b) => [
        b.id,
        b.user_id,
        b.overall_limit,
        JSON.stringify(b.category_limits || {}),
        JSON.stringify(b.custom_categories || []),
        toMysqlDatetime(b.updated_at),
      ],
      updateSql: `UPDATE user_budgets
                  SET overall_limit = ?, category_limits_json = ?, custom_categories_json = ?, updated_at = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (b) => [
        b.overall_limit,
        JSON.stringify(b.category_limits || {}),
        JSON.stringify(b.custom_categories || []),
        toMysqlDatetime(b.updated_at),
        b.id,
        b.user_id,
      ],
    }, nextHashes.get('user_budgets'));

    commitStarted = true;
    await conn.commit();
    lastSyncedRows = nextHashes;
    lastSyncAt = new Date().toISOString(); lastSyncError = null;
    return 'committed';
  } catch (err) {
    if (!commitStarted || !isAmbiguousCommitError(err)) {
      await conn.rollback().catch(() => {});
    } else if (dbPool) {
      // Ambiguous transport drop during commit: DB is authoritative. Adopt it
      // so in-memory state stays aligned with TiDB instead of rolling back over it.
      try {
        await loadFromMysql(dbPool);
        lastSyncAt = new Date().toISOString(); lastSyncError = null;
        return 'reconciled';
      } catch { /* fall through to failure */ }
    }
    lastSyncError = err instanceof Error ? err.message : String(err);
    console.error('[store] TiDB/MySQL sync error:', lastSyncError);
    return 'failed';
  } finally {
    conn.release();
  }
}

function loadFromDataFile(file: string): void {
  try {
    const stat = fs.statSync(file);
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSnapshot> & { version?: number };
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      const quarantinePath = `${file}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(file, quarantinePath);
        console.error(`[store] Invalid data file version/format; quarantined to ${quarantinePath}`);
      } catch {
        console.error(`[store] Invalid data file version/format at ${file}`);
      }
      return;
    }
    store.restore(parsed);
    lastKnownFileMtimeMs = stat.mtimeMs;
    console.log(`[store] Loaded ${store.users.length} users and ${store.incomes.length + store.expenses.length} transactions from ${file}`);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (code !== 'ENOENT') {
      const quarantinePath = `${file}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(file, quarantinePath);
        console.error(
          `[store] Corrupt JSON in ${file}; quarantined to ${quarantinePath}:`,
          err instanceof Error ? err.message : err,
        );
      } catch {
        console.warn(`[store] Could not load data file ${file}:`, err instanceof Error ? err.message : err);
      }
    }
  }
}

function mergeSnapshots(disk: Partial<StoreSnapshot>, mine: StoreSnapshot): StoreSnapshot {
  const union = <T extends { id: RecordId }>(a: T[] = [], b: T[] = []): T[] => {
    const map = new Map<string, T>();
    for (const r of a) map.set(String(r.id), r);
    for (const r of b) map.set(String(r.id), r); // my newer version wins per-row
    return [...map.values()];
  };
  const usersById = new Map<string, UserRecord>();
  for (const u of disk.users ?? []) usersById.set(u.user_id, u);
  for (const u of mine.users) usersById.set(u.user_id, u);
  return {
    users: [...usersById.values()],
    incomes: union(disk.incomes, mine.incomes),
    expenses: union(disk.expenses, mine.expenses),
    watchlist: union(disk.watchlist, mine.watchlist),
    holdings: union(disk.holdings, mine.holdings),
    notifications: union(disk.notifications, mine.notifications),
    passwordResetOtps: union(disk.passwordResetOtps, mine.passwordResetOtps),
    emailVerificationOtps: union(disk.emailVerificationOtps, mine.emailVerificationOtps),
    budgets: union(disk.budgets, mine.budgets),
    nextIds: mine.nextIds,
  };
}

function saveToDataFileNow(frozen: StoreSnapshot = store.snapshot()): boolean {
  if (!dataFilePath) return false;
  try {
    if (lastKnownFileMtimeMs !== null && fs.existsSync(dataFilePath)) {
      const currentMtime = fs.statSync(dataFilePath).mtimeMs;
      if (Math.abs(currentMtime - lastKnownFileMtimeMs) > 5) {
        // Another instance wrote: merge union by id/user_id instead of last-writer-wins user loss.
        try {
          const disk = JSON.parse(fs.readFileSync(dataFilePath, 'utf8')) as Partial<StoreSnapshot>;
          const merged = mergeSnapshots(disk, frozen);
          store.restore(merged);
          frozen = cloneStoreSnapshot(store.snapshot());
          console.warn('[store] Concurrent external modification merged (union) instead of overwriting.');
        } catch (e) {
          lastSyncError = e instanceof Error ? e.message : String(e);
          console.error('[store] Concurrent modification merge failed; refusing overwrite.', lastSyncError);
          return false;
        }
      }
    }
    const json = JSON.stringify({ version: 1, ...frozen });
    if (json === lastSavedFileJson) return true;
    fs.mkdirSync(path.dirname(dataFilePath), { recursive: true });
    const tmpFile = `${dataFilePath}.tmp-${process.pid}-${Date.now()}`;
    const fd = fs.openSync(tmpFile, 'w');
    try {
      fs.writeFileSync(fd, json, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpFile, dataFilePath);
    lastKnownFileMtimeMs = fs.statSync(dataFilePath).mtimeMs;
    lastSavedFileJson = json;
    lastSyncAt = new Date().toISOString(); lastSyncError = null;
    return true;
  } catch (err) {
    console.error('[store] Failed to persist data file:', err instanceof Error ? err.message : err);
    return false;
  }
}

export function resetStorePersistenceForTests(): void {
  initialized = false;
  initPromise = null;
  persistenceMode = 'memory';
  persistenceReason = 'in-memory store';
  dataFilePath = null;
  lastKnownFileMtimeMs = null;
  lastSavedFileJson = null;
  lastSyncedRows.clear();
  lastSyncAt = null;
  lastSyncError = null;
  healthProbePromise = null;
  healthProbeLastAtMs = 0;
}

export async function initStorePersistence(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  const runInit = async (): Promise<void> => {
    const isProd = process.env.NODE_ENV === 'production';
    // Production never falls back to file/memory, even if ALLOW_DB_FALLBACK=1:
    // a stale file instance can resurrect deleted users / revert passwords.
    const allowFallback = !isProd && process.env.ALLOW_DB_FALLBACK === '1';

    const persistFlag = (process.env.KUBERIX_PERSIST || '').trim().toLowerCase();
    if (persistFlag === '0' || persistFlag === 'false' || persistFlag === 'off') {
      if (isProd && !allowFallback) {
        throw new Error('Refusing KUBERIX_PERSIST=0 in production without ALLOW_DB_FALLBACK=1.');
      }
      persistenceMode = 'memory';
      persistenceReason = 'persistence disabled via KUBERIX_PERSIST=0';
      initialized = true;
      return;
    }

    const rawDbUrl = (process.env.DATABASE_URL || '').trim();
    if (isProd && !/^mysql(?:\+pymysql)?:\/\//i.test(rawDbUrl) && !allowFallback) {
      throw new Error(
        'DATABASE_URL must be configured to a MySQL/TiDB URL in production (set ALLOW_DB_FALLBACK=1 only for single-instance ephemeral testing).',
      );
    }
    if (/^mysql(?:\+pymysql)?:\/\//i.test(rawDbUrl)) {
      let lastDbErr: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const cfg = parseMysqlUrl(rawDbUrl);
          if (cfg.database && /^[A-Za-z0-9_-]+$/.test(cfg.database)) {
            const bootConn = await mysql.createConnection({
              host: cfg.host,
              port: cfg.port,
              user: cfg.user,
              password: cfg.password,
              ssl: cfg.ssl,
              connectTimeout: 10_000,
            });
            try {
              await bootConn.query(`CREATE DATABASE IF NOT EXISTS \`${cfg.database}\``);
            } finally {
              await bootConn.end();
            }
          }

          dbPool = mysql.createPool({
            host: cfg.host,
            port: cfg.port,
            user: cfg.user,
            password: cfg.password,
            database: cfg.database || undefined,
            ssl: cfg.ssl,
            connectTimeout: 10_000,
            waitForConnections: true,
            connectionLimit: 5,
          });

          for (const ddl of CREATE_TABLE_STATEMENTS) {
            await dbPool.query(ddl);
          }
          const ensureColumn = async (table: string, col: string, ddl: string) => {
            const [cols] = await dbPool!.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${table} LIKE ?`, [col]);
            if (!Array.isArray(cols) || cols.length === 0) {
              await dbPool!.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
            }
          };
          await ensureColumn('users', 'token_version', 'token_version INT NOT NULL DEFAULT 1');
          await ensureColumn('users', 'email_verified', 'email_verified TINYINT(1) NOT NULL DEFAULT 0');
          await ensureColumn('users', 'pending_email', 'pending_email VARCHAR(150) NULL');
          await ensureColumn('incomes', 'note', 'note VARCHAR(255) NULL');
          await ensureColumn('holdings', 'asset_currency', "asset_currency VARCHAR(10) NOT NULL DEFAULT 'INR'");
          await ensureColumn('users', 'auth_state_json', 'auth_state_json MEDIUMTEXT NULL');
          // Versioned migration: UUID-capable IDs + DECIMAL money (uses shadow-table swap on legacy INT clustered PKs in TiDB).
          await migrateTablesToV2(dbPool);

          await loadFromMysql(dbPool);
          persistenceMode = 'tidb';
          persistenceReason = `MySQL/TiDB connected (${cfg.host}:${cfg.port}/${cfg.database})`;
          initialized = true;
          console.log(`[store] ${persistenceReason} — ${store.users.length} users, ${store.incomes.length + store.expenses.length} transactions loaded`);
          return;
        } catch (err) {
          lastDbErr = err;
          console.error(
            `[store] TiDB/MySQL connection attempt ${attempt}/3 failed:`,
            err instanceof Error ? err.message : err,
          );
          if (dbPool) {
            await dbPool.end().catch(() => {});
            dbPool = null;
          }
          if (attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
          }
        }
      }

      if (isProd && !allowFallback) {
        throw new Error(
          `Refusing silent JSON fallback in production because configured DATABASE_URL failed: ${
            lastDbErr instanceof Error ? lastDbErr.message : String(lastDbErr)
          }`,
        );
      }
      console.warn('[store] Non-production DB connection failure; falling back to local file/memory.');
    }

    const explicitFile = (process.env.KUBERIX_DATA_FILE || process.env.DATA_FILE || '').trim();
    const targetFile = explicitFile
      ? path.resolve(explicitFile)
      : process.env.NODE_ENV === 'production'
        ? path.resolve(process.cwd(), 'data', 'kuberix-data.json')
        : null;

    if (targetFile) {
      dataFilePath = targetFile;
      loadFromDataFile(dataFilePath);
      persistenceMode = 'file';
      persistenceReason = explicitFile ? 'KUBERIX_DATA_FILE is set' : 'default production JSON file';
    }
    initialized = true;
  };

  initPromise = runInit().catch((err) => {
    initialized = false;
    initPromise = null;
    throw err;
  });

  return initPromise;
}

async function flushFrozenSnapshot(frozen: StoreSnapshot): Promise<SyncOutcome> {
  if (persistenceMode === 'memory') return 'failed';
  let result: SyncOutcome = 'failed';
  const run = flushMutex.then(async () => {
    if (persistenceMode === 'tidb' && dbPool) {
      result = await syncStoreToMysql(frozen);
    } else if (persistenceMode === 'file') {
      result = saveToDataFileNow(frozen) ? 'committed' : 'failed';
    }
  });
  flushMutex = run.catch(() => {});
  await run;
  return result;
}

/** Flush store mutations to TiDB/MySQL or JSON file safely via a promise mutex. */
export async function saveStoreNow(): Promise<boolean> {
  const outcome = await flushFrozenSnapshot(cloneStoreSnapshot(store.snapshot()));
  return outcome === 'committed';
}

/**
 * Execute an in-memory mutation and atomically persist it.
 * If persistence fails in tidb/file mode, rolls back the in-memory store so no
 * poison row can block subsequent syncs and routes can fail explicitly with 503.
 */
export async function commitMutation<T>(
  mutator: () => T,
): Promise<{ ok: true; value: T } | { ok: false; error?: unknown }> {
  let outcome: { ok: true; value: T } | { ok: false; error?: unknown } = { ok: false };
  const run = mutationMutex.then(async () => {
    const needsPersistence = persistenceMode !== 'memory';
    const rollbackPoint = cloneStoreSnapshot(store.snapshot());
    try {
      const value = mutator();
      pruneStaleStoreRecords();
      if (!needsPersistence) {
        outcome = { ok: true, value };
        return;
      }
      const syncPoint = cloneStoreSnapshot(store.snapshot());
      const syncOutcome = await flushFrozenSnapshot(syncPoint);
      if (syncOutcome === 'reconciled') {
        // Store already reflects freshly reloaded authoritative DB state; do not
        // restore rollbackPoint over it, while failing explicitly so caller knows commit wasn't confirmed.
        outcome = { ok: false, error: 'ambiguous_commit_reconciled' };
        return;
      }
      if (syncOutcome !== 'committed') {
        store.restore(rollbackPoint);
        outcome = { ok: false };
        return;
      }
      outcome = { ok: true, value };
    } catch (err) {
      store.restore(rollbackPoint);
      throw err;
    }
  });
  mutationMutex = run.catch(() => {});
  await run;
  return outcome;
}

export async function closeStore(options: { skipSave?: boolean } = {}): Promise<void> {
  await mutationMutex.catch(() => {});
  await flushMutex.catch(() => {});
  if (!options.skipSave) {
    await saveStoreNow();
  }
  if (dbPool) {
    await dbPool.end().catch(() => {});
    dbPool = null;
  }
}

export async function probeStoreHealth(): Promise<StoreStatus> {
  if (persistenceMode === 'tidb' && lastSyncError && dbPool) {
    const nowMs = Date.now();
    if (!healthProbePromise && nowMs - healthProbeLastAtMs >= 3000) {
      healthProbeLastAtMs = nowMs;
      healthProbePromise = (async () => {
        try {
          if (!dbPool) return;
          await dbPool.query({ sql: 'SELECT 1', timeout: 2500 } as never);
          lastSyncError = null;
        } catch (err) {
          lastSyncError = err instanceof Error ? err.message : String(err);
        } finally {
          healthProbePromise = null;
        }
      })();
    }
    if (healthProbePromise) await healthProbePromise;
  }
  return getStoreStatus();
}

export function getStoreStatus(): StoreStatus {
  return {
    enabled: persistenceMode !== 'memory',
    backend: persistenceMode,
    target: persistenceMode === 'tidb' ? persistenceReason : dataFilePath,
    reason: persistenceReason,
    users: store.users.length,
    transactions: store.incomes.length + store.expenses.length,
    ready: initialized && !lastSyncError,
    degraded: Boolean(lastSyncError) || (process.env.NODE_ENV === 'production' && persistenceMode !== 'tidb'),
    lastSyncAt,
    lastError: lastSyncError,
  };
}
