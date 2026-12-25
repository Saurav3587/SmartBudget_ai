import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  FileSpreadsheet,
  Sparkles,
  TriangleExclamationPoint,
  WifiOff,
} from 'lucide-react';
import AdvisorModal from './components/AdvisorModal';
import AuthScreen from './components/AuthScreen';
import AutoTrackModal from './components/AutoTrackModal';
import BottomNav from './components/BottomNav';
import BudgetModal from './components/BudgetModal';
import EntryModal from './components/EntryModal';
import ImportModals from './components/ImportModals';
import ModalDialog from './components/Modal';
import MonthPickerModal from './components/MonthPickerModal';
import { TxSheet } from './components/MonthAndTxSheets';
import Splash, { BootScreen, hasSeenSplash } from './components/Splash';
import TermsModal from './components/TermsModal';
import ToastDock, { type ToastItem } from './components/ToastDock';
import VoiceModal from './components/VoiceModal';
import ActivityScreen from './screens/ActivityScreen';
import AnalyticsScreen from './screens/AnalyticsScreen';
import HomeScreen, { type QuickAction } from './screens/HomeScreen';
import ProfileScreen from './screens/ProfileScreen';
import type {
  BudgetState,
  DashboardSummary,
  ImportMode,
  InsightItem,
  InsightsPayload,
  SummaryState,
  TabKey,
  TransactionPage,
} from './lib/types';
import {
  authFetch,
  clearAccessToken,
  clearAutoTrackToken,
  combineWithTimeout,
  createIdempotencyKey,
  fetchScopedAutoTrackToken,
  getAccessToken,
  getAutoTrackToken,
  getAutoTrackTokenExpiresAtMs,
  onAccessTokenChange,
  refreshSession,
  refreshSessionStatus,
  setUnauthorizedHandler,
} from './services/authSession';
import {
  clearNativeAutoTrack,
  clearSavedServerUrl,
  getSavedServerUrl,
  isAllowedCustomServerUrl,
  isAndroidNative,
  setSavedServerUrl,
  subscribeNativeAutoTrackEvents,
  syncNativeAutoTrack,
} from './services/autoTrack';
import {
  currentMonthKey,
  firstNameOf,
  formatMonthLabel,
  isValidMonthKey,
  istDateOf,
  maskCurrency,
  type Transaction,
  type User,
} from './utils/format';

const HIDE_KEY = 'kuberix_hide_balance';

const EMPTY_SUMMARY: SummaryState = {
  total_income: 0,
  total_expenses: 0,
  balance: 0,
  savings: 0,
  expense_categories: [],
};

const EMPTY_BUDGET: BudgetState = {
  overall_limit: null,
  category_limits: {},
  custom_categories: [],
  updated_at: null,
};

interface ToastOptions {
  undoToken?: string | null;
  undoFallbackTx?: Transaction | null;
}

interface ToastTimer {
  timer: number | null;
  remaining: number;
  due: number;
}

function readHidePref(): boolean {
  try {
    return window.localStorage.getItem(HIDE_KEY) === 'true';
  } catch {
    return false;
  }
}

function monthInitials(name?: string | null): string {
  const initial = (name || 'K').trim().charAt(0);
  return initial ? initial.toUpperCase() : 'K';
}

