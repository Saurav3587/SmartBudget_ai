import type { Transaction } from '../utils/format';

export type TabKey = 'home' | 'activity' | 'analytics' | 'profile';
export type ImportMode = 'receipt' | 'statement' | null;

export interface CategoryAmount {
  category: string;
  amount: number | null;
}

export interface DashboardSummary {
  month?: string | null;
  balances_hidden?: boolean;
  total_income: number | null;
  total_expenses: number | null;
  balance: number | null;
  savings?: number | null;
  expense_categories?: CategoryAmount[] | null;
  all_time_savings?: number | null;
  current_month_expenses?: number | null;
  current_month_categories?: CategoryAmount[] | null;
}

export interface SummaryState {
  total_income: number;
  total_expenses: number;
  balance: number;
  savings: number;
  all_time_savings?: number;
  current_month_expenses?: number;
  expense_categories: CategoryAmount[];
  current_month_categories?: CategoryAmount[];
}

export interface TransactionPage {
  total?: number;
  limit?: number;
  offset?: number;
  has_more?: boolean;
  transactions?: Transaction[];
}

export interface BudgetState {
  overall_limit: number | null;
  category_limits: Record<string, number | null>;
  custom_categories: string[];
  updated_at: string | null;
}

export interface AnalyticsPayload {
  month: string | null;
  balances_hidden?: boolean;
  total_income: number | null;
  total_expenses: number | null;
  savings: number | null;
  total_transactions: number;
  income_transactions: number;
  expense_transactions: number;
  highest_spending_category: { category: string; amount: number | null } | null;
  expense_categories: CategoryAmount[];
  categories_truncated?: boolean;
  monthly_income: Array<{ month: string; amount: number | null }>;
  monthly_expenses: Array<{ month: string; amount: number | null }>;
  monthly_comparison: {
    current_month: string | null;
    previous_month: string | null;
    current_expenses: number | null;
    previous_expenses: number | null;
    difference: number | null;
    percentage_change: number | null;
  };
}

export type InsightType = 'success' | 'warning' | 'danger' | 'info' | string;

export interface InsightItem {
  icon?: string;
  type?: InsightType;
  title: string;
  message: string;
}

export interface InsightsPayload {
  month?: string | null;
  balances_hidden?: boolean;
  total_income?: number | null;
  total_expenses?: number | null;
  net_savings?: number | null;
  savings_rate?: number | null;
  insights?: InsightItem[];
}
