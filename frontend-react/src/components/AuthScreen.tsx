import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  combineWithTimeout,
  setAccessToken,
} from '../services/authSession';
import {
  hasEnvApiBaseUrl,
  isAndroidNative,
} from '../services/autoTrack';
import {
  firstNameOf,
  formatApiError,
  validatePasswordRule,
  type User,
} from '../utils/format';

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
  onOpenTerms: () => void;
  serverUrl: string;
  setServerUrl: (value: string) => void;
  onSaveServerUrl: (e: React.FormEvent) => void;
  onClearServerUrl: () => void;
}

type AuthView = 'login' | 'register' | 'forgot';

const CONFETTI: Array<{ tx: string; ty: string; r: string; c: string; d: string; round?: boolean }> = [
  { tx: '-82px', ty: '-72px', r: '150deg', c: '#1A1310', d: '.58s' },
  { tx: '76px', ty: '-78px', r: '210deg', c: '#FFF9F1', d: '.62s', round: true },
  { tx: '-96px', ty: '8px', r: '-120deg', c: '#FFD166', d: '.60s' },
  { tx: '94px', ty: '14px', r: '180deg', c: '#0C9267', d: '.66s' },
  { tx: '-56px', ty: '-94px', r: '90deg', c: '#FFE4D6', d: '.64s', round: true },
  { tx: '54px', ty: '-96px', r: '-160deg', c: '#1A1310', d: '.58s' },
  { tx: '-88px', ty: '54px', r: '240deg', c: '#FFF9F1', d: '.68s' },
  { tx: '86px', ty: '58px', r: '-90deg', c: '#FFD166', d: '.70s', round: true },
  { tx: '-28px', ty: '-106px', r: '130deg', c: '#1A1310', d: '.66s' },
  { tx: '32px', ty: '90px', r: '200deg', c: '#0C9267', d: '.72s' },
];

