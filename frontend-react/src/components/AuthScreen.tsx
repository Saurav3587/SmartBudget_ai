import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { ArrowRight, Check, ChevronLeft, Eye, EyeOff, Lock, ShieldCheck, Zap } from 'lucide-react';
import { TermsModal } from './TermsModal';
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

const GOALS = ['Track UPI spends', 'Monthly budgets', 'AI spending advisor'];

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
  const [splashDone, setSplashDone] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('kuberix_splash_seen') === '1';
    } catch {
      return false;
    }
  });
  const [balance, setBalance] = useState(48250);
  // Keep onboarding goal strictly in component memory (never shared via global localStorage across accounts)
  const [goal, setGoal] = useState(GOALS[0]);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const splashTimerRef = useRef<number | null>(null);
  const countedRef = useRef(false);
  const onEnterRef = useRef(onEnter);

  useEffect(() => {
    onEnterRef.current = onEnter;
  }, [onEnter]);

  useEffect(() => {
    if (splashDone) return;
    const dismiss = () => {
      try {
        window.sessionStorage.setItem('kuberix_splash_seen', '1');
      } catch {
        // ignore
      }
      setSplashDone(true);
    };
    splashTimerRef.current = window.setTimeout(dismiss, reducedMotion ? 160 : 420);
    return () => {
      if (splashTimerRef.current !== null) window.clearTimeout(splashTimerRef.current);
    };
  }, [reducedMotion, splashDone]);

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
    if (!splashDone || countedRef.current) return;
    countedRef.current = true;
    const target = 48250;
    const duration = reducedMotion ? 1 : 450;
    let start: number | null = null;
    let raf = 0;
    const tick = (ts: number) => {
      if (start === null) start = ts;
      const p = Math.min((ts - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      setBalance(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [splashDone, reducedMotion]);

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

  return (
    <div className="kb-auth">
      <div className="kb-phone">
        {!splashDone && (
        <div
          className="kb-splash"
          aria-hidden="true"
          onClick={() => {
            try {
              window.sessionStorage.setItem('kuberix_splash_seen', '1');
            } catch {
              // ignore
            }
            setSplashDone(true);
          }}
        >
          <div className="kb-rings">
            <span className="kb-ring" />
            <span className="kb-ring kb-r2" />
            <div className="kb-splash-mark">
              <span>K</span>
              <i>₹</i>
            </div>
          </div>
          <h1 className="kb-display">
            {'Kuberix'.split('').map((ch, i) => (
              <b key={i} className={i >= 5 ? 'kb-lime' : ''} style={{ animationDelay: `${0.12 + i * 0.04}s` }}>
                {ch}
              </b>
            ))}
          </h1>
          <p className="kb-tag">Your money, sorted. UPI ledger &amp; smart budgets.</p>
          <div className="kb-loader">
            <i />
          </div>
          <p className="kb-ver">KUBERIX&nbsp;&nbsp;•&nbsp;&nbsp;SECURE LOGIN</p>
        </div>
        )}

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
              Open my Kuberix <ArrowRight size={14} strokeWidth={2.6} />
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
          <div className="kb-grid" />
        </div>

        <main className="kb-main">
          <div className="kb-topbar">
            {authView === 'login' ? (
              <span className="kb-brand-dot" aria-hidden="true">
                K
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
              <div className="kb-viz" aria-hidden="true">
                <div className="kb-ccard">
                  <div className="kb-row1">
                    <span className="kb-brand">
                      <b>K</b>Kuberix
                    </span>
                    <span className="kb-upi">PREVIEW</span>
                  </div>
                  <div className="kb-bal">
                    <small>Sample balance preview</small>
                    <strong className="kb-display">
                      ₹{balance.toLocaleString('en-IN')}
                      <em>*</em>
                    </strong>
                  </div>
                  <div className="kb-foot">
                    <span className="kb-num">•••• 4021</span>
                    <svg className="kb-spark" viewBox="0 0 104 30" fill="none" aria-hidden="true">
                      <path
                        d="M2,24 C14,22 20,14 32,15 C44,16 50,7 64,8 C78,9 88,3 102,2"
                        stroke="rgba(255,255,255,.28)"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      <path
                        className="line"
                        d="M2,24 C14,22 20,14 32,15 C44,16 50,7 64,8 C78,9 88,3 102,2"
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <circle cx="102" cy="2" r="3" fill="#FFFFFF" />
                    </svg>
                  </div>
                </div>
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

              <div className="kb-hero-copy" key={authView}>
                <h2 className="kb-display">{heroCopy.title}</h2>
                <p>{heroCopy.text}</p>
              </div>

              <div className="kb-trust">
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
              <section className="kb-sheet">
                {authError && (
                  <div className="kb-error-box" role="alert">
                    {authError}
                  </div>
                )}

                <div key={`${authView}-${forgotStep}`} className="kb-panel">
                  {authView === 'login' && (
                    <form onSubmit={onLogin} noValidate>
                      <div className="kb-field">
                        <label htmlFor="kbLoginIdentifier">Email ID or Phone Number</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="text"
                            id="kbLoginIdentifier"
                            value={loginIdentifier}
                            onChange={(e) => {
                              setLoginIdentifier(e.target.value);
                              clearError();
                            }}
                            placeholder="you@example.com or +91 98765 43210"
                            required
                            autoComplete="username"
                          />
                        </div>
                      </div>
                      <div className="kb-field">
                        <div className="kb-label-split">
                          <label htmlFor="kbLoginPassword">Password</label>
                          <button type="button" className="kb-link-btn" onClick={onOpenForgot}>
                            Forgot?
                          </button>
                        </div>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type={showLoginPassword ? 'text' : 'password'}
                            id="kbLoginPassword"
                            value={loginPassword}
                            onChange={(e) => {
                              setLoginPassword(e.target.value);
                              clearError();
                            }}
                            placeholder="Enter your password"
                            required
                            autoComplete="current-password"
                          />
                          <button
                            type="button"
                            className="kb-eye-btn"
                            onClick={() => setShowLoginPassword(!showLoginPassword)}
                            aria-label="Toggle password visibility"
                          >
                            {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                      <label className="kb-check-row">
                        <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                        <span className="kb-check-box">{rememberMe && <Check size={13} strokeWidth={2.4} />}</span>
                        <span>Keep me signed in (30 days)</span>
                      </label>
                      <button className={`kb-cta${authLoading ? ' loading' : ''}`} type="submit" disabled={authLoading}>
                        <span className="kb-shine" aria-hidden="true" />
                        <span className="kb-label">
                          {authLoading ? 'Signing in…' : 'Sign in to Account'}
                          <ArrowRight size={14} strokeWidth={2.6} />
                        </span>
                        <span className="kb-spinner" aria-hidden="true" />
                      </button>
                      <p className="kb-alt-note">
                        Don&apos;t have an account?{' '}
                        <button
                          type="button"
                          className="kb-inline-link"
                          onClick={() => {
                            setAuthView('register');
                            setAuthError('');
                          }}
                        >
                          Create Account
                        </button>
                      </p>
                    </form>
                  )}

                  {authView === 'register' && (
                    <form onSubmit={onRegister} noValidate>
                      <div className="kb-field">
                        <label htmlFor="kbRegName">Full Name</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="text"
                            id="kbRegName"
                            value={regName}
                            onChange={(e) => {
                              setRegName(e.target.value);
                              clearError();
                            }}
                            placeholder="Your full name"
                            required
                            autoComplete="name"
                          />
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbRegPhone">Phone Number</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="tel"
                            id="kbRegPhone"
                            value={regPhone}
                            onChange={(e) => {
                              setRegPhone(e.target.value);
                              clearError();
                            }}
                            placeholder="+91 98765 43210"
                            required
                            autoComplete="tel"
                          />
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbRegEmail">Email ID</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="email"
                            id="kbRegEmail"
                            value={regEmail}
                            onChange={(e) => {
                              setRegEmail(e.target.value);
                              clearError();
                            }}
                            placeholder="you@example.com"
                            required
                            autoComplete="email"
                          />
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbRegPassword">Password</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type={showRegPassword ? 'text' : 'password'}
                            id="kbRegPassword"
                            value={regPassword}
                            onChange={(e) => {
                              setRegPassword(e.target.value);
                              clearError();
                            }}
                            placeholder="8–64 chars (e.g. Kuber@26)"
                            minLength={8}
                            maxLength={64}
                            required
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="kb-eye-btn"
                            onClick={() => setShowRegPassword(!showRegPassword)}
                            aria-label="Toggle password visibility"
                          >
                            {showRegPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        <div className="kb-rules">
                          <span className={hasLength ? 'met' : ''}>{hasLength ? <Check size={13} /> : <span>·</span>} 8–64 characters</span>
                          <span className={hasAlpha ? 'met' : ''}>{hasAlpha ? <Check size={13} /> : <span>·</span>} Alphabet (A–Z)</span>
                          <span className={hasNumber ? 'met' : ''}>{hasNumber ? <Check size={13} /> : <span>·</span>} Number (0–9)</span>
                          <span className={hasSpecial ? 'met' : ''}>{hasSpecial ? <Check size={13} /> : <span>·</span>} Special symbol</span>
                        </div>
                        <div className="kb-strength" aria-hidden="true">
                          <i style={{ width: `${(strengthScore / 4) * 100}%` }} />
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbRegConfirmPassword">Confirm Password</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type={showRegConfirmPassword ? 'text' : 'password'}
                            id="kbRegConfirmPassword"
                            value={regConfirmPassword}
                            onChange={(e) => {
                              setRegConfirmPassword(e.target.value);
                              clearError();
                            }}
                            placeholder="Re-enter your password"
                            minLength={8}
                            maxLength={64}
                            required
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="kb-eye-btn"
                            onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                            aria-label="Toggle confirm password visibility"
                          >
                            {showRegConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                      <div className="kb-goals">
                        <span>Your focus</span>
                        {GOALS.map((g) => (
                          <button
                            key={g}
                            type="button"
                            className="kb-goal"
                            aria-pressed={goal === g}
                            onClick={() => setGoal(g)}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                      <label className="kb-check-row">
                        <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                        <span className="kb-check-box">{rememberMe && <Check size={13} strokeWidth={2.4} />}</span>
                        <span>Keep me signed in on this device (30 days)</span>
                      </label>
                      <label className="kb-check-row">
                        <input type="checkbox" checked={agreeTerms} onChange={(e) => setAgreeTerms(e.target.checked)} />
                        <span className="kb-check-box">{agreeTerms && <Check size={13} strokeWidth={2.4} />}</span>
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
                      <button className={`kb-cta${authLoading ? ' loading' : ''}`} type="submit" disabled={authLoading}>
                        <span className="kb-shine" aria-hidden="true" />
                        <span className="kb-label">
                          {authLoading ? 'Creating account…' : 'Create Free Account'}
                          <ArrowRight size={14} strokeWidth={2.6} />
                        </span>
                        <span className="kb-spinner" aria-hidden="true" />
                      </button>
                      <p className="kb-alt-note">
                        Already have an account?{' '}
                        <button
                          type="button"
                          className="kb-inline-link"
                          onClick={() => {
                            setAuthView('login');
                            setAuthError('');
                          }}
                        >
                          Sign In
                        </button>
                      </p>
                    </form>
                  )}

                  {authView === 'forgot' && forgotStep === 'request' && (
                    <form onSubmit={onForgotSendOtp} noValidate>
                      <div className="kb-field">
                        <label htmlFor="kbForgotIdentifier">Email ID or Phone Number</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="text"
                            id="kbForgotIdentifier"
                            value={forgotIdentifier}
                            onChange={(e) => {
                              setForgotIdentifier(e.target.value);
                              clearError();
                            }}
                            placeholder="you@example.com or +91 98765 43210"
                            required
                          />
                        </div>
                        <p className="kb-hint">Enter your registered email ID or phone number to receive a 6-digit reset code via email.</p>
                      </div>
                      <button className={`kb-cta${authLoading ? ' loading' : ''}`} type="submit" disabled={authLoading}>
                        <span className="kb-shine" aria-hidden="true" />
                        <span className="kb-label">
                          {authLoading ? 'Sending code…' : 'Send 6-Digit Reset Code'}
                          <ArrowRight size={14} strokeWidth={2.6} />
                        </span>
                        <span className="kb-spinner" aria-hidden="true" />
                      </button>
                      <p className="kb-alt-note">
                        Remembered your password?{' '}
                        <button
                          type="button"
                          className="kb-inline-link"
                          onClick={() => {
                            setAuthView('login');
                            setAuthError('');
                          }}
                        >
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
                      <div className="kb-field">
                        <label htmlFor="kbForgotOtp">6-Digit Verification Code</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type="text"
                            inputMode="numeric"
                            id="kbForgotOtp"
                            value={forgotOtp}
                            onChange={(e) => {
                              setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                              clearError();
                            }}
                            placeholder="Enter 6-digit code"
                            maxLength={6}
                            pattern="[0-9]{6}"
                            name="otp"
                            autoComplete="one-time-code"
                            required
                          />
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbForgotNewPassword">New Password</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type={showForgotPassword ? 'text' : 'password'}
                            id="kbForgotNewPassword"
                            value={forgotNewPassword}
                            onChange={(e) => {
                              setForgotNewPassword(e.target.value);
                              clearError();
                            }}
                            placeholder="8–64 chars, letters, numbers & symbol"
                            minLength={8}
                            maxLength={64}
                            required
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="kb-eye-btn"
                            onClick={() => setShowForgotPassword(!showForgotPassword)}
                            aria-label="Toggle new password visibility"
                          >
                            {showForgotPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                      <div className="kb-field">
                        <label htmlFor="kbForgotConfirmPassword">Confirm New Password</label>
                        <div className="kb-control">
                          <input
                            className="plain"
                            type={showForgotConfirmPassword ? 'text' : 'password'}
                            id="kbForgotConfirmPassword"
                            value={forgotConfirmPassword}
                            onChange={(e) => {
                              setForgotConfirmPassword(e.target.value);
                              clearError();
                            }}
                            placeholder="Re-enter your new password"
                            minLength={8}
                            maxLength={64}
                            required
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="kb-eye-btn"
                            onClick={() => setShowForgotConfirmPassword(!showForgotConfirmPassword)}
                            aria-label="Toggle confirm new password visibility"
                          >
                            {showForgotConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                      <button className={`kb-cta${authLoading ? ' loading' : ''}`} type="submit" disabled={authLoading}>
                        <span className="kb-shine" aria-hidden="true" />
                        <span className="kb-label">
                          {authLoading ? 'Updating password…' : 'Set New Password'}
                          <ArrowRight size={14} strokeWidth={2.6} />
                        </span>
                        <span className="kb-spinner" aria-hidden="true" />
                      </button>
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

              <div className="kb-security-footer">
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
