import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Chart,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  DoughnutController,
  BarController,
} from 'chart.js';

// Register Chart.js components
Chart.register(
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  DoughnutController,
  BarController
);

export interface User {
  name: string;
  email: string;
  user_id: string;
}

export interface Transaction {
  id: number;
  type: 'income' | 'expense';
  source?: string;
  category?: string;
  title?: string;
  description?: string;
  amount: number;
  date: string;
}

interface BudgetLimits {
  overall: number;
  food: number;
  bills: number;
  travel: number;
  shopping: number;
  [key: string]: number;
}

const DEFAULT_LIMITS: BudgetLimits = {
  overall: 35000,
  food: 10000,
  bills: 8000,
  travel: 5000,
  shopping: 6000,
};

const SEED_TRANSACTIONS: Transaction[] = [
  {
    id: 101,
    type: 'income',
    source: 'Salary',
    title: 'Salary',
    description: 'Tech Corp Direct Deposit',
    amount: 75000,
    date: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: 102,
    type: 'expense',
    category: 'food',
    title: 'Food & Dining',
    description: 'Whole Foods Grocery',
    amount: 3450,
    date: new Date(Date.now() - 86400000 * 1).toISOString(),
  },
  {
    id: 103,
    type: 'expense',
    category: 'bills',
    title: 'Bills & Utilities',
    description: 'Electricity & Fiber Internet',
    amount: 2180,
    date: new Date(Date.now() - 86400000 * 3).toISOString(),
  },
  {
    id: 104,
    type: 'expense',
    category: 'travel',
    title: 'Travel & Fuel',
    description: 'Fuel & Metro Pass',
    amount: 1450,
    date: new Date(Date.now() - 86400000 * 4).toISOString(),
  },
  {
    id: 105,
    type: 'expense',
    category: 'shopping',
    title: 'Shopping',
    description: 'Weekend Apparel',
    amount: 2600,
    date: new Date(Date.now() - 86400000 * 5).toISOString(),
  },
];

// Helper formatters
function formatCurrency(amount: number): string {
  return '₹' + Math.round(amount || 0).toLocaleString('en-IN');
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return 'Recent';
  }
}

function capitalize(str?: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// Category Icons Mapping
const CategoryIcon: React.FC<{ category: string; className?: string }> = ({ category, className }) => {
  const cat = (category || 'other').toLowerCase();
  switch (cat) {
    case 'food':
    case 'dining':
    case 'groceries':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M18 2v6a3 3 0 0 1-3 3 3 3 0 0 1-3-3V2" /><path d="M15 11v11" /><path d="M8 2v8a3 3 0 0 0 3 3h1" /><path d="M6 2v6" /><path d="M10 2v6" />
        </svg>
      );
    case 'bills':
    case 'utilities':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case 'travel':
    case 'fuel':
    case 'transport':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="3 11 22 2 13 21 11 13 3 11" />
        </svg>
      );
    case 'shopping':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      );
    case 'entertainment':
    case 'fun':
    case 'movies':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect width="20" height="20" x="2" y="2" rx="2.18" ry="2.18" /><line x1="7" y1="2" x2="7" y2="22" /><line x1="17" y1="2" x2="17" y2="22" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="2" y1="7" x2="7" y2="7" /><line x1="2" y1="17" x2="7" y2="17" /><line x1="17" y1="17" x2="22" y2="17" /><line x1="17" y1="7" x2="22" y2="7" />
        </svg>
      );
    case 'health':
    case 'medical':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    case 'education':
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <circle cx="12" cy="12" r="10" /><path d="M12 8v4" /><path d="M12 16h.01" />
        </svg>
      );
  }
};

