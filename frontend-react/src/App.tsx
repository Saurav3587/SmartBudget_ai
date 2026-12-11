import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Home,
  MessageSquare,
  Mic,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { AuthScreen, type AuthSuccess, type AuthView, type ForgotStep } from './components/AuthScreen';
import { ModalDialog } from './components/ModalDialog';
import { TermsModal } from './components/TermsModal';
import {
  authFetch,
  clearAccessToken,
  clearLegacyAuthStorage,
  getAccessToken,
  refreshSession,
  setAccessToken,
  setUnauthorizedHandler,
} from './services/authSession';
import {
  clearNativeAutoTrack,
  clearSavedServerUrl,
  getAutoTrackEnabledPref,
  getSavedServerUrl,
  hasEnvApiBaseUrl,
  isAllowedCustomServerUrl,
  isAndroidNative,
  setSavedServerUrl,
  subscribeNativeAutoTrackEvents,
  syncNativeAutoTrack,
} from './services/autoTrack';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  INCOME_SOURCES,
  currentMonthKey,
  downloadTransactionsCsv,
  firstNameOf,
  formatApiError,
  formatDate,
  formatMonthLabel,
  maskCurrency,
  titleCaseCategory,
  todayYmd,
  validatePasswordRule,
  type BudgetConfig,
  type Transaction,
  type User,
} from './utils/format';

// Lazy-loaded feature bundles to keep initial JS light (#25, #35)
const PortfolioSection = lazy(() => import('./components/PortfolioSection'));
const AnalyticsView = lazy(() => import('./components/AnalyticsView'));
const ProfileView = lazy(() => import('./components/ProfileView'));
const AutoTrackModal = lazy(() => import('./components/AutoTrackModal'));
const AdvisorModal = lazy(() => import('./components/AdvisorModal'));
const VoiceModal = lazy(() => import('./components/VoiceModal'));
const ImportModals = lazy(() => import('./components/ImportModals'));

type AppTab = 'home' | 'activity' | 'analytics' | 'portfolio' | 'profile';

interface DashboardSummary {
  total_income: number;
  total_expenses: number;
  balance: number;
  savings: number;
  expense_categories: Array<{ category: string; amount: number }>;
}

interface ToastState {
  message: string;
  undoTx?: Transaction | null;
}

const EMPTY_BUDGET: BudgetConfig = {
  overall_limit: null,
  category_limits: {},
  custom_categories: [],
  updated_at: null,
};

