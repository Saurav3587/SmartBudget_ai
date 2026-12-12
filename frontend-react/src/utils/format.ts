import React from 'react';
import { authFetch } from '../services/authSession';

export interface User {
  name: string;
  email?: string | null;
  phone?: string | null;
  email_verified?: boolean;
  pending_email?: string | null;
  phone_verified?: boolean;
  pending_phone?: string | null;
  has_profile_photo?: boolean;
  profile_photo?: string | null;
  user_id: string;
  created_at?: string | null;
}

export interface Transaction {
  id: number | string;
  type: 'income' | 'expense';
  title: string;
  description: string;
  amount: number;
  created_at: string;
  /** Optional metadata the API may include; preserved across delete/Undo. */
  date?: string;
  category?: string;
  source?: string;
  note?: string | null;
  linked_tx_id?: number | string | null;
  linked_capture_id?: number | string | null;
  notification_id?: number | string | null;
}

export interface BudgetConfig {
  overall_limit: number | null;
  category_limits: Record<string, number | null>;
  custom_categories: string[];
  updated_at: string | null;
}

export interface AutoTrackLogItem {
  id: number | string;
  package_name: string;
  app_name: string;
  source_kind: string;
  title: string;
  raw_text: string;
  utr_ref: string | null;
  tx_type: string | null;
  amount: number | null;
  category: string | null;
  counterparty: string | null;
  status: string;
  dedup_reason: string | null;
  linked_tx_id: number | string | null;
  received_at: string;
}

export interface ExtractedReceipt {
  type: 'income' | 'expense';
  amount: number | null;
  category: string;
  merchant: string;
  description?: string;
  note?: string;
  transaction_date?: string | null;
  date?: string | null;
  reference?: string | null;
  confidence: string;
  notes?: string;
  warning?: string | null;
}

export interface ParsedStatementTx {
  id: string;
  selected: boolean;
  date: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Food',
  'Bills',
  'Travel',
  'Shopping',
  'Health',
  'Entertainment',
  'Education',
  'Other',
] as const;

export const INCOME_SOURCES = [
  'Salary',
  'Freelance',
  'Business',
  'Investment',
  'Rental',
  'Cashback',
  'Gift',
  'Other',
] as const;

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  // Never silently truncate paise: show 2 decimals when fractional; negative sign before ₹.
  const absVal = Math.abs(safe);
  const hasPaise = Math.abs(absVal % 1) > 0.0001;
  const formatted = absVal.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return (safe < 0 ? '-₹' : '₹') + formatted;
}

export function maskCurrency(amount: number, hidden: boolean): string {
  return hidden ? '••••' : formatCurrency(amount);
}

const IST_TZ = 'Asia/Kolkata';

function istParts(date: Date): { y: string; m: string; d: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return { y: get('year'), m: get('month'), d: get('day') };
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  // Date-only strings are calendar dates; render as-is without TZ shifting.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.slice(0, 10));
  if (dateOnly && dateStr.length === 10) {
    const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: IST_TZ,
  });
}

/** Today in IST (Asia/Kolkata), regardless of device timezone. */
export function todayYmd(): string {
  const { y, m, d } = istParts(new Date());
  return `${y}-${m}-${d}`;
}

/** IST YYYY-MM-DD calendar date of a timestamp or date-only string. */
export function istDateOf(dateStr?: string | null): string {
  if (!dateStr) return todayYmd();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return todayYmd();
  const { y, m, d } = istParts(dt);
  return `${y}-${m}-${d}`;
}

/** Current month key in IST, matching server-side IST month bucketing. */
export function currentMonthKey(): string {
  const { y, m } = istParts(new Date());
  return `${y}-${m}`;
}

export function isValidMonthKey(month: string | null | undefined): boolean {
  if (!month) return false;
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return false;
  const year = Number(match[1]);
  const mon = Number(match[2]);
  return year >= 2000 && year <= 2100 && mon >= 1 && mon <= 12;
}

export function formatMonthLabel(monthKey: string): string {
  if (!monthKey || monthKey === 'all') return 'All Time';
  if (!isValidMonthKey(monthKey)) return 'Invalid month';
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/** Month options (current IST month first, going back `count` months). */
export function buildMonthOptions(count = 12): string[] {
  const { y, m } = istParts(new Date());
  const options: string[] = [];
  let year = Number(y);
  let mon = Number(m);
  for (let i = 0; i < count; i += 1) {
    options.push(`${year}-${String(mon).padStart(2, '0')}`);
    mon -= 1;
    if (mon === 0) { mon = 12; year -= 1; }
  }
  return options;
}

export function firstNameOf(name?: string | null): string {
  const first = (name || '').trim().split(/\s+/)[0];
  return first || 'Friend';
}

export function formatApiError(errBody: unknown, fallback: string): string {
  if (errBody && typeof errBody === 'object' && 'detail' in errBody) {
    const detail = (errBody as { detail: unknown }).detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0];
      if (first && typeof first === 'object' && 'msg' in first) {
        return String((first as { msg: unknown }).msg);
      }
    }
  }
  return fallback;
}

