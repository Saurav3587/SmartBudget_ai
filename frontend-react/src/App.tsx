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
  combineWithTimeout,
  createIdempotencyKey,
  fetchScopedAutoTrackToken,
  getAccessToken,
  getAutoTrackToken,
  getAutoTrackTokenExpiresAtMs,
  onAccessTokenChange,
  refreshSession,
  refreshSessionStatus,
  setAccessToken,
  setUnauthorizedHandler,
} from './services/authSession';
import {
  clearAutoTrackPrefs,
  clearNativeAutoTrack,
  clearSavedServerUrl,
  fetchNativeAutoTrackStatus,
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
  buildMonthOptions,
  canonicalCategoryName,
  cleanCategoryInput,
  dedupeCategoryNames,
  currentMonthKey,
  downloadTransactionsCsv,
  firstNameOf,
  formatApiError,
  formatDate,
  formatMonthLabel,
  istDateOf,
  isValidMonthKey,
  maskAmountsInText,
  maskCurrency,
  titleCaseCategory,
  usableCustomCategories,
  todayYmd,
  validatePasswordRule,
  type BudgetConfig,
  type Transaction,
  type User,
} from './utils/format';

// Lazy-loaded feature bundles to keep initial JS light (#25, #35)
const AnalyticsView = lazy(() => import('./components/AnalyticsView'));
const ProfileView = lazy(() => import('./components/ProfileView'));
const AutoTrackModal = lazy(() => import('./components/AutoTrackModal'));
const AdvisorModal = lazy(() => import('./components/AdvisorModal'));
const VoiceModal = lazy(() => import('./components/VoiceModal'));
const ImportModals = lazy(() => import('./components/ImportModals'));

type AppTab = 'home' | 'activity' | 'analytics' | 'invest' | 'profile';

interface DashboardSummary {
  total_income: number;
  total_expenses: number;
  balance: number;
  savings: number;
  expense_categories: Array<{ category: string; amount: number }>;
  all_time_savings?: number;
  current_month_expenses?: number;
  current_month_categories?: Array<{ category: string; amount: number }>;
}

interface ToastState {
  id: number;
  message: string;
  undoTx?: Transaction | null;
  undoToken?: string | null;
  undoIdempotencyKey?: string;
}

const EMPTY_BUDGET: BudgetConfig = {
  overall_limit: null,
  category_limits: {},
  custom_categories: [],
  updated_at: null,
};

