import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import {
  ArrowRight, Check, ChevronLeft, Eye, EyeOff, KeyRound, Lock, Mail, PiggyBank, Phone, ShieldCheck,
  Sparkles, User, Wallet, Zap,
} from 'lucide-react';
import { TermsModal } from './TermsModal';
import { KuberixSplash } from './KuberixSplash';
import type { SplashPhase } from './KuberixSplash';
import '../auth.css';

export type AuthView = 'login' | 'register' | 'forgot';
export type ForgotStep = 'request' | 'verify';

export interface AuthSuccess {
  firstName: string;
  isNew: boolean;
}

export interface AuthScreenProps {
  authView: AuthView;
  setAuthView: (view: AuthView) => void;
  authError: string;
  setAuthError: (msg: string) => void;
  authLoading: boolean;
  loginIdentifier: string;
  setLoginIdentifier: (v: string) => void;
  loginPassword: string;
  setLoginPassword: (v: string) => void;
  showLoginPassword: boolean;
  setShowLoginPassword: (v: boolean) => void;
  rememberMe: boolean;
  setRememberMe: (v: boolean) => void;
  onLogin: (e: FormEvent) => void;
  regName: string;
  setRegName: (v: string) => void;
  regEmail: string;
  setRegEmail: (v: string) => void;
  regPhone: string;
  setRegPhone: (v: string) => void;
  regPassword: string;
  setRegPassword: (v: string) => void;
  regConfirmPassword: string;
  setRegConfirmPassword: (v: string) => void;
  showRegPassword: boolean;
  setShowRegPassword: (v: boolean) => void;
  showRegConfirmPassword: boolean;
  setShowRegConfirmPassword: (v: boolean) => void;
  agreeTerms: boolean;
  setAgreeTerms: (v: boolean) => void;
  onRegister: (e: FormEvent) => void;
  forgotStep: ForgotStep;
  setForgotStep: (s: ForgotStep) => void;
  forgotIdentifier: string;
  setForgotIdentifier: (v: string) => void;
  forgotMaskedEmail: string;
  forgotOtp: string;
  setForgotOtp: (v: string) => void;
  forgotNewPassword: string;
  setForgotNewPassword: (v: string) => void;
  forgotConfirmPassword: string;
  setForgotConfirmPassword: (v: string) => void;
  showForgotPassword: boolean;
  setShowForgotPassword: (v: boolean) => void;
  showForgotConfirmPassword: boolean;
  setShowForgotConfirmPassword: (v: boolean) => void;
  onForgotSendOtp: (e?: FormEvent) => void;
  onResetPassword: (e: FormEvent) => void;
  onOpenForgot: () => void;
  authSuccess: AuthSuccess | null;
  onEnter: () => void;
  onRestart: () => void;
  toastMessage: string | null;
  isAndroidNative: boolean;
  envUrlLocked: boolean;
  serverUrl: string;
  setServerUrl: (v: string) => void;
  onSaveServerUrl: (e: FormEvent) => void;
  onClearServerUrl: () => void;
}

const GOALS: Array<{ label: string; icon: ReactNode }> = [
  { label: 'Track UPI spends', icon: <Wallet size={16} strokeWidth={2.2} /> },
  { label: 'Monthly budgets', icon: <PiggyBank size={16} strokeWidth={2.2} /> },
  { label: 'AI spending advisor', icon: <Sparkles size={16} strokeWidth={2.2} /> },
];

const CONFETTI: Array<{ tx: string; ty: string; r: string; c: string; d: string; round?: boolean }> = [
  { tx: '-78px', ty: '-70px', r: '150deg', c: '#22C55E', d: '.58s' },
  { tx: '74px', ty: '-76px', r: '210deg', c: '#FF6A3D', d: '.62s', round: true },
  { tx: '-92px', ty: '8px', r: '-120deg', c: '#FFB25E', d: '.60s' },
  { tx: '90px', ty: '14px', r: '180deg', c: '#16A34A', d: '.66s' },
  { tx: '-54px', ty: '-92px', r: '90deg', c: '#4ADE80', d: '.64s', round: true },
  { tx: '52px', ty: '-94px', r: '-160deg', c: '#FFB25E', d: '.58s' },
  { tx: '-84px', ty: '52px', r: '240deg', c: '#22C55E', d: '.68s' },
  { tx: '82px', ty: '56px', r: '-90deg', c: '#FF6A3D', d: '.70s', round: true },
  { tx: '-28px', ty: '-104px', r: '130deg', c: '#16A34A', d: '.66s' },
  { tx: '30px', ty: '88px', r: '200deg', c: '#4ADE80', d: '.72s' },
];

