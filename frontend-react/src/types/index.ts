export interface User {
  user_id: string;
  name: string;
  email: string;
}

export interface Income {
  id: number;
  user_id: string;
  amount: number;
  source: string;
  created_at?: string;
}

export interface Expense {
  id: number;
  user_id: string;
  amount: number;
  category: string;
  description?: string;
  created_at?: string;
}

export interface Transaction {
  id: number;
  type: 'income' | 'expense';
  amount: number;
  categoryOrSource: string;
  description?: string;
  created_at?: string;
}

export interface Holding {
  id: number;
  user_id: string;
  asset_name: string;
  asset_symbol: string;
  asset_type: string;
  quantity: number;
  average_buy_price: number;
  created_at?: string;
}

export interface WatchlistItem {
  id: number;
  user_id: string;
  asset_name: string;
  asset_type: string;
  asset_symbol?: string;
  created_at?: string;
}

export interface DashboardCategoryBreakdown {
  category: string;
  amount: number;
}

export interface DashboardData {
  month: string | null;
  total_income: number;
  total_expenses: number;
  balance: number;
  savings: number;
  expense_categories: DashboardCategoryBreakdown[];
}

export interface AdvisorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  source?: string;
}
