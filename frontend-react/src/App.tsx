import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Eye,
  EyeOff,
  FileText,
  Film,
  HeartPulse,
  Home,
  MessageSquare,
  Mic,
  Minus,
  Plane,
  Plus,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react';
import {
  clearNativeAutoTrack,
  fetchNativeAutoTrackStatus,
  fireConfirmationNotification,
  getAutoTrackEnabledPref,
  getEffectiveApiOrigin,
  getSavedServerUrl,
  getWebNotificationPermission,
  isAndroidNative,
  openAndroidNotificationSettings,
  requestAlertNotificationPermission,
  setAutoTrackEnabledPref,
  setSavedServerUrl,
  subscribeNativeAutoTrackEvents,
  syncNativeAutoTrack,
  type NativeAutoTrackStatus,
} from './services/autoTrack';

import { AuthScreen } from './components/AuthScreen';
import { PortfolioSection } from './components/PortfolioSection';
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
  email?: string | null;
  phone?: string | null;
  profile_photo?: string | null;
  user_id: string;
  created_at?: string | null;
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

// Helper formatters
function formatCurrency(amount: number): string {
  return '₹' + Math.round(amount || 0).toLocaleString('en-IN');
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function firstNameOf(name?: string | null): string {
  const first = (name || '').trim().split(/\s+/)[0];
  return first || 'Friend';
}

function csvCell(val: unknown): string {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function renderInlineBold(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={idx}>{part.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

function renderAdvisorText(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  return lines.map((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return <div key={idx} style={{ height: '6px' }} />;
    const cleanBullet = trimmed.replace(/^[-*•]\s+/, '• ');
    return (
      <div key={idx} style={{ marginBottom: idx < lines.length - 1 ? '4px' : 0 }}>
        {renderInlineBold(cleanBullet)}
      </div>
    );
  });
}

function isValidJwtToken(token: string | null): token is string {
  if (!token) return false;
  if (token === 'demo-token' || token.startsWith('demo_')) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof payload.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000) + 5) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = sessionStorage.getItem('kuberix_token') || localStorage.getItem('kuberix_token');
  if (!token) return null;
  if (!isValidJwtToken(token)) {
    clearAllAuthStorage();
    return null;
  }
  return token;
}

function getStoredUser(): User | null {
  if (typeof window === 'undefined') return null;
  const token = getStoredToken();
  if (!token) return null;
  const saved = sessionStorage.getItem('kuberix_user') || localStorage.getItem('kuberix_user');
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved) as User;
    if (
      parsed &&
      typeof parsed.user_id === 'string' &&
      (typeof parsed.email === 'string' || typeof parsed.phone === 'string')
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveAuthSession(token: string, user: User, rememberMe: boolean): void {
  const target = rememberMe ? localStorage : sessionStorage;
  const other = rememberMe ? sessionStorage : localStorage;
  other.removeItem('kuberix_token');
  other.removeItem('kuberix_user');
  target.setItem('kuberix_token', token);
  target.setItem('kuberix_user', JSON.stringify(user));
}

function clearAllAuthStorage(): void {
  localStorage.removeItem('kuberix_token');
  localStorage.removeItem('kuberix_user');
  localStorage.removeItem('smartbudget_token');
  localStorage.removeItem('smartbudget_user');
  localStorage.removeItem('smartbudget_transactions');
  sessionStorage.removeItem('kuberix_token');
  sessionStorage.removeItem('kuberix_user');
}

function formatApiError(errBody: unknown, fallback: string): string {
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

function validatePasswordRule(pw: string): string | null {
  if (pw.length < 8 || pw.length > 64) {
    return 'Password must be between 8 and 64 characters';
  }
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9\s]/.test(pw)) {
    return 'Password must include alphabets, numbers, and a special character';
  }
  return null;
}

function getBudgetStorageKey(userId?: string | null): string | null {
  return userId ? `kuberix_limits_${userId}` : null;
}

function loadUserBudgetLimits(userId?: string | null): BudgetLimits {
  if (typeof window === 'undefined') return DEFAULT_LIMITS;
  const key = getBudgetStorageKey(userId);
  if (!key) return DEFAULT_LIMITS;
  const saved = localStorage.getItem(key);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as Record<string, unknown>;
      return {
        overall: Number(parsed.overall) > 0 ? Number(parsed.overall) : DEFAULT_LIMITS.overall,
        food: Number(parsed.food) >= 0 ? Number(parsed.food) : DEFAULT_LIMITS.food,
        bills: Number(parsed.bills) >= 0 ? Number(parsed.bills) : DEFAULT_LIMITS.bills,
        travel: Number(parsed.travel) >= 0 ? Number(parsed.travel) : DEFAULT_LIMITS.travel,
        shopping: Number(parsed.shopping) >= 0 ? Number(parsed.shopping) : DEFAULT_LIMITS.shopping,
      };
    } catch {
      return DEFAULT_LIMITS;
    }
  }
  return DEFAULT_LIMITS;
}