// Soft drifting dots behind the whole auth flow (same family as the splash particles).
const BG_DOTS = Array.from({ length: 12 }, (_, i) => ({
  left: `${4 + ((i * 41) % 92)}%`,
  top: `${6 + ((i * 53) % 88)}%`,
  size: 4 + (i % 3) * 3,
  delay: `${(i * 0.7).toFixed(1)}s`,
  dur: `${7 + (i % 4) * 1.5}s`,
}));

const SPLASH_KEY = 'kuberix_splash_seen';
// Timeline of the approved splash (last element lands at ~3.5s) + flood/dissolve.
const SPLASH_PLAY_MS = 3800;
const SPLASH_LEAVE_MS = 1150;

interface FieldProps {
  id: string;
  label: string;
  icon: ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  type?: string;
  autoComplete?: string;
  inputMode?: 'numeric' | 'text' | 'tel' | 'email';
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  name?: string;
  trailing?: ReactNode;
  labelRight?: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}

function Field({
  id, label, icon, value, onChange, placeholder, type = 'text', autoComplete, inputMode, minLength,
  maxLength, pattern, name, trailing, labelRight, hint, children,
}: FieldProps) {
  return (
    <div className="kb-field">
      <div className="kb-label-split">
        <label htmlFor={id}>{label}</label>
        {labelRight}
      </div>
      <div className="kb-control">
        <span className="kb-ico" aria-hidden="true">
          {icon}
        </span>
        <input
          className="plain"
          type={type}
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required
          autoComplete={autoComplete}
          inputMode={inputMode}
          minLength={minLength}
          maxLength={maxLength}
          pattern={pattern}
        />
        {trailing}
      </div>
      {hint}
      {children}
    </div>
  );
}

