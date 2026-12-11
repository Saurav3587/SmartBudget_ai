import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export interface UserRecord {
  id: number;
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  email_verified?: boolean;
  pending_email?: string | null;
  password_hash: string;
  profile_photo: string | null;
  token_version?: number;
  created_at: string;
}

export interface IncomeRecord {
  id: number;
  user_id: string;
  amount: number;
  source: string;
  note?: string | null;
  created_at: string;
}

export interface ExpenseRecord {
  id: number;
  user_id: string;
  amount: number;
  category: string;
  description: string | null;
  created_at: string;
}

export interface WatchlistRecord {
  id: number;
  user_id: string;
  asset_name: string;
  asset_type: string;
  asset_symbol: string | null;
  created_at: string;
}

export interface HoldingRecord {
  id: number;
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
  id: number;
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
  linked_tx_id: number | null;
  linked_capture_id: number | null;
  received_at: string;
}

export interface PasswordResetOtpRecord {
  id: number;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  used: boolean;
  expires_at: string;
  created_at: string;
}

export interface EmailVerificationOtpRecord {
  id: number;
  user_id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  used: boolean;
  expires_at: string;
  created_at: string;
}

export interface UserBudgetRecord {
  id: number;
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

  nextId(kind: keyof InMemoryStore['nextIds']): number {
    const id = this.nextIds[kind];
    this.nextIds[kind] = id + 1;
    return id;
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
    const maxOf = (rows: Array<{ id: number }>) =>
      rows.reduce((max, r) => (r.id > max ? r.id : max), 0) + 1;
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
    this.recomputeNextIds();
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
}

interface RowSyncMeta {
  digest: string;
  photoRef?: string | null;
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
let lastSyncedRows = new Map<string, Map<number, RowSyncMeta>>();

function cloneStoreSnapshot(snap: StoreSnapshot = store.snapshot()): StoreSnapshot {
  return {
    users: snap.users.map((u) => ({ ...u })),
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
  const desc = [...store.notifications].sort((a, b) => b.id - a.id);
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
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NULL,
    phone VARCHAR(20) UNIQUE NULL,
    email_verified TINYINT(1) NOT NULL DEFAULT 0,
    pending_email VARCHAR(150) NULL,
    password_hash VARCHAR(255) NOT NULL,
    profile_photo MEDIUMTEXT NULL,
    token_version INT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DOUBLE NOT NULL,
    source VARCHAR(100) NOT NULL DEFAULT 'Salary',
    note VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_incomes_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DOUBLE NOT NULL,
    category VARCHAR(100) NOT NULL,
    description VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_expenses_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS watchlist_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    asset_name VARCHAR(100) NOT NULL,
    asset_type VARCHAR(50) NOT NULL,
    asset_symbol VARCHAR(50) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_watchlist_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS holdings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    asset_name VARCHAR(150) NOT NULL,
    asset_symbol VARCHAR(50) NOT NULL,
    asset_type VARCHAR(50) NOT NULL DEFAULT 'Stock',
    asset_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    quantity DOUBLE NOT NULL,
    average_buy_price DOUBLE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_holdings_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS captured_notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    package_name VARCHAR(150) NOT NULL DEFAULT 'unknown',
    app_name VARCHAR(100) NOT NULL DEFAULT 'Notification',
    source_kind VARCHAR(30) NOT NULL DEFAULT 'other',
    title VARCHAR(255) NULL,
    raw_text TEXT NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    utr_ref VARCHAR(64) NULL,
    tx_type VARCHAR(20) NOT NULL DEFAULT 'ignored',
    amount DOUBLE NULL,
    category VARCHAR(100) NULL,
    counterparty VARCHAR(150) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'ignored',
    dedup_reason VARCHAR(255) NULL,
    linked_tx_id INT NULL,
    linked_capture_id INT NULL,
    received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notif_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS password_reset_otps (
    id INT AUTO_INCREMENT PRIMARY KEY,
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
    id INT AUTO_INCREMENT PRIMARY KEY,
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
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL UNIQUE,
    overall_limit DOUBLE NULL,
    category_limits_json TEXT NOT NULL,
    custom_categories_json TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
];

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
      created_at: u.created_at,
    });
    return { digest: metaDigest, photoRef: u.profile_photo };
  }
  return { digest: JSON.stringify(row) };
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
): Map<string, Map<number, RowSyncMeta>> {
  const tables: Array<[string, Array<{ id: number }>]> = [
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
  const next = new Map<string, Map<number, RowSyncMeta>>();
  for (const [name, rows] of tables) {
    const map = new Map<number, RowSyncMeta>();
    for (const r of rows) {
      map.set(r.id, computeRowSyncMeta(name, r as unknown as Record<string, unknown>));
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

async function loadFromMysql(pool: Pool): Promise<void> {
  const [userRows] = await pool.query<RowDataPacket[]>('SELECT * FROM users ORDER BY id ASC');
  const [incRows] = await pool.query<RowDataPacket[]>('SELECT * FROM incomes ORDER BY id ASC');
  const [expRows] = await pool.query<RowDataPacket[]>('SELECT * FROM expenses ORDER BY id ASC');
  const [wlRows] = await pool.query<RowDataPacket[]>('SELECT * FROM watchlist_items ORDER BY id ASC');
  const [holdRows] = await pool.query<RowDataPacket[]>('SELECT * FROM holdings ORDER BY id ASC');
  const [notifRows] = await pool.query<RowDataPacket[]>('SELECT * FROM captured_notifications ORDER BY id ASC');
  const [otpRows] = await pool.query<RowDataPacket[]>('SELECT * FROM password_reset_otps ORDER BY id ASC');
  const [emailOtpRows] = await pool.query<RowDataPacket[]>('SELECT * FROM email_verification_otps ORDER BY id ASC');
  const [budgetRows] = await pool.query<RowDataPacket[]>('SELECT * FROM user_budgets ORDER BY id ASC');

  store.restore({
    users: userRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      name: String(r.name),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      email_verified: Boolean(r.email_verified),
      pending_email: r.pending_email ? String(r.pending_email) : null,
      password_hash: String(r.password_hash),
      profile_photo: r.profile_photo ? String(r.profile_photo) : null,
      token_version: r.token_version !== undefined && r.token_version !== null ? Number(r.token_version) : 1,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    incomes: incRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      amount: Number(r.amount),
      source: String(r.source || 'Salary'),
      note: r.note ? String(r.note) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    expenses: expRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      amount: Number(r.amount),
      category: String(r.category),
      description: r.description ? String(r.description) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    watchlist: wlRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      asset_name: String(r.asset_name),
      asset_type: String(r.asset_type),
      asset_symbol: r.asset_symbol ? String(r.asset_symbol) : null,
      created_at: fromMysqlDatetime(r.created_at),
    })),
    holdings: holdRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      asset_name: String(r.asset_name),
      asset_symbol: String(r.asset_symbol),
      asset_type: String(r.asset_type || 'Stock'),
      asset_currency: r.asset_currency ? String(r.asset_currency).toUpperCase() : 'INR',
      quantity: Number(r.quantity),
      average_buy_price: Number(r.average_buy_price),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    notifications: notifRows.map((r) => ({
      id: Number(r.id),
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
      linked_tx_id: r.linked_tx_id === null || r.linked_tx_id === undefined ? null : Number(r.linked_tx_id),
      linked_capture_id:
        r.linked_capture_id === null || r.linked_capture_id === undefined ? null : Number(r.linked_capture_id),
      received_at: fromMysqlDatetime(r.received_at),
    })),
    passwordResetOtps: otpRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      email: String(r.email),
      otp_hash: String(r.otp_hash),
      attempts: Number(r.attempts || 0),
      used: Boolean(r.used),
      expires_at: fromMysqlDatetime(r.expires_at),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    emailVerificationOtps: emailOtpRows.map((r) => ({
      id: Number(r.id),
      user_id: String(r.user_id),
      email: String(r.email),
      otp_hash: String(r.otp_hash),
      attempts: Number(r.attempts || 0),
      used: Boolean(r.used),
      expires_at: fromMysqlDatetime(r.expires_at),
      created_at: fromMysqlDatetime(r.created_at),
    })),
    budgets: budgetRows.map((r) => {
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
        id: Number(r.id),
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

async function syncTableDiff<T extends { id: number }>(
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
): Promise<boolean> {
  const prev = lastSyncedRows.get(tableName) || new Map<number, RowSyncMeta>();
  const currentIds = new Set(rows.map((r) => r.id));
  const deletedIds: number[] = [];
  for (const prevId of prev.keys()) {
    if (!currentIds.has(prevId)) deletedIds.push(prevId);
  }

  let changed = false;
  if (deletedIds.length > 0) {
    const placeholders = deletedIds.map(() => '?').join(',');
    await conn.query(`DELETE FROM ${tableName} WHERE id IN (${placeholders})`, deletedIds);
    changed = true;
  }

  for (const row of rows) {
    const nextMeta = computeRowSyncMeta(tableName, row as unknown as Record<string, unknown>);
    const prevMeta = prev.get(row.id);
    if (!prevMeta) {
      // Explicit INSERT (never ON DUPLICATE KEY UPDATE) prevents silently overwriting another instance's row on ID collision
      await conn.query(ops.insertSql, ops.insertParams(row));
      changed = true;
    } else {
      const metaChanged = prevMeta.digest !== nextMeta.digest;
      const photoChanged = tableName === 'users' && prevMeta.photoRef !== nextMeta.photoRef;
      if (photoChanged && ops.updateWithPhotoSql && ops.updateWithPhotoParams) {
        await conn.query(ops.updateWithPhotoSql, ops.updateWithPhotoParams(row));
        changed = true;
      } else if (metaChanged) {
        await conn.query(ops.updateSql, ops.updateParams(row));
        changed = true;
      }
    }
  }
  return changed;
}

async function syncStoreToMysql(frozen: StoreSnapshot): Promise<boolean> {
  if (!dbPool) return false;
  const conn = await dbPool.getConnection();
  let commitStarted = false;
  try {
    await conn.beginTransaction();
    await syncTableDiff(conn, 'users', frozen.users, {
      insertSql: `INSERT INTO users (id, user_id, name, email, phone, email_verified, pending_email, password_hash, profile_photo, token_version, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        toMysqlDatetime(u.created_at),
      ],
      updateSql: `UPDATE users
                  SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, token_version = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (u) => [
        u.name,
        u.email,
        u.phone,
        u.email_verified ? 1 : 0,
        u.pending_email ?? null,
        u.password_hash,
        u.token_version ?? 1,
        u.id,
        u.user_id,
      ],
      updateWithPhotoSql: `UPDATE users
                           SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, profile_photo = ?, token_version = ?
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
        u.id,
        u.user_id,
      ],
    });
    await syncTableDiff(conn, 'incomes', frozen.incomes, {
      insertSql: `INSERT INTO incomes (id, user_id, amount, source, note, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (i) => [i.id, i.user_id, i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at)],
      updateSql: `UPDATE incomes SET amount = ?, source = ?, note = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (i) => [i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at), i.id, i.user_id],
    });
    await syncTableDiff(conn, 'expenses', frozen.expenses, {
      insertSql: `INSERT INTO expenses (id, user_id, amount, category, description, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (e) => [e.id, e.user_id, e.amount, e.category, e.description, toMysqlDatetime(e.created_at)],
      updateSql: `UPDATE expenses SET amount = ?, category = ?, description = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (e) => [e.amount, e.category, e.description, toMysqlDatetime(e.created_at), e.id, e.user_id],
    });
    await syncTableDiff(conn, 'watchlist_items', frozen.watchlist, {
      insertSql: `INSERT INTO watchlist_items (id, user_id, asset_name, asset_type, asset_symbol, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (w) => [w.id, w.user_id, w.asset_name, w.asset_type, w.asset_symbol, toMysqlDatetime(w.created_at)],
      updateSql: `UPDATE watchlist_items SET asset_name = ?, asset_type = ?, asset_symbol = ? WHERE id = ? AND user_id = ?`,
      updateParams: (w) => [w.asset_name, w.asset_type, w.asset_symbol, w.id, w.user_id],
    });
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
                  SET asset_name = ?, asset_type = ?, asset_currency = ?, quantity = ?, average_buy_price = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (h) => [
        h.asset_name,
        h.asset_type,
        h.asset_currency || 'INR',
        h.quantity,
        h.average_buy_price,
        h.id,
        h.user_id,
      ],
    });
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
                  SET status = ?, dedup_reason = ?, linked_tx_id = ?, counterparty = ?
                  WHERE id = ? AND user_id = ?`,
      updateParams: (n) => [n.status, n.dedup_reason, n.linked_tx_id, n.counterparty, n.id, n.user_id],
    });
    await syncTableDiff(conn, 'password_reset_otps', frozen.passwordResetOtps, {
      insertSql: `INSERT INTO password_reset_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (o) => [
        o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at),
      ],
      updateSql: `UPDATE password_reset_otps SET attempts = ?, used = ? WHERE id = ? AND user_id = ?`,
      updateParams: (o) => [o.attempts, o.used ? 1 : 0, o.id, o.user_id],
    });
    await syncTableDiff(conn, 'email_verification_otps', frozen.emailVerificationOtps, {
      insertSql: `INSERT INTO email_verification_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (o) => [
        o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at),
      ],
      updateSql: `UPDATE email_verification_otps SET attempts = ?, used = ? WHERE id = ? AND user_id = ?`,
      updateParams: (o) => [o.attempts, o.used ? 1 : 0, o.id, o.user_id],
    });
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
    });

    commitStarted = true;
    await conn.commit();
    recordSnapshotHashes(frozen);
    return true;
  } catch (err) {
    if (!commitStarted) {
      await conn.rollback().catch(() => {});
    } else if (dbPool) {
      // Reconcile state from TiDB if commit acknowledgement was ambiguous
      await loadFromMysql(dbPool).catch(() => {});
    }
    console.error('[store] TiDB/MySQL sync error:', err instanceof Error ? err.message : err);
    return false;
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

function saveToDataFileNow(frozen: StoreSnapshot = store.snapshot()): boolean {
  if (!dataFilePath) return false;
  try {
    if (lastKnownFileMtimeMs !== null && fs.existsSync(dataFilePath)) {
      const currentMtime = fs.statSync(dataFilePath).mtimeMs;
      if (Math.abs(currentMtime - lastKnownFileMtimeMs) > 5) {
        console.error('[store] Detected concurrent external modification of data file; refusing silent overwrite.');
        return false;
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
}

export async function initStorePersistence(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  const runInit = async (): Promise<void> => {
    const isProd = process.env.NODE_ENV === 'production';
    const allowFallback = process.env.ALLOW_DB_FALLBACK === '1';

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

async function flushFrozenSnapshot(frozen: StoreSnapshot): Promise<boolean> {
  if (persistenceMode === 'memory') return false;
  let result = false;
  const run = flushMutex.then(async () => {
    if (persistenceMode === 'tidb' && dbPool) {
      result = await syncStoreToMysql(frozen);
    } else if (persistenceMode === 'file') {
      result = saveToDataFileNow(frozen);
    }
  });
  flushMutex = run.catch(() => {});
  await run;
  return result;
}

/** Flush store mutations to TiDB/MySQL or JSON file safely via a promise mutex. */
export async function saveStoreNow(): Promise<boolean> {
  return flushFrozenSnapshot(cloneStoreSnapshot(store.snapshot()));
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
      const persisted = await flushFrozenSnapshot(syncPoint);
      if (!persisted) {
        // Only rollback if MySQL reconciliation did not already refresh the store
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

export async function closeStore(): Promise<void> {
  await saveStoreNow();
  if (dbPool) {
    await dbPool.end().catch(() => {});
    dbPool = null;
  }
}

export function getStoreStatus(): StoreStatus {
  return {
    enabled: persistenceMode !== 'memory',
    backend: persistenceMode,
    target: persistenceMode === 'tidb' ? persistenceReason : dataFilePath,
    reason: persistenceReason,
    users: store.users.length,
    transactions: store.incomes.length + store.expenses.length,
  };
}