function capitalize(str?: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// Category Icons Mapping (Uniform Lucide 16px, 1.5px stroke)
const CategoryIcon: React.FC<{ category: string; className?: string }> = ({ category, className }) => {
  const cat = (category || 'other').toLowerCase();
  const props = { size: 16, strokeWidth: 1.5, className };
  switch (cat) {
    case 'food':
    case 'dining':
    case 'groceries':
      return <Utensils {...props} />;
    case 'bills':
    case 'utilities':
      return <Zap {...props} />;
    case 'travel':
    case 'fuel':
    case 'transport':
      return <Plane {...props} />;
    case 'shopping':
      return <ShoppingBag {...props} />;
    case 'entertainment':
    case 'fun':
    case 'movies':
      return <Film {...props} />;
    case 'health':
    case 'medical':
      return <HeartPulse {...props} />;
    case 'education':
      return <BookOpen {...props} />;
    default:
      return <Tag {...props} />;
  }
};

export const App: React.FC = () => {
  // -------------------------------------------------------------
  // USER & NAVIGATION STATE
  // -------------------------------------------------------------
  const [currentUser, setCurrentUser] = useState<User | null>(() => getStoredUser());
  const [checkingAuth, setCheckingAuth] = useState<boolean>(() => Boolean(getStoredUser()));

  const [authView, setAuthView] = useState<'login' | 'register' | 'forgot'>('login');

  // Deferred sign-in: set after a successful login/register so the new
  // auth screen can play its green-tick success animation first.
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [authSuccess, setAuthSuccess] = useState<{ firstName: string; isNew: boolean } | null>(null);
  const [currentPage, setCurrentPage] = useState<'dashboard' | 'analytics' | 'transactions' | 'invest' | 'profile'>(() => {
    if (typeof window !== 'undefined') {
      const match = window.location.search.match(/[?&]page=(analytics|transactions|invest|profile)/);
      if (match) return match[1] as 'analytics' | 'transactions' | 'invest' | 'profile';
    }
    return 'dashboard';
  });
  const [isBalanceHidden, setIsBalanceHidden] = useState(false);

  // Auth form fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => isAndroidNative());

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Forgot password / Brevo OTP reset states
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [showForgotConfirmPassword, setShowForgotConfirmPassword] = useState(false);

  // -------------------------------------------------------------
  // TRANSACTIONS & BUDGET STATE
  // -------------------------------------------------------------
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionsHasMore, setTransactionsHasMore] = useState(false);

  const [budgetByUser, setBudgetByUser] = useState<Record<string, BudgetLimits>>(() => {
    const uid = getStoredUser()?.user_id;
    return uid ? { [uid]: loadUserBudgetLimits(uid) } : {};
  });

  const budgetLimits = useMemo(
    () =>
      currentUser?.user_id
        ? budgetByUser[currentUser.user_id] ?? loadUserBudgetLimits(currentUser.user_id)
        : DEFAULT_LIMITS,
    [budgetByUser, currentUser]
  );

  const setBudgetLimits = useCallback(
    (next: BudgetLimits) => {
      const uid = currentUser?.user_id;
      if (!uid) return;
      setBudgetByUser((prev) => ({ ...prev, [uid]: next }));
    },
    [currentUser]
  );

  const [isBudgetExpanded, setIsBudgetExpanded] = useState(false);

  // Clean legacy global budget key on mount.
  useEffect(() => {
    try {
      localStorage.removeItem('smartbudget_limits');
    } catch {
      // ignore storage errors
    }
  }, []);

  // Save per-user budget limits cleanly.
  useEffect(() => {
    const key = getBudgetStorageKey(currentUser?.user_id);
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify(budgetLimits));
    } catch {
      // ignore storage errors
    }
  }, [budgetLimits, currentUser?.user_id]);

  // -------------------------------------------------------------
  // MODALS STATE
  // -------------------------------------------------------------
  const [modalQuickAdd, setModalQuickAdd] = useState(false);
  const [modalIncome, setModalIncome] = useState(false);
  const [modalExpense, setModalExpense] = useState(false);
  const [modalEditExpense, setModalEditExpense] = useState<Transaction | null>(null);
  const [modalBudget, setModalBudget] = useState(false);
  const [modalVoice, setModalVoice] = useState(false);
  const [modalScanReceipt, setModalScanReceipt] = useState(false);
  const [modalStatement, setModalStatement] = useState(false);
  const [modalAutoTrack, setModalAutoTrack] = useState(false);
  const [modalAdvisor, setModalAdvisor] = useState(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('advisor=true')) return true;
    return false;
  });

  // Auto-Track Notifications (Android Listener + Smart Dedup Simulator)
  const [autoTrackEnabled, setAutoTrackEnabled] = useState<boolean>(() => getAutoTrackEnabledPref());
  const [autoTrackServerUrl, setAutoTrackServerUrl] = useState<string>(
    () => getSavedServerUrl() || getEffectiveApiOrigin()
  );
  const [showAutoTrackAdvanced, setShowAutoTrackAdvanced] = useState(false);
  const [nativeTrackStatus, setNativeTrackStatus] = useState<NativeAutoTrackStatus | null>(null);
  const [webAlertPerm, setWebAlertPerm] = useState<string>(() => getWebNotificationPermission());
  const [captureLogs, setCaptureLogs] = useState<
    Array<{
      id: number;
      package_name: string;
      app_name: string;
      source_kind: string;
      title: string | null;
      raw_text: string;
      utr_ref: string | null;
      tx_type: string;
      amount: number | null;
      category: string | null;
      counterparty: string | null;
      status: string;
      dedup_reason: string | null;
      linked_tx_id: number | null;
      received_at: string | null;
    }>
  >([]);
  const [captureCounts, setCaptureCounts] = useState({ created: 0, deduplicated: 0 });
  const [captureLoading, setCaptureLoading] = useState(false);
  const [simPkg, setSimPkg] = useState('com.google.android.apps.nbu.paisa.user');
  const [simApp, setSimApp] = useState('Google Pay');
  const [simTitle, setSimTitle] = useState('Google Pay');
  const [simText, setSimText] = useState('Rahul Kumar sent you ₹500 via UPI Ref 432198765432');
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<{ status: string; title: string; body: string } | null>(null);

  // UPI / Receipt Scanner states
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanSaving, setScanSaving] = useState(false);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [scanPaymentApp, setScanPaymentApp] = useState('');
  const [scanType, setScanType] = useState<'expense' | 'income'>('expense');
  const [scanAmount, setScanAmount] = useState('');
  const [scanCategory, setScanCategory] = useState('food');
  const [scanDescription, setScanDescription] = useState('');
  const [scanReady, setScanReady] = useState(false);

  // Bank Statement Importer states
  const statementInputRef = useRef<HTMLInputElement | null>(null);
  const [statementFileName, setStatementFileName] = useState('');
  const [statementParsing, setStatementParsing] = useState(false);
  const [statementCommitting, setStatementCommitting] = useState(false);
  const [statementParserSource, setStatementParserSource] = useState('');
  const [statementItems, setStatementItems] = useState<
    Array<{
      uid: string;
      selected: boolean;
      type: 'income' | 'expense';
      amount: number;
      category: string;
      description: string;
      date: string | null;
    }>
  >([]);

  // Dedicated Profile Page states
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileEmailInput, setProfileEmailInput] = useState('');
  const [profilePhoneInput, setProfilePhoneInput] = useState('');
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteAcctPassword, setDeleteAcctPassword] = useState('');
  const [deleteAcctConfirmText, setDeleteAcctConfirmText] = useState('');
  const [deleteAcctBusy, setDeleteAcctBusy] = useState(false);

  // Reusable Delete Confirmation state
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'tx'; id: number; type: 'income' | 'expense'; label: string }
    | { kind: 'capture'; id: number; label: string }
    | { kind: 'photo'; label: string }
    | null
  >(null);
  const [deleteConfirming, setDeleteConfirming] = useState(false);

  const [photoUploading, setPhotoUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Form states inside modals
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeSource, setIncomeSource] = useState('Salary');
  const [incomeNote, setIncomeNote] = useState('');
  const [incomeSubmitting, setIncomeSubmitting] = useState(false);

  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('food');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseSubmitting, setExpenseSubmitting] = useState(false);

  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('food');
  const [editDescription, setEditDescription] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [budgetOverallInput, setBudgetOverallInput] = useState(String(DEFAULT_LIMITS.overall));
  const [budgetFoodInput, setBudgetFoodInput] = useState(String(DEFAULT_LIMITS.food));
  const [budgetBillsInput, setBudgetBillsInput] = useState(String(DEFAULT_LIMITS.bills));
  const [budgetTravelInput, setBudgetTravelInput] = useState(String(DEFAULT_LIMITS.travel));
  const [budgetShoppingInput, setBudgetShoppingInput] = useState(String(DEFAULT_LIMITS.shopping));

  // Voice Assistant states
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceStatusText, setVoiceStatusText] = useState('Tap the mic and speak');
  const [voiceTranscript, setVoiceTranscript] = useState('Speak clearly with the amount and category');
  const [voiceParsedCommand, setVoiceParsedCommand] = useState<{
    action: 'income' | 'expense' | 'remove';
    amount: number;
    category: string;
    note: string;
  } | null>(null);
  const [voiceSubmitting, setVoiceSubmitting] = useState(false);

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

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const speechRecognitionRef = useRef<{ stop: () => void } | null>(null);

  const stopVoiceListening = useCallback(() => {
    if (voiceTimerRef.current !== null) {
      window.clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop();
      } catch {
        // Ignore already-stopped recognition
      }
      speechRecognitionRef.current = null;
    }
    setIsVoiceListening(false);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentPage]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingDelete && !deleteConfirming) {
        setPendingDelete(null);
      } else if (modalEditExpense) {
        setModalEditExpense(null);
      } else if (modalIncome) {
        setModalIncome(false);
      } else if (modalExpense) {
        setModalExpense(false);
      } else if (modalBudget) {
        setModalBudget(false);
      } else if (modalVoice) {
        stopVoiceListening();
        setModalVoice(false);
      } else if (modalAdvisor) {
        setModalAdvisor(false);
      } else if (modalScanReceipt) {
        setModalScanReceipt(false);
      } else if (modalStatement) {
        setModalStatement(false);
      } else if (modalAutoTrack) {
        setModalAutoTrack(false);
      } else if (modalQuickAdd) {
        setModalQuickAdd(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pendingDelete,
    deleteConfirming,
    modalEditExpense,
    modalIncome,
    modalExpense,
    modalBudget,
    modalVoice,
    modalAdvisor,
    modalScanReceipt,
    modalStatement,
    modalAutoTrack,
    modalQuickAdd,
    stopVoiceListening,
  ]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      stopVoiceListening();
    };
  }, [stopVoiceListening]);

  const clearAuthStorage = useCallback(() => {
    clearAllAuthStorage();
  }, []);

  const syncTransactionsFromServer = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    try {
      const res = await fetch('/api/transactions/?limit=500', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        clearAuthStorage();
        setTransactions([]);
        setCurrentUser(null);
        showToast('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      const items = Array.isArray(data.transactions) ? data.transactions : [];
      setTransactionsHasMore(Boolean(data.has_more));
      const mapped: Transaction[] = items.map((item: {
        id: number;
        type: 'income' | 'expense';
        title?: string;
        category?: string | null;
        description?: string;
        amount: number;
        created_at?: string | null;
      }) => ({
        id: item.id,
        type: item.type,
        source: item.type === 'income' ? (item.title || 'Income') : undefined,
        category: item.type === 'expense' ? (item.category || item.title || 'other').toLowerCase() : undefined,
        title: item.title || (item.type === 'income' ? 'Income' : 'Expense'),
        description: item.description || item.title || '',
        amount: Number(item.amount || 0),
        date: item.created_at || new Date().toISOString(),
      }));
      setTransactions(mapped);
    } catch {
      // Keep current state if network is temporarily unavailable
    }
  }, [clearAuthStorage, showToast]);

  // On initial mount, clean up any stale demo tokens and verify any saved JWT with /api/auth/me
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      clearAllAuthStorage();
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        if (!res.ok) {
          clearAllAuthStorage();
          setCurrentUser(null);
          setTransactions([]);
        } else {
          const verifiedUser = (await res.json()) as User;
          setCurrentUser(verifiedUser);
        }
      } catch {
        // Keep current session only if backend is temporarily unreachable
      } finally {
        if (!cancelled) setCheckingAuth(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!currentUser || !getStoredToken()) return;
    const timerId = window.setTimeout(() => {
      void syncTransactionsFromServer();
    }, 0);
    return () => window.clearTimeout(timerId);
  }, [currentUser, syncTransactionsFromServer]);

  // Sync auth token & server URL into Android NotificationListenerService and subscribe to live auto-adds
  useEffect(() => {
    const token = getStoredToken();
    if (!currentUser || !token) return;

    void syncNativeAutoTrack(autoTrackEnabled, token, autoTrackServerUrl).then((st) => {
      if (st) setNativeTrackStatus(st);
    });

    let cleanup: (() => void) | null = null;
    void subscribeNativeAutoTrackEvents((evt) => {
      void syncTransactionsFromServer();
      showToast(evt.title || 'Transaction auto-added');
    }).then((unsub) => {
      cleanup = unsub;
    });

    return () => {
      if (cleanup) cleanup();
    };
  }, [currentUser, autoTrackEnabled, autoTrackServerUrl, syncTransactionsFromServer, showToast]);

  const [liveTime, setLiveTime] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveTime(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const curYear = liveTime.getFullYear();
  const curMonth = liveTime.getMonth();

  // -------------------------------------------------------------
  // CALCULATIONS (TOTALS, SAVINGS, MONTHLY BUDGETS & CATEGORY SUMS)
  // -------------------------------------------------------------
  const {
    totalIncome,
    totalExpenses,
    netBalance,
    totalSavings,
    categoryTotals,
    monthlyIncome,
    monthlyExpenses,
    monthlySavings,
    monthlyCategoryTotals,
    topCategoryInfo,
  } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    let monthInc = 0;
    let monthExp = 0;
    const catMap: Record<string, number> = {};
    const monthCatMap: Record<string, number> = {};

    transactions.forEach((tx) => {
      const amt = Number(tx.amount || 0);
      const dt = new Date(tx.date);
      const isCurMonth = !Number.isNaN(dt.getTime()) && dt.getFullYear() === curYear && dt.getMonth() === curMonth;

      if (tx.type === 'income') {
        inc += amt;
        if (isCurMonth) monthInc += amt;
      } else {
        exp += amt;
        const cat = (tx.category || 'other').toLowerCase();
        catMap[cat] = (catMap[cat] || 0) + amt;

        if (isCurMonth) {
          monthExp += amt;
          monthCatMap[cat] = (monthCatMap[cat] || 0) + amt;
        }
      }
    });

    const net = inc - exp;
    const sav = Math.max(0, net);
    const monthSav = Math.max(0, monthInc - monthExp);

    let topCat = '—';
    let topAmt = 0;
    Object.entries(catMap).forEach(([k, amt]) => {
      if (amt > topAmt) {
        topAmt = amt;
        topCat = capitalize(k);
      }
    });

    return {
      totalIncome: inc,
      totalExpenses: exp,
      netBalance: net,
      totalSavings: sav,
      categoryTotals: catMap,
      monthlyIncome: monthInc,
      monthlyExpenses: monthExp,
      monthlySavings: monthSav,
      monthlyCategoryTotals: monthCatMap,
      topCategoryInfo: { topCat, topAmt },
    };
  }, [transactions, curYear, curMonth]);

  // -------------------------------------------------------------
  // CHART.JS REFS & RENDERING
  // -------------------------------------------------------------
  const dashboardChartRef = useRef<HTMLCanvasElement | null>(null);
  const cashflowChartRef = useRef<HTMLCanvasElement | null>(null);
  const categoryPolarChartRef = useRef<HTMLCanvasElement | null>(null);

  // 1. Dashboard Doughnut Chart (Warm Paper Ledger Ramp + Brass Highlight)
  useEffect(() => {
    if (currentPage !== 'dashboard' || !currentUser) return;
    const canvas = dashboardChartRef.current;
    if (!canvas) return;

    const entries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
    const labels = entries.map(([k]) => capitalize(k));
    const data = entries.map(([, v]) => v);
    const total = data.reduce((sum, v) => sum + v, 0);

    if (data.length === 0) return;

    const palette = ['#a16207', '#44403c', '#78716c', '#15803d', '#a8a29e', '#57534e', '#b91c1c', '#d6d3d1'];

    const chartInstance = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: labels.map((lbl, i) => {
          const pct = total > 0 ? Math.round((data[i] / total) * 100) : 0;
          return isBalanceHidden ? `${lbl} (${pct}%)` : `${lbl} · ${formatCurrency(data[i])} (${pct}%)`;
        }),
        datasets: [
          {
            data: data,
            backgroundColor: palette.slice(0, data.length),
            borderWidth: 2,
            borderColor: '#fdfbf7',
            hoverOffset: 4,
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
              boxWidth: 8,
              boxHeight: 8,
              usePointStyle: true,
              font: { family: "'Manrope', sans-serif", size: 11, weight: 500 },
              color: '#5e554a',
            },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const raw = Number(ctx.raw || 0);
                const pct = total > 0 ? Math.round((raw / total) * 100) : 0;
                const name = labels[ctx.dataIndex] || ctx.label || '';
                return isBalanceHidden ? ` ${name}: •••• (${pct}%)` : ` ${name}: ${formatCurrency(raw)} (${pct}%)`;
              },
            },
          },
        },
      },
    });

    return () => {
      chartInstance.destroy();
    };
  }, [currentPage, categoryTotals, currentUser, isBalanceHidden]);

  // 2. Analytics Cashflow Bar Chart & Category Chart
  useEffect(() => {
    if (currentPage !== 'analytics' || !currentUser) return;

    let cfInstance: Chart | null = null;
    let catInstance: Chart | null = null;

    if (cashflowChartRef.current) {
      cfInstance = new Chart(cashflowChartRef.current, {
        type: 'bar',
        data: {
          labels: ['Income', 'Spent'],
          datasets: [
            {
              data: [totalIncome, totalExpenses],
              backgroundColor: ['#15803d', '#1f1b16'],
              borderRadius: 4,
              barThickness: 32,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => (isBalanceHidden ? ' ••••' : ` ${formatCurrency(Number(ctx.raw || 0))}`),
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: {
                font: { size: 11, family: "'JetBrains Mono', monospace" },
                color: '#7b7266',
                callback: (value) => (isBalanceHidden ? '••' : `₹${Number(value).toLocaleString('en-IN')}`),
              },
              grid: { color: 'rgba(31, 27, 22, 0.06)' },
            },
            x: {
              grid: { display: false },
              ticks: { font: { size: 12, weight: 500, family: "'Manrope', sans-serif" }, color: '#5e554a' },
            },
          },
        },
      });
    }

    if (categoryPolarChartRef.current) {
      const entries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
      const labels = entries.map(([k]) => capitalize(k));
      const data = entries.map(([, v]) => v);
      const total = data.reduce((sum, v) => sum + v, 0);
      const palette = ['#a16207', '#44403c', '#78716c', '#15803d', '#a8a29e', '#57534e', '#b91c1c'];

      catInstance = new Chart(categoryPolarChartRef.current, {
        type: 'doughnut',
        data: {
          labels: labels.length
            ? labels.map((lbl, i) => {
                const pct = total > 0 ? Math.round((data[i] / total) * 100) : 0;
                return isBalanceHidden ? `${lbl} (${pct}%)` : `${lbl} · ${formatCurrency(data[i])} (${pct}%)`;
              })
            : ['No Expenses'],
          datasets: [
            {
              data: data.length ? data : [1],
              backgroundColor: data.length ? palette.slice(0, data.length) : ['#e7e1d7'],
              borderWidth: 2,
              borderColor: '#fdfbf7',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { font: { size: 11, family: "'Manrope', sans-serif" }, color: '#5e554a', boxWidth: 8, boxHeight: 8, usePointStyle: true },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  if (!data.length) return ' No expenses recorded';
                  const raw = Number(ctx.raw || 0);
                  const pct = total > 0 ? Math.round((raw / total) * 100) : 0;
                  const name = labels[ctx.dataIndex] || ctx.label || '';
                  return isBalanceHidden ? ` ${name}: •••• (${pct}%)` : ` ${name}: ${formatCurrency(raw)} (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }

    return () => {
      if (cfInstance) cfInstance.destroy();
      if (catInstance) catInstance.destroy();
    };
  }, [currentPage, totalIncome, totalExpenses, categoryTotals, currentUser, isBalanceHidden]);

  // -------------------------------------------------------------
  // AUTHENTICATION HANDLERS
  // -------------------------------------------------------------
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const ident = loginIdentifier.trim();
    if (!ident) {
      setAuthError('Please enter your email ID or phone number');
      return;
    }
    if (!ident.includes('@')) {
      const cleaned = ident.replace(/[\s\-()]+/g, '');
      if (!/^\+?\d{10,15}$/.test(cleaned)) {
        setAuthError('Enter a valid email ID or phone number (10 to 15 digits)');
        return;
      }
    }
    setAuthLoading(true);
    setAuthError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: ident,
          password: loginPassword,
          remember_me: rememberMe,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setAuthError(formatApiError(errBody, 'Invalid credentials'));
        return;
      }

      const data = await res.json();
      const user: User = data.user;
      if (!data.access_token || !user) {
        setAuthError('Unexpected response from server');
        return;
      }
      saveAuthSession(data.access_token, user, rememberMe);
      setLoginPassword('');
      setPendingUser(user);
      setAuthSuccess({ firstName: firstNameOf(user.name), isNew: false });
    } catch {
      setAuthError('Unable to reach server. Please ensure the backend is running.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim()) {
      setAuthError('Please enter your full name');
      return;
    }
    const cleanedPhone = regPhone.replace(/[\s\-()]+/g, '');
    if (!/^\+?\d{10,15}$/.test(cleanedPhone)) {
      setAuthError('Enter a valid phone number (10 to 15 digits)');
      return;
    }
    if (!regEmail.trim() || !regEmail.includes('@')) {
      setAuthError('Please enter a valid email ID');
      return;
    }
    const passwordErr = validatePasswordRule(regPassword);
    if (passwordErr) {
      setAuthError(passwordErr);
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError('Passwords do not match');
      return;
    }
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
        body: JSON.stringify({
          name: regName.trim(),
          phone: regPhone.trim(),
          email: regEmail.trim(),
          password: regPassword,
          remember_me: rememberMe,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setAuthError(formatApiError(errBody, 'Registration failed'));
        return;
      }

      const data = await res.json();
      const user: User = data.user;
      if (!data.access_token || !user) {
        setAuthError('Unexpected response from server');
        return;
      }
      saveAuthSession(data.access_token, user, rememberMe);
      setRegPassword('');
      setRegConfirmPassword('');
      setPendingUser(user);
      setAuthSuccess({ firstName: firstNameOf(user.name), isNew: true });
    } catch {
      setAuthError('Unable to reach server. Please ensure the backend is running.');
    } finally {
      setAuthLoading(false);
    }
  };

  const openForgotPasswordView = () => {
    setAuthError('');
    setForgotStep('request');
    setForgotIdentifier(loginIdentifier.trim());
    setForgotMaskedEmail('');
    setForgotOtp('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setAuthView('forgot');
  };

  const handleForgotSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const ident = forgotIdentifier.trim();
    if (!ident) {
      setAuthError('Please enter your registered email ID or phone number');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: ident }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setAuthError(formatApiError(errBody, 'Could not send reset code'));
        return;
      }
      const data = await res.json();
      setForgotMaskedEmail(data.masked_email || 'your registered email');
      setForgotStep('verify');
      showToast(data.message || 'Verification code sent to your email');
    } catch {
      setAuthError('Unable to reach server. Please ensure the backend is running.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ident = forgotIdentifier.trim();
    const code = forgotOtp.trim();
    if (!/^\d{6}$/.test(code)) {
      setAuthError('Enter the 6-digit verification code from your email');
      return;
    }
    const pwErr = validatePasswordRule(forgotNewPassword);
    if (pwErr) {
      setAuthError(pwErr);
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setAuthError('Passwords do not match');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: ident,
          otp: code,
          new_password: forgotNewPassword,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setAuthError(formatApiError(errBody, 'Failed to reset password'));
        return;
      }
      setLoginIdentifier(ident);
      setLoginPassword('');
      setForgotOtp('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setAuthView('login');
      showToast('Password updated. Sign in below');
    } catch {
      setAuthError('Unable to reach server. Please ensure the backend is running.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    const token = getStoredToken();
    if (token) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    void clearNativeAutoTrack();
    clearAuthStorage();
    setTransactions([]);
    setTransactionsHasMore(false);
    setCaptureLogs([]);
    setCurrentUser(null);
    setCurrentPage('dashboard');
    setAuthView('login');
    setAuthError('');
    showToast('Signed out successfully');
  };

  // Called by the auth screen once its green-tick success animation
  // has played (or the user taps "Open my Kuberix").
  const confirmAuth = () => {
    if (!pendingUser) return;
    const user = pendingUser;
    setTransactions([]);
    setCurrentUser(user);
    setPendingUser(null);
    setAuthSuccess(null);
    showToast(`Signed in as ${firstNameOf(user.name)}`);
  };

  const restartAuth = () => {
    clearAllAuthStorage();
    setPendingUser(null);
    setAuthSuccess(null);
    setAuthView('login');
    setAuthError('');
  };

  const openProfilePage = () => {
    if (currentUser) {
      setProfileNameInput(currentUser.name || '');
      setProfileEmailInput(currentUser.email || '');
      setProfilePhoneInput(currentUser.phone || '');
    }
    setProfileCurrentPassword('');
    setCurrentPage('profile');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = profileNameInput.trim();
    const cleanedEmail = profileEmailInput.trim();
    const cleanedPhone = profilePhoneInput.trim();
    if (!cleanedName) {
      showToast('Please enter your full name');
      return;
    }
    if (!cleanedEmail || !cleanedEmail.includes('@')) {
      showToast('Please enter a valid email ID');
      return;
    }
    const normalizedPhoneInput = cleanedPhone.replace(/[\s\-()]+/g, '');
    if (!/^\+?\d{10,15}$/.test(normalizedPhoneInput)) {
      showToast('Enter a valid phone number (10 to 15 digits)');
      return;
    }

    const emailChanged =
      cleanedEmail.toLowerCase() !== (currentUser?.email || '').trim().toLowerCase();
    const storedPhoneDigits = (currentUser?.phone || '').replace(/\D/g, '');
    const inputPhoneDigits = normalizedPhoneInput.replace(/\D/g, '');
    const phoneChanged =
      normalizedPhoneInput !== (currentUser?.phone || '').replace(/[\s\-()]+/g, '') &&
      !(storedPhoneDigits.length >= 10 && inputPhoneDigits.length >= 10 && storedPhoneDigits.slice(-10) === inputPhoneDigits.slice(-10));
    const contactChanged = emailChanged || phoneChanged;
    if (contactChanged && !profileCurrentPassword) {
      showToast('Enter your current password to verify email or phone change');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setProfileSaving(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: cleanedName,
          email: cleanedEmail,
          phone: cleanedPhone,
          ...(contactChanged ? { current_password: profileCurrentPassword } : {}),
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to update profile'));
        return;
      }
      const data = (await res.json()) as User & { access_token?: string };
      const updatedUser: User = {
        user_id: data.user_id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        profile_photo: data.profile_photo,
        created_at: data.created_at,
      };
      const persistInLocal = Boolean(localStorage.getItem('kuberix_token'));
      saveAuthSession(data.access_token || token, updatedUser, persistInLocal);
      setCurrentUser(updatedUser);
      setProfileNameInput(updatedUser.name || '');
      setProfileEmailInput(updatedUser.email || '');
      setProfilePhoneInput(updatedUser.phone || '');
      setProfileCurrentPassword('');
      showToast('Profile information updated');
    } catch {
      showToast('Network error updating profile');
    } finally {
      setProfileSaving(false);
    }
  };

  const resizeImageToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Invalid image file'));
      };
      img.src = objectUrl;
    });
  };

  const handleProfilePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('Please select an image file (JPG, PNG, or WebP)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Image must be smaller than 10 MB');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setPhotoUploading(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const res = await fetch('/api/auth/profile-photo', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ profile_photo: dataUrl }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to upload photo'));
        return;
      }
      const updatedUser = (await res.json()) as User;
      const persistInLocal = Boolean(localStorage.getItem('kuberix_token'));
      saveAuthSession(token, updatedUser, persistInLocal);
      setCurrentUser(updatedUser);
      showToast('Profile photo updated');
    } catch {
      showToast('Could not process or upload image');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleRemoveProfilePhoto = async () => {
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setPhotoUploading(true);
    try {
      const res = await fetch('/api/auth/profile-photo', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        showToast('Failed to remove photo');
        return;
      }
      const updatedUser = (await res.json()) as User;
      const persistInLocal = Boolean(localStorage.getItem('kuberix_token'));
      saveAuthSession(token, updatedUser, persistInLocal);
      setCurrentUser(updatedUser);
      showToast('Profile photo removed');
    } catch {
      showToast('Network error removing photo');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwSaving) return;
    if (!pwCurrent) {
      showToast('Enter your current password');
      return;
    }
    const ruleErr = validatePasswordRule(pwNew);
    if (ruleErr) {
      showToast(ruleErr);
      return;
    }
    if (pwNew !== pwConfirm) {
      showToast('New passwords do not match');
      return;
    }
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }
    setPwSaving(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ current_password: pwCurrent, new_password: pwNew }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to update password'));
        return;
      }
      setPwCurrent('');
      setPwNew('');
      setPwConfirm('');
      setShowChangePassword(false);
      showToast('Password updated. Other sessions revoked.');
    } catch {
      showToast('Network error updating password');
    } finally {
      setPwSaving(false);
    }
  };

  const handleExportAccountJson = async () => {
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }
    try {
      const res = await fetch('/api/auth/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Could not export account data'));
        return;
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kuberix_account_export_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Account data (JSON) downloaded');
    } catch {
      showToast('Network error exporting account data');
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteAcctBusy) return;
    if (deleteAcctConfirmText.trim().toUpperCase() !== 'DELETE') {
      showToast('Type DELETE to confirm permanent account removal');
      return;
    }
    if (!deleteAcctPassword) {
      showToast('Enter your current password to delete your account');
      return;
    }
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }
    setDeleteAcctBusy(true);
    try {
      const res = await fetch('/api/auth/me', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ current_password: deleteAcctPassword }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Could not delete account'));
        return;
      }
      if (currentUser?.user_id) {
        try {
          localStorage.removeItem(`kuberix_limits_${currentUser.user_id}`);
        } catch {
          // ignore
        }
      }
      void clearNativeAutoTrack();
      clearAllAuthStorage();
      setTransactions([]);
      setCurrentUser(null);
      setShowDeleteAccount(false);
      setDeleteAcctPassword('');
      setDeleteAcctConfirmText('');
      showToast('Your account and all records were permanently deleted');
    } catch {
      showToast('Network error deleting account');
    } finally {
      setDeleteAcctBusy(false);
    }
  };

  // -------------------------------------------------------------
  // UPI SCREENSHOT / RECEIPT SCANNER & BANK STATEMENT IMPORTER
  // -------------------------------------------------------------
  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });

  const resizeReceiptImage = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 1400;
          let { width, height } = img;
          if (width > maxSide || height > maxSide) {
            const scale = maxSide / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Invalid image file'));
      };
      img.src = objectUrl;
    });

  const openScanReceiptModal = () => {
    setScanPreviewUrl(null);
    setScanLoading(false);
    setScanSaving(false);
    setScanWarning(null);
    setScanPaymentApp('');
    setScanType('expense');
    setScanAmount('');
    setScanCategory('food');
    setScanDescription('');
    setScanReady(false);
    setModalScanReceipt(true);
  };

  const handleReceiptFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a screenshot or receipt image');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setScanLoading(true);
    setScanReady(false);
    setScanWarning(null);
    try {
      const compressedDataUrl = await resizeReceiptImage(file);
      setScanPreviewUrl(compressedDataUrl);

      const res = await fetch('/api/imports/scan-receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ image_data: compressedDataUrl }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Could not scan receipt'));
        return;
      }
      const data = await res.json();
      const txType: 'expense' | 'income' = data.type === 'income' ? 'income' : 'expense';
      setScanType(txType);
      setScanAmount(data.amount && Number(data.amount) > 0 ? String(data.amount) : '');
      setScanCategory(data.category || (txType === 'income' ? 'Other' : 'other'));
      setScanDescription(data.description || data.merchant || '');
      setScanPaymentApp(data.payment_app || '');
      setScanWarning(data.warning || null);
      setScanReady(true);
    } catch {
      showToast('Error scanning screenshot');
    } finally {
      setScanLoading(false);
    }
  };

  const handleConfirmScannedReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(scanAmount);
    if (isNaN(val) || val <= 0) {
      showToast('Please enter a valid amount');
      return;
    }
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setScanSaving(true);
    try {
      if (scanType === 'income') {
        const res = await fetch('/api/income/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ amount: val, source: scanCategory || 'Other' }),
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          showToast(formatApiError(errBody, 'Failed to save income'));
          return;
        }
        const created = await res.json();
        const savedTx: Transaction = {
          id: created.id,
          type: 'income',
          source: created.source,
          title: created.source,
          description: scanDescription.trim() || `UPI: ${created.source}`,
          amount: Number(created.amount),
          date: created.created_at || new Date().toISOString(),
        };
        setTransactions((prev) => [savedTx, ...prev]);
        showToast(`Recorded +${formatCurrency(val)} from screenshot`);
      } else {
        const res = await fetch('/api/expenses/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            amount: val,
            category: scanCategory || 'other',
            description: scanDescription.trim() || capitalize(scanCategory),
          }),
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          showToast(formatApiError(errBody, 'Failed to save expense'));
          return;
        }
        const created = await res.json();
        const savedTx: Transaction = {
          id: created.id,
          type: 'expense',
          category: (created.category || scanCategory).toLowerCase(),
          title: capitalize(created.category || scanCategory),
          description: created.description || capitalize(created.category || scanCategory),
          amount: Number(created.amount),
          date: created.created_at || new Date().toISOString(),
        };
        setTransactions((prev) => [savedTx, ...prev]);
        showToast(`Recorded -${formatCurrency(val)} from screenshot`);
      }
      setModalScanReceipt(false);
    } catch {
      showToast('Network error saving scanned entry');
    } finally {
      setScanSaving(false);
    }
  };

  const openStatementModal = () => {
    setStatementFileName('');
    setStatementParsing(false);
    setStatementCommitting(false);
    setStatementParserSource('');
    setStatementItems([]);
    setModalStatement(true);
  };

  const handleStatementFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 9 * 1024 * 1024) {
      showToast('Statement file must be smaller than 9 MB');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setStatementFileName(file.name);
    setStatementParsing(true);
    setStatementItems([]);
    try {
      const fileDataUrl = await readFileAsDataUrl(file);
      const res = await fetch('/api/imports/parse-statement', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ file_name: file.name, file_data: fileDataUrl }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Could not parse bank statement'));
        return;
      }
      const data = await res.json();
      const rawList = Array.isArray(data.transactions) ? data.transactions : [];
      setStatementParserSource(data.parser_source || '');
      setStatementItems(
        rawList.map(
          (
            item: {
              type: 'income' | 'expense';
              amount: number;
              category: string;
              description: string;
              date?: string | null;
            },
            idx: number
          ) => ({
            uid: `${idx}-${item.amount}-${item.type}`,
            selected: false,
            type: item.type === 'income' ? 'income' : 'expense',
            amount: Number(item.amount),
            category: item.category || (item.type === 'income' ? 'Other' : 'other'),
            description: item.description || 'Bank transaction',
            date: item.date || null,
          })
        )
      );
      showToast(`Extracted ${rawList.length} transactions`);
    } catch {
      showToast('Failed to read or parse statement file');
    } finally {
      setStatementParsing(false);
    }
  };

  const handleCommitStatement = async () => {
    const selected = statementItems.filter((item) => item.selected && item.amount > 0);
    if (selected.length === 0) {
      showToast('Select at least one transaction to import');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setStatementCommitting(true);
    try {
      const res = await fetch('/api/imports/commit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transactions: selected.map((item) => ({
            type: item.type,
            amount: item.amount,
            category: item.category,
            description: item.description,
            date: item.date,
          })),
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to import transactions'));
        return;
      }
      const data = await res.json();
      await syncTransactionsFromServer();
      setModalStatement(false);
      showToast(data.message || `Imported ${selected.length} transactions`);
    } catch {
      showToast('Network error importing statement');
    } finally {
      setStatementCommitting(false);
    }
  };

  // -------------------------------------------------------------
  // AUTO-TRACK PHONE NOTIFICATIONS & DEDUPLICATION
  // -------------------------------------------------------------
  const loadCaptureLogs = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    setCaptureLoading(true);
    try {
      const res = await fetch('/api/notifications/logs?limit=25', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        clearAuthStorage();
        setTransactions([]);
        setCurrentUser(null);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setCaptureLogs(Array.isArray(data.logs) ? data.logs : []);
      setCaptureCounts({
        created: Number(data.created_count || 0),
        deduplicated: Number(data.deduplicated_count || 0),
      });
    } catch {
      // Keep previous logs if offline
    } finally {
      setCaptureLoading(false);
    }
  }, [clearAuthStorage]);

  const refreshNativeStatus = useCallback(async () => {
    const st = await fetchNativeAutoTrackStatus();
    if (st) setNativeTrackStatus(st);
    setWebAlertPerm(getWebNotificationPermission());
  }, []);

  const openAutoTrackModal = () => {
    setSimResult(null);
    setShowAutoTrackAdvanced(false);
    setModalAutoTrack(true);
    void refreshNativeStatus();
    void loadCaptureLogs();
  };

  const handleToggleAutoTrack = async (next: boolean) => {
    setAutoTrackEnabled(next);
    setAutoTrackEnabledPref(next);
    const token = getStoredToken();
    if (token) {
      const st = await syncNativeAutoTrack(next, token, autoTrackServerUrl);
      if (st) setNativeTrackStatus(st);
    }
    showToast(next ? 'Auto-Track notifications enabled' : 'Auto-Track paused');
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawInput = autoTrackServerUrl.trim();
    const cleaned = setSavedServerUrl(rawInput);
    if (rawInput && !cleaned) {
      showToast('Enter a valid HTTPS server URL');
      return;
    }
    setAutoTrackServerUrl(cleaned || getEffectiveApiOrigin());
    const token = getStoredToken();
    if (token) {
      const st = await syncNativeAutoTrack(autoTrackEnabled, token, cleaned);
      if (st) setNativeTrackStatus(st);
    }
    showToast(cleaned ? 'Backend sync URL saved' : 'Using default origin URL');
  };

  const handleRequestAlertsPermission = async () => {
    const perm = await requestAlertNotificationPermission();
    setWebAlertPerm(perm === 'granted' ? 'granted' : 'denied');
    await refreshNativeStatus();
    showToast(
      perm === 'granted'
        ? 'Confirmation alerts allowed'
        : 'Notifications permission was not granted'
    );
  };

  const applySimPreset = (pkg: string, app: string, title: string, text: string) => {
    setSimPkg(pkg);
    setSimApp(app);
    setSimTitle(title);
    setSimText(text);
    setSimResult(null);
  };

  const handleSimulateNotification = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!simText.trim()) {
      showToast('Enter a notification message to process');
      return;
    }
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }
    setSimRunning(true);
    try {
      const res = await fetch('/api/notifications/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          package_name: simPkg.trim() || 'com.phonepe.app',
          app_name: simApp.trim() || 'PhonePe',
          title: simTitle.trim(),
          text: simText.trim(),
          timestamp_ms: Date.now(),
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to process notification'));
        return;
      }
      const data = await res.json();
      setSimResult({
        status: data.status,
        title: data.notification_title || 'Processed',
        body: data.notification_body || '',
      });
      await loadCaptureLogs();
      if (data.status === 'created') {
        await syncTransactionsFromServer();
        fireConfirmationNotification(
          data.notification_title || 'Transaction Auto-Added',
          data.notification_body || ''
        );
        showToast(data.notification_title || 'Transaction auto-added');
      } else if (data.status === 'deduplicated') {
        await syncTransactionsFromServer();
        showToast('Merged dual notification (no duplicate added)');
      } else {
        showToast(data.notification_body || 'Notification ignored');
      }
    } catch {
      showToast('Network error processing notification');
    } finally {
      setSimRunning(false);
    }
  };

  const handleUndoCapture = async (captureId: number) => {
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }
    try {
      const res = await fetch(`/api/notifications/logs/${captureId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        showToast('Could not undo capture');
        return;
      }
      await loadCaptureLogs();
      await syncTransactionsFromServer();
      showToast('Auto-captured entry removed');
    } catch {
      showToast('Network error removing entry');
    }
  };

  // -------------------------------------------------------------
  // TRANSACTION MUTATION HANDLERS
  // -------------------------------------------------------------
  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (incomeSubmitting) return;
    const val = parseFloat(incomeAmount);
    if (isNaN(val) || val <= 0 || val > 1_000_000_000) {
      showToast('Please enter a valid amount (up to ₹100 Cr)');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setIncomeSubmitting(true);
    try {
      const cleanedNote = incomeNote.trim();
      const res = await fetch('/api/income/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: val,
          source: incomeSource,
          note: cleanedNote || undefined,
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to save income'));
        return;
      }
      const created = await res.json();
      const savedTx: Transaction = {
        id: created.id,
        type: 'income',
        source: created.source,
        title: created.source,
        description: created.note || cleanedNote || `Income from ${created.source}`,
        amount: Number(created.amount),
        date: created.created_at || new Date().toISOString(),
      };
      setTransactions((prev) => [savedTx, ...prev]);
      setIncomeAmount('');
      setIncomeNote('');
      setModalIncome(false);
      showToast(`Added income of ${formatCurrency(val)}`);
    } catch {
      showToast('Network error saving income');
    } finally {
      setIncomeSubmitting(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expenseSubmitting) return;
    const val = parseFloat(expenseAmount);
    if (isNaN(val) || val <= 0 || val > 1_000_000_000) {
      showToast('Please enter a valid amount (up to ₹100 Cr)');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    setExpenseSubmitting(true);
    try {
      const res = await fetch('/api/expenses/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: val,
          category: expenseCategory,
          description: expenseDescription.trim() || capitalize(expenseCategory),
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to save expense'));
        return;
      }
      const created = await res.json();
      const savedTx: Transaction = {
        id: created.id,
        type: 'expense',
        category: (created.category || expenseCategory).toLowerCase(),
        title: capitalize(created.category || expenseCategory),
        description: created.description || capitalize(created.category || expenseCategory),
        amount: Number(created.amount),
        date: created.created_at || new Date().toISOString(),
      };
      setTransactions((prev) => [savedTx, ...prev]);
      setExpenseAmount('');
      setExpenseDescription('');
      setModalExpense(false);
      showToast(`Added expense of ${formatCurrency(val)} in ${capitalize(expenseCategory)}`);
    } catch {
      showToast('Network error saving expense');
    } finally {
      setExpenseSubmitting(false);
    }
  };

  const openEditModalForTx = (tx: Transaction) => {
    setModalEditExpense(tx);
    setEditAmount(String(tx.amount));
    if (tx.type === 'income') {
      setEditCategory(tx.source || tx.title || 'Salary');
      const defLabel = `Income from ${tx.source || tx.title || 'Salary'}`;
      setEditDescription(tx.description === defLabel ? '' : tx.description || '');
    } else {
      setEditCategory(tx.category || 'food');
      setEditDescription(tx.description || tx.title || '');
    }
  };

  const handleSaveEditExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalEditExpense || editSubmitting) return;
    const val = parseFloat(editAmount);
    if (isNaN(val) || val <= 0 || val > 1_000_000_000) {
      showToast('Please enter a valid amount (up to ₹100 Cr)');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    const isInc = modalEditExpense.type === 'income';
    const endpoint = isInc ? `/api/income/${modalEditExpense.id}` : `/api/expenses/${modalEditExpense.id}`;
    const body = isInc
      ? { amount: val, source: editCategory, note: editDescription.trim() }
      : { amount: val, category: editCategory, description: editDescription.trim() };

    setEditSubmitting(true);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, `Failed to update ${isInc ? 'income' : 'expense'}`));
        return;
      }
      const updated = await res.json();
      setTransactions((prev) =>
        prev.map((t) => {
          if (t.id !== modalEditExpense.id || t.type !== modalEditExpense.type) return t;
          if (isInc) {
            const nextSource = updated.source || editCategory;
            return {
              ...t,
              amount: Number(updated.amount ?? val),
              source: nextSource,
              title: nextSource,
              description: updated.note || editDescription.trim() || `Income from ${nextSource}`,
            };
          }
          const nextCat = (updated.category || editCategory).toLowerCase();
          return {
            ...t,
            amount: Number(updated.amount ?? val),
            category: nextCat,
            title: capitalize(nextCat),
            description: updated.description || editDescription.trim(),
          };
        }),
      );
      setModalEditExpense(null);
      showToast(isInc ? 'Income updated' : 'Expense updated');
    } catch {
      showToast(`Network error updating ${isInc ? 'income' : 'expense'}`);
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteTransaction = async (id: number, type: 'income' | 'expense') => {
    const token = getStoredToken();
    if (!token) {
      handleLogout();
      return;
    }

    const endpoint = type === 'income' ? `/api/income/${id}` : `/api/expenses/${id}`;
    try {
      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(formatApiError(errBody, 'Failed to delete transaction'));
        return;
      }
    } catch {
      showToast('Network error deleting transaction');
      return;
    }

    setTransactions((prev) => prev.filter((t) => !(t.id === id && t.type === type)));
    if (modalEditExpense && modalEditExpense.id === id && modalEditExpense.type === type) {
      setModalEditExpense(null);
    }
    showToast('Transaction removed');
  };

  const confirmAndRunDelete = async () => {
    if (!pendingDelete) return;
    setDeleteConfirming(true);
    try {
      if (pendingDelete.kind === 'capture') {
        await handleUndoCapture(pendingDelete.id);
      } else if (pendingDelete.kind === 'photo') {
        await handleRemoveProfilePhoto();
      } else {
        await handleDeleteTransaction(pendingDelete.id, pendingDelete.type);
      }
    } finally {
      setDeleteConfirming(false);
      setPendingDelete(null);
    }
  };
  // -------------------------------------------------------------
  const openBudgetModal = () => {
    setBudgetOverallInput(String(budgetLimits.overall ?? DEFAULT_LIMITS.overall));
    setBudgetFoodInput(String(budgetLimits.food ?? DEFAULT_LIMITS.food));
    setBudgetBillsInput(String(budgetLimits.bills ?? DEFAULT_LIMITS.bills));
    setBudgetTravelInput(String(budgetLimits.travel ?? DEFAULT_LIMITS.travel));
    setBudgetShoppingInput(String(budgetLimits.shopping ?? DEFAULT_LIMITS.shopping));
    setModalBudget(true);
  };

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
    if (action === 'income') {
      if (/\bsalary\b/.test(lower)) category = 'Salary';
      else if (/\b(investment|dividend|return|interest)\b/.test(lower)) category = 'Investment';
      else if (/\b(rental|rent)\b/.test(lower)) category = 'Rental';
      else if (/\b(gift|bonus)\b/.test(lower)) category = 'Gift';
      else if (/\bfreelance\b/.test(lower)) category = 'Freelance';
      else category = 'Other';
    } else if (/\b(food|grocery|groceries|dining|dinner|lunch|breakfast|coffee|cafe|pizza|burger|swiggy|zomato|starbucks|tea)\b/.test(lower)) {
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
    }

    if (!amount || amount <= 0 || Number.isNaN(amount)) {
      setVoiceParsedCommand(null);
      setVoiceStatusText('No amount detected — try e.g. "Spent 250 on coffee"');
      return;
    }

    let note = text.replace(/^(add|spent|spend|paid|logged|received|got|earned|remove|delete)\s+/i, '');
    if (!note || note.length > 32) {
      note = action === 'income' ? `Voice: ${category}` : `Voice: ${capitalize(category)}`;
    }

    setVoiceParsedCommand({ action, amount, category, note });
    setVoiceStatusText('AI Parsed Command Successfully');
  };

  const handleVoiceRecognizedText = (spokenText: string) => {
    setVoiceTranscript(`"${spokenText}"`);
    parseVoiceCommandText(spokenText);
  };

  const openVoiceModal = () => {
    stopVoiceListening();
    setVoiceParsedCommand(null);
    setVoiceStatusText('Tap the mic and speak');
    setVoiceTranscript('Speak clearly with the amount and category');
    setModalVoice(true);
  };

  const startVoiceRecognition = () => {
    if (isVoiceListening) {
      stopVoiceListening();
      setVoiceStatusText('Tap the mic and speak');
      return;
    }

    const SpeechRec =
      (window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((event: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((event: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => never }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setIsVoiceListening(false);
      setVoiceStatusText('Live browser mic requires Chrome or Edge — use Quick Add (+) anytime');
      return;
    }

    setVoiceParsedCommand(null);
    setIsVoiceListening(true);
    setVoiceStatusText('Listening... Speak now (tap again to stop)');

    try {
      const recognition = new SpeechRec();
      speechRecognitionRef.current = recognition;
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const spoken = event.results?.[0]?.[0]?.transcript;
        speechRecognitionRef.current = null;
        setIsVoiceListening(false);
        if (spoken && spoken.trim()) {
          handleVoiceRecognizedText(spoken.trim());
        } else {
          setVoiceStatusText('Could not hear clearly. Tap the mic to try again.');
        }
      };
      recognition.onerror = (event) => {
        speechRecognitionRef.current = null;
        setIsVoiceListening(false);
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setVoiceStatusText('Microphone permission denied. Please allow mic access.');
        } else if (event?.error === 'no-speech') {
          setVoiceStatusText('No speech detected. Tap the mic and try again.');
        } else {
          setVoiceStatusText('Could not capture audio. Tap the mic to try again.');
        }
      };
      recognition.onend = () => {
        speechRecognitionRef.current = null;
        setIsVoiceListening(false);
      };
      recognition.start();
    } catch {
      speechRecognitionRef.current = null;
      setIsVoiceListening(false);
      setVoiceStatusText('Unable to start microphone. Please try again.');
    }
  };

  const executeVoiceCommandAction = async () => {
    if (!voiceParsedCommand || !voiceParsedCommand.amount || voiceSubmitting) {
      if (!voiceParsedCommand || !voiceParsedCommand.amount) {
        showToast('Please speak a valid command with an amount');
      }
      return;
    }

    setVoiceSubmitting(true);
    try {

    const { action, amount, category, note } = voiceParsedCommand;
    const token = getStoredToken();

    if (action === 'remove') {
      const matches = transactions.filter((t) => {
        if (t.type !== 'expense') return false;
        const txCat = (t.category || 'other').toLowerCase();
        const sameAmt = Math.abs(t.amount - amount) < 1;
        return category !== 'other' ? txCat === category && sameAmt : sameAmt;
      });
      if (matches.length === 1) {
        const match = matches[0];
        setModalVoice(false);
        setPendingDelete({
          kind: 'tx',
          id: match.id,
          type: match.type,
          label: `${capitalize(match.category || match.title || 'Expense')} (${formatCurrency(match.amount)})`,
        });
      } else if (matches.length > 1) {
        showToast(`Multiple ${formatCurrency(amount)} entries matched — delete the specific one from Activity`);
      } else {
        showToast(`No exact expense match found for ${capitalize(category)} of ${formatCurrency(amount)}`);
      }
    } else if (action === 'income') {
      if (!token) {
        handleLogout();
        return;
      }
      try {
        const res = await fetch('/api/income/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ amount, source: category }),
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) {
          showToast('Failed to log voice income');
          return;
        }
        const created = await res.json();
        const savedIncome: Transaction = {
          id: created.id,
          type: 'income',
          source: created.source,
          title: created.source,
          description: note,
          amount: Number(created.amount),
          date: created.created_at || new Date().toISOString(),
        };
        setTransactions((prev) => [savedIncome, ...prev]);
      } catch {
        showToast('Network error logging voice income');
        return;
      }
      showToast(`Voice logged: +${formatCurrency(amount)} (${category})`);
    } else {
      if (!token) {
        handleLogout();
        return;
      }
      try {
        const res = await fetch('/api/expenses/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ amount, category, description: note }),
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) {
          showToast('Failed to log voice expense');
          return;
        }
        const created = await res.json();
        const savedExpense: Transaction = {
          id: created.id,
          type: 'expense',
          category: (created.category || category).toLowerCase(),
          title: capitalize(created.category || category),
          description: created.description || note,
          amount: Number(created.amount),
          date: created.created_at || new Date().toISOString(),
        };
        setTransactions((prev) => [savedExpense, ...prev]);
      } catch {
        showToast('Network error logging voice expense');
        return;
      }
      showToast(`Voice logged: -${formatCurrency(amount)} in ${capitalize(category)}`);
    }

    setVoiceParsedCommand(null);
    setModalVoice(false);
    } finally {
      setVoiceSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // AI ADVISOR CHAT
  // -------------------------------------------------------------
  const handleSendChat = async (prompt?: string) => {
    const text = (prompt || chatInput).trim();
    if (!text || chatLoading) return;

    const historyPayload = chatMessages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
    }));

    setChatMessages((prev) => [...prev, { role: 'user', text }]);
    setChatInput('');
    setChatLoading(true);

    const topCatKey = topCategoryInfo.topAmt > 0 ? topCategoryInfo.topCat.toLowerCase() : 'none';

    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const payload = {
        message: text,
        question: text,
        history: historyPayload,
        client_financial_context: {
          total_income: totalIncome,
          total_expenses: totalExpenses,
          net_savings: totalSavings,
          top_category: topCatKey,
          top_category_amount: topCategoryInfo.topAmt,
          overall_budget_limit: budgetLimits.overall || DEFAULT_LIMITS.overall,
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
        setChatMessages((prev) => [...prev, { role: 'assistant', text: data.reply || data.message || 'Sorry, I could not generate a reply.' }]);
      } else {
        throw new Error('Advisor API response not ok');
      }
    } catch {
      setChatMessages((prev) => [...prev, { role: 'assistant', text: 'Advisor is unavailable — check your connection and retry.' }]);
    } finally {
      setChatLoading(false);
    }
  };

  // -------------------------------------------------------------
  // CSV EXPORT
  // -------------------------------------------------------------
  const exportDataCSV = () => {
    if (!transactions.length) {
      showToast('No records to export');
      return;
    }
    let csv = 'ID,Type,Category/Source,Description,Amount,Date\n';
    transactions.forEach((tx) => {
      const cat = tx.category || tx.source || tx.title || 'other';
      const desc = tx.description || tx.title || '';
      csv += `${csvCell(tx.id)},${csvCell(tx.type)},${csvCell(cat)},${csvCell(desc)},${Number(tx.amount || 0)},${csvCell(tx.date || '')}\n`;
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

  // Budget calculations (strictly current calendar month)
  const budgetSpent = monthlyExpenses;
  const budgetOverall = budgetLimits.overall || DEFAULT_LIMITS.overall;
  const budgetRatio = budgetOverall > 0 ? Math.round((budgetSpent / budgetOverall) * 100) : 0;
  const budgetRemaining = budgetOverall - budgetSpent;

  // Active category budget rows (current calendar month)
  const activeCategoryBudgets = useMemo(() => {
    const list: Array<{ key: string; label: string; spent: number; limit: number | null }> = [];
    const meta: Record<string, { label: string; defaultLimit?: number }> = {
      food: { label: 'Food & Dining', defaultLimit: budgetLimits.food },
      bills: { label: 'Bills & Utilities', defaultLimit: budgetLimits.bills },
      travel: { label: 'Travel & Fuel', defaultLimit: budgetLimits.travel },
      shopping: { label: 'Shopping', defaultLimit: budgetLimits.shopping },
      entertainment: { label: 'Entertainment' },
      health: { label: 'Health & Medical' },
      education: { label: 'Education' },
    };

    Object.entries(monthlyCategoryTotals).forEach(([key, amount]) => {
      if (amount > 0) {
        const k = key.toLowerCase();
        const m = meta[k] || { label: capitalize(k) };
        const configured = (budgetLimits as Record<string, number | undefined>)[k];
        const lim = typeof configured === 'number' && configured > 0 ? configured : m.defaultLimit && m.defaultLimit > 0 ? m.defaultLimit : null;
        list.push({ key: k, label: m.label, spent: amount, limit: lim });
      }
    });

    list.sort((a, b) => b.spent - a.spent);
    return list;
  }, [monthlyCategoryTotals, budgetLimits]);

  // =============================================================
  // SCREEN 1: DEDICATED AUTHENTICATION (LOGIN & SIGN UP PAGES)
  // =============================================================
  if (checkingAuth) {
    return (
      <div className="auth-screen">
        <div className="auth-container" style={{ justifyContent: 'center', textAlign: 'center' }}>
          <div className="auth-brand-header" style={{ marginBottom: '12px' }}>
            <div className="brand-logo-pill">
              <div className="brand-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                  <path d="M7 5v14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                  <path d="M10 12l6-7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                  <path d="M10 12l6 7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </div>
              <span className="brand-name">Kuberix</span>
            </div>
          </div>
          <p role="status" aria-live="polite" style={{ color: 'var(--text-muted)', fontSize: '13px', fontWeight: 400 }}>
            Verifying your session…
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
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
        onResetPassword={handleResetPasswordSubmit}
        onOpenForgot={openForgotPasswordView}
        authSuccess={authSuccess}
        onEnter={confirmAuth}
        onRestart={restartAuth}
        toastMessage={toastMessage}
        isAndroidNative={isAndroidNative()}
        apiOriginConfigured={Boolean(getEffectiveApiOrigin())}
        serverUrl={autoTrackServerUrl}
        setServerUrl={setAutoTrackServerUrl}
        onSaveServerUrl={handleSaveServerUrl}
      />
    );
  }

  // =============================================================
  // SCREEN 2: MAIN APP CONTAINER (PHONE VIEWPORT 420PX)
  // =============================================================
  const userInitial = (currentUser.name || 'U').charAt(0).toUpperCase();

  return (
    <div className="app-viewport">
      <main className="main-content">
        {/* =====================================================
            PAGE 1: HOME DASHBOARD
        ====================================================== */}
        {currentPage === 'dashboard' && (
          <div className="app-page" key="page-dashboard">
            {/* TOPBAR */}
            <header className="app-topbar">
              <div className="topbar-user-wrap">
                <span className="topbar-live-clock">
                  {liveTime.toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true,
                  })}
                </span>
                <h1 className="topbar-heading">
                  {currentUser.name && currentUser.name.trim()
                    ? `${firstNameOf(currentUser.name)}'s Wallet`
                    : 'My Wallet'}
                </h1>
              </div>
              <div className="topbar-actions-group">
                <button
                  type="button"
                  className="topbar-icon-btn voice-mic-btn"
                  onClick={openVoiceModal}
                  aria-label="Voice entry"
                  title="Voice entry"
                >
                  <Mic size={16} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  className="topbar-icon-btn ai-advisor-btn"
                  onClick={() => setModalAdvisor(true)}
                  aria-label="Financial assistant"
                  title="Financial assistant"
                >
                  <MessageSquare size={16} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  className="topbar-avatar-btn"
                  onClick={openProfilePage}
                  aria-label="My Profile"
                  title="My Profile"
                >
                  {currentUser.profile_photo ? (
                    <img src={currentUser.profile_photo} alt={currentUser.name} className="avatar-photo-img" />
                  ) : (
                    <span>{userInitial}</span>
                  )}
                </button>
              </div>
            </header>

            {/* HERO LEDGER CARD */}
            <section className="hero-wallet-card">
              <div className="wallet-card-header">
                <div className="wallet-title-group">
                  <span className="wallet-card-label">Net ledger balance</span>
                  <button
                    type="button"
                    className="balance-eye-btn"
                    onClick={() => setIsBalanceHidden(!isBalanceHidden)}
                    aria-label="Toggle balance visibility"
                  >
                    {isBalanceHidden ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
                  </button>
                </div>
                <span className="wallet-badge">INR</span>
              </div>

              <div className="wallet-balance-row">
                <h2 className="wallet-balance-text">
                  {isBalanceHidden ? '₹ ••••••' : formatCurrency(netBalance)}
                </h2>
              </div>

              {/* 3-STAT STRIP (INCOME / SPENT / SAVED) */}
              <div className="wallet-stats-strip">
                <div className="wallet-stat-cell income-cell">
                  <span className="stat-cell-dot"></span>
                  <div className="stat-cell-info">
                    <small>Income</small>
                    <strong>{isBalanceHidden ? '••••' : formatCurrency(totalIncome)}</strong>
                  </div>
                </div>

                <div className="wallet-stat-divider"></div>

                <div className="wallet-stat-cell expense-cell">
                  <span className="stat-cell-dot"></span>
                  <div className="stat-cell-info">
                    <small>Spent</small>
                    <strong>{isBalanceHidden ? '••••' : formatCurrency(totalExpenses)}</strong>
                  </div>
                </div>

                <div className="wallet-stat-divider"></div>

                <div className="wallet-stat-cell savings-cell">
                  <span className="stat-cell-dot"></span>
                  <div className="stat-cell-info">
                    <small>Saved</small>
                    <strong>{isBalanceHidden ? '••••' : formatCurrency(totalSavings)}</strong>
                  </div>
                </div>
              </div>

              {/* ACTION BUTTONS */}
              <div className="wallet-actions-grid">
                <button type="button" className="wallet-btn income-btn" onClick={() => setModalIncome(true)}>
                  <Plus size={16} strokeWidth={1.5} />
                  <span>Add Income</span>
                </button>
                <button type="button" className="wallet-btn expense-btn" onClick={() => setModalExpense(true)}>
                  <Minus size={16} strokeWidth={1.5} />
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
                    <span>{isBalanceHidden ? '••••' : formatCurrency(budgetSpent)}</span>{' '}
                    <span>of {isBalanceHidden ? '••••' : formatCurrency(budgetOverall)}</span>
                  </p>
                </div>
                <button type="button" className="card-action-link-btn" onClick={openBudgetModal}>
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
                    style={{ color: budgetRemaining < 0 ? 'var(--expense-red)' : 'var(--text-muted)' }}
                  >
                    {isBalanceHidden
                      ? '••••'
                      : budgetRemaining >= 0
                        ? `${formatCurrency(budgetRemaining)} remaining`
                        : `${formatCurrency(Math.abs(budgetRemaining))} over limit`}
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
                    <span>No category expenses recorded this month</span>
                  </div>
                ) : (
                  (isBudgetExpanded ? activeCategoryBudgets : activeCategoryBudgets.slice(0, 2)).map((item) => {
                    const hasLimit = item.limit !== null && item.limit > 0;
                    const pct = hasLimit && item.limit ? Math.round((item.spent / item.limit) * 100) : 0;
                    const statusClass = !hasLimit ? 'safe' : pct > 100 ? 'danger' : pct >= 75 ? 'warning' : 'safe';
                    const statusLabel = !hasLimit ? 'No limit set' : pct > 100 ? `Exceeded (${pct}%)` : `${pct}%`;

                    return (
                      <div className="category-budget-row" key={item.key}>
                        <div className="cat-budget-header">
                          <div className="cat-budget-title">
                            <span className="cat-dot"></span>
                            <span>{item.label}</span>
                            <span className={`cat-budget-badge ${statusClass}`}>{statusLabel}</span>
                          </div>
                          <div className="cat-budget-amounts">
                            <strong>{isBalanceHidden ? '••••' : formatCurrency(item.spent)}</strong>
                            {hasLimit && item.limit ? ` / ${isBalanceHidden ? '••••' : formatCurrency(item.limit)}` : ''}
                          </div>
                        </div>
                        <div className="cat-meter-track">
                          <div className={`cat-meter-fill ${statusClass}`} style={{ width: `${hasLimit ? Math.min(pct, 100) : 0}%` }}></div>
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
                        strokeWidth="2"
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

            {/* SPENDING NOTES CARD */}
            <section className="section-card insights-card">
              <div className="card-header-row">
                <div>
                  <h2>Spending Notes</h2>
                  <p>Monthly balance summary</p>
                </div>
                <button
                  type="button"
                  className="refresh-pill-btn"
                  onClick={async () => {
                    await syncTransactionsFromServer();
                    showToast('Ledger summary updated');
                  }}
                  aria-label="Refresh summary"
                >
                  <span>Refresh</span>
                </button>
              </div>

              <div className="insights-content-box">
                {monthlyIncome > 0 && monthlySavings >= monthlyIncome * 0.2 && (
                  <div className="insight-item">
                    <span className="insight-icon-pill">
                      <TrendingUp size={16} strokeWidth={1.5} />
                    </span>
                    <div className="insight-item-body">
                      <strong>Healthy monthly savings rate</strong>
                      <p>
                        You saved {Math.round((monthlySavings / monthlyIncome) * 100)}% this month (
                        {isBalanceHidden ? '••••' : formatCurrency(monthlySavings)}), above the 20% target.
                      </p>
                    </div>
                  </div>
                )}

                {budgetRemaining < 0 && (
                  <div className="insight-item">
                    <span className="insight-icon-pill">
                      <AlertTriangle size={16} strokeWidth={1.5} />
                    </span>
                    <div className="insight-item-body">
                      <strong>Monthly limit exceeded</strong>
                      <p>
                        Spending is {isBalanceHidden ? '••••' : formatCurrency(Math.abs(budgetRemaining))} above your monthly limit of{' '}
                        {isBalanceHidden ? '••••' : formatCurrency(budgetOverall)}.
                      </p>
                    </div>
                  </div>
                )}

                <div className="insight-item">
                  <span className="insight-icon-pill">
                    <BarChart3 size={16} strokeWidth={1.5} />
                  </span>
                  <div className="insight-item-body">
                    <strong>50/30/20 allocation benchmark</strong>
                    {monthlyIncome > 0 ? (
                      <p>
                        On this month&apos;s {isBalanceHidden ? '••••' : formatCurrency(monthlyIncome)} income, 50% for essentials is{' '}
                        {isBalanceHidden ? '••••' : formatCurrency(monthlyIncome * 0.5)} and 20% for savings is{' '}
                        {isBalanceHidden ? '••••' : formatCurrency(monthlyIncome * 0.2)}.
                      </p>
                    ) : (
                      <p>Log this month&apos;s income to calculate your personalized 50/30/20 budget targets.</p>
                    )}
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
                      <div className="transaction-row" key={`${tx.type}-${tx.id}`}>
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
                          <span className="tx-amount expense">
                            {isBalanceHidden ? '••••' : `-₹${tx.amount.toLocaleString('en-IN')}`}
                          </span>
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
                              onClick={() =>
                                setPendingDelete({
                                  kind: 'tx',
                                  id: tx.id,
                                  type: tx.type,
                                  label: `${tx.description || tx.title} (${formatCurrency(tx.amount)})`,
                                })
                              }
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                )}
              </div>
              {transactionsHasMore && (
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px', textAlign: 'center' }}>
                  Showing your latest {transactions.length} transactions. Export CSV or JSON for your full history.
                </p>
              )}
            </section>
          </div>
        )}

        {/* =====================================================
            PAGE 2: ANALYTICS OVERVIEW
        ====================================================== */}
        {currentPage === 'analytics' && (
          <div className="app-page" key="page-analytics">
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
                <h3 className="income-text">{isBalanceHidden ? '••••' : formatCurrency(totalIncome)}</h3>
                <small>Money added</small>
              </div>

              <div className="metric-card">
                <span className="metric-label">Total Outflow</span>
                <h3 className="expense-text">{isBalanceHidden ? '••••' : formatCurrency(totalExpenses)}</h3>
                <small>Money spent</small>
              </div>

              <div className="metric-card highlight-metric">
                <span className="metric-label">Highest Category</span>
                <h3>{topCategoryInfo.topCat}</h3>
                <small>
                  {topCategoryInfo.topAmt > 0 ? (isBalanceHidden ? '••••' : formatCurrency(topCategoryInfo.topAmt)) : 'No expenses yet'}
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
          <div className="app-page" key="page-transactions">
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
                <button type="button" className="quick-pill-btn scan" onClick={openScanReceiptModal} title="Scan UPI screenshot or receipt">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                    <circle cx="12" cy="13" r="3" />
                  </svg>
                  <span>Scan UPI</span>
                </button>
                <button type="button" className="quick-pill-btn import" onClick={openStatementModal} title="Import CSV, TXT, or PDF bank statement">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>Statement</span>
                </button>
                <button type="button" className="quick-pill-btn autotrack" onClick={openAutoTrackModal} title="Auto-read phone UPI & bank notifications">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                  </svg>
                  <span>Auto-Track</span>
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
                <h4 className="income-text">{isBalanceHidden ? '••••' : formatCurrency(totalIncome)}</h4>
              </div>
              <div className="activity-stat-cell">
                <span className="activity-stat-label">Expenses</span>
                <h4 className="expense-text">{isBalanceHidden ? '••••' : formatCurrency(totalExpenses)}</h4>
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
                      <div className="transaction-row" key={`${tx.type}-${tx.id}`}>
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
                            {isBalanceHidden ? '••••' : `${isInc ? '+' : '-'}₹${tx.amount.toLocaleString('en-IN')}`}
                          </span>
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
                              onClick={() =>
                                setPendingDelete({
                                  kind: 'tx',
                                  id: tx.id,
                                  type: tx.type,
                                  label: `${tx.description || tx.title} (${formatCurrency(tx.amount)})`,
                                })
                              }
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
              {transactionsHasMore && (
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '10px', textAlign: 'center' }}>
                  Showing your latest {transactions.length} transactions. Export CSV or JSON for your full history.
                </p>
              )}
            </section>
          </div>
        )}

        {/* =====================================================
            PAGE 4: PORTFOLIO & WATCHLIST
        ====================================================== */}
        {currentPage === 'invest' && (
          <div className="app-page" key="page-invest">
            <PortfolioSection
              key={currentUser.user_id}
              monthlyExpenses={monthlyExpenses}
              totalSavings={totalSavings}
              isBalanceHidden={isBalanceHidden}
              getToken={getStoredToken}
              onUnauthorized={handleLogout}
              onShowToast={showToast}
              onBackHome={() => setCurrentPage('dashboard')}
            />
          </div>
        )}
        {/* =====================================================
            PAGE 5: DEDICATED USER PROFILE PAGE
        ====================================================== */}
        {currentPage === 'profile' && (
          <div className="app-page" key="page-profile">
            <header className="profile-page-topbar">
              <button
                type="button"
                className="profile-back-btn"
                onClick={() => setCurrentPage('dashboard')}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Back</span>
              </button>
              <h1>My Profile</h1>
              <span className="user-id-badge">{currentUser.user_id}</span>
            </header>

            {/* PROFILE HERO SUMMARY */}
            <section className="section-card profile-hero-card">
              <div className="profile-avatar-upload-wrap">
                <div className="large-avatar-circle">
                  {currentUser.profile_photo ? (
                    <img src={currentUser.profile_photo} alt={currentUser.name} className="avatar-photo-img" />
                  ) : (
                    <span>{userInitial}</span>
                  )}
                </div>
                <button
                  type="button"
                  className="profile-camera-badge"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={photoUploading}
                  aria-label="Upload profile photo"
                  title="Upload profile photo"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                    <circle cx="12" cy="13" r="3" />
                  </svg>
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleProfilePhotoChange}
                />
              </div>
              <div className="profile-names-wrap">
                <h4>{currentUser.name}</h4>
                <p>{currentUser.email || 'No email added'}</p>
                <p>{currentUser.phone || 'No phone number added'}</p>
                <span className="profile-member-since">
                  Member since {formatDate(currentUser.created_at || undefined)}
                </span>
                <div className="profile-photo-actions">
                  <button
                    type="button"
                    className="profile-photo-btn"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={photoUploading}
                  >
                    {photoUploading
                      ? 'Uploading...'
                      : currentUser.profile_photo
                        ? 'Change Photo'
                        : 'Upload Photo'}
                  </button>
                  {currentUser.profile_photo && (
                    <button
                      type="button"
                      className="profile-photo-remove-btn"
                      onClick={() => setPendingDelete({ kind: 'photo', label: 'your profile photo' })}
                      disabled={photoUploading}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* ACCOUNT INFORMATION & EDIT FORM */}
            <section className="section-card">
              <div className="card-header-row">
                <div>
                  <h2>Personal Information</h2>
                  <p>Your registered identity and contact details</p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile}>
                <div className="form-group">
                  <label htmlFor="profileUserId">User ID</label>
                  <div className="input-wrap profile-readonly-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="18" height="14" x="3" y="5" rx="2" />
                        <line x1="7" y1="10" x2="12" y2="10" />
                        <line x1="7" y1="14" x2="17" y2="14" />
                      </svg>
                    </span>
                    <input type="text" id="profileUserId" value={currentUser.user_id} readOnly />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="profileName">Full Name</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      id="profileName"
                      value={profileNameInput}
                      onChange={(e) => setProfileNameInput(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="profileEmail">Email ID</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      id="profileEmail"
                      value={profileEmailInput}
                      onChange={(e) => setProfileEmailInput(e.target.value)}
                      placeholder="you@example.com"
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="profilePhone">Phone Number</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <input
                      type="tel"
                      id="profilePhone"
                      value={profilePhoneInput}
                      onChange={(e) => setProfilePhoneInput(e.target.value)}
                      placeholder="+91 98765 43210"
                      required
                    />
                  </div>
                </div>

                {(profileEmailInput.trim().toLowerCase() !== (currentUser.email || '').trim().toLowerCase() ||
                  profilePhoneInput.replace(/[\s\-()]+/g, '') !== (currentUser.phone || '').replace(/[\s\-()]+/g, '')) && (
                  <div className="form-group">
                    <label htmlFor="profileCurrentPassword">Current Password (required to change email/phone)</label>
                    <div className="input-wrap">
                      <input
                        type="password"
                        id="profileCurrentPassword"
                        value={profileCurrentPassword}
                        onChange={(e) => setProfileCurrentPassword(e.target.value)}
                        placeholder="Enter current password to verify"
                        required
                        autoComplete="current-password"
                      />
                    </div>
                  </div>
                )}

                <button type="submit" className="submit-btn primary-btn" disabled={profileSaving}>
                  <span>{profileSaving ? 'Saving...' : 'Save Profile Changes'}</span>
                </button>
              </form>
            </section>

            {/* ACCOUNT SECURITY: CHANGE PASSWORD & DELETE ACCOUNT */}
            <section className="section-card">
              <div className="profile-options-list">
                <button
                  type="button"
                  className="profile-option-row"
                  onClick={() => setShowChangePassword((v) => !v)}
                >
                  <div className="option-icon-label">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>Change Password</span>
                  </div>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
                {showChangePassword && (
                  <form onSubmit={handleChangePassword} style={{ padding: '12px 4px 4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="pwCurrentInput">Current Password</label>
                      <div className="input-wrap">
                        <input
                          id="pwCurrentInput"
                          type="password"
                          value={pwCurrent}
                          onChange={(e) => setPwCurrent(e.target.value)}
                          required
                          autoComplete="current-password"
                        />
                      </div>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="pwNewInput">New Password (8–64 chars)</label>
                      <div className="input-wrap">
                        <input
                          id="pwNewInput"
                          type="password"
                          value={pwNew}
                          onChange={(e) => setPwNew(e.target.value)}
                          minLength={8}
                          maxLength={64}
                          required
                          autoComplete="new-password"
                        />
                      </div>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="pwConfirmInput">Confirm New Password</label>
                      <div className="input-wrap">
                        <input
                          id="pwConfirmInput"
                          type="password"
                          value={pwConfirm}
                          onChange={(e) => setPwConfirm(e.target.value)}
                          minLength={8}
                          maxLength={64}
                          required
                          autoComplete="new-password"
                        />
                      </div>
                    </div>
                    <button type="submit" className="submit-btn primary-btn" disabled={pwSaving}>
                      <span>{pwSaving ? 'Updating...' : 'Update Password'}</span>
                    </button>
                  </form>
                )}

                <button type="button" className="profile-option-row" onClick={openAutoTrackModal}>
                  <div className="option-icon-label">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                    </svg>
                    <span>Auto-Track Phone Notifications</span>
                    <span className={`autotrack-pill ${isAndroidNative() && autoTrackEnabled ? 'on' : 'off'}`}>
                      {isAndroidNative() ? (autoTrackEnabled ? 'On' : 'Paused') : 'Preview'}
                    </span>
                  </div>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
                <button type="button" className="profile-option-row" onClick={exportDataCSV}>
                  <div className="option-icon-label">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>Export Transactions (CSV)</span>
                  </div>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
                <button type="button" className="profile-option-row" onClick={() => void handleExportAccountJson()}>
                  <div className="option-icon-label">
                    <FileText size={18} strokeWidth={2} />
                    <span>Export Full Account Data (JSON)</span>
                  </div>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="profile-option-row"
                  onClick={() => setShowDeleteAccount((v) => !v)}
                  style={{ color: 'var(--expense-red)' }}
                >
                  <div className="option-icon-label">
                    <AlertTriangle size={18} strokeWidth={2} />
                    <span>Delete Account &amp; Data</span>
                  </div>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
                {showDeleteAccount && (
                  <form onSubmit={handleDeleteAccount} style={{ padding: '12px 4px 4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <p style={{ fontSize: '12px', color: 'var(--expense-red)', margin: 0 }}>
                      Permanently deletes your account, transactions, holdings, watchlist, and captured alerts.
                    </p>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="deleteAcctPwInput">Current Password</label>
                      <div className="input-wrap">
                        <input
                          id="deleteAcctPwInput"
                          type="password"
                          value={deleteAcctPassword}
                          onChange={(e) => setDeleteAcctPassword(e.target.value)}
                          required
                          autoComplete="current-password"
                        />
                      </div>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="deleteAcctConfirmInput">Type DELETE to confirm</label>
                      <div className="input-wrap">
                        <input
                          id="deleteAcctConfirmInput"
                          type="text"
                          value={deleteAcctConfirmText}
                          onChange={(e) => setDeleteAcctConfirmText(e.target.value)}
                          placeholder="DELETE"
                          required
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="submit-btn"
                      style={{ background: 'var(--expense-red)', color: '#fff' }}
                      disabled={deleteAcctBusy}
                    >
                      <span>{deleteAcctBusy ? 'Deleting Account...' : 'Permanently Delete Account'}</span>
                    </button>
                  </form>
                )}
              </div>

              <button type="button" className="logout-btn-full" onClick={handleLogout}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                <span>Sign Out</span>
              </button>
            </section>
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
          aria-label="Home"
        >
          <Home size={18} strokeWidth={1.5} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'analytics' ? 'active' : ''}`}
          onClick={() => setCurrentPage('analytics')}
          aria-label="Analytics"
        >
          <BarChart3 size={18} strokeWidth={1.5} />
          <span>Analytics</span>
        </button>

        {/* CENTER QUICK ADD FAB */}
        <button
          type="button"
          className="bottom-nav-fab"
          onClick={() => setModalQuickAdd(true)}
          aria-label="Add Entry"
        >
          <Plus size={18} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'transactions' ? 'active' : ''}`}
          onClick={() => setCurrentPage('transactions')}
          aria-label="Activity"
        >
          <FileText size={18} strokeWidth={1.5} />
          <span>Activity</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-tab ${currentPage === 'invest' ? 'active' : ''}`}
          onClick={() => setCurrentPage('invest')}
          aria-label="Invest"
        >
          <TrendingUp size={18} strokeWidth={1.5} />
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
              <button
                type="button"
                className="quick-choice-btn scan-choice"
                onClick={() => {
                  setModalQuickAdd(false);
                  openScanReceiptModal();
                }}
              >
                <div className="choice-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                    <circle cx="12" cy="13" r="3" />
                  </svg>
                </div>
                <strong>Scan UPI / Bill</strong>
                <small>GPay, PhonePe, Paytm, receipts</small>
              </button>
              <button
                type="button"
                className="quick-choice-btn statement-choice"
                onClick={() => {
                  setModalQuickAdd(false);
                  openStatementModal();
                }}
              >
                <div className="choice-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="12" y1="18" x2="12" y2="12" />
                    <polyline points="9 15 12 12 15 15" />
                  </svg>
                </div>
                <strong>Bank Statement</strong>
                <small>Import CSV, TXT, or PDF</small>
              </button>
              <button
                type="button"
                className="quick-choice-btn autotrack-choice"
                onClick={() => {
                  setModalQuickAdd(false);
                  openAutoTrackModal();
                }}
              >
                <div className="choice-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                  </svg>
                </div>
                <div className="choice-text-inline">
                  <strong>Auto-Track Notifications</strong>
                  <small>Zero-touch UPI & bank alert listener with smart deduplication</small>
                </div>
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

              <button type="submit" className="submit-btn income-submit-btn" disabled={incomeSubmitting}>
                <span>{incomeSubmitting ? 'Saving...' : 'Confirm Income'}</span>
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

              <button type="submit" className="submit-btn expense-submit-btn" disabled={expenseSubmitting}>
                <span>{expenseSubmitting ? 'Saving...' : 'Confirm Expense'}</span>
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
                <h3>{modalEditExpense.type === 'income' ? 'Modify Income' : 'Modify Expense'}</h3>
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
                <label htmlFor="editExpenseCategory">
                  {modalEditExpense.type === 'income' ? 'Income Source' : 'Category'}
                </label>
                <div className="input-wrap">
                  <select
                    id="editExpenseCategory"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    required
                  >
                    {modalEditExpense.type === 'income' ? (
                      <>
                        <option value="Salary">Salary</option>
                        <option value="Freelance">Freelance / Consulting</option>
                        <option value="Investment">Investment Return</option>
                        <option value="Rental">Rental Income</option>
                        <option value="Gift">Gift / Bonus</option>
                        <option value="Other">Other Income</option>
                      </>
                    ) : (
                      <>
                        <option value="food">Food & Dining</option>
                        <option value="bills">Bills & Utilities</option>
                        <option value="travel">Travel & Fuel</option>
                        <option value="shopping">Shopping</option>
                        <option value="entertainment">Entertainment</option>
                        <option value="health">Health & Medical</option>
                        <option value="education">Education</option>
                        <option value="other">Other</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="editExpenseDescription">
                  {modalEditExpense.type === 'income' ? 'Note (optional)' : 'Description'}
                </label>
                <div className="input-wrap">
                  <input
                    type="text"
                    id="editExpenseDescription"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    required={modalEditExpense.type !== 'income'}
                  />
                </div>
              </div>

              <div className="modal-actions-dual">
                <button
                  type="button"
                  className="delete-outline-btn"
                  disabled={editSubmitting}
                  onClick={() =>
                    setPendingDelete({
                      kind: 'tx',
                      id: modalEditExpense.id,
                      type: modalEditExpense.type,
                      label: `${modalEditExpense.description || modalEditExpense.title} (${formatCurrency(modalEditExpense.amount)})`,
                    })
                  }
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                  <span>Delete</span>
                </button>
                <button type="submit" className="submit-btn primary-btn flex-1" disabled={editSubmitting}>
                  <span>{editSubmitting ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. VOICE COMMAND ASSISTANT MODAL */}
      {modalVoice && (
        <div
          className="modal-overlay"
          onClick={() => {
            stopVoiceListening();
            setModalVoice(false);
          }}
        >
          <div className="bottom-sheet-card voice-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge">Voice</span>
                <h3>Speak to Record</h3>
              </div>
              <button
                type="button"
                className="modal-close-icon"
                onClick={() => {
                  stopVoiceListening();
                  setModalVoice(false);
                }}
                aria-label="Close"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="voice-hero-box">
              <div className="voice-mic-wave-wrap">
                <button
                  type="button"
                  className={`voice-mic-circle ${isVoiceListening ? 'recording' : ''}`}
                  onClick={startVoiceRecognition}
                  aria-label={isVoiceListening ? 'Stop listening' : 'Start voice recording'}
                >
                  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                </button>
                <div className="voice-wave-ring"></div>
                <div className="voice-wave-ring wave-2"></div>
              </div>
              <span className={`voice-status-badge ${isVoiceListening ? 'recording' : ''}`}>{voiceStatusText}</span>
              <p className="voice-transcript-bubble">{voiceTranscript}</p>
            </div>

            {/* PREDICTED ACTION CARD */}
            {voiceParsedCommand && (
              <div className="voice-parsed-card">
                <div className="parsed-badge-row">
                  <span className={`action-type-badge ${voiceParsedCommand.action}`}>
                    {voiceParsedCommand.action === 'income'
                      ? 'Add Income'
                      : voiceParsedCommand.action === 'remove'
                        ? 'Remove Record'
                        : 'Add Expense'}
                  </span>
                  <strong className="parsed-amount-display">
                    {voiceParsedCommand.action === 'income' ? '+' : '-'}
                    {formatCurrency(voiceParsedCommand.amount)}
                  </strong>
                </div>

                <div className="parsed-details-list">
                  <div className="parsed-row">
                    <span className="parsed-label">Category</span>
                    <span className="parsed-val">{capitalize(voiceParsedCommand.category)}</span>
                  </div>
                  <div className="parsed-row">
                    <span className="parsed-label">Note</span>
                    <span className="parsed-val">{voiceParsedCommand.note}</span>
                  </div>
                </div>

                <div className="voice-action-buttons">
                  <button
                    type="button"
                    className="voice-retry-btn"
                    onClick={startVoiceRecognition}
                    disabled={voiceSubmitting}
                  >
                    Speak Again
                  </button>
                  <button
                    type="button"
                    className={`confirm-voice-btn ${voiceParsedCommand.action}`}
                    onClick={executeVoiceCommandAction}
                    disabled={voiceSubmitting}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{voiceSubmitting ? 'Recording...' : 'Confirm & Record'}</span>
                  </button>
                </div>
              </div>
            )}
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
                    min="1"
                    step="any"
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
                      step="any"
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
                      step="any"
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
                      step="any"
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
                      step="any"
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
                  <MessageSquare size={16} strokeWidth={1.5} />
                </div>
                <div>
                  <h3>Spending Assistant</h3>
                  <span className="advisor-status-pill">Educational AI • Gemini</span>
                </div>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalAdvisor(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '0 0 8px' }}>
              Educational budgeting estimates only — not financial advice. Questions and ledger summaries are sent to Gemini when enabled.
            </p>

            {/* CHAT MESSAGES THREAD */}
            <div className="advisor-chat-thread">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`advisor-msg ${msg.role === 'assistant' ? 'bot' : 'user'}`}>
                  <div style={{ fontSize: '13.5px', lineHeight: 1.5 }}>{renderAdvisorText(msg.text)}</div>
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

      {/* 8. SCAN UPI SCREENSHOT / RECEIPT MODAL */}
      {modalScanReceipt && (
        <div className="modal-overlay" onClick={() => setModalScanReceipt(false)}>
          <div className="bottom-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge">Receipt scan</span>
                <h3>Scan UPI / Receipt</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalScanReceipt(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleReceiptFileSelect}
            />

            {!scanPreviewUrl ? (
              <button
                type="button"
                className="import-dropzone"
                onClick={() => receiptInputRef.current?.click()}
              >
                <div className="import-dropzone-icon">
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                    <circle cx="12" cy="13" r="3" />
                  </svg>
                </div>
                <strong>Upload UPI Screenshot or Bill</strong>
                <span>Supports Google Pay, PhonePe, Paytm, and paper receipts • Processed via Gemini Vision when configured</span>
              </button>
            ) : (
              <div className="scan-preview-wrap">
                <img src={scanPreviewUrl} alt="Uploaded receipt preview" className="scan-preview-img" />
                <div className="scan-preview-meta">
                  {scanPaymentApp && <span className="sheet-badge">{scanPaymentApp}</span>}
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => receiptInputRef.current?.click()}
                    disabled={scanLoading || scanSaving}
                  >
                    Choose Another
                  </button>
                </div>
              </div>
            )}

            {scanLoading && (
              <div className="import-loading-box">
                <span className="typing-dot"></span>
                <span>Analyzing screenshot with Gemini Vision...</span>
              </div>
            )}

            {scanWarning && !scanLoading && (
              <div className="import-warning-banner">{scanWarning}</div>
            )}

            {scanReady && !scanLoading && (
              <form onSubmit={handleConfirmScannedReceipt}>
                <div className="filter-segmented-dock" style={{ marginBottom: '12px' }}>
                  <button
                    type="button"
                    className={`filter-tab ${scanType === 'expense' ? 'active' : ''}`}
                    onClick={() => {
                      setScanType('expense');
                      setScanCategory('food');
                    }}
                  >
                    Expense
                  </button>
                  <button
                    type="button"
                    className={`filter-tab ${scanType === 'income' ? 'active' : ''}`}
                    onClick={() => {
                      setScanType('income');
                      setScanCategory('Other');
                    }}
                  >
                    Income
                  </button>
                </div>

                <div className="amount-hero-input-wrap">
                  <label htmlFor="scanAmountInput">Amount (₹)</label>
                  <div className="amount-display-row">
                    <span className="currency-symbol">₹</span>
                    <input
                      type="number"
                      id="scanAmountInput"
                      value={scanAmount}
                      onChange={(e) => setScanAmount(e.target.value)}
                      min="1"
                      step="any"
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="scanCategorySelect">{scanType === 'income' ? 'Source' : 'Category'}</label>
                  <div className="input-wrap">
                    <select
                      id="scanCategorySelect"
                      value={scanCategory}
                      onChange={(e) => setScanCategory(e.target.value)}
                    >
                      {scanType === 'income' ? (
                        <>
                          <option value="Salary">Salary</option>
                          <option value="Freelance">Freelance</option>
                          <option value="Investment">Investment</option>
                          <option value="Rental">Rental</option>
                          <option value="Gift">Gift / Refund</option>
                          <option value="Other">Other</option>
                        </>
                      ) : (
                        <>
                          <option value="food">Food & Dining</option>
                          <option value="bills">Bills & Utilities</option>
                          <option value="travel">Travel & Fuel</option>
                          <option value="shopping">Shopping</option>
                          <option value="entertainment">Entertainment</option>
                          <option value="health">Health & Medical</option>
                          <option value="education">Education</option>
                          <option value="other">Other</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="scanDescriptionInput">Description</label>
                  <div className="input-wrap">
                    <input
                      type="text"
                      id="scanDescriptionInput"
                      value={scanDescription}
                      onChange={(e) => setScanDescription(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <button type="submit" className="submit-btn primary-btn" disabled={scanSaving}>
                  <span>{scanSaving ? 'Recording...' : 'Confirm & Record'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* 9. BANK STATEMENT IMPORTER MODAL */}
      {modalStatement && (
        <div className="modal-overlay" onClick={() => setModalStatement(false)}>
          <div className="bottom-sheet-card statement-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-drag-handle"></div>
            <div className="modal-header-row">
              <div className="modal-title-with-badge">
                <span className="sheet-badge">Auto-Import</span>
                <h3>Bank Statement</h3>
              </div>
              <button type="button" className="modal-close-icon" onClick={() => setModalStatement(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <input
              ref={statementInputRef}
              type="file"
              accept=".csv,.txt,.pdf,text/csv,text/plain,application/pdf"
              className="hidden"
              onChange={handleStatementFileSelect}
            />

            <button
              type="button"
              className="import-dropzone compact"
              onClick={() => statementInputRef.current?.click()}
              disabled={statementParsing || statementCommitting}
            >
              <div className="import-dropzone-icon">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="12" y1="18" x2="12" y2="12" />
                  <polyline points="9 15 12 12 15 15" />
                </svg>
              </div>
              <strong>{statementFileName || 'Choose Bank Statement File'}</strong>
              <span>Upload CSV, TXT, or PDF (max 9 MB) • Review extracted rows &amp; select which to import (duplicates skipped)</span>
            </button>

            {statementParsing && (
              <div className="import-loading-box">
                <span className="typing-dot"></span>
                <span>Reading and categorizing transactions...</span>
              </div>
            )}

            {statementItems.length > 0 && !statementParsing && (
              <>
                <div className="statement-summary-bar">
                  <span>
                    {statementItems.filter((i) => i.selected).length} / {statementItems.length} selected
                    {statementParserSource ? ` • ${statementParserSource.replace('_', ' ')}` : ''}
                  </span>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      const allSelected = statementItems.every((i) => i.selected);
                      setStatementItems((prev) => prev.map((i) => ({ ...i, selected: !allSelected })));
                    }}
                  >
                    {statementItems.every((i) => i.selected) ? 'Deselect All' : 'Select All'}
                  </button>
                </div>

                <div className="statement-review-list">
                  {statementItems.map((item) => (
                    <div key={item.uid} className={`statement-review-row ${item.selected ? '' : 'muted'}`}>
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setStatementItems((prev) =>
                            prev.map((row) => (row.uid === item.uid ? { ...row, selected: checked } : row))
                          );
                        }}
                        aria-label={`Select ${item.description}`}
                      />
                      <div className="statement-row-info">
                        <strong>{item.description}</strong>
                        <div className="statement-row-meta">
                          <span>{item.date || 'Today'}</span>
                          <select
                            value={item.category}
                            onChange={(e) => {
                              const newCat = e.target.value;
                              setStatementItems((prev) =>
                                prev.map((row) => (row.uid === item.uid ? { ...row, category: newCat } : row))
                              );
                            }}
                            aria-label="Category"
                          >
                            {item.type === 'income' ? (
                              <>
                                <option value="Salary">Salary</option>
                                <option value="Freelance">Freelance</option>
                                <option value="Investment">Investment</option>
                                <option value="Rental">Rental</option>
                                <option value="Gift">Gift</option>
                                <option value="Other">Other</option>
                              </>
                            ) : (
                              <>
                                <option value="food">Food</option>
                                <option value="bills">Bills</option>
                                <option value="travel">Travel</option>
                                <option value="shopping">Shopping</option>
                                <option value="entertainment">Fun</option>
                                <option value="health">Health</option>
                                <option value="education">Education</option>
                                <option value="other">Other</option>
                              </>
                            )}
                          </select>
                        </div>
                      </div>
                      <span className={`tx-amount ${item.type}`}>
                        {item.type === 'income' ? '+' : '-'}₹{item.amount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="submit-btn primary-btn"
                  style={{ marginTop: '12px' }}
                  onClick={handleCommitStatement}
                  disabled={statementCommitting || statementItems.every((i) => !i.selected)}
                >
                  <span>
                    {statementCommitting
                      ? 'Importing...'
                      : `Import Selected (${statementItems.filter((i) => i.selected).length})`}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 10. AUTO-TRACK NOTIFICATIONS MODAL */}
      {modalAutoTrack && (
        <div className="modal-overlay" onClick={() => setModalAutoTrack(false)}>
          <div className="bottom-sheet-card autotrack-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle"></div>
            <div className="modal-header">
              <h3>Auto-Track Notifications</h3>
              <button type="button" className="modal-close-icon" onClick={() => setModalAutoTrack(false)} aria-label="Close">
                &times;
              </button>
            </div>

            <div className="autotrack-scroll-body">
              <div className="autotrack-hero-banner">
                <strong>Automatic UPI & Bank Tracking</strong>
                <p>
                  Reads payment notifications in the background, merges duplicate UPI + Bank alerts
                  into one transaction, and notifies you once added.
                </p>
              </div>

              {/* AUTO-TRACK TOGGLE & PHONE PERMISSIONS */}
              <div className="autotrack-card">
                <div className="autotrack-toggle-row">
                  <div>
                    <strong>Auto-Track Payments</strong>
                    <small>
                      {!isAndroidNative()
                        ? 'Web preview mode — install Android app for live capture'
                        : autoTrackEnabled
                          ? 'Active for UPI & bank alerts'
                          : 'Paused'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={`autotrack-switch ${autoTrackEnabled ? 'active' : ''}`}
                    onClick={() => void handleToggleAutoTrack(!autoTrackEnabled)}
                    aria-pressed={autoTrackEnabled}
                  >
                    <span className="autotrack-switch-knob"></span>
                  </button>
                </div>

                <div className="autotrack-perm-list">
                  <div className="autotrack-perm-row">
                    <div>
                      <strong>Read Payment Notifications</strong>
                      <small>
                        {isAndroidNative()
                          ? nativeTrackStatus?.notificationAccessGranted
                            ? 'Enabled — captures PhonePe, GPay, Paytm & Bank alerts'
                            : 'Allow Kuberix to read incoming payment alerts'
                          : 'Works automatically on your phone via Kuberix Android app'}
                      </small>
                    </div>
                    {isAndroidNative() ? (
                      <button
                        type="button"
                        className={`perm-action-btn ${nativeTrackStatus?.notificationAccessGranted ? 'granted' : ''}`}
                        onClick={() => void openAndroidNotificationSettings()}
                      >
                        {nativeTrackStatus?.notificationAccessGranted ? 'Allowed' : 'Turn On'}
                      </button>
                    ) : (
                      <span className="autotrack-badge neutral">Android</span>
                    )}
                  </div>

                  <div className="autotrack-perm-row">
                    <div>
                      <strong>Confirmation Notifications</strong>
                      <small>
                        {isAndroidNative()
                          ? nativeTrackStatus?.postNotificationsGranted
                            ? 'Active — sends an alert whenever a payment is added'
                            : 'Allow Kuberix to notify you after adding'
                          : webAlertPerm === 'granted'
                          ? 'Active — confirms auto-added entries'
                          : 'Notify me when a transaction is auto-added'}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`perm-action-btn ${
                        (isAndroidNative() ? nativeTrackStatus?.postNotificationsGranted : webAlertPerm === 'granted')
                          ? 'granted'
                          : ''
                      }`}
                      onClick={() => void handleRequestAlertsPermission()}
                    >
                      {(isAndroidNative() ? nativeTrackStatus?.postNotificationsGranted : webAlertPerm === 'granted')
                        ? 'Allowed'
                        : 'Allow'}
                    </button>
                  </div>
                </div>
              </div>

              {/* CAPTURED NOTIFICATION HISTORY */}
              <div className="autotrack-card">
                <div className="autotrack-section-head">
                  <strong>Auto-Added Activity</strong>
                  <span>
                    {captureCounts.created} added &bull; {captureCounts.deduplicated} merged
                  </span>
                </div>

                {captureLoading ? (
                  <div className="import-loading-box" style={{ marginBottom: 0 }}>
                    Loading auto-tracked alerts...
                  </div>
                ) : captureLogs.length === 0 ? (
                  <p className="autotrack-empty">
                    No auto-tracked payments yet. Once enabled on Android, UPI and bank alerts appear here.
                  </p>
                ) : (
                  <div className="autotrack-log-list">
                    {captureLogs.map((log) => (
                      <div key={log.id} className="autotrack-log-row">
                        <div className="autotrack-log-top">
                          <span className="autotrack-log-app">{log.app_name}</span>
                          <span className={`autotrack-status-badge ${log.status}`}>
                            {log.status === 'created'
                              ? 'Added'
                              : log.status === 'deduplicated'
                              ? 'Merged'
                              : 'Ignored'}
                          </span>
                          {log.amount !== null && log.tx_type !== 'ignored' && (
                            <span className={`autotrack-log-amt ${log.tx_type}`}>
                              {log.tx_type === 'income' ? '+' : '-'}₹{Number(log.amount).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                        <div className="autotrack-log-text">{log.raw_text}</div>
                        <div className="autotrack-log-foot">
                          <span>
                            {log.dedup_reason ||
                              (log.category ? `${capitalize(log.category)}` : 'Processed')}
                          </span>
                          {log.status === 'created' && (
                            <button
                              type="button"
                              className="undo-capture-btn"
                              onClick={() =>
                                setPendingDelete({
                                  kind: 'capture',
                                  id: log.id,
                                  label: log.raw_text.slice(0, 80),
                                })
                              }
                            >
                              Undo
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* COLLAPSIBLE ADVANCED & TESTING SECTION */}
              <button
                type="button"
                className="autotrack-advanced-toggle"
                onClick={() => setShowAutoTrackAdvanced((prev) => !prev)}
              >
                <span>{showAutoTrackAdvanced ? 'Hide Test & Connection Options' : 'Test Alerts & Connection Options'}</span>
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ transform: showAutoTrackAdvanced ? 'rotate(180deg)' : 'rotate(0deg)' }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {showAutoTrackAdvanced && (
                <div className="autotrack-card">
                  <div className="autotrack-section-head">
                    <strong>Try Sample Payment Notifications</strong>
                    <span>Preview dual-alert merging</span>
                  </div>

                  <div className="sim-presets-row">
                    <button
                      type="button"
                      className="sim-preset-chip"
                      onClick={() =>
                        applySimPreset(
                          'com.google.android.apps.nbu.paisa.user',
                          'Google Pay',
                          'Google Pay',
                          'Rahul Kumar sent you ₹500 via UPI Ref 432198765432'
                        )
                      }
                    >
                      1. GPay +₹500
                    </button>
                    <button
                      type="button"
                      className="sim-preset-chip"
                      onClick={() =>
                        applySimPreset(
                          'com.google.android.apps.messaging',
                          'HDFC Bank SMS',
                          'VM-HDFCBK',
                          'Acct XX1234 credited INR 500.00 on 07-12-26 by UPI/432198765432/Rahul. Avl Bal INR 18450.00'
                        )
                      }
                    >
                      2. Bank SMS +₹500 (Dual)
                    </button>
                    <button
                      type="button"
                      className="sim-preset-chip"
                      onClick={() =>
                        applySimPreset(
                          'com.snapwork.hdfc',
                          'HDFC Bank',
                          'HDFC Debit Alert',
                          'INR 295.00 debited from A/c XX4321 to Uber India on 07-12-26 Ref 512398761234'
                        )
                      }
                    >
                      3. Bank Debit -₹295
                    </button>
                    <button
                      type="button"
                      className="sim-preset-chip"
                      onClick={() =>
                        applySimPreset(
                          'com.phonepe.app',
                          'PhonePe',
                          'Payment Successful',
                          'Paid ₹420 to Swiggy via UPI Ref 892345612345'
                        )
                      }
                    >
                      4. PhonePe -₹420
                    </button>
                  </div>

                  <form className="sim-form" onSubmit={handleSimulateNotification}>
                    <div className="sim-two-col">
                      <input
                        type="text"
                        value={simApp}
                        onChange={(e) => setSimApp(e.target.value)}
                        placeholder="Source app (e.g. Google Pay)"
                      />
                      <input
                        type="text"
                        value={simTitle}
                        onChange={(e) => setSimTitle(e.target.value)}
                        placeholder="Notification title"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={simText}
                      onChange={(e) => setSimText(e.target.value)}
                      placeholder="Paste any UPI or Bank notification text..."
                    />
                    <button type="submit" className="submit-btn primary-btn" disabled={simRunning}>
                      <span>{simRunning ? 'Processing...' : 'Simulate Sample Notification (adds to ledger)'}</span>
                    </button>
                  </form>

                  {simResult && (
                    <div className={`sim-result-box ${simResult.status}`}>
                      <strong>{simResult.title}</strong>
                      <p>{simResult.body}</p>
                    </div>
                  )}

                  {isAndroidNative() && !getEffectiveApiOrigin() ? (
                    <form className="autotrack-server-form" onSubmit={handleSaveServerUrl} style={{ marginTop: '6px' }}>
                      <label htmlFor="autoTrackServerInput">App Server Link</label>
                      <div className="auth-server-row">
                        <input
                          id="autoTrackServerInput"
                          type="url"
                          value={autoTrackServerUrl}
                          onChange={(e) => setAutoTrackServerUrl(e.target.value)}
                          placeholder="https://your-deployed-app.onrender.com"
                        />
                        <button type="submit" className="mini-save-btn">
                          Save
                        </button>
                      </div>
                    </form>
                  ) : isAndroidNative() ? (
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                      Connected server: <code>{getEffectiveApiOrigin()}</code>
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {pendingDelete && (
        <div
          className="modal-overlay"
          onClick={(e) => e.target === e.currentTarget && !deleteConfirming && setPendingDelete(null)}
        >
          <div className="modal-card modal-compact">
            <div className="modal-header">
              <h2>Confirm Removal</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => !deleteConfirming && setPendingDelete(null)}
                aria-label="Close confirmation"
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="modal-body-stack">
              <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Remove <strong>{pendingDelete.label}</strong>? This action cannot be undone.
              </p>
              <div className="modal-actions-dual">
                <button
                  type="button"
                  className="submit-btn"
                  style={{ background: 'var(--canvas-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-card)' }}
                  disabled={deleteConfirming}
                  onClick={() => setPendingDelete(null)}
                >
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  className="delete-outline-btn"
                  style={{ background: 'var(--expense-red)', color: '#fff', borderColor: 'var(--expense-red)' }}
                  disabled={deleteConfirming}
                  onClick={() => void confirmAndRunDelete()}
                >
                  <span>{deleteConfirming ? 'Removing...' : 'Remove'}</span>
                </button>
              </div>
            </div>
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