function EyeToggle({ shown, onToggle, label }: { shown: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className="kb-eye-btn" onClick={onToggle} aria-label={label} aria-pressed={shown}>
      {shown ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );
}

function Cta({ loading, label, busyLabel }: { loading: boolean; label: string; busyLabel: string }) {
  return (
    <button className={`kb-cta${loading ? ' loading' : ''}`} type="submit" disabled={loading}>
      <span className="kb-shine" aria-hidden="true" />
      <span className="kb-label">
        {loading ? busyLabel : label}
        <span className="kb-arrow" aria-hidden="true">
          <ArrowRight size={15} strokeWidth={2.8} />
        </span>
      </span>
      <span className="kb-spinner" aria-hidden="true" />
    </button>
  );
}

export function AuthScreen(props: AuthScreenProps) {
  const {
    authView, setAuthView, authError, setAuthError, authLoading,
    loginIdentifier, setLoginIdentifier, loginPassword, setLoginPassword,
    showLoginPassword, setShowLoginPassword, rememberMe, setRememberMe, onLogin,
    regName, setRegName, regEmail, setRegEmail, regPhone, setRegPhone,
    regPassword, setRegPassword, regConfirmPassword, setRegConfirmPassword,
    showRegPassword, setShowRegPassword, showRegConfirmPassword, setShowRegConfirmPassword,
    agreeTerms, setAgreeTerms, onRegister,
    forgotStep, setForgotStep, forgotIdentifier, setForgotIdentifier, forgotMaskedEmail,
    forgotOtp, setForgotOtp, forgotNewPassword, setForgotNewPassword,
    forgotConfirmPassword, setForgotConfirmPassword,
    showForgotPassword, setShowForgotPassword, showForgotConfirmPassword, setShowForgotConfirmPassword,
    onForgotSendOtp, onResetPassword, onOpenForgot,
    authSuccess, onEnter, onRestart,
    toastMessage, isAndroidNative, envUrlLocked, serverUrl, setServerUrl, onSaveServerUrl, onClearServerUrl,
  } = props;

  const [reducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  // Splash plays once per browser session — never replay on logout/account
  // switch/remount in production.
  const [splashSeenAtMount] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(SPLASH_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [splashPhase, setSplashPhase] = useState<SplashPhase | 'done'>(splashSeenAtMount ? 'done' : 'play');
  // Keep onboarding goal strictly in component memory (never shared via global localStorage across accounts)
  const [goal, setGoal] = useState(GOALS[0].label);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const onEnterRef = useRef(onEnter);

  useEffect(() => {
    onEnterRef.current = onEnter;
  }, [onEnter]);

  // splash: play → leave (wave floods the screen) → done (login revealed underneath)
  useEffect(() => {
    if (splashPhase === 'done') return;
    const ms =
      splashPhase === 'play'
        ? reducedMotion ? 250 : SPLASH_PLAY_MS
        : reducedMotion ? 60 : SPLASH_LEAVE_MS;
    const t = window.setTimeout(() => {
      if (splashPhase === 'play') {
        setSplashPhase('leave');
        return;
      }
      try {
        window.sessionStorage.setItem(SPLASH_KEY, '1');
      } catch {
        // ignore
      }
      setSplashPhase('done');
    }, ms);
    return () => window.clearTimeout(t);
  }, [splashPhase, reducedMotion]);

  const skipSplash = () => setSplashPhase((p) => (p === 'play' ? 'leave' : p));

  useEffect(() => {
    const nextVal = authView === 'forgot' && forgotStep === 'verify' ? 45 : 0;
    const t = window.setTimeout(() => {
      setResendCooldown((prev) => (nextVal === 0 ? 0 : prev > 0 ? prev : nextVal));
    }, 0);
    return () => window.clearTimeout(t);
  }, [authView, forgotStep]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (!authSuccess) return;
    const t = window.setTimeout(() => onEnterRef.current(), reducedMotion ? 350 : 1000);
    return () => window.clearTimeout(t);
  }, [authSuccess, reducedMotion]);

  const activeSegments =
    authView === 'forgot' ? (forgotStep === 'verify' ? 2 : 1) : authView === 'register' ? 2 : 1;
  const totalSegments = 2;
  const headerLabel = authSuccess
    ? 'Ready'
    : authView === 'login'
      ? 'Sign in'
      : authView === 'register'
        ? 'Create account'
        : forgotStep === 'request'
          ? 'Step 1 of 2'
          : 'Step 2 of 2';

  const hasLength = regPassword.length >= 8 && regPassword.length <= 64;
  const hasAlpha = /[A-Za-z]/.test(regPassword);
  const hasNumber = /\d/.test(regPassword);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(regPassword);
  const strengthScore = [hasLength, hasAlpha, hasNumber, hasSpecial].filter(Boolean).length;

  const heroCopy =
    authView === 'login'
      ? {
          title: (
            <>
              Every rupee.
              <br />
              <span className="kb-hl">Tracked clearly.</span>
            </>
          ),
          text: 'Sign in with your email or phone and password — your UPI ledger, budgets and insights are waiting.',
        }
      : authView === 'register'
        ? {
            title: (
              <>
                One last
                <br />
                <span className="kb-hl">thing.</span>
              </>
            ),
            text: 'Create your free Kuberix account in under a minute. Your ledger starts from your very first UPI payment.',
          }
        : {
            title: (
              <>
                Check your
                <br />
                <span className="kb-hl">email.</span>
              </>
            ),
            text: 'We’ll send a 6-digit code to reset your password if your account is registered. Codes expire in 10 minutes.',
          };

  const goBack = () => {
    setAuthError('');
    if (authView === 'forgot' && forgotStep === 'verify') {
      setForgotStep('request');
      return;
    }
    setAuthView('login');
  };

  const clearError = () => {
    if (authError) setAuthError('');
  };
  const set = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    clearError();
  };

  const goto = (view: AuthView) => {
    setAuthView(view);
    setAuthError('');
  };

  const strengthLabel = ['Too short', 'Weak', 'Okay', 'Good', 'Strong'][strengthScore];

  return (
    <div className="kb-auth">
      {splashPhase !== 'done' && <KuberixSplash phase={splashPhase} onSkip={skipSplash} />}

      <div
        className={`kb-phone${splashPhase !== 'play' ? ' is-in' : ''}${splashSeenAtMount ? '' : ' from-splash'}`}
      >
        <div className={`kb-success${authSuccess ? ' show' : ''}`} aria-hidden={!authSuccess}>
          <div className="kb-badge-wrap" aria-hidden="true">
            <span className="kb-ripple kb-r1" />
            <span className="kb-ripple kb-r2" />
            <div className="kb-badge">
              <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
                <circle className="kb-circle-ring" cx="50" cy="50" r="45" />
                <path className="kb-check-path" d="M32 51.5 44.5 64 69 38" />
              </svg>
            </div>
            <div className="kb-confetti" aria-hidden="true">
              {CONFETTI.map((c, i) => (
                <i
                  key={i}
                  className={c.round ? 'round' : ''}
                  style={{ '--tx': c.tx, '--ty': c.ty, '--r': c.r, '--c': c.c, '--d': c.d } as CSSProperties}
                />
              ))}
            </div>
          </div>
          <h2 className="kb-display">
            Welcome, <span className="kb-hl">{authSuccess?.firstName ?? 'friend'}.</span>
          </h2>
          <p>
            {authSuccess?.isNew
              ? 'Your Kuberix account is created. Verify your email in Profile to lock in recovery protection.'
              : 'Signed in — your UPI ledger, budgets and insights are ready to roll.'}
          </p>
          <div className="kb-mini-ledger" aria-hidden="true">
            <div>
              <span>Session</span>
              <b>Active</b>
            </div>
            <div>
              <span>Smart Budgets</span>
              <b>Ready</b>
            </div>
            {authSuccess?.isNew && (
              <div>
                <span>First goal</span>
                <b>{goal}</b>
              </div>
            )}
          </div>
          <button
            className="kb-cta"
            type="button"
            onClick={onEnter}
            tabIndex={authSuccess ? undefined : -1}
          >
            <span className="kb-label">
              Open my Kuberix
              <span className="kb-arrow" aria-hidden="true">
                <ArrowRight size={15} strokeWidth={2.8} />
              </span>
            </span>
          </button>
          <button
            className="kb-ghost"
            type="button"
            onClick={onRestart}
            tabIndex={authSuccess ? undefined : -1}
          >
            Start over
          </button>
        </div>

        <div className="kb-glow" aria-hidden="true">
          {BG_DOTS.map((d, i) => (
            <span
              key={i}
              className="kb-bgdot"
              style={{ left: d.left, top: d.top, width: d.size, height: d.size, animationDelay: d.delay, animationDuration: d.dur }}
            />
          ))}
          <span className="kb-arc kb-arc1" />
          <span className="kb-arc kb-arc2" />
          <span className="kb-bgwave" />
        </div>

        <main className="kb-main">
          <div className="kb-topbar kb-in" style={{ '--i': 0 } as CSSProperties}>
            {authView === 'login' ? (
              <span className="kb-brand-dot" aria-hidden="true">
                <img src="/kuberix-mark.png" alt="" draggable={false} />
              </span>
            ) : (
              <button className="kb-back show" type="button" aria-label="Go back" onClick={goBack}>
                <ChevronLeft size={18} strokeWidth={2.4} />
              </button>
            )}
            <div className="kb-segs" aria-hidden="true">
              {Array.from({ length: totalSegments }, (_, i) => (
                <i key={i} className={i < activeSegments ? 'on' : ''} />
              ))}
            </div>
            <span className="kb-step-label">{headerLabel}</span>
          </div>

          <div className="kb-desktop-grid">
            <section className="kb-hero">
              <div className="kb-viz kb-in" style={{ '--i': 1 } as CSSProperties} aria-hidden="true">
                <span className="kb-orb" />
                <span className="kb-ring-orbit kb-ro1">
                  <i />
                </span>
                <span className="kb-ring-orbit kb-ro2">
                  <i />
                </span>
                {/* key → the mark does a quick roll (like the splash) whenever the page changes */}
                <img
                  key={`${authView}-${forgotStep}`}
                  className="kb-mark"
                  src="/kuberix-mark.png"
                  alt=""
                  draggable={false}
                />
                <div className="kb-txn kb-t1">
                  <span className="kb-amt in">+ ₹2,400</span>
                  <small>UPI · Salary</small>
                </div>
                <div className="kb-txn kb-t2">
                  <span className="kb-amt out">− ₹349</span>
                  <small>Food delivery</small>
                </div>
                <div className="kb-txn kb-t3">
                  <span className="kb-amt in">+ ₹850</span>
                  <small>Cashback</small>
                </div>
              </div>

              <div className="kb-wordmark kb-in" style={{ '--i': 2 } as CSSProperties}>
                <h1>
                  <span>kuber</span>
                  <b>ix</b>
                </h1>
                <p>TRACK • SAVE • GROW</p>
              </div>

              <div className="kb-in" style={{ '--i': 3 } as CSSProperties}>
                <div className="kb-hero-copy" key={authView}>
                  <h2 className="kb-display">{heroCopy.title}</h2>
                  <p>{heroCopy.text}</p>
                </div>
              </div>

              <div className="kb-trust kb-in" style={{ '--i': 4 } as CSSProperties}>
                <span>
                  <ShieldCheck size={12} strokeWidth={2.2} />
                  HTTPS + bcrypt security
                </span>
                <span>
                  <Lock size={12} strokeWidth={2.2} />
                  UPI ledger &amp; budgets
                </span>
                <span>
                  <Zap size={12} strokeWidth={2.2} />
                  30-second setup
                </span>
              </div>
            </section>

            <div className="kb-form-col">
              <section className="kb-sheet kb-in" style={{ '--i': 3 } as CSSProperties}>
                {authError && (
                  <div className="kb-error-box" role="alert">
                    {authError}
                  </div>
                )}

                <div key={`${authView}-${forgotStep}`} className="kb-panel">
                  {authView === 'login' && (
                    <form onSubmit={onLogin} noValidate>
                      <Field
                        id="kbLoginIdentifier"
                        label="Email ID or Phone Number"
                        icon={<Mail size={16} />}
                        value={loginIdentifier}
                        onChange={set(setLoginIdentifier)}
                        placeholder="you@example.com or +91 98765 43210"
                        autoComplete="username"
                      />
                      <Field
                        id="kbLoginPassword"
                        label="Password"
                        icon={<Lock size={16} />}
                        type={showLoginPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={set(setLoginPassword)}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        labelRight={
                          <button type="button" className="kb-link-btn" onClick={onOpenForgot}>
                            Forgot?
                          </button>
                        }
                        trailing={
                          <EyeToggle
                            shown={showLoginPassword}
                            onToggle={() => setShowLoginPassword(!showLoginPassword)}
                            label="Toggle password visibility"
                          />
                        }
                      />
                      <label className="kb-check-row">
                        <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                        <span className="kb-check-box">{rememberMe && <Check size={13} strokeWidth={2.6} />}</span>
                        <span>Keep me signed in (30 days)</span>
                      </label>
                      <Cta loading={authLoading} label="Sign in to Account" busyLabel="Signing in…" />
                      <p className="kb-alt-note">
                        Don&apos;t have an account?{' '}
                        <button type="button" className="kb-inline-link" onClick={() => goto('register')}>
                          Create Account
                        </button>
                      </p>
                    </form>
                  )}

                  {authView === 'register' && (
                    <form onSubmit={onRegister} noValidate>
                      <Field
                        id="kbRegName"
                        label="Full Name"
                        icon={<User size={16} />}
                        value={regName}
                        onChange={set(setRegName)}
                        placeholder="Your full name"
                        autoComplete="name"
                      />
                      <Field
                        id="kbRegPhone"
                        label="Phone Number"
                        icon={<Phone size={16} />}
                        type="tel"
                        value={regPhone}
                        onChange={set(setRegPhone)}
                        placeholder="+91 98765 43210"
                        autoComplete="tel"
                      />
                      <Field
                        id="kbRegEmail"
                        label="Email ID"
                        icon={<Mail size={16} />}
                        type="email"
                        value={regEmail}
                        onChange={set(setRegEmail)}
                        placeholder="you@example.com"
                        autoComplete="email"
                      />
                      <Field
                        id="kbRegPassword"
                        label="Password"
                        icon={<Lock size={16} />}
                        type={showRegPassword ? 'text' : 'password'}
                        value={regPassword}
                        onChange={set(setRegPassword)}
                        placeholder="8–64 chars (e.g. Kuber@26)"
                        minLength={8}
                        maxLength={64}
                        autoComplete="new-password"
                        trailing={
                          <EyeToggle
                            shown={showRegPassword}
                            onToggle={() => setShowRegPassword(!showRegPassword)}
                            label="Toggle password visibility"
                          />
                        }
                      >
                        <div className="kb-rules">
                          <span className={hasLength ? 'met' : ''}>{hasLength ? <Check size={13} /> : <span>·</span>} 8–64 characters</span>
                          <span className={hasAlpha ? 'met' : ''}>{hasAlpha ? <Check size={13} /> : <span>·</span>} Alphabet (A–Z)</span>
                          <span className={hasNumber ? 'met' : ''}>{hasNumber ? <Check size={13} /> : <span>·</span>} Number (0–9)</span>
                          <span className={hasSpecial ? 'met' : ''}>{hasSpecial ? <Check size={13} /> : <span>·</span>} Special symbol</span>
                        </div>
                        <div className="kb-strength" data-score={strengthScore} aria-hidden="true">
                          <i style={{ width: `${(strengthScore / 4) * 100}%` }} />
                        </div>
                        {regPassword.length > 0 && <p className="kb-strength-label">Strength: {strengthLabel}</p>}
                      </Field>
                      <Field
                        id="kbRegConfirmPassword"
                        label="Confirm Password"
                        icon={<KeyRound size={16} />}
                        type={showRegConfirmPassword ? 'text' : 'password'}
                        value={regConfirmPassword}
                        onChange={set(setRegConfirmPassword)}
                        placeholder="Re-enter your password"
                        minLength={8}
                        maxLength={64}
                        autoComplete="new-password"
                        trailing={
                          <EyeToggle
                            shown={showRegConfirmPassword}
                            onToggle={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                            label="Toggle confirm password visibility"
                          />
                        }
                      />
                      <div className="kb-goals" role="group" aria-label="Your focus">
                        <span>Your focus</span>
                        {GOALS.map((g) => (
                          <button
                            key={g.label}
                            type="button"
                            className="kb-goal"
                            aria-pressed={goal === g.label}
                            onClick={() => setGoal(g.label)}
                          >
                            {g.icon}
                            {g.label}
                          </button>
                        ))}
                      </div>
                      <label className="kb-check-row">
                        <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                        <span className="kb-check-box">{rememberMe && <Check size={13} strokeWidth={2.6} />}</span>
                        <span>Keep me signed in on this device (30 days)</span>
                      </label>
                      <label className="kb-check-row">
                        <input type="checkbox" checked={agreeTerms} onChange={(e) => setAgreeTerms(e.target.checked)} />
                        <span className="kb-check-box">{agreeTerms && <Check size={13} strokeWidth={2.6} />}</span>
                        <span>
                          I agree to{' '}
                          <button
                            type="button"
                            className="kb-inline-link"
                            onClick={(e) => {
                              e.preventDefault();
                              setShowTermsModal(true);
                            }}
                          >
                            Terms &amp; Privacy Notice
                          </button>
                        </span>
                      </label>
                      <Cta loading={authLoading} label="Create Free Account" busyLabel="Creating account…" />
                      <p className="kb-alt-note">
                        Already have an account?{' '}
                        <button type="button" className="kb-inline-link" onClick={() => goto('login')}>
                          Sign In
                        </button>
                      </p>
                    </form>
                  )}

                  {authView === 'forgot' && forgotStep === 'request' && (
                    <form onSubmit={onForgotSendOtp} noValidate>
                      <Field
                        id="kbForgotIdentifier"
                        label="Email ID or Phone Number"
                        icon={<Mail size={16} />}
                        value={forgotIdentifier}
                        onChange={set(setForgotIdentifier)}
                        placeholder="you@example.com or +91 98765 43210"
                        hint={
                          <p className="kb-hint">
                            Enter your registered email ID or phone number to receive a 6-digit reset code via email.
                          </p>
                        }
                      />
                      <Cta loading={authLoading} label="Send 6-Digit Reset Code" busyLabel="Sending code…" />
                      <p className="kb-alt-note">
                        Remembered your password?{' '}
                        <button type="button" className="kb-inline-link" onClick={() => goto('login')}>
                          Back to Sign In
                        </button>
                      </p>
                    </form>
                  )}

                  {authView === 'forgot' && forgotStep === 'verify' && (
                    <form onSubmit={onResetPassword} noValidate>
                      <div className="kb-info-box">
                        If an account matches, a 6-digit reset code was emailed to <strong>{forgotMaskedEmail || 'your registered email'}</strong> (expires in 10 minutes).
                      </div>
                      <Field
                        id="kbForgotOtp"
                        name="otp"
                        label="6-Digit Verification Code"
                        icon={<ShieldCheck size={16} />}
                        inputMode="numeric"
                        value={forgotOtp}
                        onChange={(v) => {
                          setForgotOtp(v.replace(/\D/g, '').slice(0, 6));
                          clearError();
                        }}
                        placeholder="Enter 6-digit code"
                        maxLength={6}
                        pattern="[0-9]{6}"
                        autoComplete="one-time-code"
                      />
                      <Field
                        id="kbForgotNewPassword"
                        label="New Password"
                        icon={<Lock size={16} />}
                        type={showForgotPassword ? 'text' : 'password'}
                        value={forgotNewPassword}
                        onChange={set(setForgotNewPassword)}
                        placeholder="8–64 chars, letters, numbers & symbol"
                        minLength={8}
                        maxLength={64}
                        autoComplete="new-password"
                        trailing={
                          <EyeToggle
                            shown={showForgotPassword}
                            onToggle={() => setShowForgotPassword(!showForgotPassword)}
                            label="Toggle new password visibility"
                          />
                        }
                      />
                      <Field
                        id="kbForgotConfirmPassword"
                        label="Confirm New Password"
                        icon={<KeyRound size={16} />}
                        type={showForgotConfirmPassword ? 'text' : 'password'}
                        value={forgotConfirmPassword}
                        onChange={set(setForgotConfirmPassword)}
                        placeholder="Re-enter your new password"
                        minLength={8}
                        maxLength={64}
                        autoComplete="new-password"
                        trailing={
                          <EyeToggle
                            shown={showForgotConfirmPassword}
                            onToggle={() => setShowForgotConfirmPassword(!showForgotConfirmPassword)}
                            label="Toggle confirm new password visibility"
                          />
                        }
                      />
                      <Cta loading={authLoading} label="Set New Password" busyLabel="Updating password…" />
                      <div className="kb-meta-row">
                        <button
                          type="button"
                          className="kb-inline-link"
                          onClick={() => {
                            setResendCooldown(45);
                            onForgotSendOtp();
                          }}
                          disabled={authLoading || resendCooldown > 0}
                        >
                          {resendCooldown > 0 ? `Resend Code (${resendCooldown}s)` : 'Resend Code'}
                        </button>
                        <button
                          type="button"
                          className="kb-muted-link"
                          onClick={() => {
                            setForgotStep('request');
                            setAuthError('');
                          }}
                        >
                          Change Email / Phone
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </section>

              {isAndroidNative && !envUrlLocked && (
                <form className="kb-server-box" onSubmit={onSaveServerUrl}>
                  <label htmlFor="kbServerUrl">Trusted App Server Origin</label>
                  <div className="kb-server-row">
                    <input
                      id="kbServerUrl"
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="https://smartbudget-ai-c8sf.onrender.com"
                    />
                    <button type="submit" className="kb-mini-save">
                      Save
                    </button>
                    {serverUrl && (
                      <button type="button" className="kb-mini-clear" onClick={onClearServerUrl}>
                        Clear
                      </button>
                    )}
                  </div>
                </form>
              )}

              <div className="kb-security-footer kb-in" style={{ '--i': 5 } as CSSProperties}>
                <ShieldCheck size={13} strokeWidth={2} />
                <span>HTTPS in transit · Bcrypt password hashing · </span>
                <button
                  type="button"
                  className="kb-inline-link"
                  onClick={() => setShowTermsModal(true)}
                >
                  Terms &amp; Privacy
                </button>
              </div>
            </div>
          </div>
        </main>

        {toastMessage && (
          <div className="kb-toast-dock" aria-live="polite">
            <div className="kb-toast-msg">{toastMessage}</div>
          </div>
        )}
      </div>

      <TermsModal open={showTermsModal} onClose={() => setShowTermsModal(false)} />
    </div>
  );
}