interface FieldShellProps {
  id: string;
  label: string;
  icon: React.ReactNode;
  labelRight?: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

const FieldShell: React.FC<FieldShellProps> = ({
  id,
  label,
  icon,
  labelRight,
  hint,
  className = '',
  children,
}) => (
  <div className={`field${className ? ` ${className}` : ''}`}>
    <div className="field__top">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {labelRight}
    </div>
    <div className="field__control">
      <span className="field__icon" aria-hidden="true">
        {icon}
      </span>
      {children}
    </div>
    {hint}
  </div>
);

const EyeToggle: React.FC<{ shown: boolean; onToggle: () => void; label: string }> = ({
  shown,
  onToggle,
  label,
}) => (
  <button
    type="button"
    className="field__eye"
    onClick={onToggle}
    aria-label={label}
    aria-pressed={shown}
  >
    {shown ? <EyeOff size={17} /> : <Eye size={17} />}
  </button>
);

function safeNext(fn: () => void) {
  return (e: React.FormEvent) => {
    e.preventDefault();
    fn();
  };
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  onOpenTerms,
  serverUrl,
  setServerUrl,
  onSaveServerUrl,
  onClearServerUrl,
}) => {
  const [view, setView] = useState<AuthView>('login');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Login
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Register
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Forgot password
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotConfirm, setForgotConfirm] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [showForgotConfirm, setShowForgotConfirm] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Success hand-off
  const [success, setSuccess] = useState<{ firstName: string; isNew: boolean } | null>(null);
  const pendingUserRef = useRef<User | null>(null);
  const enteredRef = useRef(false);
  const successTimerRef = useRef<number | null>(null);

  const showServerBox = isAndroidNative() && !hasEnvApiBaseUrl();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  // Password strength
  const pwChecks = useMemo(() => {
    const pw = regPassword;
    return {
      length: pw.length >= 8 && pw.length <= 64,
      mix: /[A-Za-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9\s]/.test(pw),
      long: pw.length >= 12,
    };
  }, [regPassword]);

  const pwScore = (pwChecks.length ? 1 : 0) + (pwChecks.mix ? 2 : 0) + (pwChecks.long ? 1 : 0);
  const pwLabel = pwScore >= 4 ? 'Strong' : pwScore >= 3 ? 'Good' : pwScore >= 2 ? 'Fair' : 'Weak';

  const switchView = (next: AuthView) => {
    setError('');
    setView(next);
    if (next === 'forgot') {
      setForgotStep('request');
      setForgotOtp('');
      setForgotPassword('');
      setForgotConfirm('');
    }
  };

  const enterApp = () => {
    if (enteredRef.current) return;
    const user = pendingUserRef.current;
    if (!user) return;
    enteredRef.current = true;
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
    onAuthenticated(user);
  };

  const handleSuccess = (user: User, isNew: boolean) => {
    pendingUserRef.current = user;
    enteredRef.current = false;
    setSuccess({ firstName: firstNameOf(user.name), isNew });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    successTimerRef.current = window.setTimeout(() => {
      successTimerRef.current = null;
      enterApp();
    }, reduced ? 900 : 1500);
  };

  const handleLogin = async () => {
    if (loading) return;
    setError('');
    if (!identifier.trim() || !loginPassword) {
      setError('Enter your email or phone number and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        signal: combineWithTimeout(null, 20_000).signal,
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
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
        setError(formatApiError(data, 'Invalid credentials. Please try again.'));
        return;
      }
      setAccessToken(data.access_token);
      setLoginPassword('');
      handleSuccess(data.user, false);
    } catch {
      setError('Could not reach the Kuberix server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (loading) return;
    setError('');
    if (!regName.trim() || !regEmail.trim() || !regPhone.trim()) {
      setError('Please fill in your full name, phone number, and email.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    const phoneDigits = regPhone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 13) {
      setError('Enter a valid phone number with 10 to 13 digits.');
      return;
    }
    const pwErr = validatePasswordRule(regPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (regPassword !== regConfirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!agreeTerms) {
      setError('Please agree to the Terms & Privacy Notice to continue.');
      return;
    }
    setLoading(true);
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
        setError(formatApiError(data, 'Unable to create account.'));
        return;
      }
      setAccessToken(data.access_token);
      setRegPassword('');
      setRegConfirm('');
      setAgreeTerms(false);
      handleSuccess(data.user, true);
    } catch {
      setError('Could not reach the Kuberix server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSendOtp = async () => {
    if (loading) return;
    setError('');
    if (!forgotIdentifier.trim()) {
      setError('Enter your registered email ID or phone number.');
      return;
    }
    setLoading(true);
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
        setError(formatApiError(data, 'Could not send reset code.'));
        return;
      }
      setForgotMaskedEmail(data.masked_email || 'your registered email');
      setForgotStep('verify');
      setForgotOtp('');
      setForgotPassword('');
      setForgotConfirm('');
      setCooldown(45);
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (loading) return;
    setError('');
    if (!/^\d{6}$/.test(forgotOtp.trim())) {
      setError('Enter the 6-digit reset code.');
      return;
    }
    const pwErr = validatePasswordRule(forgotPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (forgotPassword !== forgotConfirm) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        signal: combineWithTimeout(null, 20_000).signal,
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          otp: forgotOtp.trim(),
          new_password: forgotPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; detail?: string };
      if (!res.ok) {
        setError(formatApiError(data, 'Invalid or expired reset code.'));
        return;
      }
      setIdentifier(forgotIdentifier.trim());
      setForgotOtp('');
      setForgotPassword('');
      setForgotConfirm('');
      setForgotStep('request');
      setView('login');
      setError('');
      setLoginPassword('');
      // Surface confirmation without a global toast dependency.
      setResetDone(data.message || 'Password updated. Sign in with your new password.');
    } catch {
      setError('Unable to reset password right now.');
    } finally {
      setLoading(false);
    }
  };

  const [resetDone, setResetDone] = useState('');

  const isRegister = view === 'register';
  const heroFirst =
    view === 'login'
      ? 'Welcome'
      : view === 'register'
        ? 'Open your'
        : forgotStep === 'verify'
          ? 'Check your'
          : 'Find your';
  const heroSecond =
    view === 'login'
      ? 'back.'
      : view === 'register'
        ? 'ledger.'
        : forgotStep === 'verify'
          ? 'inbox.'
          : 'way back.';

  const heroLede =
    view === 'login'
      ? 'Your ledger, budgets, and advisor are right where you left them.'
      : view === 'register'
        ? 'One calm place for every rupee you earn, spend, and save.'
        : forgotStep === 'verify'
          ? `We sent a six-digit code to ${forgotMaskedEmail}. Add it below with your new password.`
          : "Enter your email or phone and we'll send a six-digit code.";

  return (
    <div className={`auth${isRegister ? ' auth--register' : ''}`}>
      <div className="auth__canvas" aria-hidden="true">
        <span className="auth__rosette" />
        <span className="auth__arc auth__arc--a" />
        <span className="auth__arc auth__arc--b" />
      </div>

      <div className="auth__stage">
        <header className="auth__top">
          <div className="auth__brand">
            <span className="auth__mark">
              <img src="/kuberix-mark.png" alt="" />
            </span>
            <span className="auth__word">Kuberix</span>
          </div>
          <button type="button" className="auth__terms" onClick={onOpenTerms}>
            <ShieldCheck size={14} />
            <span>Terms</span>
          </button>
        </header>

        <div className="auth__hero" key={`${view}-${forgotStep}`}>
          <h1 className="display auth__title">
            <span className="auth__line">
              <span className="auth__line-in">{heroFirst}</span>
            </span>
            <span className="auth__line">
              <span className="auth__line-in">
                {heroSecond}
                <span className="auth__coin" aria-hidden="true">
                  <img src="/kuberix-mark.png" alt="" />
                </span>
              </span>
            </span>
          </h1>
          <p className="auth__lede">{heroLede}</p>
        </div>
      </div>

      <section className="auth-sheet" aria-live="polite">
        <div className="auth-sheet__inner">
          {(view === 'login' || view === 'register') && (
            <div className="auth-tabs" role="group" aria-label="Choose sign in or create account">
              <button
                type="button"
                className={`auth-tab${view === 'login' ? ' is-active' : ''}`}
                aria-pressed={view === 'login'}
                onClick={() => switchView('login')}
              >
                Sign in
              </button>
              <button
                type="button"
                className={`auth-tab${view === 'register' ? ' is-active' : ''}`}
                aria-pressed={view === 'register'}
                onClick={() => switchView('register')}
              >
                Create account
              </button>
            </div>
          )}

          {view === 'forgot' && (
            <button type="button" className="auth-back" onClick={() => switchView('login')}>
              <ArrowLeft size={15} />
              Back to sign in
            </button>
          )}

          {resetDone && view === 'login' && (
            <div className="form-info" role="status" style={{ marginBottom: 16 }}>
              <ShieldCheck size={15} />
              <span>{resetDone}</span>
            </div>
          )}
          {error && (
            <div className="form-error" role="alert" style={{ marginBottom: 16 }}>
              <CircleAlert size={15} />
              <span>{error}</span>
            </div>
          )}

          {view === 'login' && (
            <form className="auth-form form-stack" onSubmit={safeNext(handleLogin)} noValidate>
              <FieldShell
                id="auth-identifier"
                label="Email or phone"
                icon={<UserRound size={17} />}
              >
                <input
                  id="auth-identifier"
                  type="text"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setResetDone('');
                  }}
                  placeholder="you@example.com or 98765 43210"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </FieldShell>

              <FieldShell
                id="auth-password"
                label="Password"
                icon={<Lock size={17} />}
                labelRight={
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: '0.74rem' }}
                    onClick={() => switchView('forgot')}
                  >
                    Forgot password?
                  </button>
                }
              >
                <input
                  id="auth-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Your password"
                  autoComplete="current-password"
                  required
                />
                <span className="field__trailing">
                  <EyeToggle
                    shown={showLoginPassword}
                    onToggle={() => setShowLoginPassword((v) => !v)}
                    label={showLoginPassword ? 'Hide password' : 'Show password'}
                  />
                </span>
              </FieldShell>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span className="check-row__box" aria-hidden="true">
                  {rememberMe && <Check size={13} strokeWidth={3} />}
                </span>
                <span>Keep me signed in on this device</span>
              </label>

              <button type="submit" className="auth-submit" disabled={loading}>
                <span>{loading ? 'Signing in…' : 'Sign in'}</span>
                <span className="auth-submit__go" aria-hidden="true">
                  {loading ? (
                    <span className="auth-submit__spinner" />
                  ) : (
                    <ArrowRight size={19} strokeWidth={2.7} />
                  )}
                </span>
              </button>
            </form>
          )}

          {view === 'register' && (
            <form className="auth-form form-stack" onSubmit={safeNext(handleRegister)} noValidate>
              <FieldShell id="reg-name" label="Full name" icon={<UserRound size={17} />}>
                <input
                  id="reg-name"
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Aarav Sharma"
                  autoComplete="name"
                  required
                />
              </FieldShell>

              <div className="form-row">
                <FieldShell id="reg-email" label="Email" icon={<AtSign size={16} />}>
                  <input
                    id="reg-email"
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                  />
                </FieldShell>
                <FieldShell id="reg-phone" label="Phone" icon={<Phone size={16} />}>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="98765 43210"
                    autoComplete="tel"
                    inputMode="tel"
                    required
                  />
                </FieldShell>
              </div>

              <FieldShell
                id="reg-password"
                label="Password"
                icon={<KeyRound size={17} />}
                hint={
                  regPassword ? (
                    <div className="auth-strength">
                      <div className="auth-strength__track">
                        <div
                          className="auth-strength__fill"
                          style={{
                            width: `${Math.max(8, (pwScore / 4) * 100)}%`,
                            backgroundPosition: `${Math.min(100, Math.max(0, (pwScore / 4) * 100))}% 0`,
                          }}
                        />
                      </div>
                      <span className="auth-strength__label">{pwLabel}</span>
                    </div>
                  ) : (
                    <div className="auth-rules" aria-label="Password requirements">
                      <span className={pwChecks.length ? 'is-met' : ''}>8–64 characters</span>
                      <span className={pwChecks.mix ? 'is-met' : ''}>Letters, digit &amp; symbol</span>
                    </div>
                  )
                }
              >
                <input
                  id="reg-password"
                  type={showRegPassword ? 'text' : 'password'}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a strong password"
                  autoComplete="new-password"
                  required
                />
                <span className="field__trailing">
                  <EyeToggle
                    shown={showRegPassword}
                    onToggle={() => setShowRegPassword((v) => !v)}
                    label={showRegPassword ? 'Hide password' : 'Show password'}
                  />
                </span>
              </FieldShell>

              <FieldShell id="reg-confirm" label="Confirm password" icon={<Lock size={17} />}>
                <input
                  id="reg-confirm"
                  type={showRegConfirm ? 'text' : 'password'}
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  placeholder="Repeat your password"
                  autoComplete="new-password"
                  required
                />
                <span className="field__trailing">
                  <EyeToggle
                    shown={showRegConfirm}
                    onToggle={() => setShowRegConfirm((v) => !v)}
                    label={showRegConfirm ? 'Hide password' : 'Show password'}
                  />
                </span>
              </FieldShell>

              <div>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                  />
                  <span className="check-row__box" aria-hidden="true">
                    {agreeTerms && <Check size={13} strokeWidth={3} />}
                  </span>
                  <span>I agree to Kuberix&apos;s Terms &amp; Privacy Notice.</span>
                </label>
                <button
                  type="button"
                  className="link-btn"
                  style={{ fontSize: '0.76rem', marginLeft: 31, marginTop: 4 }}
                  onClick={onOpenTerms}
                >
                  Read the notice
                </button>
              </div>

              <button type="submit" className="auth-submit" disabled={loading}>
                <span>{loading ? 'Creating account…' : 'Create my account'}</span>
                <span className="auth-submit__go" aria-hidden="true">
                  {loading ? (
                    <span className="auth-submit__spinner" />
                  ) : (
                    <ArrowRight size={19} strokeWidth={2.7} />
                  )}
                </span>
              </button>
            </form>
          )}

          {view === 'forgot' && forgotStep === 'request' && (
            <form className="auth-form form-stack" onSubmit={safeNext(handleForgotSendOtp)} noValidate>
              <FieldShell id="forgot-id" label="Email or phone" icon={<Mail size={17} />}>
                <input
                  id="forgot-id"
                  type="text"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  placeholder="you@example.com or 98765 43210"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </FieldShell>
              <button type="submit" className="auth-submit" disabled={loading}>
                <span>{loading ? 'Sending code…' : 'Send reset code'}</span>
                <span className="auth-submit__go" aria-hidden="true">
                  {loading ? (
                    <span className="auth-submit__spinner" />
                  ) : (
                    <ArrowRight size={19} strokeWidth={2.7} />
                  )}
                </span>
              </button>
            </form>
          )}

          {view === 'forgot' && forgotStep === 'verify' && (
            <form className="auth-form form-stack" onSubmit={safeNext(handleResetPassword)} noValidate>
              <FieldShell
                id="forgot-otp"
                label="6-digit code"
                icon={<ShieldCheck size={17} />}
                className="auth__otp-input"
                labelRight={
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: '0.72rem' }}
                    disabled={loading || cooldown > 0}
                    onClick={() => void handleForgotSendOtp()}
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                  </button>
                }
              >
                <input
                  id="forgot-otp"
                  type="text"
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                />
              </FieldShell>

              <FieldShell id="forgot-password" label="New password" icon={<KeyRound size={17} />}>
                <input
                  id="forgot-password"
                  type={showForgotPassword ? 'text' : 'password'}
                  value={forgotPassword}
                  onChange={(e) => setForgotPassword(e.target.value)}
                  placeholder="8–64 chars, letter + digit + symbol"
                  autoComplete="new-password"
                  required
                />
                <span className="field__trailing">
                  <EyeToggle
                    shown={showForgotPassword}
                    onToggle={() => setShowForgotPassword((v) => !v)}
                    label={showForgotPassword ? 'Hide password' : 'Show password'}
                  />
                </span>
              </FieldShell>

              <FieldShell id="forgot-confirm" label="Confirm new password" icon={<Lock size={17} />}>
                <input
                  id="forgot-confirm"
                  type={showForgotConfirm ? 'text' : 'password'}
                  value={forgotConfirm}
                  onChange={(e) => setForgotConfirm(e.target.value)}
                  placeholder="Repeat your new password"
                  autoComplete="new-password"
                  required
                />
                <span className="field__trailing">
                  <EyeToggle
                    shown={showForgotConfirm}
                    onToggle={() => setShowForgotConfirm((v) => !v)}
                    label={showForgotConfirm ? 'Hide password' : 'Show password'}
                  />
                </span>
              </FieldShell>

              <button type="submit" className="auth-submit" disabled={loading}>
                <span>{loading ? 'Updating password…' : 'Update password'}</span>
                <span className="auth-submit__go" aria-hidden="true">
                  {loading ? (
                    <span className="auth-submit__spinner" />
                  ) : (
                    <ArrowRight size={19} strokeWidth={2.7} />
                  )}
                </span>
              </button>

              <div className="auth__meta-row">
                <button
                  type="button"
                  className="auth-back auth-back--inline"
                  onClick={() => setForgotStep('request')}
                >
                  <ArrowLeft size={15} />
                  Use a different email or phone
                </button>
              </div>
            </form>
          )}

          <footer className="auth__foot">
            <ShieldCheck size={14} />
            <span>Private by design. Your ledger stays yours.</span>
          </footer>
        </div>

        {showServerBox && (
          <form className="auth__server" onSubmit={onSaveServerUrl}>
            <label htmlFor="kbServerUrl">Trusted app server origin</label>
            <div className="auth__server-row">
              <input
                id="kbServerUrl"
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://smartbudget-ai-c8sf.onrender.com"
                autoCapitalize="none"
                spellCheck={false}
              />
              <button type="submit" className="btn btn--ink btn--sm">
                Save
              </button>
            </div>
            {serverUrl && (
              <button
                type="button"
                className="link-btn"
                style={{ marginTop: 8, fontSize: '0.74rem' }}
                onClick={onClearServerUrl}
              >
                Use the default server
              </button>
            )}
          </form>
        )}
      </section>

      {success && (
        <div className="auth-success" role="status" aria-live="polite">
          <div className="auth-success__inner">
            <div className="auth-success__seal" aria-hidden="true">
              {CONFETTI.map((piece, idx) => (
                <span
                  key={idx}
                  className={`confetti${piece.round ? ' confetti--round' : ''}`}
                  style={
                    {
                      '--tx': piece.tx,
                      '--ty': piece.ty,
                      '--rot': piece.r,
                      '--c': piece.c,
                      animationDelay: piece.d,
                    } as React.CSSProperties
                  }
                />
              ))}
              <span className="auth-success__disc">
                <img src="/kuberix-mark.png" alt="" />
              </span>
              <span className="auth-success__stamp">
                <svg viewBox="0 0 48 48" fill="none">
                  <path
                    className="auth-success__check"
                    d="M13 25.5 20.5 33 35 17"
                    stroke="currentColor"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </div>
            <h2 className="display auth-success__title">
              {success.isNew ? `Welcome to Kuberix, ${success.firstName}.` : `Welcome back, ${success.firstName}.`}
            </h2>
            <p className="auth-success__text">
              {success.isNew
                ? 'Your ledger is ready. Add your first income or expense, or ask the AI advisor anything.'
                : "Your ledger is unlocked. Let's see where your money is going this month."}
            </p>
            <button type="button" className="auth-submit auth-success__cta" onClick={enterApp}>
              <span>{success.isNew ? 'Open my ledger' : 'Enter Kuberix'}</span>
              <span className="auth-submit__go" aria-hidden="true">
                <ArrowRight size={19} strokeWidth={2.7} />
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthScreen;