function buildMonthOptions(): string[] {
  const options: string[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    options.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return options;
}

export function App() {
  // Boot & auth state (in-memory JWT + HttpOnly refresh cookie — zero localStorage JWT!)
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);

  // Auth screen state
  const [authView, setAuthView] = useState<AuthView>('login');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authSuccess, setAuthSuccess] = useState<AuthSuccess | null>(null);
  const pendingUserRef = useRef<User | null>(null);

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  const [forgotStep, setForgotStep] = useState<ForgotStep>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [showForgotConfirmPassword, setShowForgotConfirmPassword] = useState(false);

  const androidNative = isAndroidNative();
  const envUrlLocked = hasEnvApiBaseUrl();
  const [serverUrl, setServerUrl] = useState(() => getSavedServerUrl());

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthKey());
  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kuberix_hide_balance') === 'true';
    } catch {
      return false;
    }
  });
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [swWaitingReg, setSwWaitingReg] = useState<ServiceWorkerRegistration | null>(null);

  // Toast with optional Undo action (#21)
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Ledger state
  const [summary, setSummary] = useState<DashboardSummary>({
    total_income: 0,
    total_expenses: 0,
    balance: 0,
    savings: 0,
    expense_categories: [],
  });
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalTxCount, setTotalTxCount] = useState(0);
  const [hasMoreTx, setHasMoreTx] = useState(false);
  const [loadingMoreTx, setLoadingMoreTx] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Server-synced budgets & custom categories (#19, #20)
  const [budgetConfig, setBudgetConfig] = useState<BudgetConfig>(EMPTY_BUDGET);

  // Activity search & filter
  const [txSearch, setTxSearch] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);

  // Modals
  const [quickChoiceOpen, setQuickChoiceOpen] = useState(false);
  const [entryModalType, setEntryModalType] = useState<'income' | 'expense' | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryCategory, setEntryCategory] = useState('Food');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryDate, setEntryDate] = useState(() => todayYmd());
  const [savingEntry, setSavingEntry] = useState(false);

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [budgetOverallInput, setBudgetOverallInput] = useState('');
  const [budgetCatInputs, setBudgetCatInputs] = useState<Record<string, string>>({});
  const [customCatsDraft, setCustomCatsDraft] = useState<string[]>([]);
  const [newCustomCatInput, setNewCustomCatInput] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  const [autoTrackOpen, setAutoTrackOpen] = useState(false);
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [importMode, setImportMode] = useState<'receipt' | 'statement' | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);

  const monthOptions = useMemo(() => buildMonthOptions(), []);

  const showToast = useCallback((message: string, undoTx?: Transaction | null) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ message, undoTx: undoTx ?? null });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, undoTx ? 6500 : 3500);
  }, []);

  const resetClientSession = useCallback(() => {
    clearAccessToken();
    clearLegacyAuthStorage();
    setUser(null);
    setProfilePhoto(null);
    setAuthSuccess(null);
    pendingUserRef.current = null;
    setTransactions([]);
    setTotalTxCount(0);
    setHasMoreTx(false);
    setBudgetConfig(EMPTY_BUDGET);
    setSummary({
      total_income: 0,
      total_expenses: 0,
      balance: 0,
      savings: 0,
      expense_categories: [],
    });
    setActiveTab('home');
  }, []);

  // Wire global 401 handler
  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetClientSession();
      showToast('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [resetClientSession, showToast]);

  // Online/offline + SW update listeners (#25)
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onSwUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ registration?: ServiceWorkerRegistration }>).detail;
      if (detail?.registration) setSwWaitingReg(detail.registration);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('kuberix:sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('kuberix:sw-update', onSwUpdate);
    };
  }, []);

  // Boot session via HttpOnly refresh cookie (#13)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const refreshed = await refreshSession();
        if (!active || !refreshed?.access_token) return;
        const meRes = await authFetch('/api/auth/me');
        if (!active || !meRes || !meRes.ok) {
          clearAccessToken();
          return;
        }
        const me = (await meRes.json()) as User;
        setUser(me);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Lazily fetch profile photo only if user has one (#4)
  useEffect(() => {
    if (!user) {
      setProfilePhoto(null);
      return;
    }
    if (!user.has_profile_photo) {
      setProfilePhoto(null);
      return;
    }
    let cancelled = false;
    void authFetch('/api/auth/profile-photo').then(async (res) => {
      if (cancelled || !res || !res.ok) return;
      const body = (await res.json()) as { profile_photo?: string | null };
      if (!cancelled) setProfilePhoto(body.profile_photo ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.user_id, user?.has_profile_photo]);

  // Fetch dashboard summary, paginated transactions, and server-synced budgets
  const loadLedgerData = useCallback(
    async (monthOverride?: string, showFeedback = false): Promise<boolean> => {
      const month = monthOverride ?? selectedMonth;
      const monthQs = month && month !== 'all' ? `month=${encodeURIComponent(month)}` : '';
      const dashUrl = monthQs ? `/api/dashboard/?${monthQs}` : '/api/dashboard/';
      const txUrl = monthQs
        ? `/api/transactions/?${monthQs}&limit=250&offset=0`
        : '/api/transactions/?limit=250&offset=0';

      if (showFeedback) setRefreshing(true);
      try {
        const [dashRes, txRes, budgetRes] = await Promise.all([
          authFetch(dashUrl),
          authFetch(txUrl),
          authFetch('/api/budgets'),
        ]);
        if (!dashRes || !txRes || !budgetRes) return false;
        if (!dashRes.ok || !txRes.ok || !budgetRes.ok) {
          if (showFeedback) showToast('Could not refresh ledger right now');
          return false;
        }
        const dashData = (await dashRes.json()) as DashboardSummary;
        const txData = (await txRes.json()) as {
          total?: number;
          has_more?: boolean;
          transactions?: Transaction[];
        };
        const budgetData = (await budgetRes.json()) as BudgetConfig;

        setSummary({
          total_income: Number(dashData.total_income || 0),
          total_expenses: Number(dashData.total_expenses || 0),
          balance: Number(dashData.balance || 0),
          savings: Number(dashData.savings || 0),
          expense_categories: Array.isArray(dashData.expense_categories)
            ? dashData.expense_categories
            : [],
        });
        setTransactions(Array.isArray(txData.transactions) ? txData.transactions : []);
        setTotalTxCount(Number(txData.total ?? 0));
        setHasMoreTx(Boolean(txData.has_more));
        setBudgetConfig({
          overall_limit: budgetData.overall_limit ?? null,
          category_limits: budgetData.category_limits || {},
          custom_categories: Array.isArray(budgetData.custom_categories)
            ? budgetData.custom_categories
            : [],
          updated_at: budgetData.updated_at ?? null,
        });
        setRefreshNonce((n) => n + 1);
        if (showFeedback) showToast('Ledger refreshed');
        return true;
      } catch {
        if (showFeedback) showToast('Unable to reach server — showing last loaded data');
        return false;
      } finally {
        if (showFeedback) setRefreshing(false);
      }
    },
    [selectedMonth, showToast],
  );

  useEffect(() => {
    if (!user) return;
    void loadLedgerData(selectedMonth, false);
  }, [user?.user_id, selectedMonth, loadLedgerData]);

  // Android native Auto-Track listener
  useEffect(() => {
    if (!user || !androidNative) return;
    const token = getAccessToken();
    if (token) {
      void syncNativeAutoTrack(getAutoTrackEnabledPref(), token);
    }
    let unsubscribe = () => {};
    void subscribeNativeAutoTrackEvents(() => {
      void loadLedgerData(undefined, false);
      showToast('Auto-Track recorded a new payment');
    }).then((fn) => {
      unsubscribe = fn;
    });
    return () => unsubscribe();
  }, [user?.user_id, androidNative, loadLedgerData, showToast]);

  const handleLoadMoreTransactions = async () => {
    if (loadingMoreTx || !hasMoreTx) return;
    setLoadingMoreTx(true);
    try {
      const monthQs =
        selectedMonth && selectedMonth !== 'all'
          ? `month=${encodeURIComponent(selectedMonth)}&`
          : '';
      const res = await authFetch(
        `/api/transactions/?${monthQs}limit=250&offset=${transactions.length}`,
      );
      if (!res || !res.ok) {
        showToast('Could not load older transactions');
        return;
      }
      const data = (await res.json()) as {
        total?: number;
        has_more?: boolean;
        transactions?: Transaction[];
      };
      const nextChunk = Array.isArray(data.transactions) ? data.transactions : [];
      setTransactions((prev) => {
        const seen = new Set(prev.map((t) => `${t.type}:${t.id}`));
        const unique = nextChunk.filter((t) => !seen.has(`${t.type}:${t.id}`));
        return [...prev, ...unique];
      });
      setTotalTxCount(Number(data.total ?? transactions.length + nextChunk.length));
      setHasMoreTx(Boolean(data.has_more));
    } catch {
      showToast('Unable to load older transactions right now');
    } finally {
      setLoadingMoreTx(false);
    }
  };

  // Auth Handlers
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!loginIdentifier.trim() || !loginPassword) {
      setAuthError('Enter your email or phone number and password.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
          remember_me: rememberMe,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        user?: User;
        detail?: string;
      };
      if (!res.ok || !data.access_token || !data.user) {
        setAuthError(formatApiError(data, 'Invalid credentials. Please try again.'));
        return;
      }
      setAccessToken(data.access_token);
      pendingUserRef.current = data.user;
      setLoginPassword('');
      setAuthSuccess({ firstName: firstNameOf(data.user.name), isNew: false });
    } catch {
      setAuthError('Could not reach the Kuberix server. Please check your connection.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!regName.trim() || !regEmail.trim() || !regPhone.trim()) {
      setAuthError('Please fill in your full name, phone number, and email.');
      return;
    }
    const pwErr = validatePasswordRule(regPassword);
    if (pwErr) {
      setAuthError(pwErr);
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (!agreeTerms) {
      setAuthError('Please agree to the Terms & Privacy Notice to continue.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          email: regEmail.trim(),
          phone: regPhone.trim(),
          password: regPassword,
          remember_me: rememberMe,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        user?: User;
        detail?: string;
      };
      if (!res.ok || !data.access_token || !data.user) {
        setAuthError(formatApiError(data, 'Unable to create account.'));
        return;
      }
      setAccessToken(data.access_token);
      pendingUserRef.current = data.user;
      setRegPassword('');
      setRegConfirmPassword('');
      setAuthSuccess({ firstName: firstNameOf(data.user.name), isNew: true });
    } catch {
      setAuthError('Could not reach the Kuberix server. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleForgotSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAuthError('');
    if (!forgotIdentifier.trim()) {
      setAuthError('Enter your registered email ID or phone number.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        masked_email?: string;
        message?: string;
        detail?: string;
      };
      if (!res.ok) {
        setAuthError(formatApiError(data, 'Could not send reset code.'));
        return;
      }
      setForgotMaskedEmail(data.masked_email || 'your registered email');
      setForgotStep('verify');
      showToast(data.message || 'If an account matches, a 6-digit code was sent.');
    } catch {
      setAuthError('Unable to reach server. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!/^\d{6}$/.test(forgotOtp.trim())) {
      setAuthError('Enter the 6-digit reset code.');
      return;
    }
    const pwErr = validatePasswordRule(forgotNewPassword);
    if (pwErr) {
      setAuthError(pwErr);
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setAuthError('New passwords do not match.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          otp: forgotOtp.trim(),
          new_password: forgotNewPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; detail?: string };
      if (!res.ok) {
        setAuthError(formatApiError(data, 'Invalid or expired reset code.'));
        return;
      }
      setForgotOtp('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotStep('request');
      setAuthView('login');
      showToast('Password updated. Sign in with your new password.');
    } catch {
      setAuthError('Unable to reset password right now.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    }
    await clearNativeAutoTrack();
    resetClientSession();
    showToast('Signed out securely');
  };

  // Entry Add / Edit / Delete + Undo
  const allExpenseCategories = useMemo(() => {
    const base = [...DEFAULT_EXPENSE_CATEGORIES];
    const seen = new Set(base.map((c) => c.toLowerCase()));
    for (const c of budgetConfig.custom_categories) {
      const clean = titleCaseCategory(c);
      if (!seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        base.push(clean as (typeof DEFAULT_EXPENSE_CATEGORIES)[number]);
      }
    }
    return base;
  }, [budgetConfig.custom_categories]);

  const openAddEntry = (type: 'income' | 'expense') => {
    setQuickChoiceOpen(false);
    setEditingTx(null);
    setEntryModalType(type);
    setEntryAmount('');
    setEntryCategory(type === 'income' ? 'Salary' : allExpenseCategories[0]);
    setEntryDesc('');
    setEntryDate(todayYmd());
  };

  const openEditEntry = (tx: Transaction) => {
    setEditingTx(tx);
    setEntryModalType(tx.type);
    setEntryAmount(String(tx.amount));
    setEntryCategory(tx.title || (tx.type === 'income' ? 'Other' : 'General'));
    setEntryDesc(tx.description === 'No description' || tx.description === 'Income received' ? '' : tx.description);
    setEntryDate((tx.created_at || todayYmd()).slice(0, 10));
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryModalType) return;
    const amount = Number(entryAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Enter a valid amount greater than 0');
      return;
    }
    setSavingEntry(true);
    try {
      const isIncome = entryModalType === 'income';
      const payload = isIncome
        ? {
            amount,
            source: entryCategory.trim() || 'Other',
            note: entryDesc.trim() || null,
            date: entryDate,
          }
        : {
            amount,
            category: entryCategory.trim() || 'General',
            description: entryDesc.trim() || null,
            date: entryDate,
          };

      const url = editingTx
        ? isIncome
          ? `/api/income/${editingTx.id}`
          : `/api/expenses/${editingTx.id}`
        : isIncome
          ? '/api/income/'
          : '/api/expenses/';
      const method = editingTx ? 'PUT' : 'POST';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(formatApiError(err, 'Could not save transaction'));
        return;
      }
      setEntryModalType(null);
      setEditingTx(null);
      await loadLedgerData(undefined, false);
      showToast(
        isBalanceHidden
          ? `${editingTx ? 'Updated' : 'Recorded'} ${entryModalType} (${entryCategory})`
          : `${editingTx ? 'Updated' : 'Recorded'} ${entryModalType}: ${maskCurrency(amount, false)}`,
      );
    } catch {
      showToast('Unable to save transaction right now');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteTx = async (tx: Transaction) => {
    try {
      const url = tx.type === 'income' ? `/api/income/${tx.id}` : `/api/expenses/${tx.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      if (!res || !res.ok) {
        showToast('Could not delete transaction');
        return;
      }
      setConfirmDeleteTxId(null);
      await loadLedgerData(undefined, false);
      // Respect balance-hide in delete/undo toast (#21, #23)
      showToast(
        isBalanceHidden
          ? `Deleted ${tx.title} (${tx.type})`
          : `Deleted ${tx.title} (${maskCurrency(tx.amount, false)})`,
        tx,
      );
    } catch {
      showToast('Unable to delete transaction right now');
    }
  };

  const handleUndoDelete = async () => {
    const tx = toast?.undoTx;
    if (!tx) return;
    setToast(null);
    try {
      const isIncome = tx.type === 'income';
      const url = isIncome ? '/api/income/' : '/api/expenses/';
      const payload = isIncome
        ? {
            amount: tx.amount,
            source: tx.title,
            note: tx.description === 'Income received' ? null : tx.description,
            date: tx.created_at.slice(0, 10),
          }
        : {
            amount: tx.amount,
            category: tx.title,
            description: tx.description === 'No description' ? null : tx.description,
            date: tx.created_at.slice(0, 10),
          };
      const res = await authFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res || !res.ok) {
        showToast('Could not restore deleted transaction');
        return;
      }
      await loadLedgerData(undefined, false);
      showToast('Transaction restored');
    } catch {
      showToast('Unable to restore transaction right now');
    }
  };

  // Budget & Custom Categories Modal (#19, #20)
  const openBudgetModal = () => {
    setBudgetOverallInput(
      budgetConfig.overall_limit !== null && budgetConfig.overall_limit !== undefined
        ? String(budgetConfig.overall_limit)
        : '',
    );
    const catStrings: Record<string, string> = {};
    const keys = Array.from(
      new Set([
        'food',
        'bills',
        'travel',
        'shopping',
        ...budgetConfig.custom_categories.map((c) => c.toLowerCase()),
        ...Object.keys(budgetConfig.category_limits),
      ]),
    );
    for (const k of keys) {
      const val = budgetConfig.category_limits[k];
      catStrings[k] = val !== null && val !== undefined ? String(val) : '';
    }
    setBudgetCatInputs(catStrings);
    setCustomCatsDraft([...budgetConfig.custom_categories]);
    setNewCustomCatInput('');
    setBudgetModalOpen(true);
  };

  const handleAddCustomCategory = () => {
    const cleaned = newCustomCatInput
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9 &_-]/g, '')
      .slice(0, 32);
    if (!cleaned) return;
    if (!customCatsDraft.includes(cleaned)) {
      setCustomCatsDraft((prev) => [...prev, cleaned]);
      setBudgetCatInputs((prev) => ({ ...prev, [cleaned]: prev[cleaned] ?? '' }));
    }
    setNewCustomCatInput('');
  };

  const handleSaveBudgets = async (e: React.FormEvent) => {
    e.preventDefault();
    const parseOptBudget = (raw: string): number | null | 'invalid' => {
      const t = raw.trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) return 'invalid';
      return Math.round(n * 100) / 100;
    };

    const overall = parseOptBudget(budgetOverallInput);
    if (overall === 'invalid') {
      showToast('Overall budget limit must be 0 or greater (or blank to unset)');
      return;
    }

    const nextCatLimits: Record<string, number | null> = {};
    for (const [k, rawVal] of Object.entries(budgetCatInputs)) {
      const parsed = parseOptBudget(rawVal);
      if (parsed === 'invalid') {
        showToast(`Budget for "${k}" must be 0 or greater`);
        return;
      }
      if (parsed !== null) {
        nextCatLimits[k] = parsed;
      }
    }

    setSavingBudget(true);
    try {
      const res = await authFetch('/api/budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overall_limit: overall,
          category_limits: nextCatLimits,
          custom_categories: customCatsDraft,
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as BudgetConfig & { detail?: string };
      if (!res.ok) {
        showToast(formatApiError(body, 'Could not save budgets'));
        return;
      }
      setBudgetConfig({
        overall_limit: body.overall_limit ?? null,
        category_limits: body.category_limits || {},
        custom_categories: Array.isArray(body.custom_categories) ? body.custom_categories : [],
        updated_at: body.updated_at ?? null,
      });
      setBudgetModalOpen(false);
      showToast('Budgets & categories synced to your account');
    } catch {
      showToast('Unable to save budgets right now');
    } finally {
      setSavingBudget(false);
    }
  };

  const toggleBalanceHidden = () => {
    setIsBalanceHidden((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('kuberix_hide_balance', next ? 'true' : 'false');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const applySwUpdate = () => {
    if (swWaitingReg?.waiting) {
      swWaitingReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    window.location.reload();
  };

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (txFilter !== 'all' && tx.type !== txFilter) return false;
      if (!q) return true;
      return (
        tx.title.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.created_at.slice(0, 10).includes(q)
      );
    });
  }, [transactions, txSearch, txFilter]);

  const budgetUsagePct = useMemo(() => {
    if (budgetConfig.overall_limit === null || budgetConfig.overall_limit === undefined) return null;
    if (budgetConfig.overall_limit === 0) {
      return summary.total_expenses > 0 ? 100 : 0;
    }
    return Math.min(100, Math.round((summary.total_expenses / budgetConfig.overall_limit) * 100));
  }, [budgetConfig.overall_limit, summary.total_expenses]);

  const overOverallBudget =
    budgetConfig.overall_limit !== null &&
    budgetConfig.overall_limit !== undefined &&
    summary.total_expenses > budgetConfig.overall_limit;

  const categorySpendMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of summary.expense_categories) {
      map[c.category.toLowerCase()] = c.amount;
    }
    return map;
  }, [summary.expense_categories]);

  const configuredCategoryBudgets = useMemo(
    () =>
      Object.entries(budgetConfig.category_limits).filter(
        ([, val]) => val !== null && val !== undefined,
      ) as Array<[string, number]>,
    [budgetConfig.category_limits],
  );

  // Loading splash while checking HttpOnly refresh cookie
  if (booting) {
    return (
      <div className="boot-screen" aria-busy="true">
        <div className="boot-mark">K</div>
        <p>Restoring your Kuberix ledger…</p>
      </div>
    );
  }

  // Auth screen
  if (!user) {
    return (
      <AuthScreen
        authView={authView}
        setAuthView={setAuthView}
        authError={authError}
        setAuthError={setAuthError}
        authLoading={authLoading}
        loginIdentifier={loginIdentifier}
        setLoginIdentifier={setLoginIdentifier}
        loginPassword={loginPassword}
        setLoginPassword={setLoginPassword}
        showLoginPassword={showLoginPassword}
        setShowLoginPassword={setShowLoginPassword}
        rememberMe={rememberMe}
        setRememberMe={setRememberMe}
        onLogin={handleLogin}
        regName={regName}
        setRegName={setRegName}
        regEmail={regEmail}
        setRegEmail={setRegEmail}
        regPhone={regPhone}
        setRegPhone={setRegPhone}
        regPassword={regPassword}
        setRegPassword={setRegPassword}
        regConfirmPassword={regConfirmPassword}
        setRegConfirmPassword={setRegConfirmPassword}
        showRegPassword={showRegPassword}
        setShowRegPassword={setShowRegPassword}
        showRegConfirmPassword={showRegConfirmPassword}
        setShowRegConfirmPassword={setShowRegConfirmPassword}
        agreeTerms={agreeTerms}
        setAgreeTerms={setAgreeTerms}
        onRegister={handleRegister}
        forgotStep={forgotStep}
        setForgotStep={setForgotStep}
        forgotIdentifier={forgotIdentifier}
        setForgotIdentifier={setForgotIdentifier}
        forgotMaskedEmail={forgotMaskedEmail}
        forgotOtp={forgotOtp}
        setForgotOtp={setForgotOtp}
        forgotNewPassword={forgotNewPassword}
        setForgotNewPassword={setForgotNewPassword}
        forgotConfirmPassword={forgotConfirmPassword}
        setForgotConfirmPassword={setForgotConfirmPassword}
        showForgotPassword={showForgotPassword}
        setShowForgotPassword={setShowForgotPassword}
        showForgotConfirmPassword={showForgotConfirmPassword}
        setShowForgotConfirmPassword={setShowForgotConfirmPassword}
        onForgotSendOtp={handleForgotSendOtp}
        onResetPassword={handleResetPassword}
        onOpenForgot={() => {
          setAuthError('');
          setForgotStep('request');
          setAuthView('forgot');
        }}
        authSuccess={authSuccess}
        onEnter={() => {
          if (pendingUserRef.current) {
            setUser(pendingUserRef.current);
            pendingUserRef.current = null;
            setAuthSuccess(null);
          }
        }}
        onRestart={() => {
          clearAccessToken();
          pendingUserRef.current = null;
          setAuthSuccess(null);
          setAuthView('login');
        }}
        toastMessage={toast?.message ?? null}
        isAndroidNative={androidNative}
        envUrlLocked={envUrlLocked}
        serverUrl={serverUrl}
        setServerUrl={setServerUrl}
        onSaveServerUrl={(e) => {
          e.preventDefault();
          const cleaned = serverUrl.trim().replace(/\/+$/, '');
          if (!isAllowedCustomServerUrl(cleaned)) {
            showToast('Only trusted Kuberix HTTPS origins or local dev hosts are allowed');
            return;
          }
          const saved = setSavedServerUrl(cleaned);
          setServerUrl(saved);
          showToast('Trusted server URL saved');
        }}
        onClearServerUrl={() => {
          clearSavedServerUrl();
          setServerUrl('');
          showToast('Saved server URL cleared');
        }}
      />
    );
  }

  return (
    <div className="app-viewport">
      {/* Offline & SW Update Banners (#25) */}
      {isOffline && (
        <div className="system-banner offline" role="status">
          <WifiOff size={15} />
          <span>You are offline — showing last loaded ledger data.</span>
        </div>
      )}
      {swWaitingReg && (
        <div className="system-banner update" role="status">
          <span>A newer version of Kuberix is ready.</span>
          <button type="button" className="banner-action-btn" onClick={applySwUpdate}>
            Reload Now
          </button>
        </div>
      )}

      {/* Top Header */}
      <header className="app-header">
        <div className="app-header-left">
          <button
            type="button"
            className="header-brand-btn"
            onClick={() => setActiveTab('home')}
            aria-label="Go to Home"
          >
            <span className="header-brand-mark">K</span>
            <div className="header-brand-text">
              <strong>Kuberix</strong>
              <span>Hi, {firstNameOf(user.name)}</span>
            </div>
          </button>

          {/* Desktop Navigation Tabs (#24) */}
          <nav className="desktop-top-nav" aria-label="Primary navigation">
            {(
              [
                ['home', 'Home'],
                ['activity', 'Activity'],
                ['analytics', 'Analytics'],
                ['portfolio', 'Portfolio'],
                ['profile', 'Profile'],
              ] as Array<[AppTab, string]>
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                className={`desktop-nav-btn${activeTab === tab ? ' active' : ''}`}
                onClick={() => setActiveTab(tab)}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="app-header-right">
          <select
            className="month-select"
            aria-label="Filter ledger month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            <option value="all">All Time</option>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="icon-header-btn"
            onClick={toggleBalanceHidden}
            aria-label={isBalanceHidden ? 'Show balances' : 'Hide balances'}
            title={isBalanceHidden ? 'Show balances' : 'Hide balances'}
          >
            {isBalanceHidden ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>

          <button
            type="button"
            className="icon-header-btn"
            onClick={() => void loadLedgerData(selectedMonth, true)}
            disabled={refreshing}
            aria-label="Refresh ledger"
            title="Refresh ledger"
          >
            <RefreshCw size={17} className={refreshing ? 'portfolio-spin' : ''} />
          </button>

          <button
            type="button"
            className="icon-header-btn"
            onClick={() => setAutoTrackOpen(true)}
            aria-label="Open Auto-Track UPI & SMS"
            title="Auto-Track"
          >
            <Bell size={17} />
          </button>

          <button
            type="button"
            className="avatar-header-btn"
            onClick={() => setActiveTab('profile')}
            aria-label="Open profile"
          >
            {profilePhoto ? (
              <img src={profilePhoto} alt={user.name} />
            ) : (
              <span>{(user.name || 'K').charAt(0).toUpperCase()}</span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-content">
        {activeTab === 'home' && (
          <div className="app-page home-page">
            <div className="home-desktop-grid">
              <div className="home-left-col">
                {/* Net Balance Hero Card */}
                <section className="balance-hero-card">
                  <div className="balance-hero-top">
                    <span className="balance-kicker">{formatMonthLabel(selectedMonth)} · Net Balance</span>
                    <button
                      type="button"
                      className="hero-privacy-chip"
                      onClick={toggleBalanceHidden}
                    >
                      {isBalanceHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{isBalanceHidden ? 'Hidden' : 'Visible'}</span>
                    </button>
                  </div>
                  <div className="balance-hero-amount">
                    {maskCurrency(summary.balance, isBalanceHidden)}
                  </div>

                  <div className="ruled-stats-strip">
                    <div className="stat-cell">
                      <span>Income</span>
                      <strong className="amt-in">
                        {maskCurrency(summary.total_income, isBalanceHidden)}
                      </strong>
                    </div>
                    <div className="stat-cell">
                      <span>Expenses</span>
                      <strong className="amt-out">
                        {maskCurrency(summary.total_expenses, isBalanceHidden)}
                      </strong>
                    </div>
                    <div className="stat-cell">
                      <span>Savings</span>
                      <strong>{maskCurrency(summary.savings, isBalanceHidden)}</strong>
                    </div>
                  </div>

                  <div className="action-pair-row">
                    <button
                      type="button"
                      className="ledger-action-btn expense"
                      onClick={() => openAddEntry('expense')}
                    >
                      <Minus size={16} />
                      <span>Add Expense</span>
                    </button>
                    <button
                      type="button"
                      className="ledger-action-btn income"
                      onClick={() => openAddEntry('income')}
                    >
                      <Plus size={16} />
                      <span>Add Income</span>
                    </button>
                  </div>
                </section>

                {/* Quick Tools Strip */}
                <section className="quick-tools-grid" aria-label="Quick tools">
                  <button type="button" className="tool-tile" onClick={() => setVoiceOpen(true)}>
                    <Mic size={17} />
                    <span>Voice Entry</span>
                  </button>
                  <button type="button" className="tool-tile" onClick={() => setImportMode('receipt')}>
                    <Camera size={17} />
                    <span>Scan Receipt</span>
                  </button>
                  <button type="button" className="tool-tile" onClick={() => setImportMode('statement')}>
                    <FileSpreadsheet size={17} />
                    <span>Import CSV/PDF</span>
                  </button>
                  <button type="button" className="tool-tile" onClick={() => setAdvisorOpen(true)}>
                    <MessageSquare size={17} />
                    <span>AI Advisor</span>
                  </button>
                </section>

                {/* Server-Synced Budgets Card (#19, #20) */}
                <section className="section-card budget-card">
                  <div className="section-head-row">
                    <h2>Monthly Budgets</h2>
                    <button type="button" className="ghost-pill-btn" onClick={openBudgetModal}>
                      <SlidersHorizontal size={13} />
                      <span>Configure</span>
                    </button>
                  </div>

                  {budgetConfig.overall_limit === null ? (
                    <div className="empty-budget-box">
                      <p>
                        No monthly budget limit set yet. Configure an overall limit or custom
                        categories to track spending thresholds across devices.
                      </p>
                      <button type="button" className="secondary-action-btn" onClick={openBudgetModal}>
                        Set Budget Limits
                      </button>
                    </div>
                  ) : (
                    <div className="budget-progress-block">
                      <div className="budget-meta-row">
                        <span>Overall Spend</span>
                        <strong>
                          {maskCurrency(summary.total_expenses, isBalanceHidden)} /{' '}
                          {maskCurrency(budgetConfig.overall_limit, isBalanceHidden)}
                        </strong>
                      </div>
                      <div className="budget-bar-track">
                        <div
                          className={`budget-bar-fill${overOverallBudget ? ' over' : ''}`}
                          style={{ width: `${budgetUsagePct ?? 0}%` }}
                        />
                      </div>
                      {overOverallBudget && (
                        <div className="budget-alert-line">
                          <AlertTriangle size={14} />
                          <span>
                            Exceeded limit by{' '}
                            {maskCurrency(
                              summary.total_expenses - budgetConfig.overall_limit,
                              isBalanceHidden,
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {configuredCategoryBudgets.length > 0 && (
                    <div className="category-budget-list">
                      {configuredCategoryBudgets.map(([catKey, limit]) => {
                        const spent = categorySpendMap[catKey.toLowerCase()] || 0;
                        const pct =
                          limit === 0 ? (spent > 0 ? 100 : 0) : Math.min(100, Math.round((spent / limit) * 100));
                        const over = spent > limit;
                        return (
                          <div key={catKey} className="category-budget-item">
                            <div className="budget-meta-row">
                              <span>{titleCaseCategory(catKey)}</span>
                              <strong className={over ? 'amt-out' : ''}>
                                {maskCurrency(spent, isBalanceHidden)} / {maskCurrency(limit, isBalanceHidden)}
                              </strong>
                            </div>
                            <div className="budget-bar-track">
                              <div
                                className={`budget-bar-fill${over ? ' over' : ''}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              <div className="home-right-col">
                {/* Recent Transactions */}
                <section className="section-card recent-card">
                  <div className="section-head-row">
                    <h2>Recent Ledger</h2>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => setActiveTab('activity')}
                    >
                      View all ({totalTxCount})
                    </button>
                  </div>

                  {transactions.length === 0 ? (
                    <p className="empty-state-note">
                      No transactions recorded for {formatMonthLabel(selectedMonth)}. Tap Add
                      Expense or Add Income to begin.
                    </p>
                  ) : (
                    <div className="tx-list">
                      {transactions.slice(0, 8).map((tx) => (
                        <div key={`${tx.type}-${tx.id}`} className="tx-row">
                          <div className="tx-row-main">
                            <strong>{tx.title}</strong>
                            <span>
                              {tx.description} · {formatDate(tx.created_at)}
                            </span>
                          </div>
                          <div className="tx-row-right">
                            <strong className={tx.type === 'income' ? 'amt-in' : 'amt-out'}>
                              {tx.type === 'income' ? '+' : '−'}
                              {maskCurrency(tx.amount, isBalanceHidden)}
                            </strong>
                            <div className="tx-row-actions">
                              <button
                                type="button"
                                className="tx-icon-btn"
                                onClick={() => openEditEntry(tx)}
                                aria-label={`Edit ${tx.title}`}
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="tx-icon-btn danger"
                                onClick={() => void handleDeleteTx(tx)}
                                aria-label={`Delete ${tx.title}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'activity' && (
          <div className="app-page activity-page">
            <div className="page-head-row">
              <div>
                <span className="page-kicker">Unified Ledger</span>
                <h1 className="page-title">
                  Activity ({transactions.length} of {totalTxCount})
                </h1>
              </div>
              <button
                type="button"
                className="ghost-pill-btn"
                onClick={async () => {
                  const res = await downloadTransactionsCsv(
                    selectedMonth === 'all' ? null : selectedMonth,
                  );
                  showToast(
                    res.ok ? 'Full-history CSV downloaded' : res.error || 'CSV export failed',
                  );
                }}
              >
                <Download size={14} />
                <span>Export Full CSV</span>
              </button>
            </div>

            <div className="activity-toolbar">
              <div className="search-box-wrap">
                <Search size={15} />
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search category, note, or YYYY-MM-DD..."
                  aria-label="Search transactions"
                />
              </div>
              <div className="segmented-toggle compact">
                {(['all', 'expense', 'income'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={txFilter === f ? 'active' : ''}
                    onClick={() => setTxFilter(f)}
                  >
                    {f === 'all' ? 'All' : f === 'expense' ? 'Expenses' : 'Income'}
                  </button>
                ))}
              </div>
            </div>

            <section className="section-card">
              {filteredTransactions.length === 0 ? (
                <p className="empty-state-note">No matching transactions found.</p>
              ) : (
                <div className="tx-list">
                  {filteredTransactions.map((tx) => {
                    const key = `${tx.type}:${tx.id}`;
                    const confirming = confirmDeleteTxId === key;
                    return (
                      <div key={key} className="tx-row">
                        <div className="tx-row-main">
                          <strong>{tx.title}</strong>
                          <span>
                            {tx.description} · {formatDate(tx.created_at)}
                          </span>
                        </div>
                        <div className="tx-row-right">
                          <strong className={tx.type === 'income' ? 'amt-in' : 'amt-out'}>
                            {tx.type === 'income' ? '+' : '−'}
                            {maskCurrency(tx.amount, isBalanceHidden)}
                          </strong>
                          <div className="tx-row-actions">
                            {confirming ? (
                              <>
                                <button
                                  type="button"
                                  className="tx-confirm-del"
                                  onClick={() => void handleDeleteTx(tx)}
                                  aria-label={`Confirm delete ${tx.title}`}
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  className="tx-cancel-del"
                                  onClick={() => setConfirmDeleteTxId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="tx-icon-btn"
                                  onClick={() => openEditEntry(tx)}
                                  aria-label={`Edit ${tx.title}`}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="tx-icon-btn danger"
                                  onClick={() => setConfirmDeleteTxId(key)}
                                  aria-label={`Delete ${tx.title}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {hasMoreTx && (
                <div className="load-more-wrap">
                  <button
                    type="button"
                    className="secondary-action-btn"
                    disabled={loadingMoreTx}
                    onClick={() => void handleLoadMoreTransactions()}
                  >
                    {loadingMoreTx
                      ? 'Loading older transactions...'
                      : `Load Older Transactions (${totalTxCount - transactions.length} remaining)`}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'analytics' && (
          <Suspense fallback={<div className="lazy-loading-card">Loading analytics…</div>}>
            <AnalyticsView
              selectedMonth={selectedMonth}
              isBalanceHidden={isBalanceHidden}
              refreshNonce={refreshNonce}
              onShowToast={(m) => showToast(m)}
              onBackHome={() => setActiveTab('home')}
            />
          </Suspense>
        )}

        {activeTab === 'portfolio' && (
          <Suspense fallback={<div className="lazy-loading-card">Loading portfolio…</div>}>
            <PortfolioSection
              monthlyExpenses={summary.total_expenses}
              totalSavings={summary.savings}
              isBalanceHidden={isBalanceHidden}
              onShowToast={(m) => showToast(m)}
              onBackHome={() => setActiveTab('home')}
            />
          </Suspense>
        )}

        {activeTab === 'profile' && (
          <Suspense fallback={<div className="lazy-loading-card">Loading profile…</div>}>
            <ProfileView
              user={user}
              profilePhoto={profilePhoto}
              onUserUpdated={(nextUser, rotatedToken) => {
                if (rotatedToken) {
                  setAccessToken(rotatedToken);
                  if (androidNative) void syncNativeAutoTrack(getAutoTrackEnabledPref(), rotatedToken);
                }
                setUser(nextUser);
              }}
              onTokenRotated={(rotatedToken) => {
                setAccessToken(rotatedToken);
                if (androidNative) void syncNativeAutoTrack(getAutoTrackEnabledPref(), rotatedToken);
              }}
              onPhotoUpdated={(photo) => {
                setProfilePhoto(photo);
                setUser((prev) => (prev ? { ...prev, has_profile_photo: Boolean(photo) } : prev));
              }}
              onLogout={() => void handleLogout()}
              onAccountDeleted={() => {
                void clearNativeAutoTrack();
                resetClientSession();
                showToast('Account and all ledger data permanently deleted');
              }}
              onOpenTerms={() => setTermsOpen(true)}
              onShowToast={(m) => showToast(m)}
              onBackHome={() => setActiveTab('home')}
            />
          </Suspense>
        )}
      </main>

      {/* Mobile Floating Bottom Navigation */}
      <nav className="floating-bottom-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`bottom-nav-tab${activeTab === 'home' ? ' active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          <Home size={19} />
          <span>Home</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-tab${activeTab === 'analytics' ? ' active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          <BarChart3 size={19} />
          <span>Analytics</span>
        </button>
        <button
          type="button"
          className="bottom-nav-fab"
          onClick={() => setQuickChoiceOpen(true)}
          aria-label="Quick add transaction"
        >
          <Plus size={22} />
        </button>
        <button
          type="button"
          className={`bottom-nav-tab${activeTab === 'portfolio' ? ' active' : ''}`}
          onClick={() => setActiveTab('portfolio')}
        >
          <TrendingUp size={19} />
          <span>Portfolio</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-tab${activeTab === 'profile' ? ' active' : ''}`}
          onClick={() => setActiveTab('profile')}
        >
          <UserIcon size={19} />
          <span>Profile</span>
        </button>
      </nav>

      {/* Quick Action Sheet */}
      <ModalDialog
        open={quickChoiceOpen}
        onClose={() => setQuickChoiceOpen(false)}
        title="Quick Record"
      >
        <div className="quick-choice-grid">
          <button type="button" className="quick-choice-btn" onClick={() => openAddEntry('expense')}>
            <Minus size={18} />
            <strong>Add Expense</strong>
            <span>Log UPI, card, or cash spend</span>
          </button>
          <button type="button" className="quick-choice-btn" onClick={() => openAddEntry('income')}>
            <Plus size={18} />
            <strong>Add Income</strong>
            <span>Salary, freelance, or refund</span>
          </button>
          <button
            type="button"
            className="quick-choice-btn"
            onClick={() => {
              setQuickChoiceOpen(false);
              setVoiceOpen(true);
            }}
          >
            <Mic size={18} />
            <strong>Voice / Command</strong>
            <span>Speak or type naturally</span>
          </button>
          <button
            type="button"
            className="quick-choice-btn"
            onClick={() => {
              setQuickChoiceOpen(false);
              setImportMode('receipt');
            }}
          >
            <Camera size={18} />
            <strong>Scan Receipt</strong>
            <span>Extract amount from photo</span>
          </button>
        </div>
      </ModalDialog>

      {/* Add / Edit Transaction Modal (with Date Picker for Backdating #28) */}
      <ModalDialog
        open={entryModalType !== null}
        onClose={() => {
          setEntryModalType(null);
          setEditingTx(null);
        }}
        title={
          editingTx
            ? `Edit ${entryModalType === 'income' ? 'Income' : 'Expense'}`
            : `Add ${entryModalType === 'income' ? 'Income' : 'Expense'}`
        }
        badge={
          <span
            className={`sheet-badge ${entryModalType === 'income' ? 'income-badge' : 'expense-badge'}`}
          >
            {entryModalType === 'income' ? 'Credit' : 'Debit'}
          </span>
        }
      >
        <form className="modal-body-stack" onSubmit={(e) => void handleSaveEntry(e)}>
          <div className="form-grid-2">
            <label className="field-label">
              <span>Amount (INR)</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                className="ledger-input"
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </label>
            <label className="field-label">
              <span>Transaction Date</span>
              <input
                type="date"
                className="ledger-input"
                value={entryDate}
                max={todayYmd()}
                onChange={(e) => setEntryDate(e.target.value)}
                required
              />
            </label>
          </div>

          <label className="field-label">
            <span>{entryModalType === 'income' ? 'Source' : 'Category'}</span>
            <select
              className="ledger-input"
              value={entryCategory}
              onChange={(e) => setEntryCategory(e.target.value)}
            >
              {(entryModalType === 'income' ? INCOME_SOURCES : allExpenseCategories).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            <span>{entryModalType === 'income' ? 'Note (optional)' : 'Description (optional)'}</span>
            <input
              type="text"
              className="ledger-input"
              value={entryDesc}
              onChange={(e) => setEntryDesc(e.target.value)}
              placeholder={
                entryModalType === 'income' ? 'e.g. April payroll or client invoice' : 'e.g. Swiggy dinner'
              }
              maxLength={255}
            />
          </label>

          <button type="submit" className="primary-action-btn" disabled={savingEntry}>
            {savingEntry ? 'Saving...' : editingTx ? 'Save Changes' : 'Record Transaction'}
          </button>
        </form>
      </ModalDialog>

      {/* Server-Synced Budgets & Custom Categories Modal (#19, #20) */}
      <ModalDialog
        open={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        title="Budgets & Custom Categories"
        cardClassName="budget-settings-card"
      >
        <form className="modal-body-stack" onSubmit={(e) => void handleSaveBudgets(e)}>
          <label className="field-label">
            <span>Overall Monthly Limit (INR — leave blank to unset, 0 is preserved)</span>
            <input
              type="number"
              step="1"
              min="0"
              className="ledger-input"
              value={budgetOverallInput}
              onChange={(e) => setBudgetOverallInput(e.target.value)}
              placeholder="e.g. 35000 (or leave blank)"
            />
          </label>

          <div className="budget-cats-grid">
            {Object.entries(budgetCatInputs).map(([key, val]) => (
              <label key={key} className="field-label">
                <span>{titleCaseCategory(key)} Limit</span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  className="ledger-input"
                  value={val}
                  onChange={(e) =>
                    setBudgetCatInputs((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  placeholder="Optional"
                />
              </label>
            ))}
          </div>

          <div className="custom-cat-section">
            <span className="field-label-title">Custom Expense Categories (synced across devices)</span>
            <div className="custom-cat-add-row">
              <input
                type="text"
                className="ledger-input"
                value={newCustomCatInput}
                onChange={(e) => setNewCustomCatInput(e.target.value)}
                placeholder="e.g. Pets, Subscriptions, Fitness"
                maxLength={32}
              />
              <button
                type="button"
                className="secondary-action-btn"
                onClick={handleAddCustomCategory}
              >
                Add
              </button>
            </div>
            {customCatsDraft.length > 0 && (
              <div className="custom-cat-chips">
                {customCatsDraft.map((cat) => (
                  <span key={cat} className="custom-cat-chip">
                    {titleCaseCategory(cat)}
                    <button
                      type="button"
                      aria-label={`Remove ${cat}`}
                      onClick={() => {
                        setCustomCatsDraft((prev) => prev.filter((c) => c !== cat));
                        setBudgetCatInputs((prev) => {
                          const next = { ...prev };
                          delete next[cat];
                          return next;
                        });
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <button type="submit" className="primary-action-btn" disabled={savingBudget}>
            {savingBudget ? 'Syncing...' : 'Save Budgets & Categories'}
          </button>
        </form>
      </ModalDialog>

      {/* Lazy-Loaded Feature Modals */}
      <Suspense fallback={null}>
        {autoTrackOpen && (
          <AutoTrackModal
            open={autoTrackOpen}
            onClose={() => setAutoTrackOpen(false)}
            isBalanceHidden={isBalanceHidden}
            onLedgerChanged={() => void loadLedgerData(undefined, false)}
            onShowToast={(m) => showToast(m)}
          />
        )}
        {advisorOpen && (
          <AdvisorModal
            open={advisorOpen}
            onClose={() => setAdvisorOpen(false)}
            totalIncome={summary.total_income}
            totalExpenses={summary.total_expenses}
            isBalanceHidden={isBalanceHidden}
            onShowToast={(m) => showToast(m)}
          />
        )}
        {voiceOpen && (
          <VoiceModal
            open={voiceOpen}
            onClose={() => setVoiceOpen(false)}
            isBalanceHidden={isBalanceHidden}
            customCategories={budgetConfig.custom_categories}
            onSaved={() => void loadLedgerData(undefined, false)}
            onShowToast={(m) => showToast(m)}
          />
        )}
        {importMode && (
          <ImportModals
            mode={importMode}
            onClose={() => setImportMode(null)}
            isBalanceHidden={isBalanceHidden}
            customCategories={budgetConfig.custom_categories}
            onImported={() => void loadLedgerData(undefined, false)}
            onShowToast={(m) => showToast(m)}
          />
        )}
      </Suspense>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />

      {/* Toast Dock with Undo Support (#21, #23) */}
      {toast && (
        <div className="toast-dock" aria-live="polite">
          <div className="toast-msg">
            <span>{toast.message}</span>
            {toast.undoTx && (
              <button
                type="button"
                className="toast-undo-btn"
                onClick={() => void handleUndoDelete()}
              >
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
