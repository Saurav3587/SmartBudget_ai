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


export type StoreCollectionKey =
  | 'users' | 'incomes' | 'expenses' | 'watchlist' | 'holdings'
  | 'notifications' | 'passwordResetOtps' | 'emailVerificationOtps' | 'budgets';

export const STORE_COLLECTIONS: StoreCollectionKey[] = [
  'users', 'incomes', 'expenses', 'watchlist', 'holdings',
  'notifications', 'passwordResetOtps', 'emailVerificationOtps', 'budgets',
];

export const TABLE_BY_COLLECTION: Record<StoreCollectionKey, string> = {
  users: 'users',
  incomes: 'incomes',
  expenses: 'expenses',
  watchlist: 'watchlist_items',
  holdings: 'holdings',
  notifications: 'captured_notifications',
  passwordResetOtps: 'password_reset_otps',
  emailVerificationOtps: 'email_verification_otps',
  budgets: 'user_budgets',
};

const COLLECTION_BY_TABLE = Object.fromEntries(
  Object.entries(TABLE_BY_COLLECTION).map(([collection, table]) => [table, collection]),
) as Record<string, StoreCollectionKey>;

type AnyRecord = { id: RecordId; user_id?: string };

interface JournalEntry {
  collection: StoreCollectionKey;
  id: string;
  existed: boolean;
  before: AnyRecord | null;
}

interface MutationJournal {
  entries: Map<string, JournalEntry>;
  arrayBefore: Map<StoreCollectionKey, AnyRecord[]>;
}

export interface RowDelta {
  inserts: Array<{ collection: StoreCollectionKey; row: AnyRecord }>;
  updates: Array<{ collection: StoreCollectionKey; row: AnyRecord; before: AnyRecord | null }>;
  deletes: Array<{ collection: StoreCollectionKey; id: string; before: AnyRecord | null }>;
  touchedRows: number;
}

// Row-level sync state. knownRefs/knownIds describe the last state this
// process has reconciled with TiDB; rowVersions is the optimistic-concurrency
// guard for every UPDATE/DELETE. A mutation journals only rows it touches,
// so committing one expense never clones or hashes the whole database.
const knownIds = new Map<StoreCollectionKey, Set<string>>();
const knownRefs = new Map<StoreCollectionKey, Map<string, AnyRecord>>();
const rowVersions = new Map<string, Map<string, number>>();
let lastChangeSeq = 0;
const ownChangeSeqs = new Set<number>();
let activeJournal: MutationJournal | null = null;
let applyingRemote = false;
let skipRefreshOnceForTests = false;
let untrackedDirty = false;
let lastDeltaStats: RowDelta | null = null;

for (const collection of STORE_COLLECTIONS) {
  knownIds.set(collection, new Set());
  knownRefs.set(collection, new Map());
  rowVersions.set(TABLE_BY_COLLECTION[collection], new Map());
}

const proxyTarget = new WeakMap<object, object>();
const recordProxyCache = new WeakMap<object, object>();
const recordMeta = new WeakMap<object, { collection: StoreCollectionKey; id: string }>();

function unwrap<T>(value: T): T {
  if (value && typeof value === 'object') {
    return (proxyTarget.get(value as object) as T) || value;
  }
  return value;
}

function deepUnwrapValue(input: unknown): unknown {
  const raw = unwrap(input);
  if (Array.isArray(raw)) return raw.map(deepUnwrapValue);
  if (raw && typeof raw === 'object' && (raw as object).constructor === Object) {
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, deepUnwrapValue(v)]));
  }
  return raw;
}

function cloneRecord<T>(row: T): T {
  return structuredClone(deepUnwrapValue(row)) as T;
}

/** Deep-clone a value that may contain store row proxies (structuredClone rejects proxies). */
export function clonePlain<T>(value: T): T {
  return structuredClone(deepUnwrapValue(value)) as T;
}

function journalArray(collection: StoreCollectionKey, current: AnyRecord[]): void {
  if (applyingRemote) return;
  if (!activeJournal) {
    untrackedDirty = true;
    return;
  }
  if (!activeJournal.arrayBefore.has(collection)) {
    activeJournal.arrayBefore.set(collection, [...current]);
  }
}

function journalTouch(collection: StoreCollectionKey, raw: AnyRecord): void {
  const id = String(raw.id);
  if (applyingRemote) return;
  if (!activeJournal) {
    untrackedDirty = true;
    return;
  }
  const key = `${collection}:${id}`;
  if (!activeJournal.entries.has(key)) {
    const existed = knownIds.get(collection)?.has(id) ?? false;
    activeJournal.entries.set(key, {
      collection,
      id,
      existed,
      before: existed ? cloneRecord(raw) : null,
    });
  }
}

function wrapNested<T>(value: T, collection: StoreCollectionKey, root: AnyRecord): T {
  if (!value || typeof value !== 'object') return value;
  const raw = unwrap(value) as object;
  const cached = recordProxyCache.get(raw);
  if (cached) return cached as T;
  const proxy = new Proxy(raw, {
    get(target, prop, receiver) {
      return wrapNested(Reflect.get(target, prop, receiver), collection, root);
    },
    set(target, prop, next) {
      journalTouch(collection, root);
      return Reflect.set(target, prop, deepUnwrapValue(next));
    },
    deleteProperty(target, prop) {
      journalTouch(collection, root);
      return Reflect.deleteProperty(target, prop);
    },
  });
  proxyTarget.set(proxy, raw);
  recordProxyCache.set(raw, proxy);
  return proxy as T;
}