export function validatePasswordRule(pw: string): string | null {
  if (pw.length < 8 || pw.length > 64) {
    return 'Password must be between 8 and 64 characters';
  }
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9\s]/.test(pw)) {
    return 'Password must include alphabets, numbers, and a special character';
  }
  return null;
}

export function titleCaseCategory(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return 'General';
  // Preserve non-Latin scripts (e.g. Hindi/Devanagari categories) exactly;
  // only title-case plain ASCII words, and never lowercase the rest of a
  // word (which mangled names like "McDonald" / mixed-script labels).
  return clean
    .split(' ')
    .map((w) =>
      /^[a-z][a-z'&-]*$/.test(w) || /^[A-Z][A-Z'&-]*$/.test(w)
        ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        : w,
    )
    .join(' ');
}

/** Normalise a user-typed category matching backend rules (letters/digits first, Unicode preserved). */
/**
 * True for hide-balances masked category names ("rent [hidden]", "rent ••••",
 * "[hidden]"). Such names must never reach a picker/draft: cleaning them
 * yields polluted categories like "rent hidden" that then get saved/synced.
 */
export function isMaskedCategoryName(raw: string | null | undefined): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return true;
  return /\[hidden\]|•{2,}|\*{3,}/i.test(text);
}

/** Custom categories safe to offer/save: drops masked/empty names. */
export function usableCustomCategories(categories: string[] | null | undefined): string[] {
  return dedupeCategoryNames((categories || []).filter((c) => !isMaskedCategoryName(c)));
}

/**
 * Case-insensitive category dedupe for pickers: "food", "Food" and "FOOD"
 * are one category. First occurrence wins (pass defaults first so their
 * canonical spelling is kept); later variants are title-cased for display.
 */
export function dedupeCategoryNames(categories: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of categories) {
    const clean = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(titleCaseCategory(clean));
  }
  return out;
}

/** Canonical spelling for a category against known options (case-insensitive). */
export function canonicalCategoryName(
  raw: string | null | undefined,
  known: readonly string[] = [],
): string {
  const clean = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Other';
  const match = known.find((c) => c.toLowerCase() === clean.toLowerCase());
  return match ?? titleCaseCategory(clean);
}

/** Merge category amounts case-insensitively ("food" + "Food" = one row). */
export function mergeCategoryAmounts(
  categories: Array<{ category: string; amount: number }> | null | undefined,
): Array<{ category: string; amount: number }> {
  const byKey = new Map<string, { category: string; amount: number }>();
  for (const entry of categories || []) {
    const label = titleCaseCategory(String(entry.category || 'Other'));
    const key = label.toLowerCase();
    const existing = byKey.get(key);
    if (existing) existing.amount += Number(entry.amount) || 0;
    else byKey.set(key, { category: label, amount: Number(entry.amount) || 0 });
  }
  return Array.from(byKey.values()).sort((a, b) => b.amount - a.amount);
}

export function cleanCategoryInput(raw: string, maxLen = 32): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N} &._/-]/gu, '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .slice(0, maxLen)
    .trim();
}

/**
 * Defence-in-depth redaction for Auto-Track snippets: even if an old stored
 * row still contains raw SMS text, never render OTPs/PINs, account/card
 * numbers, full UTR/reference numbers, phone numbers, or balances.
 */