export default function App() {
  /* ----------------------------- boot & session ----------------------------- */
  const [showSplash, setShowSplash] = useState<boolean>(() => !hasSeenSplash());
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  /* ----------------------------- navigation & ledger ----------------------------- */
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthKey());
  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(() => readHidePref());
  const [summary, setSummary] = useState<SummaryState>(EMPTY_SUMMARY);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalTxCount, setTotalTxCount] = useState(0);
  const [budget, setBudget] = useState<BudgetState>(EMPTY_BUDGET);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ledgerStale, setLedgerStale] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [insights, setInsights] = useState<InsightItem[]>([]);

  /* ----------------------------- system state ----------------------------- */
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [swWaitingReg, setSwWaitingReg] = useState<ServiceWorkerRegistration | null>(null);
  const [serverUrl, setServerUrl] = useState<string>(() => getSavedServerUrl());

  /* ----------------------------- modals ----------------------------- */
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const [entryModal, setEntryModal] = useState<{
    type: 'income' | 'expense';
    editing: Transaction | null;
  } | null>(null);
  const [txSheet, setTxSheet] = useState<Transaction | null>(null);
  const [monthOpen, setMonthOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>(null);
  const [autoTrackOpen, setAutoTrackOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);

  /* ----------------------------- toasts ----------------------------- */
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, ToastTimer>>(new Map());

  const scheduleToastDismiss = useCallback((id: number, ms: number) => {
    const map = toastTimersRef.current;
    const existing = map.get(id);
    if (existing?.timer != null) window.clearTimeout(existing.timer);
    const remaining = Math.max(0, ms);
    const timer = window.setTimeout(() => {
      map.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, remaining);
    map.set(id, { timer, remaining, due: Date.now() + remaining });
  }, []);

  const dismissToast = useCallback((id: number) => {
    const map = toastTimersRef.current;
    const existing = map.get(id);
    if (existing?.timer != null) window.clearTimeout(existing.timer);
    map.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, options?: ToastOptions) => {
      const id = ++toastIdRef.current;
      const hasUndo = Boolean(options?.undoToken) || Boolean(options?.undoFallbackTx);
      const item: ToastItem = {
        id,
        message,
        undoToken: options?.undoToken ?? null,
        undoFallbackTx: options?.undoFallbackTx ?? null,
        undoIdemKey: hasUndo ? createIdempotencyKey() : undefined,
      };
      setToasts((prev) => [...prev.slice(-2), item]);
      scheduleToastDismiss(id, hasUndo ? 7000 : 4200);
    },
    [scheduleToastDismiss],
  );

  const pauseToast = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (!entry || entry.timer == null) return;
    window.clearTimeout(entry.timer);
    entry.timer = null;
    entry.remaining = Math.max(0, entry.due - Date.now());
  }, []);

  const resumeToast = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry || entry.timer != null) return;
      scheduleToastDismiss(id, entry.remaining);
    },
    [scheduleToastDismiss],
  );

  useEffect(() => {
    const map = toastTimersRef.current;
    return () => {
      map.forEach((entry) => {
        if (entry.timer != null) window.clearTimeout(entry.timer);
      });
      map.clear();
    };
  }, []);

  /* ----------------------------- session reset ----------------------------- */
  const resetToAuth = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setProfilePhoto(null);
    setActiveTab('home');
    setSelectedMonth(currentMonthKey());
    setSummary(EMPTY_SUMMARY);
    setTransactions([]);
    setTotalTxCount(0);
    setBudget(EMPTY_BUDGET);
    setInsights([]);
    setHasLoaded(false);
    setLedgerStale(false);
    setLedgerLoading(false);
    setRefreshing(false);
    setAddChoiceOpen(false);
    setEntryModal(null);
    setTxSheet(null);
    setMonthOpen(false);
    setBudgetOpen(false);
    setAdvisorOpen(false);
    setVoiceOpen(false);
    setImportMode(null);
    setAutoTrackOpen(false);
  }, []);

  /* ----------------------------- boot from refresh cookie ----------------------------- */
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
        const me = (await meRes.json().catch(() => null)) as User | null;
        if (active && me && me.user_id) setUser(me);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /* ----------------------------- global 401 handling ----------------------------- */
  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetToAuth();
      void clearNativeAutoTrack();
      showToast('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [resetToAuth, showToast]);

  /* ----------------------------- online / SW update listeners ----------------------------- */
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onSwUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ registration?: ServiceWorkerRegistration }>).detail;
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

  const acceptSwUpdate = () => {
    const waiting = swWaitingReg?.waiting;
    if (!waiting) {
      setSwWaitingReg(null);
      return;
    }
    let reloaded = false;
    const reload = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
    }
    waiting.postMessage({ type: 'SKIP_WAITING' });
    window.setTimeout(reload, 1600);
  };

  /* ----------------------------- lazy profile photo ----------------------------- */
  const userId = user?.user_id ?? null;
  const userHasPhoto = Boolean(user?.has_profile_photo);

  useEffect(() => {
    if (!userId || !userHasPhoto) return;
    let cancelled = false;
    void authFetch('/api/auth/profile-photo')
      .then(async (res) => {
        if (cancelled || !res || !res.ok) return;
        const body = (await res.json().catch(() => null)) as { profile_photo?: string | null } | null;
        if (!cancelled && body?.profile_photo) setProfilePhoto(body.profile_photo);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, userHasPhoto]);

  /* ----------------------------- ledger loading ----------------------------- */
  const ledgerSeqRef = useRef(0);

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
      else setLedgerLoading(true);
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
          setLedgerStale(true);
          if (showFeedback) showToast('Could not refresh ledger — showing last loaded data');
          return false;
        }
        const dashData = (await dashRes.json().catch(() => ({}))) as DashboardSummary;
        const txData = (await txRes.json().catch(() => ({}))) as TransactionPage;
        const budgetData = (await budgetRes.json().catch(() => ({}))) as Partial<BudgetState>;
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
            dashData.all_time_savings !== undefined && dashData.all_time_savings !== null
              ? Number(dashData.all_time_savings)
              : undefined,
          current_month_expenses:
            dashData.current_month_expenses !== undefined && dashData.current_month_expenses !== null
              ? Number(dashData.current_month_expenses)
              : undefined,
          current_month_categories: Array.isArray(dashData.current_month_categories)
            ? dashData.current_month_categories
            : undefined,
        });
        setTransactions(Array.isArray(txData.transactions) ? txData.transactions : []);
        setTotalTxCount(Number(txData.total ?? (txData.transactions?.length ?? 0)));
        setBudget({
          overall_limit: budgetData.overall_limit ?? null,
          category_limits: budgetData.category_limits || {},
          custom_categories: Array.isArray(budgetData.custom_categories)
            ? budgetData.custom_categories
            : [],
          updated_at: budgetData.updated_at ?? null,
        });
        setRefreshNonce((n) => n + 1);
        setLedgerStale(false);
        setHasLoaded(true);
        if (showFeedback) showToast('Ledger refreshed');
        return true;
      } catch {
        if (seq !== ledgerSeqRef.current) return false;
        setLedgerStale(true);
        if (showFeedback) showToast('Unable to reach server — showing last loaded data');
        return false;
      } finally {
        if (seq === ledgerSeqRef.current) {
          if (showFeedback) setRefreshing(false);
          else setLedgerLoading(false);
        }
      }
    },
    [selectedMonth, showToast],
  );

  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => void loadLedgerData(selectedMonth, false), 0);
    return () => window.clearTimeout(timer);
  }, [userId, selectedMonth, isBalanceHidden, loadLedgerData]);

  /* ----------------------------- insights ----------------------------- */
  useEffect(() => {
    if (!userId) {
      setInsights([]);
      return;
    }
    let cancelled = false;
    const qs = selectedMonth !== 'all' ? `?month=${encodeURIComponent(selectedMonth)}` : '';
    void authFetch(`/api/insights/${qs}`)
      .then(async (res) => {
        if (cancelled || !res || !res.ok) return;
        const body = (await res.json().catch(() => ({}))) as InsightsPayload;
        if (!cancelled && Array.isArray(body.insights)) setInsights(body.insights);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, selectedMonth, refreshNonce, isBalanceHidden]);

  /* ----------------------------- refresh token on resume ----------------------------- */
  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshSession();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId]);

  /* ----------------------------- Android native Auto-Track ----------------------------- */
  const androidNative = useMemo(() => isAndroidNative(), []);

  const syncNativeWithScopedToken = useCallback(async () => {
    const token = await fetchScopedAutoTrackToken();
    if (!token) {
      await clearNativeAutoTrack();
      return;
    }
    await syncNativeAutoTrack(true, token, undefined, getAutoTrackTokenExpiresAtMs() ?? undefined);
  }, []);

  useEffect(() => {
    if (!androidNative) return;
    return onAccessTokenChange((token) => {
      if (token) void syncNativeWithScopedToken();
      else void clearNativeAutoTrack();
    });
  }, [androidNative, syncNativeWithScopedToken]);

  useEffect(() => {
    if (!userId || !androidNative) return;
    if (getAccessToken()) void syncNativeWithScopedToken();
    let active = true;
    let unsubscribe = () => {};
    void subscribeNativeAutoTrackEvents(() => {
      void loadLedgerData(undefined, false);
      showToast('Auto-Track recorded a new payment');
    }).then((fn) => {
      if (active) unsubscribe = fn;
      else fn();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, androidNative, syncNativeWithScopedToken, loadLedgerData, showToast]);

  /* ----------------------------- auth handlers ----------------------------- */
  const handleAuthenticated = useCallback((nextUser: User) => {
    setProfilePhoto(null);
    setHasLoaded(false);
    setLedgerStale(false);
    setActiveTab('home');
    setSelectedMonth(currentMonthKey());
    setUser(nextUser);
  }, []);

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
      // Local cleanup still runs; server session will expire on its own.
    }
    await clearNativeAutoTrack();
    clearAutoTrackToken();
    resetToAuth();
    setLoggingOut(false);
    setShowSplash(false);
    showToast('Signed out');
  };

  const handleSessionsRevoked = useCallback(() => {
    void clearNativeAutoTrack();
    resetToAuth();
    setShowSplash(false);
    showToast('All sessions revoked. Please sign in again.');
  }, [resetToAuth, showToast]);

  const handleAccountDeleted = useCallback(() => {
    void clearNativeAutoTrack();
    resetToAuth();
    setShowSplash(false);
    showToast('Your account and ledger were permanently deleted');
  }, [resetToAuth, showToast]);

  const handleUserUpdated = useCallback((nextUser: User) => {
    setUser((prev) => ({
      ...(prev || ({} as User)),
      ...nextUser,
      user_id: nextUser.user_id || prev?.user_id || '',
    }));
  }, []);

  /* ----------------------------- Android custom server URL ----------------------------- */
  const handleSaveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = serverUrl.trim().replace(/\/+$/, '');
    if (!cleaned) {
      clearSavedServerUrl();
      setServerUrl('');
      showToast('Using the default server');
      return;
    }
    if (!isAllowedCustomServerUrl(cleaned)) {
      showToast('Only trusted Kuberix HTTPS origins or local dev hosts are allowed');
      return;
    }
    const saved = setSavedServerUrl(cleaned);
    setServerUrl(saved);
    showToast('Trusted server URL saved');
  };

  const handleClearServerUrl = () => {
    clearSavedServerUrl();
    setServerUrl('');
    showToast('Using the default server');
  };

  /* ----------------------------- balance visibility ----------------------------- */
  const toggleBalanceHidden = useCallback(() => {
    const next = !isBalanceHidden;
    try {
      window.localStorage.setItem(HIDE_KEY, next ? 'true' : 'false');
    } catch {
      // Ignore storage write failures; header falls back to hidden=false.
    }
    setIsBalanceHidden(next);
  }, [isBalanceHidden]);

  /* ----------------------------- month picker ----------------------------- */
  const handleMonthChange = (month: string) => {
    setMonthOpen(false);
    if (month === selectedMonth) return;
    setHasLoaded(false);
    setSelectedMonth(month);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  /* ----------------------------- tabs ----------------------------- */
  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  /* ----------------------------- entry flows ----------------------------- */
  const openAddEntry = (type: 'income' | 'expense') => {
    setAddChoiceOpen(false);
    setTxSheet(null);
    setEntryModal({ type, editing: null });
  };

  const openEditFromTx = (tx: Transaction) => {
    if (isBalanceHidden || tx.amount === null || tx.amount === undefined) {
      showToast('Show balances before editing a transaction amount');
      return;
    }
    setTxSheet(null);
    setEntryModal({ type: tx.type === 'income' ? 'income' : 'expense', editing: tx });
  };

  const handleEntrySaved = async (message: string) => {
    setEntryModal(null);
    showToast(message);
    await loadLedgerData(undefined, false);
  };

  const deletingTxRef = useRef(false);

  const handleDeleteTx = async (tx: Transaction) => {
    if (deletingTxRef.current) return;
    deletingTxRef.current = true;
    try {
      const url = tx.type === 'income' ? `/api/income/${tx.id}` : `/api/expenses/${tx.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      if (!res || !res.ok) {
        showToast('Could not delete transaction');
        return;
      }
      const deleteBody = (await res.json().catch(() => ({}))) as { undo_token?: string };
      setTxSheet(null);
      await loadLedgerData(undefined, false);
      showToast(
        isBalanceHidden
          ? `Deleted ${tx.title} (${tx.type})`
          : `Deleted ${tx.title} (${maskCurrency(Number(tx.amount || 0), false)})`,
        { undoFallbackTx: tx, undoToken: deleteBody.undo_token ?? null },
      );
    } catch {
      showToast('Unable to delete transaction right now');
    } finally {
      deletingTxRef.current = false;
    }
  };

  const failUndo = useCallback(
    (id: number) => {
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, undoBusy: false } : t)));
      scheduleToastDismiss(id, 30_000);
      showToast('Could not restore — tap Undo to retry');
    },
    [scheduleToastDismiss, showToast],
  );

  const handleUndo = async (item: ToastItem) => {
    const tx = item.undoFallbackTx;
    if (!item.undoToken && !tx) return;
    pauseToast(item.id);
    setToasts((prev) => prev.map((t) => (t.id === item.id ? { ...t, undoBusy: true } : t)));
    try {
      if (item.undoToken) {
        const res = await authFetch('/api/transactions/undo', {
          method: 'POST',
          idempotencyKey: item.undoIdemKey,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ undo_token: item.undoToken }),
        });
        if (!res || !res.ok) {
          failUndo(item.id);
          return;
        }
        dismissToast(item.id);
        await loadLedgerData(undefined, false);
        showToast('Transaction restored');
        return;
      }
      if (!tx) {
        dismissToast(item.id);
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
      const linkage = tx.notification_id != null ? { restore_notification_id: tx.notification_id } : {};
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
        idempotencyKey: item.undoIdemKey,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res || !res.ok) {
        failUndo(item.id);
        return;
      }
      dismissToast(item.id);
      await loadLedgerData(undefined, false);
      showToast('Transaction restored');
    } catch {
      failUndo(item.id);
    }
  };

  /* ----------------------------- budgets ----------------------------- */
  const openBudget = () => {
    if (isBalanceHidden) {
      showToast('Show balances before editing budget limits');
      return;
    }
    setBudgetOpen(true);
  };

  const handleBudgetSaved = (next: BudgetState, message: string) => {
    setBudget(next);
    setBudgetOpen(false);
    showToast(message);
    void loadLedgerData(undefined, false);
  };

  /* ----------------------------- quick actions & imports ----------------------------- */
  const handleQuickAction = (action: QuickAction) => {
    if (action === 'receipt' || action === 'statement') setImportMode(action);
    else if (action === 'voice') setVoiceOpen(true);
    else if (action === 'autotrack') setAutoTrackOpen(true);
  };

  const handleLedgerChangedFromImport = async (message: string) => {
    setImportMode(null);
    setVoiceOpen(false);
    setAutoTrackOpen(false);
    showToast(message);
    await loadLedgerData(undefined, false);
  };

  /* ----------------------------- render ----------------------------- */
  const showChrome = Boolean(user) && !booting;

  return (
    <>
      {!showSplash && booting && <BootScreen />}

      {!showSplash && !booting && !user && (
        <div className="auth-frame">
          <AuthScreen
            onAuthenticated={handleAuthenticated}
            onOpenTerms={() => setTermsOpen(true)}
            serverUrl={serverUrl}
            setServerUrl={setServerUrl}
            onSaveServerUrl={handleSaveServerUrl}
            onClearServerUrl={handleClearServerUrl}
          />
        </div>
      )}

      {showChrome && user && (
        <div className="app-frame">
          <div className="app-top">
            {(isOffline || swWaitingReg || ledgerStale) && (
              <div className="sys-stack" aria-live="polite">
                {isOffline && (
                  <div className="sys-banner sys-banner--offline" role="status">
                    <WifiOff size={15} aria-hidden="true" />
                    <span>You&apos;re offline — showing the last loaded ledger.</span>
                  </div>
                )}
                {ledgerStale && !isOffline && (
                  <div className="sys-banner sys-banner--stale" role="alert">
                    <TriangleExclamationPoint size={15} aria-hidden="true" />
                    <span>Some ledger data may be out of date.</span>
                    <button
                      type="button"
                      className="sys-banner__btn"
                      onClick={() => void loadLedgerData(selectedMonth, true)}
                      disabled={refreshing}
                    >
                      {refreshing ? 'Retrying…' : 'Retry'}
                    </button>
                  </div>
                )}
                {swWaitingReg && (
                  <div className="sys-banner sys-banner--update" role="status">
                    <Sparkles size={15} aria-hidden="true" />
                    <span>A fresh version of Kuberix is ready.</span>
                    <button type="button" className="sys-banner__btn" onClick={acceptSwUpdate}>
                      Update
                    </button>
                    <button
                      type="button"
                      className="sys-banner__btn sys-banner__btn--quiet"
                      onClick={() => setSwWaitingReg(null)}
                      aria-label="Dismiss update notice"
                    >
                      Later
                    </button>
                  </div>
                )}
              </div>
            )}

            <header className="app-header">
              <div className="app-brand">
                <span className="brand-orb">
                  <img src="/kuberix-mark.png" alt="" draggable={false} />
                </span>
                <span className="wordmark">
                  Kuber<b>ix</b>
                </span>
              </div>
              <div className="app-header__actions">
                <button
                  type="button"
                  className="month-pill header-month"
                  onClick={() => setMonthOpen(true)}
                  aria-label={`Change period. Currently ${formatMonthLabel(selectedMonth)}`}
                >
                  <span>{formatMonthLabel(selectedMonth)}</span>
                </button>
                <button
                  type="button"
                  className="header-avatar"
                  onClick={() => handleTabChange('profile')}
                  aria-label="Open profile"
                >
                  {profilePhoto ? (
                    <img src={profilePhoto} alt="" />
                  ) : (
                    <span>{monthInitials(user.name)}</span>
                  )}
                </button>
              </div>
            </header>
          </div>

          <main className="app-main">
            <div key={activeTab} className="tab-panel">
              {activeTab === 'home' && (
                <HomeScreen
                  userName={firstNameOf(user.name)}
                  summary={summary}
                  transactions={transactions}
                  totalTxCount={totalTxCount}
                  budget={budget}
                  selectedMonth={selectedMonth}
                  isBalanceHidden={isBalanceHidden}
                  hasLoaded={hasLoaded}
                  loading={ledgerLoading}
                  stale={ledgerStale}
                  insights={insights}
                  onToggleHide={toggleBalanceHidden}
                  onAdd={openAddEntry}
                  onQuickAction={handleQuickAction}
                  onOpenBudget={openBudget}
                  onOpenAdvisor={() => setAdvisorOpen(true)}
                  onOpenTx={(tx) => setTxSheet(tx)}
                  onSeeAll={() => handleTabChange('activity')}
                  onRetry={() => void loadLedgerData(selectedMonth, false)}
                  onOpenMonth={() => setMonthOpen(true)}
                />
              )}

              {activeTab === 'activity' && (
                <ActivityScreen
                  selectedMonth={selectedMonth}
                  refreshNonce={refreshNonce}
                  isBalanceHidden={isBalanceHidden}
                  onOpenMonth={() => setMonthOpen(true)}
                  onOpenTx={(tx) => setTxSheet(tx)}
                  onShowToast={showToast}
                  onAdd={openAddEntry}
                />
              )}

              {activeTab === 'analytics' && (
                <AnalyticsScreen
                  selectedMonth={selectedMonth}
                  isBalanceHidden={isBalanceHidden}
                  refreshNonce={refreshNonce}
                  onOpenMonth={() => setMonthOpen(true)}
                  onOpenAdvisor={() => setAdvisorOpen(true)}
                  onShowToast={showToast}
                  onAdd={openAddEntry}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileScreen
                  user={user}
                  profilePhoto={profilePhoto}
                  isBalanceHidden={isBalanceHidden}
                  onUserUpdated={handleUserUpdated}
                  onPhotoUpdated={setProfilePhoto}
                  onLogout={() => void handleLogout()}
                  onAllSessionsRevoked={handleSessionsRevoked}
                  onAccountDeleted={handleAccountDeleted}
                  onOpenTerms={() => setTermsOpen(true)}
                  onOpenAutoTrack={() => setAutoTrackOpen(true)}
                  onShowToast={showToast}
                />
              )}
            </div>
          </main>

          <BottomNav active={activeTab} onChange={handleTabChange} onAdd={() => setAddChoiceOpen(true)} />

          {/* ----------------------------- Add chooser ----------------------------- */}
          <ModalDialog
            open={addChoiceOpen}
            onClose={() => setAddChoiceOpen(false)}
            title="Add to ledger"
            badge={<span className="badge badge--brand">New entry</span>}
          >
            <div className="action-list">
              <button
                type="button"
                className="action-row action-row--brand"
                onClick={() => openAddEntry('expense')}
              >
                <span className="action-row__ico" aria-hidden="true">
                  <ArrowUpRight size={17} />
                </span>
                <span className="action-row__body">
                  Expense
                  <small>Rent, food, bills, subscriptions — money going out</small>
                </span>
              </button>
              <button
                type="button"
                className="action-row action-row--income"
                onClick={() => openAddEntry('income')}
              >
                <span className="action-row__ico" aria-hidden="true">
                  <ArrowDownLeft size={18} />
                </span>
                <span className="action-row__body">
                  Income
                  <small>Salary, freelance, interest, rent or gifts</small>
                </span>
              </button>
              <button
                type="button"
                className="action-row"
                onClick={() => {
                  setAddChoiceOpen(false);
                  setImportMode('receipt');
                }}
              >
                <span className="action-row__ico" aria-hidden="true">
                  <Camera size={17} />
                </span>
                <span className="action-row__body">
                  Scan a receipt
                  <small>Snap a bill or invoice and let Kuberix read the details</small>
                </span>
              </button>
              <button
                type="button"
                className="action-row"
                onClick={() => {
                  setAddChoiceOpen(false);
                  setImportMode('statement');
                }}
              >
                <span className="action-row__ico" aria-hidden="true">
                  <FileSpreadsheet size={17} />
                </span>
                <span className="action-row__body">
                  Import a statement
                  <small>CSV, TXT or PDF bank statement with review before saving</small>
                </span>
              </button>
            </div>
          </ModalDialog>

          {/* ----------------------------- Flow modals ----------------------------- */}
          <EntryModal
            open={Boolean(entryModal)}
            type={entryModal?.type ?? 'expense'}
            editingTx={entryModal?.editing ?? null}
            customCategories={budget.custom_categories}
            isBalanceHidden={isBalanceHidden}
            onClose={() => setEntryModal(null)}
            onSaved={(message) => void handleEntrySaved(message)}
            onShowToast={showToast}
          />

          <TxSheet
            tx={txSheet}
            isBalanceHidden={isBalanceHidden}
            onClose={() => setTxSheet(null)}
            onEdit={openEditFromTx}
            onDelete={handleDeleteTx}
          />

          <MonthPickerModal
            open={monthOpen}
            value={selectedMonth}
            onClose={() => setMonthOpen(false)}
            onChange={handleMonthChange}
          />

          <BudgetModal
            open={budgetOpen}
            budget={budget}
            isBalanceHidden={isBalanceHidden}
            currentMonthExpenses={summary.current_month_expenses ?? summary.total_expenses}
            currentMonthCategories={
              summary.current_month_categories ?? summary.expense_categories
            }
            onClose={() => setBudgetOpen(false)}
            onSaved={handleBudgetSaved}
            onShowToast={showToast}
          />

          <AdvisorModal
            open={advisorOpen}
            onClose={() => setAdvisorOpen(false)}
            selectedMonth={selectedMonth}
            totalIncome={summary.total_income}
            totalExpenses={summary.total_expenses}
            isBalanceHidden={isBalanceHidden}
            onShowToast={showToast}
          />

          <VoiceModal
            open={voiceOpen}
            onClose={() => setVoiceOpen(false)}
            isBalanceHidden={isBalanceHidden}
            customCategories={budget.custom_categories}
            onSaved={(message) => void handleLedgerChangedFromImport(message)}
            onShowToast={showToast}
          />

          <ImportModals
            mode={importMode}
            onClose={() => setImportMode(null)}
            isBalanceHidden={isBalanceHidden}
            customCategories={budget.custom_categories}
            onImported={(message) => void handleLedgerChangedFromImport(message)}
            onShowToast={showToast}
          />

          <AutoTrackModal
            open={autoTrackOpen}
            onClose={() => setAutoTrackOpen(false)}
            isBalanceHidden={isBalanceHidden}
            onLedgerChanged={() => void loadLedgerData(undefined, false)}
            onShowToast={showToast}
          />
        </div>
      )}

      {/* Terms can open from auth or inside the app */}
      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />

      <ToastDock
        toasts={toasts}
        lifted={showChrome}
        onUndo={(item) => void handleUndo(item)}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />

      {showSplash && <Splash onDone={() => setShowSplash(false)} />}
    </>
  );
}