function wrapRecord<T extends AnyRecord>(collection: StoreCollectionKey, row: T): T {
  if (!row || typeof row !== 'object') return row;
  const raw = unwrap(row) as T;
  const cached = recordProxyCache.get(raw);
  if (cached) return cached as T;
  const proxy = new Proxy(raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      // Nested auth/budget state is part of the root row: mutating it must
      // journal the root row, not silently escape the delta.
      if (value && typeof value === 'object') return wrapNested(value, collection, raw);
      return value;
    },
    set(target, prop, next) {
      journalTouch(collection, raw);
      return Reflect.set(target, prop, deepUnwrapValue(next));
    },
    deleteProperty(target, prop) {
      journalTouch(collection, raw);
      return Reflect.deleteProperty(target, prop);
    },
  });
  proxyTarget.set(proxy, raw);
  recordProxyCache.set(raw, proxy);
  recordMeta.set(raw, { collection, id: String(raw.id) });
  recordMeta.set(proxy, { collection, id: String(raw.id) });
  return proxy as T;
}

function wrapCollection<T extends AnyRecord>(collection: StoreCollectionKey, rows: T[]): T[] {
  const rawRows = rows.map((row) => wrapRecord(collection, row));
  const raw = rawRows as unknown as AnyRecord[];
  const proxy = new Proxy(raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === 'function') return value.bind(receiver);
      return value;
    },
    set(target, prop, next) {
      journalArray(collection, target);
      const value =
        next && typeof next === 'object' && !Array.isArray(next) && 'id' in (next as AnyRecord)
          ? wrapRecord(collection, next as AnyRecord)
          : next;
      if (value && typeof value === 'object' && 'id' in (value as AnyRecord)) {
        const row = unwrap(value) as AnyRecord;
        if (activeJournal && !(knownIds.get(collection)?.has(String(row.id)))) {
          const key = `${collection}:${String(row.id)}`;
          if (!activeJournal.entries.has(key)) {
            activeJournal.entries.set(key, { collection, id: String(row.id), existed: false, before: null });
          }
        }
      }
      return Reflect.set(target, prop, value);
    },
    deleteProperty(target, prop) {
      journalArray(collection, target);
      return Reflect.deleteProperty(target, prop);
    },
  });
  proxyTarget.set(proxy, raw);
  return proxy as unknown as T[];
}

function markKnown(collection: StoreCollectionKey, row: AnyRecord, version?: number): void {
  const raw = unwrap(row);
  const id = String(raw.id);
  knownIds.get(collection)?.add(id);
  knownRefs.get(collection)?.set(id, raw);
  if (version !== undefined) {
    rowVersions.get(TABLE_BY_COLLECTION[collection])?.set(id, version);
  }
}

function forgetKnown(collection: StoreCollectionKey, id: string): void {
  knownIds.get(collection)?.delete(id);
  knownRefs.get(collection)?.delete(id);
  rowVersions.get(TABLE_BY_COLLECTION[collection])?.delete(id);
}

function rebuildKnownState(): void {
  for (const collection of STORE_COLLECTIONS) {
    knownIds.get(collection)?.clear();
    knownRefs.get(collection)?.clear();
    const rows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
    for (const row of rows) markKnown(collection, row);
  }
}

function planRowDelta(journal: MutationJournal): RowDelta {
  const inserts: RowDelta['inserts'] = [];
  const updates: RowDelta['updates'] = [];
  const deletes: RowDelta['deletes'] = [];

  for (const collection of STORE_COLLECTIONS) {
    const rows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
    const current = new Map<string, AnyRecord>();
    for (const row of rows) current.set(String(row.id), unwrap(row));
    const known = knownIds.get(collection) || new Set<string>();
    const refs = knownRefs.get(collection) || new Map<string, AnyRecord>();
    const arrayBefore = journal.arrayBefore.get(collection) || [];

    for (const [id, row] of current) {
      const entry = journal.entries.get(`${collection}:${id}`);
      if (!known.has(id)) {
        inserts.push({ collection, row });
      } else if (entry?.existed || refs.get(id) !== row) {
        updates.push({ collection, row, before: entry?.before ?? (refs.get(id) ? cloneRecord(refs.get(id)!) : null) });
      }
    }
    for (const id of known) {
      if (!current.has(id)) {
        const entry = journal.entries.get(`${collection}:${id}`);
        const removed = arrayBefore.find((row) => String(row.id) === id);
        deletes.push({
          collection,
          id,
          before: entry?.before ?? (removed ? cloneRecord(removed) : refs.get(id) ? cloneRecord(refs.get(id)!) : null),
        });
      }
    }
  }

  return {
    inserts,
    updates,
    deletes,
    touchedRows: inserts.length + updates.length + deletes.length,
  };
}