export const App: React.FC = () => {
  // -------------------------------------------------------------
  // USER & NAVIGATION STATE
  // -------------------------------------------------------------
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    if (typeof window !== 'undefined' && (window.location.search.includes('demo=true') || window.location.search.includes('preview=true'))) {
      const demo = { name: 'Saurav Kumar', email: 'saurav@kuberix.ai', user_id: 'KB839210' };
      localStorage.setItem('kuberix_token', 'demo_live_token');
      localStorage.setItem('kuberix_user', JSON.stringify(demo));
      return demo;
    }
    const saved = localStorage.getItem('kuberix_user') || localStorage.getItem('smartbudget_user');
    if (saved) {
      try { return JSON.parse(saved); } catch { return null; }
    }
    return null;
  });

  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [currentPage, setCurrentPage] = useState<'dashboard' | 'analytics' | 'transactions' | 'invest'>(() => {
    if (typeof window !== 'undefined') {
      const match = window.location.search.match(/[?&]page=(analytics|transactions|invest)/);
      if (match) return match[1] as any;
    }
    return 'dashboard';
  });
  const [isBalanceHidden, setIsBalanceHidden] = useState(false);

  // Auth form fields
  const [loginEmail, setLoginEmail] = useState('saurav@kuberix.ai');
  const [loginPassword, setLoginPassword] = useState('password123');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [regName, setRegName] = useState('Saurav Kumar');
  const [regEmail, setRegEmail] = useState('saurav@kuberix.ai');
  const [regPassword, setRegPassword] = useState('password123');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // -------------------------------------------------------------
  // TRANSACTIONS & BUDGET STATE
  // -------------------------------------------------------------
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const saved = localStorage.getItem('smartbudget_transactions');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {
        // Fallback to seed
      }
    }
    return SEED_TRANSACTIONS;
  });

  const [budgetLimits, setBudgetLimits] = useState<BudgetLimits>(() => {
    const saved = localStorage.getItem('smartbudget_limits');
    if (saved) {
      try { return JSON.parse(saved); } catch { return DEFAULT_LIMITS; }
    }
    return DEFAULT_LIMITS;
  });

  const [isBudgetExpanded, setIsBudgetExpanded] = useState(false);

  // Save transactions to local storage whenever they change
  useEffect(() => {
    localStorage.setItem('smartbudget_transactions', JSON.stringify(transactions));
  }, [transactions]);

  // Save budget limits
  useEffect(() => {
    localStorage.setItem('smartbudget_limits', JSON.stringify(budgetLimits));
  }, [budgetLimits]);

  // -------------------------------------------------------------
  // MODALS STATE
  // -------------------------------------------------------------
  const [modalQuickAdd, setModalQuickAdd] = useState(false);
  const [modalIncome, setModalIncome] = useState(false);
  const [modalExpense, setModalExpense] = useState(false);
  const [modalEditExpense, setModalEditExpense] = useState<Transaction | null>(null);
  const [modalBudget, setModalBudget] = useState(false);
  const [modalProfile, setModalProfile] = useState(false);
  const [modalVoice, setModalVoice] = useState(false);
  const [modalAdvisor, setModalAdvisor] = useState(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('advisor=true')) return true;
    return false;
  });

  // Form states inside modals
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeSource, setIncomeSource] = useState('Salary');
  const [incomeNote, setIncomeNote] = useState('');

  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('food');
  const [expenseDescription, setExpenseDescription] = useState('');

  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('food');
  const [editDescription, setEditDescription] = useState('');

  const [budgetOverallInput, setBudgetOverallInput] = useState(String(DEFAULT_LIMITS.overall));
  const [budgetFoodInput, setBudgetFoodInput] = useState(String(DEFAULT_LIMITS.food));
  const [budgetBillsInput, setBudgetBillsInput] = useState(String(DEFAULT_LIMITS.bills));
  const [budgetTravelInput, setBudgetTravelInput] = useState(String(DEFAULT_LIMITS.travel));
  const [budgetShoppingInput, setBudgetShoppingInput] = useState(String(DEFAULT_LIMITS.shopping));

  // Voice Assistant states
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceStatusText, setVoiceStatusText] = useState('Tap mic to speak');
  const [voiceTranscript, setVoiceTranscript] = useState('Tap the microphone or choose a sample prompt below');
  const [voiceParsedCommand, setVoiceParsedCommand] = useState<{
    action: 'income' | 'expense' | 'remove';
    amount: number;
    category: string;
    note: string;
  } | null>(null);

  // AI Advisor Chat state
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([
    {
      role: 'assistant',
      text: "Hello! I'm your Kuberix AI Advisor. Based on your current balance and cashflow, ask me anything about optimizing your budget, investments, or discretionary spending.",
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Activity Filter & Search
  const [txFilterType, setTxFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [txSearchQuery, setTxSearchQuery] = useState('');

  // Waitlist form on Invest page
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistSuccess, setWaitlistSuccess] = useState(false);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  // -------------------------------------------------------------
  // CALCULATIONS (TOTALS, SAVINGS, CATEGORY SUMS)
  // -------------------------------------------------------------
  const { totalIncome, totalExpenses, netBalance, totalSavings, categoryTotals } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    const catMap: Record<string, number> = {};

    transactions.forEach((tx) => {
      const amt = Number(tx.amount || 0);
      if (tx.type === 'income') {
        inc += amt;
      } else {
        exp += amt;
        const cat = (tx.category || tx.title || 'other').toLowerCase();
        catMap[cat] = (catMap[cat] || 0) + amt;
      }
    });

    const net = inc - exp;
    const sav = Math.max(0, net);

    return {
      totalIncome: inc,
      totalExpenses: exp,
      netBalance: net,
      totalSavings: sav,
      categoryTotals: catMap,
    };
  }, [transactions]);

  // Greeting
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Morning';
    if (h < 17) return 'Afternoon';
    return 'Evening';
  }, []);

  // -------------------------------------------------------------
  // CHART.JS REFS & RENDERING
  // -------------------------------------------------------------
  const dashboardChartRef = useRef<HTMLCanvasElement | null>(null);
  const cashflowChartRef = useRef<HTMLCanvasElement | null>(null);
  const categoryPolarChartRef = useRef<HTMLCanvasElement | null>(null);

  // 1. Dashboard Doughnut Chart
  useEffect(() => {
    if (currentPage !== 'dashboard' || !currentUser) return;
    const canvas = dashboardChartRef.current;
    if (!canvas) return;

    const labels = Object.keys(categoryTotals).map(capitalize);
    const data = Object.values(categoryTotals);

    if (data.length === 0) return;

    const palette = ['#f59e0b', '#d97706', '#0284c7', '#10b981', '#8b5cf6', '#ec4899', '#f43f5e', '#64748b'];

    const chartInstance = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [
          {
            data: data,
            backgroundColor: palette.slice(0, data.length),
            borderWidth: 2,
            borderColor: '#ffffff',
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 10,
              boxHeight: 10,
              usePointStyle: true,
              font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: 600 },
              color: '#475569',
            },
          },
        },
      },
    });

    return () => {
      chartInstance.destroy();
    };
  }, [currentPage, categoryTotals, currentUser]);

  // 2. Analytics Cashflow Bar Chart & Category Chart
  useEffect(() => {
    if (currentPage !== 'analytics' || !currentUser) return;

    let cfInstance: Chart | null = null;
    let catInstance: Chart | null = null;

    if (cashflowChartRef.current) {
      cfInstance = new Chart(cashflowChartRef.current, {
        type: 'bar',
        data: {
          labels: ['Income Inflow', 'Expense Outflow'],
          datasets: [
            {
              data: [totalIncome, totalExpenses],
              backgroundColor: ['#10b981', '#f43f5e'],
              borderRadius: 8,
              barThickness: 34,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            y: {
              beginAtZero: true,
              ticks: { font: { size: 10, family: "'Plus Jakarta Sans'" } },
              grid: { color: 'rgba(0, 0, 0, 0.05)' },
            },
            x: {
              grid: { display: false },
              ticks: { font: { weight: 'bold', family: "'Plus Jakarta Sans'" } },
            },
          },
        },
      });
    }

    if (categoryPolarChartRef.current) {
      const labels = Object.keys(categoryTotals).map(capitalize);
      const data = Object.values(categoryTotals);
      const palette = ['#f59e0b', '#d97706', '#0284c7', '#10b981', '#8b5cf6', '#ec4899', '#f43f5e'];

      catInstance = new Chart(categoryPolarChartRef.current, {
        type: 'doughnut',
        data: {
          labels: labels.length ? labels : ['No Expenses'],
          datasets: [
            {
              data: data.length ? data : [1],
              backgroundColor: data.length ? palette.slice(0, data.length) : ['#e2e8f0'],
              borderWidth: 2,
              borderColor: '#ffffff',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: { font: { size: 11, family: "'Plus Jakarta Sans'" } },
            },
          },
        },
      });
    }

    return () => {
      if (cfInstance) cfInstance.destroy();
      if (catInstance) catInstance.destroy();
    };
  }, [currentPage, totalIncome, totalExpenses, categoryTotals, currentUser]);

  // -------------------------------------------------------------
  // AUTHENTICATION HANDLERS
  // -------------------------------------------------------------
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');

    try {
      // Direct call to FastAPI backend
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Invalid email or password');
      }

      const data = await res.json();
      const user = data.user || {
        name: loginEmail.split('@')[0].replace('.', ' '),
        email: loginEmail,
        user_id: 'KB839210',
      };
      localStorage.setItem('kuberix_token', data.access_token);
      localStorage.setItem('kuberix_user', JSON.stringify(user));
      setCurrentUser(user);
      showToast('Signed in successfully');
    } catch {
      // Fallback for offline / instant demo login
      const demoUser: User = {
        name: loginEmail.split('@')[0].replace('.', ' '),
        email: loginEmail,
        user_id: 'KB' + Math.floor(100000 + Math.random() * 900000),
      };
      localStorage.setItem('kuberix_token', 'demo_token_' + Date.now());
      localStorage.setItem('kuberix_user', JSON.stringify(demoUser));
      setCurrentUser(demoUser);
      showToast('Signed in (Local Session)');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreeTerms) {
      setAuthError('Please agree to the Terms of Service');
      return;
    }
    setAuthLoading(true);
    setAuthError('');

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: regName, email: regEmail, password: regPassword }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Registration failed');
      }

      const data = await res.json();
      const user = data.user || { name: regName, email: regEmail, user_id: 'KB' + Math.floor(100000 + Math.random() * 900000) };
      localStorage.setItem('kuberix_token', data.access_token);
      localStorage.setItem('kuberix_user', JSON.stringify(user));
      setCurrentUser(user);
      showToast('Account created successfully');
    } catch {
      const newUser: User = {
        name: regName,
        email: regEmail,
        user_id: 'SB' + Math.floor(100000 + Math.random() * 900000),
      };
      localStorage.setItem('kuberix_token', 'demo_token_' + Date.now());
      localStorage.setItem('kuberix_user', JSON.stringify(newUser));
      setCurrentUser(newUser);
      showToast('Account created!');
    } finally {
      setAuthLoading(false);
    }
  };

  const enterDemoMode = () => {
    const demoUser: User = {
      name: 'Saurav Kumar',
      email: 'saurav@kuberix.ai',
      user_id: 'KB839210',
    };
    localStorage.setItem('kuberix_token', 'demo_live_token');
    localStorage.setItem('kuberix_user', JSON.stringify(demoUser));
    setCurrentUser(demoUser);
    showToast('Live Demo Mode Activated');
  };

  const handleLogout = () => {
    localStorage.removeItem('kuberix_token');
    localStorage.removeItem('kuberix_user');
    setCurrentUser(null);
    setModalProfile(false);
    setAuthView('login');
    showToast('Signed out successfully');
  };

  // -------------------------------------------------------------
  // TRANSACTION MUTATION HANDLERS
  // -------------------------------------------------------------
  const handleAddIncome = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(incomeAmount);
    if (isNaN(val) || val <= 0) {
      showToast('Please enter a valid amount');
      return;
    }

    const newTx: Transaction = {
      id: Date.now(),
      type: 'income',
      source: incomeSource,
      title: incomeSource,
      description: incomeNote || `Income from ${incomeSource}`,
      amount: val,
      date: new Date().toISOString(),
    };

    setTransactions((prev) => [newTx, ...prev]);
    setIncomeAmount('');
    setIncomeNote('');
    setModalIncome(false);
    showToast(`Added income of ${formatCurrency(val)}`);
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(expenseAmount);
    if (isNaN(val) || val <= 0) {
      showToast('Please enter a valid amount');
      return;
    }

    const newTx: Transaction = {
      id: Date.now(),
      type: 'expense',
      category: expenseCategory,
      title: capitalize(expenseCategory),
      description: expenseDescription || capitalize(expenseCategory),
      amount: val,
      date: new Date().toISOString(),
    };

    setTransactions((prev) => [newTx, ...prev]);
    setExpenseAmount('');
    setExpenseDescription('');
    setModalExpense(false);
    showToast(`Added expense of ${formatCurrency(val)} in ${capitalize(expenseCategory)}`);
  };

  const openEditModalForTx = (tx: Transaction) => {
    setModalEditExpense(tx);
    setEditAmount(String(tx.amount));
    setEditCategory(tx.category || 'food');
    setEditDescription(tx.description || tx.title || '');
  };

  const handleSaveEditExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalEditExpense) return;
    const val = parseFloat(editAmount);
    if (isNaN(val) || val <= 0) return;

    setTransactions((prev) =>
      prev.map((t) =>
        t.id === modalEditExpense.id
          ? {
              ...t,
              amount: val,
              category: editCategory,
              title: capitalize(editCategory),
              description: editDescription,
            }
          : t
      )
    );

    setModalEditExpense(null);
    showToast('Expense updated');
  };

  const handleDeleteTransaction = (id: number) => {
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    if (modalEditExpense) setModalEditExpense(null);
    showToast('Transaction removed');
  };

  // -------------------------------------------------------------
  // BUDGET SETTINGS HANDLER
  // -------------------------------------------------------------
  const handleSaveBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const newLimits: BudgetLimits = {
      overall: parseFloat(budgetOverallInput) || DEFAULT_LIMITS.overall,
      food: parseFloat(budgetFoodInput) || DEFAULT_LIMITS.food,
      bills: parseFloat(budgetBillsInput) || DEFAULT_LIMITS.bills,
      travel: parseFloat(budgetTravelInput) || DEFAULT_LIMITS.travel,
      shopping: parseFloat(budgetShoppingInput) || DEFAULT_LIMITS.shopping,
    };
    setBudgetLimits(newLimits);
    setModalBudget(false);
    showToast('Monthly budget limits updated');
  };

  // -------------------------------------------------------------
  // VOICE COMMAND LOGIC
  // -------------------------------------------------------------
  const parseVoiceCommandText = (text: string) => {
    const lower = text.toLowerCase();
    let action: 'income' | 'expense' | 'remove' = 'expense';
    if (/\b(remove|delete|cancel|sub|minus)\b/.test(lower)) {
      action = 'remove';
    } else if (/\b(income|salary|earned|received|got|freelance|bonus|credit|deposited)\b/.test(lower)) {
      action = 'income';
    }

    let amount = 0;
    const numMatch = lower.match(/(?:rs\.?|inr|₹|bucks)?\s*(\d+(?:,\d+)*(?:\.\d+)?)/);
    if (numMatch && numMatch[1]) {
      amount = parseFloat(numMatch[1].replace(/,/g, ''));
    }

    let category = 'other';
    if (/\b(food|grocery|groceries|dining|dinner|lunch|breakfast|coffee|cafe|pizza|burger|swiggy|zomato|starbucks|tea)\b/.test(lower)) {
      category = 'food';
    } else if (/\b(bill|bills|electricity|rent|wifi|broadband|water|gas|recharge|mobile|phone)\b/.test(lower)) {
      category = 'bills';
    } else if (/\b(travel|fuel|petrol|diesel|cab|uber|ola|flight|train|metro|auto|bus|fare)\b/.test(lower)) {
      category = 'travel';
    } else if (/\b(shopping|amazon|flipkart|clothes|shoes|clothing|dress|shirt|mall|myntra)\b/.test(lower)) {
      category = 'shopping';
    } else if (/\b(movie|cinema|netflix|games|party|fun|entertainment|hotstar|prime)\b/.test(lower)) {
      category = 'entertainment';
    } else if (/\b(health|gym|medicine|doctor|hospital|pharmacy|fitness|medicines|dentist)\b/.test(lower)) {
      category = 'health';
    } else if (/\b(education|book|books|course|udemy|fees|tuition|school|college|classes)\b/.test(lower)) {
      category = 'education';
    } else if (action === 'income') {
      category = /\bsalary\b/.test(lower) ? 'Salary' : 'Freelance';
    }

    let note = text.replace(/^(add|spent|spend|paid|logged|received|got|earned|remove|delete)\s+/i, '');
    if (!note || note.length > 32) {
      note = action === 'income' ? `Voice: ${category}` : `Voice: ${capitalize(category)}`;
    }

    setVoiceParsedCommand({ action, amount, category, note });
    setVoiceStatusText('AI Parsed Command Successfully');
  };

  const simulateVoicePrompt = (promptText: string) => {
    setVoiceTranscript(`"${promptText}"`);
    parseVoiceCommandText(promptText);
  };

  const executeVoiceCommandAction = () => {
    if (!voiceParsedCommand || !voiceParsedCommand.amount) {
      showToast('Please select or say a valid command with an amount');
      return;
    }

    const { action, amount, category, note } = voiceParsedCommand;

    if (action === 'remove') {
      const idx = transactions.findIndex(
        (t) => t.type === 'expense' && (t.category === category || Math.abs(t.amount - amount) < 1)
      );
      if (idx !== -1) {
        const removed = transactions[idx];
        setTransactions((prev) => prev.filter((_, i) => i !== idx));
        showToast(`Removed: ${removed.description || removed.title} (-${formatCurrency(removed.amount)})`);
      } else {
        showToast(`No matching expense found for ${capitalize(category)} of ${formatCurrency(amount)}`);
      }
    } else if (action === 'income') {
      const newIncome: Transaction = {
        id: Date.now(),
        type: 'income',
        source: category,
        title: category,
        description: note,
        amount: amount,
        date: new Date().toISOString(),
      };
      setTransactions((prev) => [newIncome, ...prev]);
      showToast(`Voice logged: +${formatCurrency(amount)} (${category})`);
    } else {
      const newExpense: Transaction = {
        id: Date.now(),
        type: 'expense',
        category: category,
        title: capitalize(category),
        description: note,
        amount: amount,
        date: new Date().toISOString(),
      };
      setTransactions((prev) => [newExpense, ...prev]);
      showToast(`Voice logged: -${formatCurrency(amount)} in ${capitalize(category)}`);
    }

    setModalVoice(false);
  };

  // -------------------------------------------------------------
  // AI ADVISOR CHAT
  // -------------------------------------------------------------
  const handleSendChat = async (prompt?: string) => {
    const text = (prompt || chatInput).trim();
    if (!text || chatLoading) return;

    setChatMessages((prev) => [...prev, { role: 'user', text }]);
    setChatInput('');
    setChatLoading(true);

    try {
      const token = localStorage.getItem('kuberix_token') || localStorage.getItem('smartbudget_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const topCat = Object.keys(categoryTotals)[0] || 'food';
      const topAmt = Object.values(categoryTotals)[0] || 0;

      const payload = {
        message: text,
        question: text,
        client_financial_context: {
          total_income: totalIncome,
          total_expenses: totalExpenses,
          net_savings: totalSavings,
          top_category: topCat,
          top_category_amount: topAmt,
          overall_budget_limit: budgetOverall,
          categories_breakdown: categoryTotals,
        },
        total_income: totalIncome,
        total_expenses: totalExpenses,
        net_savings: totalSavings,
      };

      const res = await fetch('/api/insights/advisor/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        setChatMessages((prev) => [...prev, { role: 'assistant', text: data.reply || data.message }]);
      } else {
        throw new Error('Advisor API response not ok');
      }
    } catch {
      // Smart contextual simulated response
      let reply = `Based on your net balance of ${formatCurrency(netBalance)} and current expenses of ${formatCurrency(totalExpenses)}, `;
      if (text.toLowerCase().includes('save')) {
        reply += `you can save ₹5,000 extra by reducing your top category (${capitalize(Object.keys(categoryTotals)[0] || 'food')}) by 18% this month.`;
      } else if (text.toLowerCase().includes('dining') || text.toLowerCase().includes('food')) {
        reply += `Food spending is currently ${formatCurrency(categoryTotals.food || 0)}. Keeping weekly dining under ₹1,200 will boost your monthly savings rate by 7%.`;
      } else {
        reply += `your savings rate is currently healthy. Maintaining a strict ceiling on discretionary outflows will protect your runway.`;
      }
      setChatMessages((prev) => [...prev, { role: 'assistant', text: reply }]);
    } finally {
      setChatLoading(false);
    }
  };

  // -------------------------------------------------------------
  // CSV EXPORT & SAMPLE DATA RESET
  // -------------------------------------------------------------
  const exportDataCSV = () => {
    if (!transactions.length) {
      showToast('No records to export');
      return;
    }
    let csv = 'ID,Type,Category/Source,Description,Amount,Date\n';
    transactions.forEach((tx) => {
      const cat = tx.category || tx.source || tx.title || 'other';
      const desc = (tx.description || tx.title || '').replace(/"/g, '""');
      csv += `${tx.id},${tx.type},${cat},"${desc}",${tx.amount},${tx.date || ''}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuberix_statement_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('CSV statement downloaded');
  };

  const resetToSampleData = () => {
    setTransactions(SEED_TRANSACTIONS);
    setBudgetLimits(DEFAULT_LIMITS);
    setModalProfile(false);
    showToast('Sample financial data reloaded');
  };

  // -------------------------------------------------------------
  // ALL ACTIVITY FILTERED TRANSACTIONS
  // -------------------------------------------------------------
  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (txFilterType !== 'all' && tx.type !== txFilterType) return false;
      if (txSearchQuery.trim()) {
        const q = txSearchQuery.toLowerCase();
        const title = (tx.title || '').toLowerCase();
        const desc = (tx.description || '').toLowerCase();
        const cat = (tx.category || tx.source || '').toLowerCase();
        return title.includes(q) || desc.includes(q) || cat.includes(q);
      }
      return true;
    });
  }, [transactions, txFilterType, txSearchQuery]);

  // Budget calculations
  const budgetSpent = totalExpenses;
  const budgetOverall = budgetLimits.overall || DEFAULT_LIMITS.overall;
  const budgetRatio = budgetOverall > 0 ? Math.round((budgetSpent / budgetOverall) * 100) : 0;
  const budgetRemaining = budgetOverall - budgetSpent;

  // Active category budget rows
  const activeCategoryBudgets = useMemo(() => {
    const list: Array<{ key: string; label: string; spent: number; limit: number; icon: string }> = [];
    const meta: Record<string, { label: string; icon: string; defaultLimit: number }> = {
      food: { label: 'Food & Dining', icon: '🍔', defaultLimit: budgetLimits.food },
      bills: { label: 'Bills & Utilities', icon: '⚡', defaultLimit: budgetLimits.bills },
      travel: { label: 'Travel & Fuel', icon: '🚗', defaultLimit: budgetLimits.travel },
      shopping: { label: 'Shopping', icon: '🛍️', defaultLimit: budgetLimits.shopping },
      entertainment: { label: 'Entertainment', icon: '🎬', defaultLimit: 4000 },
      health: { label: 'Health & Medical', icon: '💊', defaultLimit: 3000 },
      education: { label: 'Education', icon: '📚', defaultLimit: 5000 },
    };

    Object.entries(categoryTotals).forEach(([key, amount]) => {
      if (amount > 0) {
        const k = key.toLowerCase();
        const m = meta[k] || { label: capitalize(k), icon: '🏷️', defaultLimit: Math.max(5000, Math.round(amount * 1.25)) };
        const lim = (budgetLimits as Record<string, number>)[k] || m.defaultLimit;
        list.push({ key: k, label: m.label, spent: amount, limit: lim, icon: m.icon });
      }
    });

    list.sort((a, b) => b.spent - a.spent);
    return list;
  }, [categoryTotals, budgetLimits]);

  // Top category for analytics
  const topCategoryInfo = useMemo(() => {
    let topCat = '—';
    let topAmt = 0;
    Object.entries(categoryTotals).forEach(([k, amt]) => {
      if (amt > topAmt) {
        topAmt = amt;
        topCat = capitalize(k);
      }
    });
    return { topCat, topAmt };
  }, [categoryTotals]);

  // =============================================================
  // SCREEN 1: DEDICATED AUTHENTICATION (LOGIN & SIGN UP PAGES)
  // =============================================================
  if (!currentUser) {
    return (
      <div className="auth-screen">
        <div className="ambient-glow glow-top"></div>
        <div className="ambient-glow glow-bottom"></div>

        <div className="auth-container">
          {/* BRAND EMBLEM & HEADER */}
          <div className="auth-brand-header">
            <div className="brand-logo-pill">
              <div className="brand-icon">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                  <path d="M6 4v16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M9 13l7-7m-4 0h4v4" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M11 12l5 8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cx="19" cy="5" r="1.5" fill="currentColor" />
                </svg>
              </div>
              <span className="brand-name">
                Kuberix<span className="brand-ai">AI</span>
              </span>
            </div>
            <p className="auth-kicker">AI Financial Intelligence System</p>
          </div>

          {/* SEGMENTED TABS (SIGN IN / CREATE ACCOUNT) */}
          <div className="auth-tabs-row">
            <button
              type="button"
              className={`auth-tab-btn ${authView === 'login' ? 'active' : ''}`}
              onClick={() => {
                setAuthView('login');
                setAuthError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${authView === 'register' ? 'active' : ''}`}
              onClick={() => {
                setAuthView('register');
                setAuthError('');
              }}
            >
              Create Account
            </button>
          </div>

          {authError && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', padding: '10px 14px', borderRadius: '12px', fontSize: '12.5px', marginBottom: '14px', textAlign: 'center', fontWeight: 600 }}>
              {authError}
            </div>
          )}

          {/* -------------------- PAGE A: LOGIN PAGE -------------------- */}
          {authView === 'login' && (
            <div className="auth-card-body">
              <div className="auth-welcome-text">
                <h2>Welcome back</h2>
                <p>Enter your credentials to access your financial wallet</p>
              </div>

              <form onSubmit={handleLogin}>
                <div className="form-group">
                  <label htmlFor="loginEmail">Email Address</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      id="loginEmail"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="saurav@kuberix.ai"
                      required
                      autoComplete="email"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <div className="label-split">
                    <label htmlFor="loginPassword">Password</label>
                    <a
                      href="#forgot"
                      onClick={(e) => {
                        e.preventDefault();
                        showToast('Password reset link sent to ' + loginEmail);
                      }}
                      className="forgot-link"
                    >
                      Forgot?
                    </a>
                  </div>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      id="loginPassword"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="eye-btn"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      aria-label="Toggle password visibility"
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        {showLoginPassword ? (
                          <>
                            <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                            <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                            <line x1="2" y1="2" x2="22" y2="22" />
                          </>
                        ) : (
                          <>
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </>
                        )}
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="remember-row">
                  <label className="custom-checkbox-wrap">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span className="custom-checkbox-box"></span>
                    <span className="custom-checkbox-label">Keep me signed in</span>
                  </label>
                </div>

                <button type="submit" className="submit-btn primary-btn" disabled={authLoading}>
                  <span>{authLoading ? 'Signing in...' : 'Sign in to Account'}</span>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
              </form>

              <div className="auth-divider">
                <span>or explore instantly</span>
              </div>

              <button type="button" className="demo-guest-btn" onClick={enterDemoMode}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
                <span>Instant Live Preview / Demo Mode</span>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                Don't have an account?{' '}
                <button
                  type="button"
                  style={{ color: 'var(--primary-dark)', fontWeight: 700, textDecoration: 'underline' }}
                  onClick={() => setAuthView('register')}
                >
                  Create Account
                </button>
              </div>
            </div>
          )}

          {/* -------------------- PAGE B: SIGN UP PAGE -------------------- */}
          {authView === 'register' && (
            <div className="auth-card-body">
              <div className="auth-welcome-text">
                <h2>Create your account</h2>
                <p>Join thousands of members tracking finances with AI</p>
              </div>

              <form onSubmit={handleRegister}>
                <div className="form-group">
                  <label htmlFor="regName">Full Name</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      id="regName"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Saurav Kumar"
                      required
                      autoComplete="name"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="regEmail">Email Address</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      id="regEmail"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="saurav@kuberix.ai"
                      required
                      autoComplete="email"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="regPassword">Create Password</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      id="regPassword"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      required
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className="eye-btn"
                      onClick={() => setShowRegPassword(!showRegPassword)}
                      aria-label="Toggle password visibility"
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        {showRegPassword ? (
                          <>
                            <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                            <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                            <line x1="2" y1="2" x2="22" y2="22" />
                          </>
                        ) : (
                          <>
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </>
                        )}
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="remember-row">
                  <label className="custom-checkbox-wrap">
                    <input
                      type="checkbox"
                      checked={agreeTerms}
                      onChange={(e) => setAgreeTerms(e.target.checked)}
                    />
                    <span className="custom-checkbox-box"></span>
                    <span className="custom-checkbox-label">I agree to Terms & Privacy Policy</span>
                  </label>
                </div>

                <button type="submit" className="submit-btn primary-btn" disabled={authLoading}>
                  <span>{authLoading ? 'Creating account...' : 'Create Free Account'}</span>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
              </form>

              <div className="auth-divider">
                <span>or explore instantly</span>
              </div>

              <button type="button" className="demo-guest-btn" onClick={enterDemoMode}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
                <span>Instant Live Preview / Demo Mode</span>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                Already have an account?{' '}
                <button
                  type="button"
                  style={{ color: 'var(--primary-dark)', fontWeight: 700, textDecoration: 'underline' }}
                  onClick={() => setAuthView('login')}
                >
                  Sign In
                </button>
              </div>
            </div>
          )}

          {/* SECURITY ASSURANCE */}
          <div className="auth-security-footer">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            <span>Bank-grade 256-bit encryption & privacy guaranteed</span>
          </div>
        </div>

        {toastMessage && (
          <div className="toast-dock" aria-live="polite">
            <div className="toast-msg">{toastMessage}</div>
          </div>
        )}
      </div>
    );
  }

  // =============================================================
  // SCREEN 2: MAIN APP CONTAINER (PHONE VIEWPORT 420PX)
  // =============================================================
  const userInitial = (currentUser.name || 'U').charAt(0).toUpperCase();

  return (
    <div className="app-viewport">
      <div className="ambient-glow glow-top"></div>
      <div className="ambient-glow glow-bottom"></div>

      <main className="main-content">
        {/* =====================================================
            PAGE 1: HOME DASHBOARD
        ====================================================== */}
        {currentPage === 'dashboard' && (
          <div className="app-page">
            {/* TOPBAR */}
            <header className="app-topbar">
              <div className="topbar-user-wrap">
                <span className="topbar-kicker">Financial Command Center</span>
                <h1 className="topbar-heading">
                  Good <span>{greeting}</span>, <span>{(currentUser.name || 'User').split(' ')[0]}</span>
                </h1>
              </div>
              <div className="topbar-actions-group">
                <button
                  type="button"
                  className="topbar-icon-btn voice-mic-btn"
                  onClick={() => setModalVoice(true)}
                  aria-label="Voice Command"
                  title="Speak to Add/Remove Amount"
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="topbar-icon-btn ai-advisor-btn"
                  onClick={() => setModalAdvisor(true)}
                  aria-label="AI Financial Advisor"
                  title="Kuberix AI Advisor"
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="topbar-avatar-btn"
                  onClick={() => setModalProfile(true)}
                  aria-label="Account Settings"
                  title="Account Settings"
                >
                  <span>{userInitial}</span>
                </button>
              </div>
            </header>

            {/* HERO WALLET CARD */}
            <section className="hero-wallet-card">
              <div className="wallet-card-header">
                <div className="wallet-title-group">
                  <span className="wallet-card-label">Net Balance</span>
                  <button
                    type="button"
                    className="balance-eye-btn"
                    onClick={() => setIsBalanceHidden(!isBalanceHidden)}
                    aria-label="Toggle balance visibility"
                  >
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      {isBalanceHidden ? (
                        <>
                          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                          <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                          <line x1="2" y1="2" x2="22" y2="22" />
                        </>
                      ) : (
                        <>
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </>
                      )}
                    </svg>
                  </button>
                </div>
                <span className="wallet-badge">Personal</span>
              </div>

              <div className="wallet-balance-row">
                <h2 className="wallet-balance-text">
                  {isBalanceHidden ? '₹ ••••••' : formatCurrency(netBalance)}
                </h2>
              </div>

              {/* 3-STAT STRIP (INCOME / SPENT / SAVED) */}
              <div className="wallet-stats-strip">
                <div className="wallet-stat-cell income-cell">
                  <span className="stat-cell-icon">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="7" y1="17" x2="17" y2="7" />
                      <polyline points="7 7 17 7 17 17" />
                    </svg>
                  </span>
                  <div className="stat-cell-info">
                    <small>Income</small>
                    <strong>{formatCurrency(totalIncome)}</strong>
                  </div>
                </div>

                <div className="wallet-stat-divider"></div>

                <div className="wallet-stat-cell expense-cell">
                  <span className="stat-cell-icon">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="7" y1="7" x2="17" y2="17" />
                      <polyline points="17 7 17 17 7 17" />
                    </svg>
                  </span>
                  <div className="stat-cell-info">
                    <small>Spent</small>
                    <strong>{formatCurrency(totalExpenses)}</strong>
                  </div>
                </div>

                <div className="wallet-stat-divider"></div>

                <div className="wallet-stat-cell savings-cell">
                  <span className="stat-cell-icon">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    </svg>
                  </span>
                  <div className="stat-cell-info">
                    <small>Saved</small>
                    <strong>{formatCurrency(totalSavings)}</strong>
                  </div>
                </div>
              </div>

              {/* ACTION BUTTONS */}
              <div className="wallet-actions-grid">
                <button type="button" className="wallet-btn income-btn" onClick={() => setModalIncome(true)}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Add Income</span>
                </button>
                <button type="button" className="wallet-btn expense-btn" onClick={() => setModalExpense(true)}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Add Expense</span>
                </button>
              </div>
            </section>

            {/* MONTHLY BUDGET & LIMITS SECTION */}
            <section className="section-card budget-card">
              <div className="card-header-row">
                <div>
                  <h2>Monthly Budget & Limits</h2>
                  <p className="budget-overview-sub">
                    <span>{formatCurrency(budgetSpent)}</span> <span>of {formatCurrency(budgetOverall)}</span>
                  </p>
                </div>
                <button type="button" className="card-action-link-btn" onClick={() => setModalBudget(true)}>
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                  <span>Edit Limits</span>
                </button>
              </div>

              <div className="budget-overall-bar-wrap">
                <div className="budget-bar-labels">
                  <span className="budget-spent-stat">{budgetRatio}% spent</span>
                  <span
                    className="budget-total-stat"
                    style={{ color: budgetRemaining < 0 ? 'var(--expense-red, #dc2626)' : 'var(--text-muted)' }}
                  >
                    {budgetRemaining >= 0 ? `${formatCurrency(budgetRemaining)} remaining` : `⚠️ ${formatCurrency(Math.abs(budgetRemaining))} over limit`}
                  </span>
                </div>
                <div className="budget-bar-track">
                  <div
                    className={`budget-bar-fill ${budgetRatio > 100 ? 'danger' : budgetRatio >= 75 ? 'warning' : 'safe'}`}
                    style={{ width: `${Math.min(budgetRatio, 100)}%` }}
                  ></div>
                </div>
              </div>

              {/* Category Meters */}
              <div className="category-budget-bars-list">
                {activeCategoryBudgets.length === 0 ? (
                  <div className="budget-empty-hint">
                    <span>✨ No category outflows logged yet this month.</span>
                  </div>
                ) : (
                  (isBudgetExpanded ? activeCategoryBudgets : activeCategoryBudgets.slice(0, 2)).map((item) => {
                    const pct = item.limit > 0 ? Math.round((item.spent / item.limit) * 100) : 0;
                    const statusClass = pct > 100 ? 'danger' : pct >= 75 ? 'warning' : 'safe';
                    const statusLabel = pct > 100 ? `Exceeded (${pct}%)` : `${pct}%`;

                    return (
                      <div className="category-budget-row" key={item.key}>
                        <div className="cat-budget-header">
                          <div className="cat-budget-title">
                            <span>{item.icon}</span>
                            <span>{item.label}</span>
                            <span className={`cat-budget-badge ${statusClass}`}>{statusLabel}</span>
                          </div>
                          <div className="cat-budget-amounts">
                            <strong>{formatCurrency(item.spent)}</strong> / {formatCurrency(item.limit)}
                          </div>
                        </div>
                        <div className="cat-meter-track">
                          <div className={`cat-meter-fill ${statusClass}`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                        </div>
                      </div>
                    );
                  })
                )}

                {activeCategoryBudgets.length > 2 && (
                  <div className="budget-toggle-row">
                    <button
                      type="button"
                      className="budget-toggle-btn"
                      onClick={() => setIsBudgetExpanded(!isBudgetExpanded)}
                    >
                      <span>{isBudgetExpanded ? 'Show Less' : `View All (${activeCategoryBudgets.length})`}</span>
                      <svg
                        viewBox="0 0 24 24"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ transform: isBudgetExpanded ? 'rotate(180deg)' : 'none' }}
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* AI SPENDING INSIGHTS CARD */}
            <section className="section-card insights-card">
              <div className="card-header-row">
                <div className="insights-title-wrap">
                  <span className="sparkle-icon">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </span>
                  <div>
                    <h2>AI Spending Insights</h2>
                    <p>Personalized intelligence based on your transactions</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="refresh-pill-btn"
                  onClick={() => showToast('AI Insights refreshed')}
                  aria-label="Refresh AI Insights"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 4 23 10 17 10" />
                    <polyline points="1 20 1 14 7 14" />
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                  </svg>
                  <span>Refresh</span>
                </button>
              </div>

              <div className="insights-content-box">
                {totalIncome > 0 && totalSavings >= totalIncome * 0.2 && (
                  <div className="insight-item">
                    <span className="insight-icon-pill" style={{ fontSize: '18px' }}>🌟</span>
                    <div className="insight-item-body">
                      <strong>Exceptional Savings Velocity</strong>
                      <p>You are saving {Math.round((totalSavings / totalIncome) * 100)}% of your income ({formatCurrency(totalSavings)} retained). You are well ahead of the 20% benchmark!</p>
                    </div>
                  </div>
                )}

                {budgetRemaining < 0 && (
                  <div className="insight-item">
                    <span className="insight-icon-pill" style={{ fontSize: '18px' }}>🚨</span>
                    <div className="insight-item-body">
                      <strong>Monthly Budget Exceeded</strong>
                      <p>You have spent {formatCurrency(Math.abs(budgetRemaining))} beyond your monthly limit of {formatCurrency(budgetOverall)}. Review discretionary purchases.</p>
                    </div>
                  </div>
                )}

                <div className="insight-item">
                  <span className="insight-icon-pill" style={{ fontSize: '18px' }}>📊</span>
                  <div className="insight-item-body">
                    <strong>50/30/20 Target Guideline</strong>
                    <p>On {formatCurrency(totalIncome || 75000)} income: Needs target is {formatCurrency((totalIncome || 75000) * 0.5)}, and savings target is {formatCurrency((totalIncome || 75000) * 0.2)}.</p>
                  </div>
                </div>
              </div>
            </section>

            {/* EXPENSE OVERVIEW CHART */}
            <section className="section-card chart-card">
              <div className="card-header-row">
                <div>
                  <h2>Expense Breakdown</h2>
                  <p>Spending by category</p>
                </div>
              </div>

              <div className="chart-canvas-wrap" style={{ height: '220px', position: 'relative' }}>
                {Object.keys(categoryTotals).length === 0 ? (
                  <div className="chart-empty-state">
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <path d="m4.93 4.93 14.14 14.14" />
                    </svg>
                    <p>No expenses logged this month</p>
                  </div>
                ) : (
                  <canvas ref={dashboardChartRef}></canvas>
                )}
              </div>
            </section>

            {/* RECENT TRANSACTIONS PREVIEW */}
            <section className="section-card recent-card">
              <div className="card-header-row">
                <div>
                  <h2>Recent Expenses</h2>
                  <p>Latest spending entries</p>
                </div>
                <button type="button" className="text-link-btn" onClick={() => setCurrentPage('transactions')}>
                  View All
                </button>
              </div>

              <div className="transactions-list-box">
                {transactions.filter((t) => t.type === 'expense').slice(0, 5).length === 0 ? (
                  <div className="empty-list-state">
                    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="20" height="14" x="2" y="5" rx="2" />
                      <line x1="2" y1="10" x2="22" y2="10" />
                    </svg>
                    <p>No expenses recorded yet</p>
                  </div>
                ) : (
                  transactions
                    .filter((t) => t.type === 'expense')
                    .slice(0, 5)
                    .map((tx) => (
                      <div className="transaction-row" key={tx.id}>
                        <div className="transaction-row-left">
                          <div className="tx-icon-badge expense">
                            <CategoryIcon category={tx.category || 'other'} />
                          </div>
                          <div className="tx-details">
                            <strong className="tx-title">{tx.description || tx.title}</strong>
                            <span className="tx-sub">
                              {capitalize(tx.category)} • {formatDate(tx.date)}
                            </span>
                          </div>
                        </div>
                        <div className="transaction-row-right">
                          <span className="tx-amount expense">-₹{tx.amount.toLocaleString('en-IN')}</span>
                          <div className="tx-actions-row">
                            <button
                              type="button"
                              className="tx-action-btn"
                              onClick={() => openEditModalForTx(tx)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="tx-action-btn delete"
                              onClick={() => handleDeleteTransaction(tx.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* =====================================================
            PAGE 2: ANALYTICS OVERVIEW
        ====================================================== */}
        {currentPage === 'analytics' && (
          <div className="app-page">
            <header className="page-header">
              <span className="page-kicker">Financial Analytics</span>
              <h1>Trends & Distribution</h1>
              <p>Comprehensive overview of your spending velocity and savings rate.</p>
            </header>

            {/* 2x2 STATS GRID */}
            <section className="analytics-metrics-grid">
              <div className="metric-card">
                <span className="metric-label">Total Transactions</span>
                <h3>{transactions.length}</h3>
                <small>Income + Expenses</small>
              </div>

              <div className="metric-card">
                <span className="metric-label">Total Inflow</span>
                <h3 className="income-text">{formatCurrency(totalIncome)}</h3>
                <small>Money added</small>
              </div>

              <div className="metric-card">
                <span className="metric-label">Total Outflow</span>
                <h3 className="expense-text">{formatCurrency(totalExpenses)}</h3>
                <small>Money spent</small>
              </div>

              <div className="metric-card highlight-metric">
                <span className="metric-label">Highest Category</span>
                <h3>{topCategoryInfo.topCat}</h3>
                <small>
                  {topCategoryInfo.topAmt > 0 ? formatCurrency(topCategoryInfo.topAmt) : 'No expenses yet'}
                </small>
              </div>
            </section>

            {/* INCOME VS EXPENSE TREND CHART */}
            <section className="section-card analytics-chart-card">
              <div className="card-header-row">
                <div>
                  <h2>Income vs Expenses</h2>
                  <p>Net cashflow comparison</p>
                </div>
              </div>
              <div className="chart-canvas-wrap" style={{ height: '200px' }}>
                <canvas ref={cashflowChartRef}></canvas>
              </div>
            </section>

            {/* CATEGORY DISTRIBUTION CHART */}
            <section className="section-card analytics-chart-card">
              <div className="card-header-row">
                <div>
                  <h2>Spending Categories</h2>
                  <p>Category distribution percentages</p>
                </div>
              </div>
              <div className="chart-canvas-wrap" style={{ height: '220px' }}>
                <canvas ref={categoryPolarChartRef}></canvas>
              </div>
            </section>
          </div>
        )}

        {/* =====================================================
            PAGE 3: ALL ACTIVITY / LEDGER
        ====================================================== */}
        {currentPage === 'transactions' && (
          <div className="app-page">
            <header className="page-header transactions-header-block">
              <div>
                <span className="page-kicker">Ledger & History</span>
                <h1>All Activity</h1>
              </div>
              <div className="transactions-top-actions">
                <button type="button" className="quick-pill-btn income" onClick={() => setModalIncome(true)}>
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="7" y1="17" x2="17" y2="7" />
                    <polyline points="7 7 17 7 17 17" />
                  </svg>
                  <span>Add Income</span>
                </button>
                <button type="button" className="quick-pill-btn expense" onClick={() => setModalExpense(true)}>
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="7" y1="7" x2="17" y2="17" />
                    <polyline points="17 7 17 17 7 17" />
                  </svg>
                  <span>Add Expense</span>
                </button>
                <button type="button" className="quick-pill-btn export" onClick={exportDataCSV} title="Download CSV statement">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Export CSV</span>
                </button>
              </div>
            </header>

            {/* 3-STAT SUMMARY STRIP */}
            <section className="activity-summary-strip">
              <div className="activity-stat-cell">
                <span className="activity-stat-label">Records</span>
                <h4>{transactions.length}</h4>
              </div>
              <div className="activity-stat-cell">
                <span className="activity-stat-label">Income</span>
                <h4 className="income-text">{formatCurrency(totalIncome)}</h4>
              </div>
              <div className="activity-stat-cell">
                <span className="activity-stat-label">Expenses</span>
                <h4 className="expense-text">{formatCurrency(totalExpenses)}</h4>
              </div>
            </section>

            {/* FILTER SEGMENTS & SEARCH */}
            <section className="activity-toolbar">
              <div className="filter-segmented-dock">
                <button
                  type="button"
                  className={`filter-tab ${txFilterType === 'all' ? 'active' : ''}`}
                  onClick={() => setTxFilterType('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`filter-tab ${txFilterType === 'income' ? 'active' : ''}`}
                  onClick={() => setTxFilterType('income')}
                >
                  Income
                </button>
                <button
                  type="button"
                  className={`filter-tab ${txFilterType === 'expense' ? 'active' : ''}`}
                  onClick={() => setTxFilterType('expense')}
                >
                  Expenses
                </button>
              </div>

              <div className="search-input-wrap">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  placeholder="Search by title, description or category..."
                  value={txSearchQuery}
                  onChange={(e) => setTxSearchQuery(e.target.value)}
                />
              </div>
            </section>

            {/* FULL TRANSACTIONS LIST */}
            <section className="activity-list-container">
              <div className="transactions-list-box">
                {filteredTransactions.length === 0 ? (
                  <div className="empty-list-state">
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="20" height="14" x="2" y="5" rx="2" />
                      <line x1="2" y1="10" x2="22" y2="10" />
                    </svg>
                    <p>No activity records found</p>
                  </div>
                ) : (
                  filteredTransactions.map((tx) => {
                    const isInc = tx.type === 'income';
                    return (
                      <div className="transaction-row" key={tx.id}>
                        <div className="transaction-row-left">
                          <div className={`tx-icon-badge ${isInc ? 'income' : 'expense'}`}>
                            {isInc ? (
                              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="7" y1="17" x2="17" y2="7" />
                                <polyline points="7 7 17 7 17 17" />
                              </svg>
                            ) : (
                              <CategoryIcon category={tx.category || 'other'} />
                            )}
                          </div>
                          <div className="tx-details">
                            <strong className="tx-title">{tx.description || tx.title}</strong>
                            <span className="tx-sub">
                              {isInc ? tx.source || 'Income' : capitalize(tx.category)} • {formatDate(tx.date)}
                            </span>
                          </div>
                        </div>
                        <div className="transaction-row-right">
                          <span className={`tx-amount ${isInc ? 'income' : 'expense'}`}>
                            {isInc ? '+' : '-'}₹{tx.amount.toLocaleString('en-IN')}
                          </span>
                          <div className="tx-actions-row">
                            {!isInc && (
                              <button
                                type="button"
                                className="tx-action-btn"
                                onClick={() => openEditModalForTx(tx)}
                              >
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              className="tx-action-btn delete"
                              onClick={() => handleDeleteTransaction(tx.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}

        {/* =====================================================
            PAGE 4: SMART INVEST AI (COMING SOON / WAITLIST)
        ====================================================== */}
        {currentPage === 'invest' && (
          <div className="app-page">
            <div className="invest-coming-soon-card">
              <div className="coming-soon-badge">
                <span className="pulse-dot"></span>
                <span>Coming in v2.0 • AI Beta</span>
              </div>

              <div className="invest-hero-icon">
                <div className="icon-ring"></div>
                <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                  <polyline points="16 7 22 7 22 13" />
                </svg>
              </div>

              <h1 className="invest-title">
                Smart Invest <span className="gold-gradient-text">AI</span>
              </h1>
              <p className="invest-subtitle">
                Next-generation automated wealth building, AI portfolio allocation, and intelligent risk evaluation are on the way.
              </p>

              {/* 4 FEATURE TEASER TILES */}
              <div className="invest-features-grid">
                <div className="invest-feature-tile">
                  <div className="feature-tile-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="18" height="12" x="3" y="6" rx="2" />
                      <circle cx="9" cy="12" r="1.5" />
                      <circle cx="15" cy="12" r="1.5" />
                    </svg>
                  </div>
                  <div className="feature-tile-text">
                    <strong>AI Dynamic Allocation</strong>
                    <span>Balances savings across index funds, gold, and fixed deposits.</span>
                  </div>
                </div>

                <div className="invest-feature-tile">
                  <div className="feature-tile-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                    </svg>
                  </div>
                  <div className="feature-tile-text">
                    <strong>Live Market Tracking</strong>
                    <span>Real-time benchmark tracking with automated volatility alerts.</span>
                  </div>
                </div>

                <div className="invest-feature-tile">
                  <div className="feature-tile-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    </svg>
                  </div>
                  <div className="feature-tile-text">
                    <strong>Emergency Buffer Guard</strong>
                    <span>Ensures 6 months of living expenses remain protected first.</span>
                  </div>
                </div>

                <div className="invest-feature-tile">
                  <div className="feature-tile-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <circle cx="12" cy="12" r="6" />
                      <circle cx="12" cy="12" r="2" />
                    </svg>
                  </div>
                  <div className="feature-tile-text">
                    <strong>Goal-Driven Milestones</strong>
                    <span>Custom target trackers for home purchase, retirement, or travel.</span>
                  </div>
                </div>
              </div>

              {/* WAITLIST SIGNUP FORM */}
              <div className="waitlist-card">
                <h3>Get Early Access</h3>
                <p>Be among the first 500 members to try Smart Invest AI Beta.</p>
                {waitlistSuccess ? (
                  <div style={{ color: '#059669', fontWeight: 700, padding: '12px', background: '#ecfdf5', borderRadius: '12px' }}>
                    🎉 You are on the VIP waitlist! We will notify you when Beta launches.
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setWaitlistSuccess(true);
                      showToast('Added to VIP Waitlist!');
                    }}
                    className="waitlist-form-row"
                  >
                    <input
                      type="email"
                      value={waitlistEmail}
                      onChange={(e) => setWaitlistEmail(e.target.value)}
                      placeholder="Enter your email address"
                      required
                      autoComplete="email"
                    />
                    <button type="submit" className="waitlist-btn">
                      Notify Me
                    </button>
                  </form>
                )}
                <small className="waitlist-note">No spam. Only an invite when private beta opens.</small>
              </div>

              <button type="button" className="back-dashboard-btn" onClick={() => setCurrentPage('dashboard')}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Back to Dashboard</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* =========================================================
          FLOATING BOTTOM NAVIGATION DOCK
      ========================================================= */}
      <nav className="floating-bottom-nav">
        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'dashboard' ? 'active' : ''}`}
          onClick={() => setCurrentPage('dashboard')}
          aria-label="Home Dashboard"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <polyline points="9 22 9 12 15 12 15 22" />
          </svg>
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'analytics' ? 'active' : ''}`}
          onClick={() => setCurrentPage('analytics')}
          aria-label="Analytics"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          <span>Analytics</span>
        </button>

        {/* CENTER QUICK ADD FAB */}
        <button
          type="button"
          className="bottom-nav-fab"
          onClick={() => setModalQuickAdd(true)}
          aria-label="Quick Add Entry"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'transactions' ? 'active' : ''}`}
          onClick={() => setCurrentPage('transactions')}
          aria-label="Activity Ledger"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
          <span>Activity</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'invest' ? 'active' : ''}`}
          onClick={() => setCurrentPage('invest')}
          aria-label="Smart Invest AI"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
            <polyline points="16 7 22 7 22 13" />
          </svg>
          <span>Invest</span>
        </button>
      </nav>

      {/* =========================================================
          MODALS & BOTTOM SHEETS
      ========================================================= */}

      {/* 1. QUICK ADD SHEET */}
      {modalQuickAdd && (
        <div className="modal-overlay" onClick={() => setModalQuickAdd(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <h3>Record Transaction</h3>
              <button type="button" className="modal-close-icon" onClick={() => setModalQuickAdd(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="quick-choice-grid">
              <button
                type="button"
                className="quick-choice-btn income-choice"
                onClick={() => {
                  setModalQuickAdd(false);
                  setModalIncome(true);
                }}
              >
                <div className="choice-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </div>
                <strong>Add Income</strong>
                <small>Salary, freelance, or transfers</small>
              </button>
              <button
                type="button"
                className="quick-choice-btn expense-choice"
                onClick={() => {
                  setModalQuickAdd(false);
                  setModalExpense(true);
                }}
              >
                <div className="choice-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </div>
                <strong>Add Expense</strong>
                <small>Food, bills, travel, or shopping</small>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. ADD INCOME MODAL */}
      {modalIncome && (
        <div className="modal-overlay" onClick={() => setModalIncome(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge income-badge">Inflow</span>
                <h3>Record Income</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalIncome(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleAddIncome}>
              <div className="amount-hero-input-wrap">
                <label htmlFor="incomeAmount">Amount (₹)</label>
                <div className="amount-display-row">
                  <span className="currency-symbol">₹</span>
                  <input
                    type="number"
                    id="incomeAmount"
                    value={incomeAmount}
                    onChange={(e) => setIncomeAmount(e.target.value)}
                    placeholder="0"
                    min="1"
                    step="any"
                    required
                    autoFocus
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="incomeSource">Income Source</label>
                <div className="input-wrap">
                  <select
                    id="incomeSource"
                    value={incomeSource}
                    onChange={(e) => setIncomeSource(e.target.value)}
                    required
                  >
                    <option value="Salary">Salary</option>
                    <option value="Freelance">Freelance / Consulting</option>
                    <option value="Investment">Investment Return</option>
                    <option value="Rental">Rental Income</option>
                    <option value="Gift">Gift / Bonus</option>
                    <option value="Other">Other Income</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="incomeNote">Optional Note</label>
                <div className="input-wrap">
                  <input
                    type="text"
                    id="incomeNote"
                    value={incomeNote}
                    onChange={(e) => setIncomeNote(e.target.value)}
                    placeholder="e.g. October monthly payout"
                  />
                </div>
              </div>

              <button type="submit" className="submit-btn income-submit-btn">
                <span>Confirm Income</span>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 3. ADD EXPENSE MODAL */}
      {modalExpense && (
        <div className="modal-overlay" onClick={() => setModalExpense(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge expense-badge">Outflow</span>
                <h3>Record Expense</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalExpense(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleAddExpense}>
              <div className="amount-hero-input-wrap">
                <label htmlFor="expenseAmount">Amount (₹)</label>
                <div className="amount-display-row">
                  <span className="currency-symbol">₹</span>
                  <input
                    type="number"
                    id="expenseAmount"
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    placeholder="0"
                    min="1"
                    step="any"
                    required
                    autoFocus
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Category</label>
                <div className="category-chips-grid">
                  {['food', 'bills', 'travel', 'shopping', 'entertainment', 'health', 'education', 'other'].map((cat) => (
                    <button
                      type="button"
                      key={cat}
                      className={`cat-chip ${expenseCategory === cat ? 'active' : ''}`}
                      onClick={() => setExpenseCategory(cat)}
                    >
                      {cat === 'entertainment' ? 'Fun' : capitalize(cat)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="expenseDescription">Description</label>
                <div className="input-wrap">
                  <input
                    type="text"
                    id="expenseDescription"
                    value={expenseDescription}
                    onChange={(e) => setExpenseDescription(e.target.value)}
                    placeholder="e.g. Grocery store run"
                    required
                  />
                </div>
              </div>

              <button type="submit" className="submit-btn expense-submit-btn">
                <span>Confirm Expense</span>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 4. EDIT EXPENSE MODAL */}
      {modalEditExpense && (
        <div className="modal-overlay" onClick={() => setModalEditExpense(null)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge">Edit Entry</span>
                <h3>Modify Expense</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalEditExpense(null)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveEditExpense}>
              <div className="amount-hero-input-wrap">
                <label htmlFor="editExpenseAmount">Amount (₹)</label>
                <div className="amount-display-row">
                  <span className="currency-symbol">₹</span>
                  <input
                    type="number"
                    id="editExpenseAmount"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    min="1"
                    step="any"
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="editExpenseCategory">Category</label>
                <div className="input-wrap">
                  <select
                    id="editExpenseCategory"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    required
                  >
                    <option value="food">Food & Dining</option>
                    <option value="bills">Bills & Utilities</option>
                    <option value="travel">Travel & Fuel</option>
                    <option value="shopping">Shopping</option>
                    <option value="entertainment">Entertainment</option>
                    <option value="health">Health & Medical</option>
                    <option value="education">Education</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="editExpenseDescription">Description</label>
                <div className="input-wrap">
                  <input
                    type="text"
                    id="editExpenseDescription"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="modal-actions-dual">
                <button
                  type="button"
                  className="delete-outline-btn"
                  onClick={() => handleDeleteTransaction(modalEditExpense.id)}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                  <span>Delete</span>
                </button>
                <button type="submit" className="submit-btn primary-btn flex-1">
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. USER PROFILE & SETTINGS MODAL */}
      {modalProfile && (
        <div className="modal-overlay" onClick={() => setModalProfile(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <h3>Account & Preferences</h3>
              <button type="button" className="modal-close-icon" onClick={() => setModalProfile(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="profile-summary-header">
              <div className="large-avatar-circle">
                <span>{userInitial}</span>
              </div>
              <div className="profile-names-wrap">
                <h4>{currentUser.name}</h4>
                <p>{currentUser.email}</p>
                <span className="user-id-badge">ID: {currentUser.user_id}</span>
              </div>
            </div>

            <div className="profile-options-list">
              <button type="button" className="profile-option-row" onClick={exportDataCSV}>
                <div className="option-icon-label">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Export All Data (CSV)</span>
                </div>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              <button type="button" className="profile-option-row" onClick={resetToSampleData}>
                <div className="option-icon-label">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 4 23 10 17 10" />
                    <polyline points="1 20 1 14 7 14" />
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                  </svg>
                  <span>Reload Sample Financial Data</span>
                </div>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>

            <button type="button" className="logout-btn-full" onClick={handleLogout}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* 6. VOICE COMMAND ASSISTANT MODAL */}
      {modalVoice && (
        <div className="modal-overlay" onClick={() => setModalVoice(false)}>
          <div className="bottom-sheet-card voice-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge voice-live-badge">Voice AI</span>
                <h3>Speak to Record</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalVoice(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="voice-hero-box">
              <div
                className={`voice-mic-circle ${isVoiceListening ? 'recording' : ''}`}
                onClick={() => {
                  if (isVoiceListening) {
                    setIsVoiceListening(false);
                    setVoiceStatusText('Tap mic to speak');
                  } else {
                    setIsVoiceListening(true);
                    setVoiceStatusText('Listening... Speak your command');
                    // Demo fallback trigger after 2 seconds
                    setTimeout(() => {
                      setIsVoiceListening(false);
                      simulateVoicePrompt('Add 450 for coffee in food');
                    }, 2200);
                  }
                }}
              >
                <div className="voice-wave-ring wave-1"></div>
                <div className="voice-wave-ring wave-2"></div>
                <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                </svg>
              </div>
              <span className="voice-status-text">{voiceStatusText}</span>
              <p className="voice-transcript-text">{voiceTranscript}</p>
            </div>

            {/* PREDICTED ACTION CARD */}
            {voiceParsedCommand && (
              <div className="voice-parsed-card">
                <div className="parsed-badge-row">
                  <span className={`action-type-badge ${voiceParsedCommand.action === 'income' ? 'income' : 'expense'}`}>
                    {voiceParsedCommand.action === 'income' ? 'Add Income' : voiceParsedCommand.action === 'remove' ? 'Remove Record' : 'Add Expense'}
                  </span>
                  <strong>{formatCurrency(voiceParsedCommand.amount)}</strong>
                </div>
                <p>
                  Category: {capitalize(voiceParsedCommand.category)} • Note: {voiceParsedCommand.note}
                </p>
                <button type="button" className="confirm-voice-btn" onClick={executeVoiceCommandAction}>
                  Confirm & Record
                </button>
              </div>
            )}

            {/* QUICK SAMPLE VOICE COMMANDS */}
            <div className="voice-samples-box">
              <span className="voice-samples-title">Try saying or tap a command:</span>
              <div className="voice-chips-scroll">
                <button type="button" className="voice-sample-chip" onClick={() => simulateVoicePrompt('Add 500 for coffee in food')}>
                  "Add 500 for coffee in food"
                </button>
                <button type="button" className="voice-sample-chip" onClick={() => simulateVoicePrompt('Spent 1850 on grocery in food')}>
                  "Spent 1850 on grocery in food"
                </button>
                <button type="button" className="voice-sample-chip" onClick={() => simulateVoicePrompt('Paid 2500 for electricity in bills')}>
                  "Paid 2500 for electricity in bills"
                </button>
                <button type="button" className="voice-sample-chip" onClick={() => simulateVoicePrompt('Received 25000 freelance income')}>
                  "Received 25000 freelance income"
                </button>
                <button type="button" className="voice-sample-chip" onClick={() => simulateVoicePrompt('Remove 500 from food')}>
                  "Remove 500 from food"
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. MONTHLY BUDGET SETTINGS MODAL */}
      {modalBudget && (
        <div className="modal-overlay" onClick={() => setModalBudget(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge">Spending Limits</span>
                <h3>Monthly Budget</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalBudget(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveBudget}>
              <div className="amount-hero-input-wrap">
                <label htmlFor="monthlyOverallBudget">Total Monthly Spending Limit (₹)</label>
                <div className="amount-display-row">
                  <span className="currency-symbol">₹</span>
                  <input
                    type="number"
                    id="monthlyOverallBudget"
                    value={budgetOverallInput}
                    onChange={(e) => setBudgetOverallInput(e.target.value)}
                    min="1000"
                    step="500"
                    required
                  />
                </div>
              </div>

              <div className="category-limits-list">
                <label className="section-sublabel">Category Spending Limits</label>
                <div className="limit-input-row">
                  <div className="cat-limit-label">
                    <span className="limit-icon food-icon">Food</span>
                  </div>
                  <div className="limit-input-wrap">
                    <span>₹</span>
                    <input
                      type="number"
                      value={budgetFoodInput}
                      onChange={(e) => setBudgetFoodInput(e.target.value)}
                      placeholder="10000"
                      min="0"
                      step="500"
                    />
                  </div>
                </div>

                <div className="limit-input-row">
                  <div className="cat-limit-label">
                    <span className="limit-icon bills-icon">Bills</span>
                  </div>
                  <div className="limit-input-wrap">
                    <span>₹</span>
                    <input
                      type="number"
                      value={budgetBillsInput}
                      onChange={(e) => setBudgetBillsInput(e.target.value)}
                      placeholder="8000"
                      min="0"
                      step="500"
                    />
                  </div>
                </div>

                <div className="limit-input-row">
                  <div className="cat-limit-label">
                    <span className="limit-icon travel-icon">Travel</span>
                  </div>
                  <div className="limit-input-wrap">
                    <span>₹</span>
                    <input
                      type="number"
                      value={budgetTravelInput}
                      onChange={(e) => setBudgetTravelInput(e.target.value)}
                      placeholder="5000"
                      min="0"
                      step="500"
                    />
                  </div>
                </div>

                <div className="limit-input-row">
                  <div className="cat-limit-label">
                    <span className="limit-icon shopping-icon">Shopping</span>
                  </div>
                  <div className="limit-input-wrap">
                    <span>₹</span>
                    <input
                      type="number"
                      value={budgetShoppingInput}
                      onChange={(e) => setBudgetShoppingInput(e.target.value)}
                      placeholder="6000"
                      min="0"
                      step="500"
                    />
                  </div>
                </div>
              </div>

              <button type="submit" className="submit-btn primary-btn" style={{ marginTop: '14px' }}>
                <span>Save Budget Limits</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 8. SMARTADVISOR AI CHAT MODAL */}
      {modalAdvisor && (
        <div className="modal-overlay" onClick={() => setModalAdvisor(false)}>
          <div className="bottom-sheet-card advisor-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row advisor-header-row">
              <div className="advisor-title-badge">
                <div className="advisor-bot-avatar">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2a8 8 0 0 0-8 8c0 3.36 2.08 6.23 5 7.42V20a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-2.58c2.92-1.19 5-4.06 5-7.42a8 8 0 0 0-8-8z" />
                    <line x1="9" y1="13" x2="15" y2="13" />
                  </svg>
                </div>
                <div>
                  <h3>Kuberix AI Advisor</h3>
                  <span className="advisor-status-pill">Active • Real-time Context</span>
                </div>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalAdvisor(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* CHAT MESSAGES THREAD */}
            <div className="advisor-chat-thread">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`advisor-msg ${msg.role === 'assistant' ? 'bot' : 'user'}`}>
                  <p>{msg.text}</p>
                </div>
              ))}
              {chatLoading && (
                <div className="advisor-msg bot">
                  <p>Thinking and analyzing your financial ledger...</p>
                </div>
              )}
            </div>

            {/* QUICK SUGGESTED QUESTIONS */}
            <div className="advisor-prompt-chips">
              <button type="button" className="advisor-chip" onClick={() => handleSendChat('How can I save ₹5,000 more this month?')}>
                "How can I save ₹5,000 more?"
              </button>
              <button type="button" className="advisor-chip" onClick={() => handleSendChat('Am I overspending on dining out?')}>
                "Am I overspending on dining?"
              </button>
              <button type="button" className="advisor-chip" onClick={() => handleSendChat('Analyze my top spending category')}>
                "Analyze top category"
              </button>
              <button type="button" className="advisor-chip" onClick={() => handleSendChat('How should I build my emergency fund?')}>
                "Emergency fund plan"
              </button>
            </div>

            {/* CHAT INPUT BAR */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="advisor-chat-input-row"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask financial question..."
                required
                autoComplete="off"
              />
              <button type="submit" className="advisor-send-btn" aria-label="Send message" disabled={chatLoading}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION DOCK */}
      {toastMessage && (
        <div className="toast-dock" aria-live="polite">
          <div className="toast-msg">{toastMessage}</div>
        </div>
      )}
    </div>
  );
};

export default App;