export function App() {
  // Boot & auth state (in-memory JWT + HttpOnly refresh cookie — zero localStorage JWT!)
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const currentUserId = user?.user_id ?? null;
  const currentHasProfilePhoto = Boolean(user?.has_profile_photo);
  const [profilePhotoState, setProfilePhotoState] = useState<{ userId: string; photo: string | null } | null>(null);
  const profilePhoto =
    profilePhotoState && user && profilePhotoState.userId === user.user_id
      ? profilePhotoState.photo
      : null;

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
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const toastsRef = useRef<ToastState[]>([]);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const toastIdRef = useRef(0);
  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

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
  const [ledgerStale, setLedgerStale] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [deletingTxKey, setDeletingTxKey] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<number | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const entryIdemKeyRef = useRef<string | null>(null);
  // Activity server-side search/pagination (separate from Home ledger page)
  const [activityTx, setActivityTx] = useState<Transaction[] | null>(null);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityLoadedKey, setActivityLoadedKey] = useState<string | null>(null);
  const activitySeqRef = useRef(0);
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

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    toastTimersRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleToastDismiss = useCallback(
    (id: number, ms: number) => {
      const existing = toastTimersRef.current.get(id);
      if (existing !== undefined) window.clearTimeout(existing);
      toastTimersRef.current.set(
        id,
        window.setTimeout(() => dismissToast(id), ms),
      );
    },
    [dismissToast],
  );

  const pauseToastDismiss = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    toastTimersRef.current.delete(id);
  }, []);

  // Toasts queue/stack: a plain message never swallows a pending Undo, and
  // a second delete never overwrites the first delete's Undo token.
  const showToast = useCallback(
    (message: string, undoTx?: Transaction | null, undoToken?: string | null) => {
      // Dedupe identical plain toasts: refresh the existing one's timer
      // instead of stacking copies that cover page controls.
      if (!undoTx) {
        const existing = toastsRef.current.find((t) => !t.undoTx && t.message === message);
        if (existing) {
          scheduleToastDismiss(existing.id, 3500);
          return existing.id;
        }
      }
      toastIdRef.current += 1;
      const next: ToastState = {
        id: toastIdRef.current,
        message,
        undoTx: undoTx ?? null,
        undoToken: undoToken ?? null,
        undoIdempotencyKey: undoTx ? createIdempotencyKey() : undefined,
      };
      setToasts((prev) => {
        // Cap plain toasts, but never drop a pending Undo to make room.
        const undos = prev.filter((t) => t.undoTx);
        // At most 2 plain toasts visible; Undo toasts are never dropped.
        const plains = prev.filter((t) => !t.undoTx).slice(-1);
        return [...undos, ...plains, next];
      });
      scheduleToastDismiss(next.id, undoTx ? 30000 : 3500);
      return next.id;
    },
    [scheduleToastDismiss],
  );

  const resetClientSession = useCallback(() => {
    clearAccessToken();
    clearLegacyAuthStorage();
    clearAutoTrackPrefs();
    try {
      window.localStorage.removeItem('kuberix_hide_balance');
    } catch {
      // ignore
    }
    setIsBalanceHidden(false);
    setUser(null);
    setProfilePhotoState(null);
    setTxSearch('');
    setTxFilter('all');
    setActivityTx(null);
    setConfirmDeleteTxId(null);
    for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer);
    toastTimersRef.current.clear();
    setToasts([]);
    setSelectedMonth(currentMonthKey());
    setAuthError('');
    setAuthView('login');
    setLoginIdentifier('');
    setLoginPassword('');
    setRememberMe(false);
    setRegName('');
    setRegEmail('');
    setRegPhone('');
    setAgreeTerms(false);
    setForgotIdentifier('');
    setForgotMaskedEmail('');
    setForgotStep('request');
    setRegPassword('');
    setRegConfirmPassword('');
    setForgotOtp('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setQuickChoiceOpen(false);
    setEntryModalType(null);
    setEditingTx(null);
    setBudgetModalOpen(false);
    setAutoTrackOpen(false);
    setAdvisorOpen(false);
    setVoiceOpen(false);
    setImportMode(null);
    setTermsOpen(false);
    setLedgerStale(false);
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
    setUnauthorizedHandler((wipeNative = false) => {
      if (wipeNative) void clearNativeAutoTrack();
      resetClientSession();
      showToast('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [resetClientSession, showToast]);

  const forceAutoTrackRotateRef = useRef(false);
  const autoTrackSyncPromiseRef = useRef<Promise<void> | null>(null);
  const ledgerSeqRef = useRef(0);

  const syncNativeWithScopedToken = useCallback(
    async (forceMint = false) => {
      if (!androidNative) return;
      if (!forceMint && autoTrackSyncPromiseRef.current) {
        await autoTrackSyncPromiseRef.current;
        return;
      }
      const run = (async () => {
        if (!getAutoTrackEnabledPref()) {
          await syncNativeAutoTrack(false, '');
          return;
        }
        // Only mint a scoped Auto-Track token when first setting up, when forced
        // after security rotation, or when <24h remain before expiry — never on
        // routine 60-minute access-token refreshes.
        const REFRESH_WITHIN_MS = 24 * 60 * 60 * 1000;
        if (!forceMint) {
          const memExp = getAutoTrackTokenExpiresAtMs();
          if (getAutoTrackToken() && memExp && memExp - Date.now() > REFRESH_WITHIN_MS) {
            return;
          }
          const nativeStatus = await fetchNativeAutoTrackStatus();
          if (
            nativeStatus?.hasToken &&
            nativeStatus.enabled &&
            typeof nativeStatus.tokenExpiresAtMs === 'number' &&
            nativeStatus.tokenExpiresAtMs - Date.now() > REFRESH_WITHIN_MS
          ) {
            return;
          }
        }
        const token = await fetchScopedAutoTrackToken();
        if (token) {
          await syncNativeAutoTrack(true, token, undefined, getAutoTrackTokenExpiresAtMs() ?? undefined);
        }
      })();
      autoTrackSyncPromiseRef.current = run;
      try {
        await run;
      } finally {
        if (autoTrackSyncPromiseRef.current === run) {
          autoTrackSyncPromiseRef.current = null;
        }
      }
    },
    [androidNative],
  );

  // Sync Android Auto-Track on login/security rotation, clear on logout/session loss.
  useEffect(() => {
    if (!androidNative) return;
    return onAccessTokenChange((token) => {
      const force = forceAutoTrackRotateRef.current;
      forceAutoTrackRotateRef.current = false;
      if (token) void syncNativeWithScopedToken(force);
      else void clearNativeAutoTrack();
    });
  }, [androidNative, syncNativeWithScopedToken]);

  // On returning to the foreground, refresh the short-lived web session token.
  useEffect(() => {
    if (!currentUserId) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshSession();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [currentUserId]);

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
        const refreshed = await refreshSessionStatus();
        if (!active) return;
        if (refreshed.kind === 'unauthenticated') {
          void clearNativeAutoTrack();
          return;
        }
        if (refreshed.kind !== 'ok') return;
        const meRes = await authFetch('/api/auth/me');
        if (!active || !meRes) return;
        if (!meRes.ok) {
          if (meRes.status === 401 || meRes.status === 403 || meRes.status === 404) {
            void clearNativeAutoTrack();
          }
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

  // Lazily fetch profile photo only if user has one. Keyed by user_id and
  // cleared first, so a previous account's photo can never show (or stick
  // after a failed fetch) on account switch.
  useEffect(() => {
    if (!currentUserId || !currentHasProfilePhoto) return;
    const userId = currentUserId;
    let cancelled = false;
    void authFetch('/api/auth/profile-photo').then(async (res) => {
      if (cancelled || !res || !res.ok) return;
      const body = (await res.json()) as { profile_photo?: string | null };
      if (!cancelled) setProfilePhotoState({ userId, photo: body.profile_photo ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, currentHasProfilePhoto]);

  // Fetch dashboard summary, paginated transactions, and server-synced budgets
  const loadLedgerData = useCallback(
    async (monthOverride?: string, showFeedback = false): Promise<boolean> => {
      const seq = ++ledgerSeqRef.current;
      const month = monthOverride ?? selectedMonth;
      if (month !== 'all' && !isValidMonthKey(month)) {
        if (showFeedback) showToast('Invalid month selected');
        return false;
      }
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
        if (seq !== ledgerSeqRef.current) return false;
        if (!dashRes || !txRes || !budgetRes) {
          setLedgerStale(true);
          return false;
        }
        if (!dashRes.ok || !txRes.ok || !budgetRes.ok) {
          // Never claim a refresh that did not fully succeed.
          setLedgerStale(true);
          if (showFeedback) showToast('Could not refresh ledger — showing last loaded data');
          return false;
        }
        const dashData = (await dashRes.json()) as DashboardSummary;
        const txData = (await txRes.json()) as {
          total?: number;
          has_more?: boolean;
          transactions?: Transaction[];
        };
        const budgetData = (await budgetRes.json()) as BudgetConfig;
        if (seq !== ledgerSeqRef.current) return false;

        setSummary({
          total_income: Number(dashData.total_income || 0),
          total_expenses: Number(dashData.total_expenses || 0),
          balance: Number(dashData.balance || 0),
          savings: Number(dashData.savings || 0),
          expense_categories: Array.isArray(dashData.expense_categories)
            ? dashData.expense_categories
            : [],
          all_time_savings:
            dashData.all_time_savings !== undefined ? Number(dashData.all_time_savings) : undefined,
          current_month_expenses:
            dashData.current_month_expenses !== undefined
              ? Number(dashData.current_month_expenses)
              : undefined,
          current_month_categories: Array.isArray(dashData.current_month_categories)
            ? dashData.current_month_categories
            : undefined,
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
        setLedgerStale(false);
        if (showFeedback) showToast('Ledger refreshed');
        return true;
      } catch {
        setLedgerStale(true);
        if (showFeedback) showToast('Unable to reach server — showing last loaded data');
        return false;
      } finally {
        if (seq === ledgerSeqRef.current && showFeedback) setRefreshing(false);
      }
    },
    [selectedMonth, showToast],
  );

  useEffect(() => {
    if (!currentUserId) return;
    const t = window.setTimeout(() => {
      void loadLedgerData(selectedMonth, false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [currentUserId, selectedMonth, loadLedgerData]);

  const activitySearchActive = txSearch.trim().length > 0 || txFilter !== 'all';

  const loadActivityPage = useCallback(
    async (append: boolean) => {
      const seq = ++activitySeqRef.current;
      setActivityLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedMonth !== 'all') params.set('month', selectedMonth);
        const q = txSearch.trim();
        if (q) params.set('q', q);
        if (txFilter !== 'all') params.set('type', txFilter);
        params.set('limit', '250');
        params.set('offset', String(append && activityTx ? activityTx.length : 0));
        const res = await authFetch(`/api/transactions/?${params.toString()}`);
        if (seq !== activitySeqRef.current) return;
        if (!res || !res.ok) {
          showToast('Could not search transactions right now');
          return;
        }
        const data = (await res.json()) as {
          total?: number;
          has_more?: boolean;
          transactions?: Transaction[];
        };
        const chunk = Array.isArray(data.transactions) ? data.transactions : [];
        setActivityTx((prev) => {
          if (!append || !prev) return chunk;
          const seen = new Set(prev.map((t) => `${t.type}:${t.id}`));
          return [...prev, ...chunk.filter((t) => !seen.has(`${t.type}:${t.id}`))];
        });
        setActivityTotal(Number(data.total ?? chunk.length));
        setActivityLoadedKey(`${selectedMonth}|${q}|${txFilter}`);
        setActivityHasMore(Boolean(data.has_more));
      } catch {
        if (seq === activitySeqRef.current) showToast('Unable to search transactions right now');
      } finally {
        if (seq === activitySeqRef.current) setActivityLoading(false);
      }
    },
    // activityTx.length is the append cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedMonth, txSearch, txFilter, showToast, activityTx?.length],
  );

  const refreshAllLedger = useCallback(async () => {
    await loadLedgerData(undefined, false);
    if (activitySearchActive) await loadActivityPage(false);
  }, [loadLedgerData, activitySearchActive, loadActivityPage]);

  // Android native Auto-Track listener
  useEffect(() => {
    if (!currentUserId || !androidNative) return;
    const token = getAccessToken();
    if (token) {
      void syncNativeWithScopedToken();
    }
    let unsubscribe = () => {};
    void subscribeNativeAutoTrackEvents(() => {
      void refreshAllLedger();
      showToast('Auto-Track recorded a new payment');
    }).then((fn) => {
      unsubscribe = fn;
    });
    return () => unsubscribe();
  }, [currentUserId, androidNative, refreshAllLedger, showToast, syncNativeWithScopedToken]);

  // Debounced server-side Activity search (searches full history, not just
  // the first loaded page).
  useEffect(() => {
    if (!currentUserId || activeTab !== 'activity') return;
    if (!activitySearchActive) {
      const clearTimer = window.setTimeout(() => setActivityTx(null), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const timer = window.setTimeout(() => void loadActivityPage(false), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, activeTab, activitySearchActive, selectedMonth, txSearch, txFilter]);

  const handleLoadMoreTransactions = async () => {
    if (activitySearchActive) {
      if (activityLoading || !activityHasMore) return;
      await loadActivityPage(true);
      return;
    }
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
    if (authLoading) return;
    setAuthError('');
    if (!loginIdentifier.trim() || !loginPassword) {
      setAuthError('Enter your email or phone number and password.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        signal: combineWithTimeout(null, 20_000).signal,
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
      forceAutoTrackRotateRef.current = true;
      setAccessToken(data.access_token);
      pendingUserRef.current = data.user;
      setLoginIdentifier('');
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
    if (authLoading) return;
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
        signal: combineWithTimeout(null, 20_000).signal,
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
      forceAutoTrackRotateRef.current = true;
      setAccessToken(data.access_token);
      pendingUserRef.current = data.user;
      setRegName('');
      setRegEmail('');
      setRegPhone('');
      setAgreeTerms(false);
      setRegPassword('');
      setRegConfirmPassword('');
      setAuthSuccess({ firstName: firstNameOf(data.user.name), isNew: true });
    } catch {
      setAuthError('Could not reach the Kuberix server. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleForgotSendOtp = async (e?: React.FormEvent): Promise<boolean> => {
    if (e) e.preventDefault();
    if (authLoading) return false;
    setAuthError('');
    if (!forgotIdentifier.trim()) {
      setAuthError('Enter your registered email ID or phone number.');
      return false;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        signal: combineWithTimeout(null, 20_000).signal,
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
        return false;
      }
      setForgotMaskedEmail(data.masked_email || 'your registered email');
      setForgotStep('verify');
      showToast(data.message || 'If an account matches, a 6-digit code was sent.');
      return true;
    } catch {
      setAuthError('Unable to reach server. Please try again.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authLoading) return;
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
        signal: combineWithTimeout(null, 20_000).signal,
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
    if (loggingOut) return;
    setLoggingOut(true);
    const bearer = getAccessToken();
    const atToken = getAutoTrackToken();
    try {
      const headers: Record<string, string> = {};
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
      if (atToken) headers['Content-Type'] = 'application/json';
      await fetch('/api/auth/logout', {
        signal: combineWithTimeout(null, 10_000).signal,
        method: 'POST',
        credentials: 'include',
        headers,
        ...(atToken ? { body: JSON.stringify({ autotrack_token: atToken }) } : {}),
      });
    } catch {
      // Local cleanup below still runs; server session may need expiry.
    }
    await clearNativeAutoTrack();
    resetClientSession();
    setLoggingOut(false);
    showToast('Signed out');
  };

  // Entry Add / Edit / Delete + Undo
  const allExpenseCategories = useMemo(() => {
    const base = [...DEFAULT_EXPENSE_CATEGORIES];
    const seen = new Set(base.map((c) => c.toLowerCase()));
    for (const c of usableCustomCategories(budgetConfig.custom_categories)) {
      const clean = cleanCategoryInput(c, 40);
      if (!seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        if (clean) base.push(clean as (typeof DEFAULT_EXPENSE_CATEGORIES)[number]);
      }
    }
    return base;
  }, [budgetConfig.custom_categories]);

  const openAddEntry = (type: 'income' | 'expense') => {
    entryIdemKeyRef.current = createIdempotencyKey();
    setQuickChoiceOpen(false);
    setEditingTx(null);
    setEntryModalType(type);
    setEntryAmount('');
    setEntryCategory(type === 'income' ? 'Salary' : allExpenseCategories[0]);
    setEntryDesc('');
    setEntryDate(todayYmd());
  };

  const openEditEntry = (tx: Transaction) => {
    if (isBalanceHidden || tx.amount === null || tx.amount === undefined) {
      showToast('Show balances before editing a transaction amount');
      return;
    }
    entryIdemKeyRef.current = createIdempotencyKey();
    setEditingTx(tx);
    setEntryModalType(tx.type);
    setEntryAmount(tx.amount === null || tx.amount === undefined ? '' : String(tx.amount));
    setEntryCategory(
      canonicalCategoryName(
        tx.title || 'Other',
        tx.type === 'income' ? INCOME_SOURCES : allExpenseCategories,
      ),
    );
    setEntryDesc(
      tx.note ??
        (tx.description === 'No description' || tx.description === 'Income received'
          ? ''
          : tx.description),
    );
    setEntryDate(istDateOf(tx.date || tx.created_at));
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryModalType || savingEntry) return;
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
            source: canonicalCategoryName(entryCategory, INCOME_SOURCES),
            note: entryDesc.trim() || null,
            date: entryDate,
          }
        : {
            amount,
            category: canonicalCategoryName(entryCategory, allExpenseCategories),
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

      if (!entryIdemKeyRef.current) entryIdemKeyRef.current = createIdempotencyKey();
      const res = await authFetch(url, {
        method,
        idempotencyKey: entryIdemKeyRef.current,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(formatApiError(err, 'Could not save transaction'));
        return;
      }
      entryIdemKeyRef.current = null;
      setEntryModalType(null);
      setEditingTx(null);
      await loadLedgerData(undefined, false);
      if (activitySearchActive) void loadActivityPage(false);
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
    const key = `${tx.type}:${tx.id}`;
    if (deletingTxKey) return;
    setDeletingTxKey(key);
    try {
      const url = tx.type === 'income' ? `/api/income/${tx.id}` : `/api/expenses/${tx.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      if (!res || !res.ok) {
        showToast('Could not delete transaction');
        return;
      }
      const deleteBody = (await res.json().catch(() => ({}))) as { undo_token?: string };
      setConfirmDeleteTxId(null);
      await loadLedgerData(undefined, false);
      if (activitySearchActive) void loadActivityPage(false);
      // Respect balance-hide in delete/undo toast (#21, #23)
      showToast(
        isBalanceHidden
          ? `Deleted ${tx.title} (${tx.type})`
          : `Deleted ${tx.title} (${maskCurrency(tx.amount, false)})`,
        tx,
        deleteBody.undo_token ?? null,
      );
    } catch {
      showToast('Unable to delete transaction right now');
    } finally {
      setDeletingTxKey(null);
    }
  };

  const handleUndoDelete = async (item: ToastState) => {
    const tx = item.undoTx;
    if (!tx || undoingId !== null) return;
    const undoKey = item.undoIdempotencyKey;
    const undoToken = item.undoToken;
    setUndoingId(item.id);
    pauseToastDismiss(item.id);
    try {
      if (undoToken) {
        const res = await authFetch('/api/transactions/undo', {
          method: 'POST',
          idempotencyKey: undoKey,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ undo_token: undoToken }),
        });
        if (!res || !res.ok) {
          // Keep this Undo toast (and its token + idempotency key) so a
          // retry replays safely instead of falling back to a duplicate.
          showToast('Could not restore — tap Undo to retry');
          scheduleToastDismiss(item.id, 30000);
          return;
        }
        dismissToast(item.id);
        await loadLedgerData(undefined, false);
        if (activitySearchActive) void loadActivityPage(false);
        showToast('Transaction restored');
        return;
      }
      if (tx.amount === null || tx.amount === undefined) {
        dismissToast(item.id);
        showToast('Undo window expired — show balances and re-add the transaction');
        return;
      }
      const isIncome = tx.type === 'income';
      const url = isIncome ? '/api/income/' : '/api/expenses/';
      const date = istDateOf(tx.date || tx.created_at);
      const note =
        tx.note ??
        (tx.description === 'Income received' || tx.description === 'No description'
          ? null
          : tx.description);
      const linkage = {
        ...(tx.notification_id != null ? { restore_notification_id: tx.notification_id } : {}),
      };
      const payload = isIncome
        ? { amount: tx.amount, source: tx.source || tx.title, note, date, ...linkage }
        : {
            amount: tx.amount,
            category: tx.category || tx.title,
            description: note,
            date,
            ...linkage,
          };
      const res = await authFetch(url, {
        method: 'POST',
        idempotencyKey: undoKey,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res || !res.ok) {
        showToast('Could not restore — tap Undo to retry');
        scheduleToastDismiss(item.id, 30000);
        return;
      }
      dismissToast(item.id);
      await loadLedgerData(undefined, false);
      if (activitySearchActive) void loadActivityPage(false);
      showToast('Transaction restored');
    } catch {
      // Network error: retain token + idempotency key on the same toast.
      showToast('Unable to restore — tap Undo to retry');
      scheduleToastDismiss(item.id, 30000);
    } finally {
      setUndoingId(null);
    }
  };

  // Budget & Custom Categories Modal (#19, #20)
  const openBudgetModal = () => {
    if (isBalanceHidden) {
      showToast('Show balances before editing budget limits');
      return;
    }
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
        'health',
        'entertainment',
        'education',
        'other',
        ...usableCustomCategories(budgetConfig.custom_categories).map((c) => cleanCategoryInput(c, 40)),
        ...usableCustomCategories(Object.keys(budgetConfig.category_limits)),
      ]),
    );
    for (const k of keys) {
      const val = budgetConfig.category_limits[k];
      catStrings[k] = val !== null && val !== undefined ? String(val) : '';
    }
    setBudgetCatInputs(catStrings);
    setCustomCatsDraft(usableCustomCategories(budgetConfig.custom_categories));
    setNewCustomCatInput('');
    setBudgetModalOpen(true);
  };

  const handleAddCustomCategory = () => {
    // Preserve Hindi/Unicode category names exactly as typed.
    const cleaned = cleanCategoryInput(newCustomCatInput, 32);
    if (!cleaned) return;
    if (!customCatsDraft.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      setCustomCatsDraft((prev) => [...prev, cleaned]);
      setBudgetCatInputs((prev) => ({ ...prev, [cleaned]: prev[cleaned] ?? '' }));
    }
    setNewCustomCatInput('');
  };

  const handleSaveBudgets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBudget) return;
    if (isBalanceHidden) {
      showToast('Show balances before editing budget limits');
      setBudgetModalOpen(false);
      return;
    }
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
      const returnedCats = Array.isArray(body.custom_categories) ? body.custom_categories : [];
      const dropped = customCatsDraft.filter(
        (c) => !returnedCats.some((r) => r.toLowerCase() === c.toLowerCase()),
      );
      showToast(
        dropped.length > 0
          ? `Budgets saved, but the server did not keep: ${dropped.join(', ')}`
          : 'Budgets & categories synced to your account',
      );
    } catch {
      showToast('Unable to save budgets right now');
    } finally {
      setSavingBudget(false);
    }
  };

  const toggleBalanceHidden = () => {
    const next = !isBalanceHidden;
    try {
      window.localStorage.setItem('kuberix_hide_balance', next ? 'true' : 'false');
    } catch {
      // ignore
    }
    setIsBalanceHidden(next);
    if (next) setBudgetModalOpen(false);
    // Refetch so the API suppression header takes effect (amounts leave the wire).
    void loadLedgerData(undefined, false);
  };

  const applySwUpdate = () => {
    const waiting = swWaitingReg?.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }
    let reloaded = false;
    const reloadOnce = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker?.addEventListener('controllerchange', reloadOnce, { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' });
    window.setTimeout(reloadOnce, 3000); // fallback if controllerchange never fires
  };

  // Screen-reader labels distinguish same-category entries by
  // description, date and (unless hidden) amount.
  const txActionLabel = (action: string, tx: Transaction): string => {
    const desc = (tx.description || '').trim();
    const parts = [
      `${action} ${titleCaseCategory(tx.title || tx.type)}`,
      desc && desc !== 'No description' && desc !== 'Income received'
        ? isBalanceHidden
          ? maskAmountsInText(desc)
          : desc
        : null,
      formatDate(tx.created_at),
      isBalanceHidden ? null : maskCurrency(tx.amount, false),
    ].filter(Boolean);
    return parts.join(', ');
  };

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    const source = activitySearchActive && activityTx ? activityTx : transactions;
    return source.filter((tx) => {
      if (txFilter !== 'all' && tx.type !== txFilter) return false;
      if (!q) return true;
      return (
        tx.title.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        String(tx.amount).includes(q) ||
        istDateOf(tx.created_at).includes(q)
      );
    });
  }, [transactions, activityTx, activitySearchActive, txSearch, txFilter]);

  const budgetExpenses =
    selectedMonth === 'all'
      ? (summary.current_month_expenses ?? summary.total_expenses)
      : summary.total_expenses;

  const budgetCategories =
    selectedMonth === 'all'
      ? (summary.current_month_categories ?? summary.expense_categories)
      : summary.expense_categories;

  const budgetUsagePct = useMemo(() => {
    if (budgetConfig.overall_limit === null || budgetConfig.overall_limit === undefined) return null;
    if (budgetConfig.overall_limit === 0) {
      return budgetExpenses > 0 ? 100 : 0;
    }
    return Math.min(100, Math.round((budgetExpenses / budgetConfig.overall_limit) * 100));
  }, [budgetConfig.overall_limit, budgetExpenses]);

  const overOverallBudget =
    budgetConfig.overall_limit !== null &&
    budgetConfig.overall_limit !== undefined &&
    budgetExpenses > budgetConfig.overall_limit;

  const categorySpendMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of budgetCategories) {
      const key = c.category.toLowerCase();
      map[key] = (map[key] || 0) + c.amount;
    }
    return map;
  }, [budgetCategories]);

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
          void handleLogout();
        }}
        toastMessage={toasts.length ? toasts[toasts.length - 1].message : null}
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
          <button
            type="button"
            className="banner-action-btn"
            onClick={() => setSwWaitingReg(null)}
          >
            Later
          </button>
        </div>
      )}
      {ledgerStale && !isOffline && (
        <div className="system-banner offline" role="status">
          <span>Showing last loaded data — the latest refresh did not complete.</span>
          <button
            type="button"
            className="banner-action-btn"
            onClick={() => void loadLedgerData(selectedMonth, true)}
          >
            Retry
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
            <span className="header-brand-mark">
              <img src="/kuberix-mark.png" alt="" draggable={false} />
            </span>
            <div className="header-brand-text">
              <strong>
                kuber<b>ix</b>
              </strong>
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
                ['invest', 'Invest'],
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
            onChange={(e) => {
              const next = e.target.value;
              if (next === 'all' || isValidMonthKey(next)) setSelectedMonth(next);
            }}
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
                    <h2>
                      {selectedMonth === 'all'
                        ? 'Monthly Budgets (This Month)'
                        : `Monthly Budgets · ${formatMonthLabel(selectedMonth)}`}
                    </h2>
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
                          {maskCurrency(budgetExpenses, isBalanceHidden)} /{' '}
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
                              budgetExpenses - budgetConfig.overall_limit,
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
                            <strong>{isBalanceHidden ? maskAmountsInText(tx.title) : tx.title}</strong>
                            <span>
                              {isBalanceHidden ? maskAmountsInText(tx.description) : tx.description} · {formatDate(tx.created_at)}
                            </span>
                          </div>
                          <div className="tx-row-right">
                            <strong className={tx.type === 'income' ? 'amt-in' : 'amt-out'}>
                              {tx.type === 'income' ? '+' : '−'}
                              {maskCurrency(tx.amount, isBalanceHidden)}
                            </strong>
                            <div className="tx-row-actions">
                              {confirmDeleteTxId === `${tx.type}:${tx.id}` ? (
                                <>
                                  <button
                                    type="button"
                                    className="tx-confirm-del"
                                    disabled={deletingTxKey !== null}
                                    onClick={() => void handleDeleteTx(tx)}
                                    aria-label={txActionLabel('Confirm delete', tx)}
                                  >
                                    {deletingTxKey === `${tx.type}:${tx.id}` ? 'Deleting…' : 'Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    className="tx-cancel-del"
                                    disabled={deletingTxKey !== null}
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
                                    aria-label={txActionLabel('Edit', tx)}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="tx-icon-btn danger"
                                    onClick={() => setConfirmDeleteTxId(`${tx.type}:${tx.id}`)}
                                    aria-label={txActionLabel('Delete', tx)}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </>
                              )}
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
                  Activity (
                  {activitySearchActive
                    ? activityLoadedKey ===
                      `${selectedMonth}|${txSearch.trim()}|${txFilter}`
                      ? `${filteredTransactions.length} of ${Math.max(activityTotal, filteredTransactions.length)} matching`
                      : `${filteredTransactions.length} matching`
                    : `${transactions.length} of ${totalTxCount}`}
                  )
                </h1>
              </div>
              <button
                type="button"
                className="ghost-pill-btn"
                disabled={exportingCsv}
                onClick={async () => {
                  if (exportingCsv) return;
                  if (isBalanceHidden) {
                    showToast('Show balances before exporting — a hidden export would have blank amounts');
                    return;
                  }
                  setExportingCsv(true);
                  const res = await downloadTransactionsCsv(
                    selectedMonth === 'all' ? null : selectedMonth,
                  );
                  setExportingCsv(false);
                  showToast(
                    res.ok
                      ? selectedMonth === 'all'
                        ? 'Full-history CSV downloaded'
                        : `${formatMonthLabel(selectedMonth)} CSV downloaded`
                      : res.error || 'CSV export failed',
                  );
                }}
              >
                <Download size={14} />
                <span>
                  {exportingCsv
                    ? 'Exporting…'
                    : selectedMonth === 'all'
                      ? 'Export Full CSV'
                      : `Export ${formatMonthLabel(selectedMonth)} CSV`}
                </span>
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
              {activityLoading && filteredTransactions.length === 0 ? (
                <p className="empty-state-note">Searching your full history…</p>
              ) : filteredTransactions.length === 0 ? (
                <p className="empty-state-note">No matching transactions found.</p>
              ) : (
                <div className="tx-list">
                  {filteredTransactions.map((tx) => {
                    const key = `${tx.type}:${tx.id}`;
                    const confirming = confirmDeleteTxId === key;
                    return (
                      <div key={key} className="tx-row">
                        <div className="tx-row-main">
                          <strong>{isBalanceHidden ? maskAmountsInText(tx.title) : tx.title}</strong>
                          <span>
                            {isBalanceHidden ? maskAmountsInText(tx.description) : tx.description} ·{' '}
                            {formatDate(tx.created_at)}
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
                                  disabled={deletingTxKey !== null}
                                  onClick={() => void handleDeleteTx(tx)}
                                  aria-label={txActionLabel('Confirm delete', tx)}
                                >
                                  {deletingTxKey === key ? 'Deleting…' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  className="tx-cancel-del"
                                  disabled={deletingTxKey !== null}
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
                                  aria-label={txActionLabel('Edit', tx)}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="tx-icon-btn danger"
                                  onClick={() => setConfirmDeleteTxId(key)}
                                  aria-label={txActionLabel('Delete', tx)}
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

              {(activitySearchActive ? activityHasMore : hasMoreTx) && (
                <div className="load-more-wrap">
                  <button
                    type="button"
                    className="secondary-action-btn"
                    disabled={loadingMoreTx || activityLoading}
                    onClick={() => void handleLoadMoreTransactions()}
                  >
                    {loadingMoreTx || activityLoading
                      ? 'Loading older transactions...'
                      : activitySearchActive
                        ? `Load More Matches (${Math.max(0, activityTotal - filteredTransactions.length)} remaining)`
                        : `Load Older Transactions (${Math.max(0, totalTxCount - transactions.length)} remaining)`}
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

        {activeTab === 'invest' && (
          <div className="app-page invest-page">
            <section className="section-card invest-coming-soon-card" aria-labelledby="invest-heading">
              <span className="coming-soon-badge">Coming Soon</span>
              <div className="invest-hero-icon" aria-hidden="true">
                <TrendingUp size={24} strokeWidth={1.75} />
              </div>
              <h1 id="invest-heading" className="invest-title">Investments</h1>
              <p className="invest-subtitle">
                Investment tracking is coming soon to Kuberix.
              </p>
            </section>

            <button type="button" className="back-dashboard-btn" onClick={() => setActiveTab('home')}>
              Back to Home
            </button>
          </div>
        )}

        {activeTab === 'profile' && (
          <Suspense fallback={<div className="lazy-loading-card">Loading profile…</div>}>
            <ProfileView
              isBalanceHidden={isBalanceHidden}
              user={user}
              profilePhoto={profilePhoto}
              onUserUpdated={(nextUser, rotatedToken) => {
                if (rotatedToken && rotatedToken !== getAccessToken()) {
                  forceAutoTrackRotateRef.current = true;
                  setAccessToken(rotatedToken);
                }
                setUser(nextUser);
              }}
              onTokenRotated={(rotatedToken) => {
                if (rotatedToken && rotatedToken !== getAccessToken()) {
                  forceAutoTrackRotateRef.current = true;
                  setAccessToken(rotatedToken);
                }
              }}
              onPhotoUpdated={(photo) => {
                setProfilePhotoState({ userId: user.user_id, photo });
                setUser((prev) => (prev ? { ...prev, has_profile_photo: Boolean(photo) } : prev));
              }}
              onLogout={() => void handleLogout()}
              onAllSessionsRevoked={() => {
                void clearNativeAutoTrack();
                resetClientSession();
                showToast('All active sessions signed out');
              }}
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
          className={`bottom-nav-tab${activeTab === 'invest' ? ' active' : ''}`}
          onClick={() => setActiveTab('invest')}
        >
          <TrendingUp size={19} />
          <span>Invest</span>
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
                onChange={(e) => { entryIdemKeyRef.current = null; setEntryAmount(e.target.value); }}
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
                onChange={(e) => { entryIdemKeyRef.current = null; setEntryDate(e.target.value); }}
                required
              />
            </label>
          </div>

          <label className="field-label">
            <span>{entryModalType === 'income' ? 'Source' : 'Category'}</span>
            <select
              className="ledger-input"
              value={entryCategory}
              onChange={(e) => { entryIdemKeyRef.current = null; setEntryCategory(e.target.value); }}
            >
              {dedupeCategoryNames([
                ...(entryModalType === 'income' ? INCOME_SOURCES : allExpenseCategories),
                entryCategory,
              ]).map((opt) => (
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
              onChange={(e) => { entryIdemKeyRef.current = null; setEntryDesc(e.target.value); }}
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
              step="0.01"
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
                  step="0.01"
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
                          for (const k of Object.keys(next)) {
                            if (k.toLowerCase() === cat.toLowerCase()) delete next[k];
                          }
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
            onLedgerChanged={() => void refreshAllLedger()}
            onShowToast={(m) => showToast(m)}
          />
        )}
        {advisorOpen && (
          <AdvisorModal
            open={advisorOpen}
            onClose={() => setAdvisorOpen(false)}
            selectedMonth={selectedMonth}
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
            customCategories={usableCustomCategories(budgetConfig.custom_categories)}
            onSaved={() => void refreshAllLedger()}
            onShowToast={(m) => showToast(m)}
          />
        )}
        {importMode && (
          <ImportModals
            key={importMode}
            mode={importMode}
            onClose={() => setImportMode(null)}
            isBalanceHidden={isBalanceHidden}
            customCategories={usableCustomCategories(budgetConfig.custom_categories)}
            onImported={() => void refreshAllLedger()}
            onShowToast={(m) => showToast(m)}
          />
        )}
      </Suspense>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />

      {/* Toast Dock with Undo Support (#21, #23) — queued/stacked */}
      {toasts.length > 0 && (
        <div className="toast-dock">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="toast-msg"
              role="status"
              aria-live="polite"
              onMouseEnter={() => pauseToastDismiss(toast.id)}
              onMouseLeave={() => scheduleToastDismiss(toast.id, toast.undoTx ? 15000 : 3500)}
              onFocus={() => pauseToastDismiss(toast.id)}
              onBlur={() => scheduleToastDismiss(toast.id, toast.undoTx ? 15000 : 3500)}
            >
              <span>{toast.message}</span>
              {toast.undoTx && (
                <button
                  type="button"
                  className="toast-undo-btn"
                  disabled={undoingId !== null}
                  autoFocus
                  onClick={() => void handleUndoDelete(toast)}
                >
                  {undoingId === toast.id ? 'Restoring…' : 'Undo'}
                </button>
              )}
              <button
                type="button"
                className="toast-undo-btn"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