function rollbackJournal(journal: MutationJournal): void {
  applyingRemote = true;
  try {
  // Restore mutated/replaced/deleted row contents in place first, then the
  // collection arrays (order + membership) captured on first array touch.
  for (const entry of journal.entries.values()) {
    if (!entry.existed || !entry.before) continue;
    const knownRef = knownRefs.get(entry.collection)?.get(entry.id);
    const currentRows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[entry.collection] || [];
    const current = currentRows.find((row) => String(row.id) === entry.id);
    const target = unwrap(current || knownRef) as AnyRecord | undefined;
    if (!target) continue;
    for (const key of Object.keys(target)) delete (target as Record<string, unknown>)[key];
    Object.assign(target, cloneRecord(entry.before));
  }
  for (const [collection, before] of journal.arrayBefore) {
    (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] = [...before];
  }
  // Rows inserted into a collection whose array was never journaled through
  // the proxy (defensive) are removed explicitly.
  for (const entry of journal.entries.values()) {
    if (entry.existed) continue;
    const rows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[entry.collection] || [];
    if (rows.some((row) => String(row.id) === entry.id) && !journal.arrayBefore.has(entry.collection)) {
      (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[entry.collection] =
        rows.filter((row) => String(row.id) !== entry.id);
    }
  }
  } finally {
    applyingRemote = false;
  }
}

export class InMemoryStore {
  declare users: UserRecord[];
  declare incomes: IncomeRecord[];
  declare expenses: ExpenseRecord[];
  declare watchlist: WatchlistRecord[];
  declare holdings: HoldingRecord[];
  declare notifications: CapturedNotificationRecord[];
  declare passwordResetOtps: PasswordResetOtpRecord[];
  declare emailVerificationOtps: EmailVerificationOtpRecord[];
  declare budgets: UserBudgetRecord[];

  constructor() {
    const backing = {} as Record<StoreCollectionKey, AnyRecord[]>;
    for (const collection of STORE_COLLECTIONS) {
      backing[collection] = wrapCollection(collection, []);
      Object.defineProperty(this, collection, {
        enumerable: true,
        configurable: true,
        get: () => backing[collection],
        set: (rows: AnyRecord[]) => {
          journalArray(collection, backing[collection]);
          backing[collection] = wrapCollection(collection, Array.isArray(rows) ? rows : []);
        },
      });
    }
  }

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
    const raw = <T extends AnyRecord>(rows: T[]): T[] => rows.map((row) => unwrap(row));
    return {
      users: raw(this.users),
      incomes: raw(this.incomes),
      expenses: raw(this.expenses),
      watchlist: raw(this.watchlist),
      holdings: raw(this.holdings),
      notifications: raw(this.notifications),
      passwordResetOtps: raw(this.passwordResetOtps),
      emailVerificationOtps: raw(this.emailVerificationOtps),
      budgets: raw(this.budgets),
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
    for (const collection of STORE_COLLECTIONS) {
      knownIds.get(collection)?.clear();
      knownRefs.get(collection)?.clear();
      rowVersions.get(TABLE_BY_COLLECTION[collection])?.clear();
    }
    lastChangeSeq = 0;
    ownChangeSeqs.clear();
    untrackedDirty = false;
    lastDeltaStats = null;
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
  changeSeq: number;
  lastDeltaTouchedRows: number | null;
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
    users: snap.users.map((u) => clonePlain(u)),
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
    row_version BIGINT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DECIMAL(19,2) NOT NULL,
    source VARCHAR(100) NOT NULL DEFAULT 'Salary',
    note VARCHAR(255) NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_incomes_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    amount DECIMAL(19,2) NOT NULL,
    category VARCHAR(100) NOT NULL,
    description VARCHAR(255) NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_expenses_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS watchlist_items (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    asset_name VARCHAR(100) NOT NULL,
    asset_type VARCHAR(50) NOT NULL,
    asset_symbol VARCHAR(50) NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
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
    row_version BIGINT NOT NULL DEFAULT 1,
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
    row_version BIGINT NOT NULL DEFAULT 1,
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
    row_version BIGINT NOT NULL DEFAULT 1,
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
    row_version BIGINT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_otp_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS user_budgets (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL UNIQUE,
    overall_limit DECIMAL(19,2) NULL,
    category_limits_json TEXT NOT NULL,
    custom_categories_json TEXT NOT NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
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


function mapDbRow(collection: StoreCollectionKey, r: RowDataPacket): AnyRecord {
  switch (collection) {
    case 'users':
      return {
        id: parseId(r.id), user_id: String(r.user_id), name: String(r.name),
        email: r.email ? String(r.email) : null, phone: r.phone ? String(r.phone) : null,
        email_verified: Boolean(r.email_verified), pending_email: r.pending_email ? String(r.pending_email) : null,
        password_hash: String(r.password_hash), profile_photo: r.profile_photo ? String(r.profile_photo) : null,
        token_version: r.token_version !== undefined && r.token_version !== null ? Number(r.token_version) : 1,
        ...parseAuthState(r.auth_state_json), created_at: fromMysqlDatetime(r.created_at),
      } as unknown as AnyRecord;
    case 'incomes':
      return { id: parseId(r.id), user_id: String(r.user_id), amount: Number(r.amount), source: String(r.source || 'Salary'), note: r.note ? String(r.note) : null, created_at: fromMysqlDatetime(r.created_at) } as unknown as AnyRecord;
    case 'expenses':
      return { id: parseId(r.id), user_id: String(r.user_id), amount: Number(r.amount), category: String(r.category), description: r.description ? String(r.description) : null, created_at: fromMysqlDatetime(r.created_at) } as unknown as AnyRecord;
    case 'watchlist':
      return { id: parseId(r.id), user_id: String(r.user_id), asset_name: String(r.asset_name), asset_type: String(r.asset_type), asset_symbol: r.asset_symbol ? String(r.asset_symbol) : null, created_at: fromMysqlDatetime(r.created_at) } as unknown as AnyRecord;
    case 'holdings':
      return { id: parseId(r.id), user_id: String(r.user_id), asset_name: String(r.asset_name), asset_symbol: String(r.asset_symbol), asset_type: String(r.asset_type || 'Stock'), asset_currency: r.asset_currency ? String(r.asset_currency).toUpperCase() : 'INR', quantity: Number(r.quantity), average_buy_price: Number(r.average_buy_price), created_at: fromMysqlDatetime(r.created_at) } as unknown as AnyRecord;
    case 'notifications':
      return {
        id: parseId(r.id), user_id: String(r.user_id), package_name: String(r.package_name || 'unknown'),
        app_name: String(r.app_name || 'Notification'), source_kind: String(r.source_kind || 'other'),
        title: r.title ? String(r.title) : null, raw_text: String(r.raw_text || ''), fingerprint: String(r.fingerprint || ''),
        utr_ref: r.utr_ref ? String(r.utr_ref) : null, tx_type: String(r.tx_type || 'ignored'),
        amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
        category: r.category ? String(r.category) : null, counterparty: r.counterparty ? String(r.counterparty) : null,
        status: String(r.status || 'ignored'), dedup_reason: r.dedup_reason ? String(r.dedup_reason) : null,
        linked_tx_id: r.linked_tx_id === null || r.linked_tx_id === undefined ? null : parseId(r.linked_tx_id),
        linked_capture_id: r.linked_capture_id === null || r.linked_capture_id === undefined ? null : parseId(r.linked_capture_id),
        received_at: fromMysqlDatetime(r.received_at),
      } as unknown as AnyRecord;
    case 'passwordResetOtps':
    case 'emailVerificationOtps':
      return { id: parseId(r.id), user_id: String(r.user_id), email: String(r.email), otp_hash: String(r.otp_hash), attempts: Number(r.attempts || 0), used: Boolean(r.used), expires_at: fromMysqlDatetime(r.expires_at), created_at: fromMysqlDatetime(r.created_at) } as unknown as AnyRecord;
    case 'budgets': {
      let categoryLimits: Record<string, number | null> = {};
      let customCategories: string[] = [];
      try { categoryLimits = JSON.parse(String(r.category_limits_json || '{}')) as Record<string, number | null>; } catch { categoryLimits = {}; }
      try {
        const parsedCats = JSON.parse(String(r.custom_categories_json || '[]'));
        if (Array.isArray(parsedCats)) customCategories = parsedCats.map((c) => String(c));
      } catch { customCategories = []; }
      return { id: parseId(r.id), user_id: String(r.user_id), overall_limit: r.overall_limit === null || r.overall_limit === undefined ? null : Number(r.overall_limit), category_limits: categoryLimits, custom_categories: customCategories, updated_at: fromMysqlDatetime(r.updated_at) } as unknown as AnyRecord;
    }
  }
}

async function loadFromMysql(pool: Pool): Promise<void> {
  const loaded = {} as Record<StoreCollectionKey, AnyRecord[]>;
  const versions = {} as Record<StoreCollectionKey, Map<string, number>>;
  for (const collection of STORE_COLLECTIONS) {
    const table = TABLE_BY_COLLECTION[collection];
    const [rows] = await q<RowDataPacket[]>(pool as never, `SELECT * FROM ${table} ORDER BY id ASC`);
    loaded[collection] = rows.map((r: RowDataPacket) => mapDbRow(collection, r));
    versions[collection] = new Map(rows.map((r: RowDataPacket) => [String(r.id), Number(r.row_version || 1)]));
  }
  applyingRemote = true;
  try { store.restore(loaded as unknown as Partial<StoreSnapshot>); } finally { applyingRemote = false; }
  rebuildKnownState();
  for (const collection of STORE_COLLECTIONS) {
    const tableVersions = rowVersions.get(TABLE_BY_COLLECTION[collection])!;
    tableVersions.clear();
    for (const [id, version] of versions[collection]) tableVersions.set(id, version);
  }
  recordSnapshotHashes();
  try {
    const [seqRows] = await q<RowDataPacket[]>(pool as never, 'SELECT COALESCE(MAX(seq), 0) AS max_seq FROM store_changes');
    lastChangeSeq = Number(seqRows[0]?.max_seq || 0);
  } catch {
    lastChangeSeq = 0;
  }
  ownChangeSeqs.clear();
  untrackedDirty = false;
}

/**
 * Row-level schema (v3): optimistic-concurrency version on every table plus
 * an append-only change log with tombstones. Other instances replay only
 * rows changed since their last seq instead of reloading/overwriting a
 * whole snapshot. Idempotent; safe on every boot and deploy overlap.
 */
async function ensureRowLevelSchema(pool: Pool): Promise<void> {
  await q(pool as never, `CREATE TABLE IF NOT EXISTS store_changes (
    seq BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    table_name VARCHAR(64) NOT NULL,
    row_id VARCHAR(64) NOT NULL,
    action VARCHAR(10) NOT NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_store_changes_seq (seq)
  )`);
  for (const collection of STORE_COLLECTIONS) {
    const table = TABLE_BY_COLLECTION[collection];
    const [cols] = await q<RowDataPacket[]>(pool as never, `SHOW COLUMNS FROM ${table} LIKE 'row_version'`);
    if (!Array.isArray(cols) || cols.length === 0) {
      await q(pool as never, `ALTER TABLE ${table} ADD COLUMN row_version BIGINT NOT NULL DEFAULT 1`);
    }
    const indexName = `idx_${table}_user_created`;
    const dateColumn = collection === 'notifications' ? 'received_at' : collection === 'budgets' ? 'updated_at' : 'created_at';
    const [indexes] = await q<RowDataPacket[]>(
      pool as never,
      'SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
      [table, indexName],
    );
    if (!Array.isArray(indexes) || indexes.length === 0) {
      await q(pool as never, `CREATE INDEX ${indexName} ON ${table} (user_id, ${dateColumn})`).catch(() => {});
    }
  }
  await q(pool as never, `CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  await q(pool as never, 'INSERT IGNORE INTO schema_migrations (version) VALUES (3)');
  // Change-log retention: 30 days is far beyond any deploy overlap; an
  // instance offline longer than that detects the gap and full-reloads.
  await q(pool as never, 'DELETE FROM store_changes WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)').catch(() => {});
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


interface RowOps {
  insertSql: string;
  insertParams: (row: AnyRecord) => unknown[];
  updateSql: string;
  updateParams: (row: AnyRecord) => unknown[];
  updateWithPhotoSql?: string;
  updateWithPhotoParams?: (row: AnyRecord) => unknown[];
}

function rowOps(collection: StoreCollectionKey): RowOps {
  switch (collection) {
    case 'users': return {
      insertSql: `INSERT INTO users (id, user_id, name, email, phone, email_verified, pending_email, password_hash, profile_photo, token_version, auth_state_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const u = r as unknown as UserRecord; return [u.id, u.user_id, u.name, u.email, u.phone, u.email_verified ? 1 : 0, u.pending_email ?? null, u.password_hash, u.profile_photo, u.token_version ?? 1, JSON.stringify(authStateOf(u)), toMysqlDatetime(u.created_at)]; },
      updateSql: `UPDATE users SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, token_version = ?, auth_state_json = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const u = r as unknown as UserRecord; return [u.name, u.email, u.phone, u.email_verified ? 1 : 0, u.pending_email ?? null, u.password_hash, u.token_version ?? 1, JSON.stringify(authStateOf(u)), toMysqlDatetime(u.created_at), u.id, u.user_id]; },
      updateWithPhotoSql: `UPDATE users SET name = ?, email = ?, phone = ?, email_verified = ?, pending_email = ?, password_hash = ?, profile_photo = ?, token_version = ?, auth_state_json = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateWithPhotoParams: (r) => { const u = r as unknown as UserRecord; return [u.name, u.email, u.phone, u.email_verified ? 1 : 0, u.pending_email ?? null, u.password_hash, u.profile_photo, u.token_version ?? 1, JSON.stringify(authStateOf(u)), toMysqlDatetime(u.created_at), u.id, u.user_id]; },
    };
    case 'incomes': return {
      insertSql: `INSERT INTO incomes (id, user_id, amount, source, note, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const i = r as unknown as IncomeRecord; return [i.id, i.user_id, i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at)]; },
      updateSql: `UPDATE incomes SET amount = ?, source = ?, note = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const i = r as unknown as IncomeRecord; return [i.amount, i.source, i.note ?? null, toMysqlDatetime(i.created_at), i.id, i.user_id]; },
    };
    case 'expenses': return {
      insertSql: `INSERT INTO expenses (id, user_id, amount, category, description, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const e = r as unknown as ExpenseRecord; return [e.id, e.user_id, e.amount, e.category, e.description, toMysqlDatetime(e.created_at)]; },
      updateSql: `UPDATE expenses SET amount = ?, category = ?, description = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const e = r as unknown as ExpenseRecord; return [e.amount, e.category, e.description, toMysqlDatetime(e.created_at), e.id, e.user_id]; },
    };
    case 'watchlist': return {
      insertSql: `INSERT INTO watchlist_items (id, user_id, asset_name, asset_type, asset_symbol, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const w = r as unknown as WatchlistRecord; return [w.id, w.user_id, w.asset_name, w.asset_type, w.asset_symbol, toMysqlDatetime(w.created_at)]; },
      updateSql: `UPDATE watchlist_items SET asset_name = ?, asset_type = ?, asset_symbol = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const w = r as unknown as WatchlistRecord; return [w.asset_name, w.asset_type, w.asset_symbol, toMysqlDatetime(w.created_at), w.id, w.user_id]; },
    };
    case 'holdings': return {
      insertSql: `INSERT INTO holdings (id, user_id, asset_name, asset_symbol, asset_type, asset_currency, quantity, average_buy_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const h = r as unknown as HoldingRecord; return [h.id, h.user_id, h.asset_name, h.asset_symbol, h.asset_type, h.asset_currency || 'INR', h.quantity, h.average_buy_price, toMysqlDatetime(h.created_at)]; },
      updateSql: `UPDATE holdings SET asset_name = ?, asset_symbol = ?, asset_type = ?, asset_currency = ?, quantity = ?, average_buy_price = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const h = r as unknown as HoldingRecord; return [h.asset_name, h.asset_symbol, h.asset_type, h.asset_currency || 'INR', h.quantity, h.average_buy_price, toMysqlDatetime(h.created_at), h.id, h.user_id]; },
    };
    case 'notifications': return {
      insertSql: `INSERT INTO captured_notifications (id, user_id, package_name, app_name, source_kind, title, raw_text, fingerprint, utr_ref, tx_type, amount, category, counterparty, status, dedup_reason, linked_tx_id, linked_capture_id, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const n = r as unknown as CapturedNotificationRecord; return [n.id, n.user_id, n.package_name, n.app_name, n.source_kind, n.title, n.raw_text, n.fingerprint, n.utr_ref, n.tx_type, n.amount, n.category, n.counterparty, n.status, n.dedup_reason, n.linked_tx_id, n.linked_capture_id, toMysqlDatetime(n.received_at)]; },
      updateSql: `UPDATE captured_notifications SET package_name = ?, app_name = ?, source_kind = ?, title = ?, raw_text = ?, fingerprint = ?, utr_ref = ?, tx_type = ?, amount = ?, category = ?, counterparty = ?, status = ?, dedup_reason = ?, linked_tx_id = ?, linked_capture_id = ?, received_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const n = r as unknown as CapturedNotificationRecord; return [n.package_name, n.app_name, n.source_kind, n.title, n.raw_text, n.fingerprint, n.utr_ref, n.tx_type, n.amount, n.category, n.counterparty, n.status, n.dedup_reason, n.linked_tx_id, n.linked_capture_id, toMysqlDatetime(n.received_at), n.id, n.user_id]; },
    };
    case 'passwordResetOtps': return {
      insertSql: `INSERT INTO password_reset_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const o = r as unknown as PasswordResetOtpRecord; return [o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at)]; },
      updateSql: `UPDATE password_reset_otps SET email = ?, otp_hash = ?, attempts = ?, used = ?, expires_at = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const o = r as unknown as PasswordResetOtpRecord; return [o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at), o.id, o.user_id]; },
    };
    case 'emailVerificationOtps': return {
      insertSql: `INSERT INTO email_verification_otps (id, user_id, email, otp_hash, attempts, used, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const o = r as unknown as EmailVerificationOtpRecord; return [o.id, o.user_id, o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at)]; },
      updateSql: `UPDATE email_verification_otps SET email = ?, otp_hash = ?, attempts = ?, used = ?, expires_at = ?, created_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const o = r as unknown as EmailVerificationOtpRecord; return [o.email, o.otp_hash, o.attempts, o.used ? 1 : 0, toMysqlDatetime(o.expires_at), toMysqlDatetime(o.created_at), o.id, o.user_id]; },
    };
    case 'budgets': return {
      insertSql: `INSERT INTO user_budgets (id, user_id, overall_limit, category_limits_json, custom_categories_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      insertParams: (r) => { const b = r as unknown as UserBudgetRecord; return [b.id, b.user_id, b.overall_limit, JSON.stringify(b.category_limits || {}), JSON.stringify(b.custom_categories || []), toMysqlDatetime(b.updated_at)]; },
      updateSql: `UPDATE user_budgets SET overall_limit = ?, category_limits_json = ?, custom_categories_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      updateParams: (r) => { const b = r as unknown as UserBudgetRecord; return [b.overall_limit, JSON.stringify(b.category_limits || {}), JSON.stringify(b.custom_categories || []), toMysqlDatetime(b.updated_at), b.id, b.user_id]; },
    };
  }
}