export function redactSensitiveText(raw: string, hideAmounts = false): string {
  let text = raw || '';
  text = text.replace(/\b(otp|pin|cvv|password|passcode)\b[^0-9]{0,24}\d{3,8}/gi, '$1 ••••');
  text = text.replace(/\b(?:a\/c|acct|account|card)\s*(?:no\.?|number)?\s*[:#]?\s*[xX*]*\d[\d\s-]{3,}\d/gi, 'account ••••');
  text = text.replace(/\b(?:utr|ref(?:erence)?(?:\s*no\.?)?|txn(?:\s*id)?|rrn)\s*[:#]?\s*[A-Za-z0-9]{6,}/gi, 'ref ••••');
  text = text.replace(/\b\d{12,}\b/g, '••••');
  text = text.replace(/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, '••••');
  text = text.replace(/\b(?:avl\.?\s*bal(?:ance)?|available balance|bal(?:ance)?)\s*[:.]?\s*(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d{1,2})?/gi, 'balance ••••');
  if (hideAmounts) text = maskAmountsInText(text);
  return text;
}

/** Mask currency amounts inside free text (balance-hide mode). */
export function maskAmountsInText(text: string): string {
  return text
    .replace(/(?:₹|rs\.?|inr|\$)\s*[\d,]+(?:\.\d{1,2})?/gi, '••••')
    .replace(/\b[\d,]+(?:\.\d{1,2})?\s*(?:rupees?|rs\.?|inr)\b/gi, '••••')
    // Bare amounts ("paid 5000 rent", "rent 5,000", "499.00"); small counts stay.
    .replace(/\b\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?\b/g, '••••')
    .replace(/\b\d+\.\d{2}\b/g, '••••')
    .replace(/\b\d{3,}(?:\.\d{1,2})?\b/g, '••••');
}

const SAFE_LINK_RE = /^(https?:\/\/|mailto:)/i;

/** Inline markdown: **bold**, *italic*, `code`, [text](https://…) — React nodes only, never raw HTML. */
function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokenRe =
    /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;
  const parts = line.split(tokenRe).filter((p) => p !== '');
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return React.createElement('strong', { key }, part.slice(2, -2));
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return React.createElement('em', { key }, part.slice(1, -1));
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return React.createElement('code', { key, className: 'advisor-inline-code' }, part.slice(1, -1));
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const [, label, href] = link;
      if (SAFE_LINK_RE.test(href)) {
        return React.createElement(
          'a',
          { key, href, target: '_blank', rel: 'noopener noreferrer', className: 'advisor-link' },
          label,
        );
      }
      // Unsafe scheme (javascript:, data:, …): render label as plain text.
      return React.createElement(React.Fragment, { key }, label);
    }
    return React.createElement(React.Fragment, { key }, part);
  });
}

/**
 * Safe markdown-ish renderer for Advisor replies: headings, fenced code,
 * bullet/numbered lists, blockquotes, bold/italic/code/links. Everything is
 * built as React elements (no dangerouslySetInnerHTML), so model output can
 * never inject markup. When `hideAmounts`, currency amounts are masked.
 */
export function renderAdvisorText(text: string, hideAmounts = false): React.ReactNode {
  const source = hideAmounts ? maskAmountsInText(text || '') : text || '';
  const lines = source.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; text: string }> = [];
  const codeState: { lines: string[] | null } = { lines: null };

  const flushList = () => {
    if (listItems.length === 0) return;
    const ordered = listItems[0].ordered;
    const items = listItems;
    listItems = [];
    blocks.push(
      React.createElement(
        ordered ? 'ol' : 'ul',
        { key: `list-${blocks.length}`, className: 'advisor-list' },
        items.map((item, i) =>
          React.createElement('li', { key: i }, renderInline(item.text, `li-${blocks.length}-${i}`)),
        ),
      ),
    );
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      if (codeState.lines === null) {
        flushList();
        codeState.lines = [];
      } else {
        blocks.push(
          React.createElement(
            'pre',
            { key: `code-${idx}`, className: 'advisor-code-block' },
            React.createElement('code', null, codeState.lines.join('\n')),
          ),
        );
        codeState.lines = null;
      }
      return;
    }
    if (codeState.lines !== null) {
      codeState.lines.push(rawLine);
      return;
    }
    if (!trimmed) {
      flushList();
      return;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushList();
      const level = Math.min(heading[1].length + 3, 6); // h4..h6 inside a bubble
      blocks.push(
        React.createElement(
          `h${level}`,
          { key: `h-${idx}`, className: 'advisor-heading' },
          renderInline(heading[2], `h-${idx}`),
        ),
      );
      return;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      blocks.push(React.createElement('hr', { key: `hr-${idx}`, className: 'advisor-hr' }));
      return;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(trimmed);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (listItems.length > 0 && listItems[0].ordered !== ordered) flushList();
      listItems.push({ ordered, text: (bullet ?? numbered)![1] });
      return;
    }
    flushList();
    if (trimmed.startsWith('> ')) {
      blocks.push(
        React.createElement(
          'blockquote',
          { key: `q-${idx}`, className: 'advisor-quote' },
          renderInline(trimmed.slice(2), `q-${idx}`),
        ),
      );
      return;
    }
    blocks.push(
      React.createElement(
        'p',
        { key: `p-${idx}`, className: 'advisor-para' },
        renderInline(trimmed, `p-${idx}`),
      ),
    );
  });
  flushList();
  const tailCode = codeState.lines;
  if (tailCode !== null && tailCode.length > 0) {
    blocks.push(
      React.createElement(
        'pre',
        { key: 'code-tail', className: 'advisor-code-block' },
        React.createElement('code', null, tailCode.join('\n')),
      ),
    );
  }
  return blocks;
}

