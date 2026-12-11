import React from 'react';
import { authFetch } from '../services/authSession';

export interface User {
  name: string;
  email?: string | null;
  phone?: string | null;
  email_verified?: boolean;
  pending_email?: string | null;
  has_profile_photo?: boolean;
  profile_photo?: string | null;
  user_id: string;
  created_at?: string | null;
}

export interface Transaction {
  id: number;
  type: 'income' | 'expense';
  title: string;
  description: string;
  amount: number;
  created_at: string;
}

export interface BudgetConfig {
  overall_limit: number | null;
  category_limits: Record<string, number | null>;
  custom_categories: string[];
  updated_at: string | null;
}

export interface AutoTrackLogItem {
  id: number;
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
  linked_tx_id: number | null;
  received_at: string;
}

export interface ExtractedReceipt {
  type: 'income' | 'expense';
  amount: number | null;
  category: string;
  merchant: string;
  date: string | null;
  reference: string | null;
  confidence: string;
  notes: string;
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
  'General',
] as const;

export const INCOME_SOURCES = [
  'Salary',
  'Freelance',
  'Business',
  'Investments',
  'Cashback',
  'Gift',
  'Other',
] as const;

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return '₹' + Math.round(safe).toLocaleString('en-IN');
}

export function maskCurrency(amount: number, hidden: boolean): string {
  return hidden ? '••••' : formatCurrency(amount);
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string): string {
  if (!monthKey || monthKey === 'all') return 'All Time';
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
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
  const clean = raw.trim();
  if (!clean) return 'General';
  return clean
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function renderInlineBold(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4
      ? React.createElement('strong', { key: idx }, part.slice(2, -2))
      : React.createElement(React.Fragment, { key: idx }, part),
  );
}

export function renderAdvisorText(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  return lines.map((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return React.createElement('div', { key: idx, style: { height: '6px' } });
    }
    const cleanBullet = trimmed.replace(/^[-*•]\s+/, '• ');
    return React.createElement(
      'div',
      { key: idx, style: { marginBottom: idx < lines.length - 1 ? '4px' : 0 } },
      renderInlineBold(cleanBullet),
    );
  });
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

  const amountMatch = text.replace(/,/g, '').match(/(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d{1,2})?)/i);
  const amount = amountMatch ? Number(amountMatch[1]) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const isIncome = /\b(received|earned|salary|freelance|income|credited|credit|bonus|refund|cashback|got paid|dividend)\b/i.test(lower);

  if (isIncome) {
    let source = 'Other';
    if (/salary|payroll|stipend/i.test(lower)) source = 'Salary';
    else if (/freelance|client|consulting/i.test(lower)) source = 'Freelance';
    else if (/business|sales|invoice/i.test(lower)) source = 'Business';
    else if (/dividend|interest|mutual|stock|invest/i.test(lower)) source = 'Investments';
    else if (/cashback|reward|refund/i.test(lower)) source = 'Cashback';
    else if (/gift|family/i.test(lower)) source = 'Gift';
    return { type: 'income', amount, category: source, description: text.slice(0, 140) };
  }

  let category = 'General';
  for (const custom of customCategories) {
    if (custom && lower.includes(custom.toLowerCase())) {
      category = titleCaseCategory(custom);
      break;
    }
  }
  if (category === 'General') {
    if (/food|lunch|dinner|breakfast|coffee|chai|swiggy|zomato|grocer|snack|cafe|restaurant|pizza|burger/i.test(lower)) {
      category = 'Food';
    } else if (/bill|rent|electric|water|wifi|internet|recharge|phone|mobile|broadband|gas|emi/i.test(lower)) {
      category = 'Bills';
    } else if (/uber|ola|metro|cab|auto|petrol|fuel|flight|train|bus|travel|ticket|taxi/i.test(lower)) {
      category = 'Travel';
    } else if (/shop|amazon|flipkart|myntra|clothes|shoes|mall|buy|bought/i.test(lower)) {
      category = 'Shopping';
    } else if (/doctor|medicine|pharmacy|hospital|health|gym|clinic/i.test(lower)) {
      category = 'Health';
    } else if (/movie|netflix|spotify|game|concert|entertainment|ott/i.test(lower)) {
      category = 'Entertainment';
    } else if (/course|book|tuition|college|school|education|exam/i.test(lower)) {
      category = 'Education';
    }
  }

  return { type: 'expense', amount, category, description: text.slice(0, 140) };
}

export async function downloadTransactionsCsv(month?: string | null): Promise<{ ok: boolean; error?: string }> {
  const qs = month && /^\d{4}-\d{2}$/.test(month) ? `?month=${encodeURIComponent(month)}` : '';
  try {
    const res = await authFetch(`/api/transactions/export.csv${qs}`);
    if (!res) return { ok: false, error: 'Session expired. Please sign in again.' };
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { ok: false, error: formatApiError(err, 'Could not export CSV') };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuberix-transactions${month && /^\d{4}-\d{2}$/.test(month) ? `-${month}` : '-all'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to download CSV right now.' };
  }
}