function versionedInsertSql(sql: string): string {
  return sql.replace(/\)\s*VALUES\s*\(([^)]*)\)/i, (_m, values: string) => `, row_version) VALUES (${values}, 1)`);
}

function versionedUpdateSql(sql: string): string {
  return sql.replace(/\bSET\s+/i, 'SET row_version = row_version + 1, ') + ' AND row_version = ?';
}

async function insertChangeLog(
  conn: mysql.PoolConnection,
  collection: StoreCollectionKey,
  id: string,
  action: 'upsert' | 'delete',
  version: number,
): Promise<void> {
  const [res] = await q<[{ insertId?: number }]>(conn as never,
    'INSERT INTO store_changes (table_name, row_id, action, row_version) VALUES (?, ?, ?, ?)',
    [TABLE_BY_COLLECTION[collection], id, action, version]);
  if (res?.insertId) ownChangeSeqs.add(Number(res.insertId));
}

function applyDeltaToKnown(delta: RowDelta): void {
  for (const { collection, row } of delta.inserts) {
    markKnown(collection, row, 1);
    lastSyncedRows.get(TABLE_BY_COLLECTION[collection])?.set(String(row.id), computeRowSyncMeta(TABLE_BY_COLLECTION[collection], row as unknown as Record<string, unknown>));
  }
  for (const { collection, row } of delta.updates) {
    const table = TABLE_BY_COLLECTION[collection];
    const nextVersion = (rowVersions.get(table)?.get(String(row.id)) || 1) + 1;
    markKnown(collection, row, nextVersion);
    lastSyncedRows.get(table)?.set(String(row.id), computeRowSyncMeta(table, row as unknown as Record<string, unknown>));
  }
  for (const { collection, id } of delta.deletes) {
    forgetKnown(collection, id);
    lastSyncedRows.get(TABLE_BY_COLLECTION[collection])?.delete(id);
  }
  lastDeltaStats = delta;
  untrackedDirty = false;
}

