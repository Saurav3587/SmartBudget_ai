import { Platform, NativeModules } from 'react-native';
import type { User, Income, Expense, DashboardData, Holding, WatchlistItem } from '../types';

function resolveDefaultHost(): string {
  try {
    const scriptURL: string | undefined = NativeModules?.SourceCode?.scriptURL;
    if (scriptURL) {
      const match = scriptURL.match(/https?:\/\/([^/:]+)/);
      if (match && match[1] && match[1] !== 'localhost' && match[1] !== '127.0.0.1') {
        return `http://${match[1]}:8000`;
      }
    }
  } catch {
    // Fallback
  }
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
}

let API_HOST = resolveDefaultHost();
let authToken: string | null = 'demo_token';

export function setApiHost(newHost: string) {
  API_HOST = newHost;
}

export function getApiHost(): string {
  return API_HOST;
}

async function apiRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(`${API_HOST}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `HTTP ${res.status}`);
    }

    return await res.json();
  } catch (e) {
    clearTimeout(timeoutId);
    throw e;
  }
}

// Initial Demo Data
const DEMO_INCOMES: Income[] = [
  { id: 1, user_id: 'KB1', amount: 85000, source: 'Primary Salary', created_at: new Date().toISOString() },
  { id: 2, user_id: 'KB1', amount: 12500, source: 'Freelance & Bonus', created_at: new Date(Date.now() - 86400000 * 3).toISOString() },
];

const DEMO_EXPENSES: Expense[] = [
  { id: 1, user_id: 'KB1', amount: 18000, category: 'rent', description: 'Apartment Lease', created_at: new Date().toISOString() },
  { id: 2, user_id: 'KB1', amount: 6500, category: 'food', description: 'Groceries & Provisions', created_at: new Date(Date.now() - 86400000).toISOString() },
  { id: 3, user_id: 'KB1', amount: 3200, category: 'dining', description: 'Weekend Dinner', created_at: new Date(Date.now() - 86400000 * 2).toISOString() },
  { id: 4, user_id: 'KB1', amount: 2400, category: 'bills', description: 'High-speed Internet & Power', created_at: new Date(Date.now() - 86400000 * 4).toISOString() },
  { id: 5, user_id: 'KB1', amount: 1800, category: 'travel', description: 'Fuel & Metro card', created_at: new Date(Date.now() - 86400000 * 5).toISOString() },
];

const DEMO_HOLDINGS: Holding[] = [
  { id: 1, user_id: 'KB1', asset_name: 'Reliance Industries', asset_symbol: 'RELIANCE.NS', asset_type: 'Stock', quantity: 20, average_buy_price: 2450.0 },
  { id: 2, user_id: 'KB1', asset_name: 'HDFC Bank', asset_symbol: 'HDFCBANK.NS', asset_type: 'Stock', quantity: 35, average_buy_price: 1540.0 },
  { id: 3, user_id: 'KB1', asset_name: 'Nippon India Nifty 50 ETF', asset_symbol: 'NIFTYBEES.NS', asset_type: 'ETF', quantity: 150, average_buy_price: 260.0 },
];

const DEMO_WATCHLIST: WatchlistItem[] = [
  { id: 1, user_id: 'KB1', asset_name: 'Tata Consultancy Services', asset_type: 'Stock', asset_symbol: 'TCS.NS' },
  { id: 2, user_id: 'KB1', asset_name: 'Infosys Limited', asset_type: 'Stock', asset_symbol: 'INFY.NS' },
  { id: 3, user_id: 'KB1', asset_name: 'ICICI Bank', asset_type: 'Stock', asset_symbol: 'ICICIBANK.NS' },
];

// Fallback Cache
let cachedIncomes = [...DEMO_INCOMES];
let cachedExpenses = [...DEMO_EXPENSES];
let cachedHoldings = [...DEMO_HOLDINGS];
let cachedWatchlist = [...DEMO_WATCHLIST];

export async function fetchDashboardData(): Promise<DashboardData> {
  try {
    return await apiRequest<DashboardData>('/api/dashboard/');
  } catch {
    const totalInc = cachedIncomes.reduce((s, i) => s + i.amount, 0);
    const totalExp = cachedExpenses.reduce((s, e) => s + e.amount, 0);
    const balance = totalInc - totalExp;

    const catMap: Record<string, number> = {};
    cachedExpenses.forEach(e => {
      catMap[e.category] = (catMap[e.category] || 0) + e.amount;
    });

    return {
      month: null,
      total_income: totalInc,
      total_expenses: totalExp,
      balance,
      savings: balance,
      expense_categories: Object.entries(catMap).map(([category, amount]) => ({ category, amount })),
    };
  }
}

export async function fetchIncomes(): Promise<Income[]> {
  try {
    const data = await apiRequest<Income[]>('/api/income/');
    cachedIncomes = data;
    return data;
  } catch {
    return cachedIncomes;
  }
}

export async function addIncome(data: { amount: number; source: string }): Promise<Income> {
  try {
    const res = await apiRequest<Income>('/api/income/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    cachedIncomes = [res, ...cachedIncomes];
    return res;
  } catch {
    const local: Income = {
      id: Date.now(),
      user_id: 'KB1',
      amount: data.amount,
      source: data.source,
      created_at: new Date().toISOString(),
    };
    cachedIncomes = [local, ...cachedIncomes];
    return local;
  }
}

export async function fetchExpenses(): Promise<Expense[]> {
  try {
    const data = await apiRequest<Expense[]>('/api/expenses/');
    cachedExpenses = data;
    return data;
  } catch {
    return cachedExpenses;
  }
}

export async function addExpense(data: { amount: number; category: string; description?: string }): Promise<Expense> {
  try {
    const res = await apiRequest<Expense>('/api/expenses/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    cachedExpenses = [res, ...cachedExpenses];
    return res;
  } catch {
    const local: Expense = {
      id: Date.now(),
      user_id: 'KB1',
      amount: data.amount,
      category: data.category,
      description: data.description,
      created_at: new Date().toISOString(),
    };
    cachedExpenses = [local, ...cachedExpenses];
    return local;
  }
}

export async function deleteExpense(id: number): Promise<void> {
  try {
    await apiRequest(`/api/expenses/${id}`, { method: 'DELETE' });
  } catch {
    // Local remove
  }
  cachedExpenses = cachedExpenses.filter(e => e.id !== id);
}

export async function fetchHoldings(): Promise<Holding[]> {
  try {
    const data = await apiRequest<Holding[]>('/api/holdings/');
    cachedHoldings = data;
    return data;
  } catch {
    return cachedHoldings;
  }
}

export async function addHolding(data: { asset_name: string; asset_symbol: string; quantity: number; average_buy_price: number }): Promise<Holding> {
  try {
    const res = await apiRequest<Holding>('/api/holdings/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    cachedHoldings = [res, ...cachedHoldings];
    return res;
  } catch {
    const local: Holding = {
      id: Date.now(),
      user_id: 'KB1',
      asset_type: 'Stock',
      ...data,
      created_at: new Date().toISOString(),
    };
    cachedHoldings = [local, ...cachedHoldings];
    return local;
  }
}

export async function fetchWatchlist(): Promise<WatchlistItem[]> {
  try {
    const data = await apiRequest<WatchlistItem[]>('/api/watchlist/');
    cachedWatchlist = data;
    return data;
  } catch {
    return cachedWatchlist;
  }
}

export async function askAdvisor(query: string, metrics?: Record<string, unknown>): Promise<{ reply: string; source: string }> {
  try {
    return await apiRequest<{ reply: string; source: string }>('/api/insights/advisor/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: query,
        history: [],
        client_financial_context: metrics,
      }),
    });
  } catch {
    const q = query.toLowerCase();
    if (q.includes('save') || q.includes('cut')) {
      return {
        reply: "Based on your spending patterns, trimming 15% from your highest discretionary center puts significant capital back into your account. Aim for an automated SIP transfer on salary day before spending!",
        source: "Kuberix Mobile Rule Engine"
      };
    }
    if (q.includes('50/30/20') || q.includes('rule')) {
      return {
        reply: "Under the 50/30/20 Blueprint:\n• 50% for Needs (Rent, groceries, utilities, EMIs)\n• 30% for Wants (Dining, shopping, travel)\n• 20% for Wealth Creation & Emergency Buffer",
        source: "Kuberix Mobile Rule Engine"
      };
    }
    return {
      reply: "Your ledger is in healthy standing! Maintain at least 3-6 months of essential outflows in a liquid savings buffer, and invest any excess into index funds or diversified equities.",
      source: "Kuberix Mobile Copilot"
    };
  }
}
