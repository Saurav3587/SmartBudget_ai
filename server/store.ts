import fs from 'node:fs';
import path from 'node:path';

export interface UserRecord {
  id: number;
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  profile_photo: string | null;
  created_at: string;
}

export interface IncomeRecord {
  id: number;
  user_id: string;
  amount: number;
  source: string;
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

export interface StoreSnapshot {
  users: UserRecord[];
  incomes: IncomeRecord[];
  expenses: ExpenseRecord[];
  watchlist: WatchlistRecord[];
  holdings: HoldingRecord[];
  notifications: CapturedNotificationRecord[];
  passwordResetOtps: PasswordResetOtpRecord[];
  nextIds: {
    user: number;
    income: number;
    expense: number;
    watchlist: number;
    holding: number;
    notification: number;
    otp: number;
  };
}

export class InMemoryStore {
  users: UserRecord[] = [];
  incomes: IncomeRecord[] = [];
  expenses: ExpenseRecord[] = [];
  watchlist: WatchlistRecord[] = [];
  holdings: HoldingRecord[] = [];
  notifications: CapturedNotificationRecord[] = [];
  passwordResetOtps: PasswordResetOtpRecord[] = [];

  private nextIds = {
    user: 1,
    income: 1,
    expense: 1,
    watchlist: 1,
    holding: 1,
    notification: 1,
    otp: 1,
  };

  nextId(kind: keyof InMemoryStore['nextIds']): number {
    const id = this.nextIds[kind];
    this.nextIds[kind] = id + 1;
    return id;
  }

  /** Plain snapshot used by the file persistence layer (audit fix #1). */
  snapshot(): StoreSnapshot {
    return {
      users: this.users,
      incomes: this.incomes,
      expenses: this.expenses,
      watchlist: this.watchlist,
      holdings: this.holdings,
      notifications: this.notifications,
      passwordResetOtps: this.passwordResetOtps,
      nextIds: { ...this.nextIds },
    };
  }

  /** Restore a snapshot previously produced by snapshot(). */
  restore(data: Partial<StoreSnapshot>): void {
    if (Array.isArray(data.users)) this.users = data.users;
    if (Array.isArray(data.incomes)) this.incomes = data.incomes;
    if (Array.isArray(data.expenses)) this.expenses = data.expenses;
    if (Array.isArray(data.watchlist)) this.watchlist = data.watchlist;
    if (Array.isArray(data.holdings)) this.holdings = data.holdings;
    if (Array.isArray(data.notifications)) this.notifications = data.notifications;
    if (Array.isArray(data.passwordResetOtps)) this.passwordResetOtps = data.passwordResetOtps;
    if (data.nextIds && typeof data.nextIds === 'object') {
      (Object.keys(this.nextIds) as Array<keyof InMemoryStore['nextIds']>).forEach((key) => {
        const value = (data.nextIds as Record<string, unknown>)[key];
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          this.nextIds[key] = Math.floor(value);
        }
      });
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
    this.nextIds = {
      user: 1,
      income: 1,
      expense: 1,
      watchlist: 1,
      holding: 1,
      notification: 1,
      otp: 1,
    };
  }
}

export const store = new InMemoryStore();

export function toPublicUser(user: UserRecord) {
  return {
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    profile_photo: user.profile_photo,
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
// File-backed persistence (audit fix #1)
//
// The store keeps its exact in-memory API — routes mutate store.users etc.
// directly — so persistence works by dirty-checking: every 2 seconds the
// store is serialised and, if it changed, written atomically to disk (write
// to a temp file, then rename). That catches every mutation path
// (push/splice/field assignment) without touching any route. The file is
// also flushed on SIGTERM/SIGINT, which is what Render sends on spin-down.
//
// HONEST LIMITATION: on Render's free tier the filesystem is ephemeral —
// the file survives process restarts and graceful spin-downs, but NOT
// redeploys. A Render Postgres database (paid) or a persistent disk is the
// durable fix; see README "Data persistence". Persistence is only enabled
// in production, or when KUBERIX_DATA_FILE is set explicitly, so unit tests
// and local dev keep the old pure in-memory behaviour.
// ---------------------------------------------------------------------------

export interface StoreStatus {
  enabled: boolean;
  file: string | null;
  reason: string;
  users: number;
  transactions: number;
}

function resolveDataFile(): { file: string | null; reason: string } {
  const persist = (process.env.KUBERIX_PERSIST || '').trim().toLowerCase();
  if (persist === '0' || persist === 'false' || persist === 'off') {
    return { file: null, reason: 'persistence disabled via KUBERIX_PERSIST=0' };
  }
  const explicit = (process.env.KUBERIX_DATA_FILE || process.env.DATA_FILE || '').trim();
  if (explicit) {
    return { file: path.resolve(explicit), reason: 'KUBERIX_DATA_FILE is set' };
  }
  if (process.env.NODE_ENV !== 'production') {
    return { file: null, reason: 'in-memory only outside production (set KUBERIX_DATA_FILE to enable file persistence)' };
  }
  return { file: path.resolve(process.cwd(), 'data', 'kuberix-data.json'), reason: 'default production data file' };
}

const persistence = resolveDataFile();
let lastSavedJson: string | null = null;
let persistenceEnabled = false;

function serializeStore(): string {
  return JSON.stringify({ version: 1, ...store.snapshot() });
}

function loadFromDataFile(file: string): void {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSnapshot> & { version?: number };
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      console.warn(`[store] Ignoring data file with unexpected format: ${file}`);
      return;
    }
    store.restore(parsed);
    console.log(`[store] Loaded ${store.users.length} users and ${store.incomes.length + store.expenses.length} transactions from ${file}`);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (code === 'ENOENT') {
      console.log(`[store] No existing data file at ${file}; starting with an empty ledger`);
    } else {
      console.warn(`[store] Could not load data file ${file} (starting empty):`, err instanceof Error ? err.message : err);
    }
  }
}

/** Write the store to disk now (no-op when persistence is disabled). */
export function saveStoreNow(): boolean {
  if (!persistenceEnabled || !persistence.file) return false;
  try {
    const json = serializeStore();
    if (json === lastSavedJson) return true;
    fs.mkdirSync(path.dirname(persistence.file), { recursive: true });
    const tmpFile = `${persistence.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmpFile, json, 'utf8');
    fs.renameSync(tmpFile, persistence.file);
    lastSavedJson = json;
    return true;
  } catch (err) {
    console.error('[store] Failed to persist data file:', err instanceof Error ? err.message : err);
    return false;
  }
}

export function getStoreStatus(): StoreStatus {
  return {
    enabled: persistenceEnabled,
    file: persistence.file,
    reason: persistence.reason,
    users: store.users.length,
    transactions: store.incomes.length + store.expenses.length,
  };
}

if (persistence.file) {
  loadFromDataFile(persistence.file);
  try {
    lastSavedJson = serializeStore();
  } catch {
    lastSavedJson = null;
  }
  persistenceEnabled = true;
  const autosaveTimer = setInterval(() => {
    try {
      saveStoreNow();
    } catch {
      // saveStoreNow already logs failures; never let the timer throw.
    }
  }, 2000);
  if (typeof autosaveTimer.unref === 'function') autosaveTimer.unref();
}