/**
 * Commit only the rows a mutation touched, in one TiDB transaction.
 * Every UPDATE/DELETE is version-checked: a stale instance that somehow
 * missed the change-log refresh fails with a conflict instead of
 * overwriting a newer row or resurrecting a deleted one. Each change is
 * appended to store_changes in the same transaction for other instances.
 */
async function syncDeltaToMysql(delta: RowDelta): Promise<SyncOutcome> {
  if (!dbPool) return 'failed';
  if (delta.touchedRows === 0) {
    lastDeltaStats = delta;
    return 'committed';
  }
  const conn = await dbPool.getConnection();
  let commitStarted = false;
  try {
    await conn.beginTransaction();
    const order = new Map(STORE_COLLECTIONS.map((c, i) => [c, i]));
    const inserts = [...delta.inserts].sort((a, b) => (order.get(a.collection) || 0) - (order.get(b.collection) || 0));
    const deletes = [...delta.deletes].sort((a, b) => (order.get(b.collection) || 0) - (order.get(a.collection) || 0));

    for (const { collection, row } of inserts) {
      const ops = rowOps(collection);
      await q(conn as never, versionedInsertSql(ops.insertSql), ops.insertParams(unwrap(row)));
      await insertChangeLog(conn, collection, String(row.id), 'upsert', 1);
    }
    for (const { collection, row, before } of delta.updates) {
      const table = TABLE_BY_COLLECTION[collection];
      const expected = rowVersions.get(table)?.get(String(row.id)) || 1;
      const ops = rowOps(collection);
      const photoChanged =
        collection === 'users' &&
        (before as unknown as UserRecord | null)?.profile_photo !== (row as unknown as UserRecord).profile_photo;
      const sql = photoChanged && ops.updateWithPhotoSql ? ops.updateWithPhotoSql : ops.updateSql;
      const params = photoChanged && ops.updateWithPhotoParams ? ops.updateWithPhotoParams(unwrap(row)) : ops.updateParams(unwrap(row));
      await checkedUpdate(conn, versionedUpdateSql(sql), [...params, expected]);
      await insertChangeLog(conn, collection, String(row.id), 'upsert', expected + 1);
    }
    for (const { collection, id, before } of deletes) {
      const table = TABLE_BY_COLLECTION[collection];
      const expected = rowVersions.get(table)?.get(id) || 1;
      const owner = before?.user_id;
      const [res] = owner
        ? await q<[{ affectedRows?: number }]>(conn as never, `DELETE FROM ${table} WHERE id = ? AND user_id = ? AND row_version = ?`, [id, owner, expected])
        : await q<[{ affectedRows?: number }]>(conn as never, `DELETE FROM ${table} WHERE id = ? AND row_version = ?`, [id, expected]);
      if (res && typeof res.affectedRows === 'number' && res.affectedRows === 0) {
        throw new Error('Concurrent modification conflict: row changed or deleted by another instance.');
      }
      await insertChangeLog(conn, collection, id, 'delete', expected + 1);
    }

    commitStarted = true;
    await conn.commit();
    applyDeltaToKnown(delta);
    lastSyncAt = new Date().toISOString(); lastSyncError = null;
    return 'committed';
  } catch (err) {
    if (!commitStarted || !isAmbiguousCommitError(err)) {
      await conn.rollback().catch(() => {});
    } else if (dbPool) {
      try {
        await loadFromMysql(dbPool);
        lastSyncAt = new Date().toISOString(); lastSyncError = null;
        return 'reconciled';
      } catch { /* fall through */ }
    }
    lastSyncError = err instanceof Error ? err.message : String(err);
    console.error('[store] TiDB/MySQL row-delta sync error:', lastSyncError);
    return 'failed';
  } finally {
    conn.release();
  }
}