export interface ParsedVoiceTx {
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
}

export function parseVoiceCommand(rawText: string, customCategories: string[] = []): ParsedVoiceTx | null {
  const text = rawText.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  const normalizedNums = text.replace(/,/g, '');
  // Prefer explicit currency-tagged amounts ("for 250", "Rs 250", "250 rupees") over item counts ("2 coffees").
  const currencyMatch =
    normalizedNums.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalizedNums.match(/(\d+(?:\.\d{1,2})?)\s*(?:₹|rs\.?|inr|rupees?)/i) ||
    normalizedNums.match(/\b(?:for|of|worth|paid|spent|received|earned)\s+(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d{1,2})?)\b/i);
  const amountMatches = Array.from(normalizedNums.matchAll(/\d+(?:\.\d{1,2})?/g));
  const amountMatchStr =
    currencyMatch?.[1] ??
    (amountMatches.length > 0 ? amountMatches[amountMatches.length - 1][0] : null);
  const amount = amountMatchStr ? Number(amountMatchStr) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const isIncome = /\b(received|earned|salary|freelance|income|credited|credit|bonus|refund|cashback|got paid|dividend)\b/i.test(lower);

  if (isIncome) {
    let source = 'Other';
    if (/\b(salary|payroll|stipend)\b/i.test(lower)) source = 'Salary';
    else if (/\b(freelance|client|consulting)\b/i.test(lower)) source = 'Freelance';
    else if (/\b(business|sales|invoice)\b/i.test(lower)) source = 'Business';
    else if (/\b(dividend|interest|mutual|stock|invest(?:ment)?)\b/i.test(lower)) source = 'Investment';
    else if (/\brental\b/i.test(lower)) source = 'Rental';
    else if (/\b(cashback|reward|refund)\b/i.test(lower)) source = 'Cashback';
    else if (/\b(gift|family)\b/i.test(lower)) source = 'Gift';
    return { type: 'income', amount, category: source, description: text.slice(0, 140) };
  }

  let category = 'Other';
  for (const custom of customCategories) {
    if (custom && lower.includes(custom.toLowerCase())) {
      category = titleCaseCategory(custom);
      break;
    }
  }
  if (category === 'Other') {
    if (/\b(food|lunch|dinner|breakfast|coffee|chai|swiggy|zomato|groceries?|snack|cafe|restaurant|pizza|burger)\b/i.test(lower)) {
      category = 'Food';
    } else if (/\b(bills?|rent|electricity|electric|water|wifi|internet|recharge|phone|mobile|broadband|gas|emi)\b/i.test(lower)) {
      category = 'Bills';
    } else if (/\b(uber|ola|metro|cab|auto|petrol|fuel|flight|train|bus|travel|ticket|taxi)\b/i.test(lower)) {
      category = 'Travel';
    } else if (/\b(shopping|shop|amazon|flipkart|myntra|clothes|shoes|mall|buy|bought)\b/i.test(lower)) {
      category = 'Shopping';
    } else if (/\b(doctor|medicine|pharmacy|hospital|health|gym|clinic)\b/i.test(lower)) {
      category = 'Health';
    } else if (/\b(movie|netflix|spotify|games?|concert|entertainment|ott)\b/i.test(lower)) {
      category = 'Entertainment';
    } else if (/\b(course|book|tuition|college|school|education|exam)\b/i.test(lower)) {
      category = 'Education';
    }
  }

  return { type: 'expense', amount, category, description: text.slice(0, 140) };
}

export async function downloadTransactionsCsv(
  month?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  // An invalid month must fail loudly — never silently export all-time data
  // while the UI claims a month export (or vice versa).
  if (month !== null && month !== undefined && month !== 'all' && !isValidMonthKey(month)) {
    return { ok: false, error: 'Invalid month selected for CSV export.' };
  }
  const effectiveMonth = month && month !== 'all' ? month : null;
  const qs = effectiveMonth ? `?month=${encodeURIComponent(effectiveMonth)}` : '';
  try {
    const res = await authFetch(`/api/transactions/export.csv${qs}`);
    if (!res) return { ok: false, error: 'Session expired. Please sign in again.' };
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { ok: false, error: formatApiError(err, 'Could not export CSV') };
    }
    const contentType = res.headers.get('Content-Type') || '';
    if (!/text\/csv|application\/octet-stream/i.test(contentType)) {
      return { ok: false, error: 'Server did not return a CSV file. Export cancelled.' };
    }
    const blob = await res.blob();
    if (blob.size === 0) return { ok: false, error: 'CSV export was empty. Nothing downloaded.' };
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuberix-transactions${effectiveMonth ? `-${effectiveMonth}` : '-all'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to download CSV right now.' };
  }
}