/** Fallback delta for direct (non-commitMutation) writes, e.g. shutdown flush. */
function planHashDelta(): RowDelta {
  const journal: MutationJournal = { entries: new Map(), arrayBefore: new Map() };
  for (const collection of STORE_COLLECTIONS) {
    const table = TABLE_BY_COLLECTION[collection];
    const prev = lastSyncedRows.get(table) || new Map<string, RowSyncMeta>();
    const rows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
    for (const row of rows) {
      const id = String(row.id);
      if (!knownIds.get(collection)?.has(id)) continue;
      const meta = computeRowSyncMeta(table, unwrap(row) as unknown as Record<string, unknown>);
      const prevMeta = prev.get(id);
      const photoChanged = collection === 'users' && prevMeta?.photoRef !== meta.photoRef;
      if (prevMeta && (prevMeta.digest !== meta.digest || photoChanged)) {
        const before = knownRefs.get(collection)?.get(id) ? cloneRecord(knownRefs.get(collection)!.get(id)!) : null;
        if (collection === 'users' && before) {
          (before as unknown as UserRecord).profile_photo = prevMeta?.photoRef ?? null;
        }
        journal.entries.set(`${collection}:${id}`, { collection, id, existed: true, before });
      }
    }
  }
  return planRowDelta(journal);
}

let refreshMutex: Promise<void> = Promise.resolve();
let lastRefreshAtMs = 0;

/**
 * Replay other instances' committed row changes (incl. delete tombstones)
 * since this process last looked. One indexed change-log query when idle;
 * only changed rows are fetched. This is what makes reads and mutation
 * decisions on a second instance see the first instance's writes.
 */
export async function refreshStoreFromDb(force = false): Promise<boolean> {
  if (persistenceMode !== 'tidb' || !dbPool || activeJournal) return true;
  if (!force && Date.now() - lastRefreshAtMs < 100) return true;
  let ok = true;
  const run = refreshMutex.then(async () => {
    if (!dbPool || activeJournal) return;
    try {
      const [minRows] = await q<RowDataPacket[]>(dbPool as never, 'SELECT MIN(seq) AS min_seq FROM store_changes');
      const minSeq = minRows[0]?.min_seq === null || minRows[0]?.min_seq === undefined ? null : Number(minRows[0].min_seq);
      if (minSeq !== null && lastChangeSeq > 0 && lastChangeSeq < minSeq - 1) {
        await loadFromMysql(dbPool);
        lastRefreshAtMs = Date.now();
        return;
      }
      for (;;) {
        const [changes] = await q<RowDataPacket[]>(dbPool as never,
          'SELECT seq, table_name, row_id, action, row_version FROM store_changes WHERE seq > ? ORDER BY seq ASC LIMIT 500',
          [lastChangeSeq]);
        if (!Array.isArray(changes) || changes.length === 0) break;
        applyingRemote = true;
        try {
        for (const change of changes) {
          const seq = Number(change.seq);
          if (!ownChangeSeqs.has(seq)) {
            const collection = COLLECTION_BY_TABLE[String(change.table_name)];
            const id = String(change.row_id);
            if (collection) {
              if (String(change.action) === 'delete') {
                const deletedUserId = collection === 'users' ? knownRefs.get('users')?.get(id)?.user_id : undefined;
                const rows = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
                (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] =
                  rows.filter((row) => String(row.id) !== id);
                forgetKnown(collection, id);
                lastSyncedRows.get(TABLE_BY_COLLECTION[collection])?.delete(id);
                if (collection === 'users') {
                  // Tombstone for a user also drops any owned rows that a
                  // manual/external delete left behind locally.
                  if (deletedUserId) deleteUserRecords(deletedUserId);
                }
              } else {
                const table = TABLE_BY_COLLECTION[collection];
                const [rows] = await q<RowDataPacket[]>(dbPool as never, `SELECT * FROM ${table} WHERE id = ?`, [id]);
                if (!Array.isArray(rows) || rows.length === 0) {
                  const current = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
                  (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] =
                    current.filter((row) => String(row.id) !== id);
                  forgetKnown(collection, id);
                } else {
                  const record = mapDbRow(collection, rows[0]);
                  const current = (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] || [];
                  const idx = current.findIndex((row) => String(row.id) === id);
                  if (idx >= 0) {
                    const next = [...current];
                    next[idx] = record;
                    (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] = next;
                  } else {
                    // Unique-per-user rows (budget) replace a stale local id.
                    const withoutSameUser = collection === 'budgets'
                      ? current.filter((row) => row.user_id !== record.user_id)
                      : current;
                    (store as unknown as Record<StoreCollectionKey, AnyRecord[]>)[collection] = [...withoutSameUser, record];
                  }
                  markKnown(collection, record, Number(rows[0].row_version || change.row_version || 1));
                  lastSyncedRows.get(table)?.set(id, computeRowSyncMeta(table, record as unknown as Record<string, unknown>));
                }
              }
            }
          } else {
            ownChangeSeqs.delete(seq);
          }
          if (seq > lastChangeSeq) lastChangeSeq = seq;
        }
        } finally {
          applyingRemote = false;
        }
        if (changes.length < 500) break;
      }
      lastRefreshAtMs = Date.now();
      lastSyncError = null;
    } catch (err) {
      ok = false;
      lastSyncError = err instanceof Error ? err.message : String(err);
      console.error('[store] Change-log refresh failed:', lastSyncError);
    }
  });
  refreshMutex = run.catch(() => {});
  await run;
  return ok;
}

export const STORE_MUTATION_LOCK_NAME = 'kuberix_store_mutation';

/**
 * Serialize mutations across instances with a MySQL advisory lock held
 * while this process refreshes, decides, and commits its row delta.
 * Reads stay lock-free via the change log; writes can no longer interleave
 * on stale state. Version checks remain as the second line of defence.
 */
async function withStoreMutationLock<T>(fn: () => Promise<T>): Promise<T> {
  if (persistenceMode !== 'tidb' || !dbPool) return fn();
  const conn = await dbPool.getConnection();
  let acquired = false;
  try {
    const [rows] = await q<RowDataPacket[]>(conn as never, 'SELECT GET_LOCK(?, ?) AS acquired', [STORE_MUTATION_LOCK_NAME, 15]);
    acquired = Number(rows?.[0]?.acquired) === 1;
    if (!acquired) throw new Error('Could not acquire store mutation lock; another instance is writing');
    return await fn();
  } finally {
    if (acquired) {
      const released = await q(conn as never, 'SELECT RELEASE_LOCK(?)', [STORE_MUTATION_LOCK_NAME]).then(() => true).catch(() => false);
      if (!released && typeof (conn as { destroy?: unknown }).destroy === 'function') {
        (conn as unknown as { destroy: () => void }).destroy();
      } else {
        conn.release();
      }
    } else {
      conn.release();
    }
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
  if (dbPool) {
    const pool = dbPool;
    dbPool = null;
    void pool.end().catch(() => {});
  }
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
  lastChangeSeq = 0;
  ownChangeSeqs.clear();
  untrackedDirty = false;
  lastDeltaStats = null;
  lastRefreshAtMs = 0;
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
      rebuildKnownState();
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
          await ensureRowLevelSchema(dbPool);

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
      rebuildKnownState();
      recordSnapshotHashes();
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


/** Flush any direct (non-commitMutation) writes as a row delta. */
export async function saveStoreNow(): Promise<boolean> {
  if (persistenceMode === 'memory') {
    applyDeltaToKnown(planHashDelta());
    return true;
  }
  if (persistenceMode === 'file') {
    const ok = saveToDataFileNow(cloneStoreSnapshot(store.snapshot()));
    if (ok) applyDeltaToKnown(planHashDelta());
    return ok;
  }
  if (!untrackedDirty) return true;
  const outcome = await syncDeltaToMysql(planHashDelta());
  return outcome === 'committed';
}

/**
 * Execute an in-memory mutation and persist only the rows it touched.
 * TiDB mode: advisory lock across instances -> replay change log -> journal
 * touched rows -> one version-checked transactional delta + change-log
 * append. No whole-store clone/hash. On conflict/failure the journal is
 * rolled back exactly and authoritative state is replayed, so a stale
 * instance can neither overwrite nor resurrect rows.
 */
export async function commitMutation<T>(
  mutator: () => T,
): Promise<{ ok: true; value: T } | { ok: false; error?: unknown }> {
  if (activeJournal) {
    // Nested commit joins the outer journal/transaction.
    return { ok: true, value: mutator() };
  }
  let outcome: { ok: true; value: T } | { ok: false; error?: unknown } = { ok: false };
  const run = mutationMutex.then(async () => {
    const execute = async (): Promise<void> => {
      if (persistenceMode === 'tidb') {
        if (skipRefreshOnceForTests) {
          skipRefreshOnceForTests = false;
        } else {
          await refreshStoreFromDb(true);
        }
      }
      const journal: MutationJournal = { entries: new Map(), arrayBefore: new Map() };
      activeJournal = journal;
      let value: T;
      try {
        value = mutator();
        pruneStaleStoreRecords();
      } catch (err) {
        activeJournal = null;
        rollbackJournal(journal);
        throw err;
      }
      activeJournal = null;
      const delta = planRowDelta(journal);

      if (persistenceMode === 'memory') {
        applyDeltaToKnown(delta);
        outcome = { ok: true, value };
        return;
      }
      if (persistenceMode === 'file') {
        // Dev-only fallback keeps the atomic JSON file; production is TiDB.
        const saved = saveToDataFileNow(cloneStoreSnapshot(store.snapshot()));
        if (!saved) {
          rollbackJournal(journal);
          outcome = { ok: false };
          return;
        }
        applyDeltaToKnown(delta);
        outcome = { ok: true, value };
        return;
      }
      const syncOutcome = await syncDeltaToMysql(delta);
      if (syncOutcome === 'reconciled') {
        outcome = { ok: false, error: 'ambiguous_commit_reconciled' };
        return;
      }
      if (syncOutcome !== 'committed') {
        rollbackJournal(journal);
        await refreshStoreFromDb(true);
        outcome = { ok: false, error: lastSyncError || 'store_sync_failed' };
        return;
      }
      outcome = { ok: true, value };
    };

    try {
      if (persistenceMode === 'tidb') {
        await withStoreMutationLock(execute);
      } else {
        await execute();
      }
    } catch (err) {
      if (outcome.ok) throw err;
      // Lock acquisition failure is a clean conflict, not a crash.
      if (err instanceof Error && err.message.includes('store mutation lock')) {
        outcome = { ok: false, error: err.message };
        return;
      }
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
    changeSeq: lastChangeSeq,
    lastDeltaTouchedRows: lastDeltaStats?.touchedRows ?? null,
  };
}


/** Test-only hooks for two-instance row-sync simulation with a fake pool. */
export const __storeTestHooks = {
  async loadFromMysql(pool: Pool): Promise<void> {
    dbPool = pool;
    persistenceMode = 'tidb';
    persistenceReason = 'fake tidb (tests)';
    initialized = true;
    await loadFromMysql(pool);
  },
  snapshotSyncState(): unknown {
    return structuredClone({
      snapshot: store.snapshot(),
      versions: [...rowVersions.entries()].map(([table, map]) => [table, [...map.entries()]]),
      lastChangeSeq,
    });
  },
  restoreSyncState(raw: unknown): void {
    const state = raw as {
      snapshot: StoreSnapshot;
      versions: Array<[string, Array<[string, number]>]>;
      lastChangeSeq: number;
    };
    applyingRemote = true;
    try {
      store.restore(structuredClone(state.snapshot));
    } finally {
      applyingRemote = false;
    }
    rebuildKnownState();
    for (const [table, entries] of state.versions) {
      rowVersions.set(table, new Map(entries));
    }
    recordSnapshotHashes();
    lastChangeSeq = state.lastChangeSeq;
    ownChangeSeqs.clear();
    untrackedDirty = false;
    lastRefreshAtMs = 0;
  },
  skipNextRefresh(): void {
    skipRefreshOnceForTests = true;
  },
  lastDelta(): RowDelta | null {
    return lastDeltaStats;
  },
  changeSeq(): number {
    return lastChangeSeq;
  },
};
