import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './app.css';
import { authFetch, clearAccessToken, createIdempotencyKey, fetchScopedAutoTrackToken, getAutoTrackTokenExpiresAtMs, refreshSessionStatus, setAccessToken, setUnauthorizedHandler } from './services/authSession';
import { clearNativeAutoTrack, fetchNativeAutoTrackStatus, getAutoTrackEnabledPref, isAndroidNative, openAndroidNotificationSettings, setAutoTrackEnabledPref, syncNativeAutoTrack } from './services/autoTrack';
import { DEFAULT_EXPENSE_CATEGORIES, INCOME_SOURCES, buildMonthOptions, currentMonthKey, firstNameOf, formatApiError, formatCurrency, formatDate, formatMonthLabel, todayYmd, type BudgetConfig, type Transaction, type User } from './utils/format';

type View = 'splash' | 'auth' | 'app';
type Tab = 'home' | 'activity' | 'analytics' | 'invest' | 'profile';
type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
type Sheet = null | 'add' | 'budgets' | 'import' | 'scan' | 'voice' | 'advisor' | 'autotrack' | 'tools';
type AnyRec = Record<string, any>;

const Logo = ({ size = 64 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 100 100" aria-label="Kuberix logo">
    <defs><linearGradient id="kbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFB25E" /><stop offset="1" stopColor="#FF6A3D" /></linearGradient></defs>
    <path d="M62 18a34 34 0 1 0 12 42" fill="none" stroke="url(#kbg)" strokeWidth="17" strokeLinecap="round" />
    <path d="M34 48a30 30 0 1 0 34 28" fill="none" stroke="url(#kbg)" strokeWidth="17" strokeLinecap="round" />
  </svg>
);

async function api(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<AnyRec> {
  const res = await authFetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!res) throw new Error('Session expired. Please sign in again.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(formatApiError(data, 'Something went wrong. Please try again.'));
  return data as AnyRec;
}
async function publicApi(path: string, body: AnyRec): Promise<AnyRec> {
  const res = await fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(formatApiError(data, 'Something went wrong. Please try again.'));
  return data as AnyRec;
}
const money = (v: unknown, hidden: boolean) => hidden || v === null || v === undefined ? '••••••' : formatCurrency(Number(v) || 0);
const cleanPhone = (raw: string) => { const d = raw.replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };

function Splash({ done }: { done: () => void }) {
  useEffect(() => { const t = setTimeout(done, 4000); return () => clearTimeout(t); }, [done]);
  const letters = (s: string, base: number) => s.split('').map((c, i) => <i key={i} style={{ animationDelay: `${base + i * 170}ms` }}>{c}</i>);
  return (
    <div className="splash" onClick={done} role="button" aria-label="Skip splash">
      <div className="circle" style={{ width: 220, height: 220, right: -100, top: -80 }} />
      <div className="circle" style={{ width: 160, height: 160, left: -80, bottom: 90 }} />
      {Array.from({ length: 16 }, (_, i) => <div key={i} className="particle" style={{ left: `${6 + (i * 37) % 88}%`, top: `${16 + (i * 29) % 64}%`, width: 4 + (i % 3) * 3, height: 4 + (i % 3) * 3, animationDelay: `${i * 180}ms` }} />)}
      <div className="splashGlow" />
      {Array.from({ length: 10 }, (_, i) => <div key={i} className="piece" style={{ left: `${18 + i * 6}%`, top: `${44 + (i % 3) * 5}%`, ['--x' as any]: `${(i % 2 ? 1 : -1) * (30 + i * 6)}px`, ['--y' as any]: `${(i % 3 - 1) * 48}px`, animationDelay: `${350 + i * 90}ms` }} />)}
      <div className="splashStage"><div className="splashRow">
        <div className="word">{letters('kuber', 650)}<span>{letters('ix', 1500)}</span></div>
        <div className="logoWrap"><Logo /></div>
      </div></div>
      <div className="tag">TRACK • SAVE • GROW</div>
      <div className="dots"><b /><b /><b /></div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<View>('splash');
  const [wash, setWash] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo?: string } | null>(null);
  const [month, setMonth] = useState(currentMonthKey());
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('kuberix_hide_balance') === 'true'; } catch { return false; } });
  const [dash, setDash] = useState<AnyRec>({});
  const [analytics, setAnalytics] = useState<AnyRec>({});
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [budgets, setBudgets] = useState<BudgetConfig>({ overall_limit: null, category_limits: {}, custom_categories: [], updated_at: null });
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const splashDone = useRef(false);

  const showToast = (msg: string, undo?: string) => { setToast({ msg, undo }); setTimeout(() => setToast((t) => t?.msg === msg ? null : t), 30000); };

  const loadAll = useCallback(async (m = month, q = search, f = filter, offset = 0) => {
    const mq = m === 'all' ? '' : `?month=${m}`;
    const [d, a, b] = await Promise.all([api(`/api/dashboard${mq}`), api(`/api/analytics${mq}`), api('/api/budgets')]);
    setDash(d); setAnalytics(a); setBudgets(b as BudgetConfig);
    const params = new URLSearchParams({ limit: '50', offset: String(offset) });
    if (m !== 'all') params.set('month', m);
    if (q) params.set('q', q);
    if (f !== 'all') params.set('type', f);
    const t = await api(`/api/transactions?${params}`);
    setTxTotal(t.total || 0);
    setTxs((prev) => offset ? [...prev, ...(t.transactions || [])] : (t.transactions || []));
  }, [month, search, filter]);

  useEffect(() => { setUnauthorizedHandler(() => { setUser(null); setView((v) => v === 'splash' ? v : 'auth'); }); return () => setUnauthorizedHandler(null); }, []);
  useEffect(() => { if (user && view === 'app') loadAll().catch((e) => showToast(e.message)); }, [user, view, month, hidden]); // eslint-disable-line
  useEffect(() => { if (view !== 'app') return; const t = setTimeout(() => loadAll(month, search, filter).catch(() => {}), 350); return () => clearTimeout(t); }, [search, filter]); // eslint-disable-line

  const finishSplash = useCallback(async () => {
    if (splashDone.current) return; splashDone.current = true;
    const outcome = await refreshSessionStatus().catch(() => ({ kind: 'unauthenticated' as const }));
    setWash((w) => w + 1);
    if (outcome.kind === 'ok') {
      try { const me = await api('/api/auth/me'); setUser(me as User); setView('app'); return; } catch { /* fall through */ }
    }
    setView('auth');
  }, []);

  const onAuthed = async (data: AnyRec) => {
    if (data.access_token) setAccessToken(data.access_token);
    setUser(data.user as User);
    setWash((w) => w + 1); setView('app');
    if (isAndroidNative() && getAutoTrackEnabledPref()) fetchScopedAutoTrackToken().then((t) => syncNativeAutoTrack(true, t ?? '', undefined, getAutoTrackTokenExpiresAtMs() ?? undefined)).catch(() => {});
  };

  const toggleHidden = () => { const next = !hidden; setHidden(next); try { localStorage.setItem('kuberix_hide_balance', String(next)); } catch { /* ignore */ } };

  const deleteTx = async (tx: Transaction) => {
    if (!confirm(`Delete this ${tx.type}?`)) return;
    try {
      const r = await api(`/api/${tx.type === 'income' ? 'income' : 'expenses'}/${tx.id}`, { method: 'DELETE' });
      showToast('Entry deleted', r.undo_token); loadAll();
    } catch (e: any) { showToast(e.message); }
  };
  const undo = async () => {
    if (!toast?.undo) return;
    try { await api('/api/transactions/undo', { method: 'POST', body: JSON.stringify({ undo_token: toast.undo }) }); setToast(null); loadAll(); }
    catch (e: any) { showToast(e.message); }
  };

  if (view === 'splash') return <div className="phone"><Splash done={finishSplash} /></div>;

  return (
    <div className="phone">
      <div className="glow" style={{ width: 240, height: 240, right: -90, top: -60 }} />
      <div className="glow" style={{ width: 180, height: 180, left: -80, bottom: 120, animationDelay: '1.4s' }} />
      {wash > 0 && <div key={wash} className="wash" />}
      {view === 'auth' && <AuthScreen onAuthed={onAuthed} setBusy={setBusy} />}
      {view === 'app' && user && (
        <>
          <main className="screen" key={tab}>
            {tab === 'home' && <Home user={user} dash={dash} budgets={budgets} txs={txs} month={month} setMonth={setMonth} hidden={hidden} toggleHidden={toggleHidden} refresh={() => loadAll()} open={setSheet} setTab={setTab} edit={(t: Transaction) => { setEditing(t); setSheet('add'); }} del={deleteTx} />}
            {tab === 'activity' && <Activity txs={txs} total={txTotal} search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} hidden={hidden} month={month} loadMore={() => loadAll(month, search, filter, txs.length)} edit={(t: Transaction) => { setEditing(t); setSheet('add'); }} del={deleteTx} toast={showToast} />}
            {tab === 'analytics' && <Analytics a={analytics} month={month} setMonth={setMonth} hidden={hidden} />}
            {tab === 'invest' && <div style={{ textAlign: 'center', paddingTop: 90 }}><Logo size={84} /><h1>Invest</h1><p className="muted">Coming soon. Your ledger stays the hero for now.</p><button className="btn" style={{ marginTop: 24 }} onClick={() => setTab('home')}>Back to Home</button></div>}
            {tab === 'profile' && <Profile user={user} setUser={setUser} toast={showToast} setBusy={setBusy} open={setSheet} setTab={setTab} signOut={async () => { try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch { /* ignore */ } clearAccessToken(); clearNativeAutoTrack().catch(() => {}); setUser(null); setWash((w) => w + 1); setView('auth'); }} />}
          </main>
          <nav className="nav">
            {(['home', 'activity'] as Tab[]).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'home' ? 'Home' : 'Activity'}</button>)}
            <button className="plus" aria-label="Add entry" onClick={() => { setEditing(null); setSheet('add'); }}>+</button>
            {(['analytics', 'profile'] as Tab[]).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'analytics' ? 'Analytics' : 'Profile'}</button>)}
          </nav>
          {sheet && <Sheets sheet={sheet} close={() => { setSheet(null); setEditing(null); }} editing={editing} budgets={budgets} hidden={hidden} dash={dash} month={month} reload={() => loadAll()} toast={showToast} setBusy={setBusy} open={setSheet} setTab={setTab} user={user} />}
        </>
      )}
      {toast && <div className="toast"><span>{toast.msg}</span>{toast.undo && <button onClick={undo}>Undo</button>}<button onClick={() => setToast(null)}>✕</button></div>}
      {busy && <div className="loader"><Logo size={78} /></div>}
    </div>
  );
}

function AuthScreen({ onAuthed, setBusy }: { onAuthed: (d: AnyRec) => void; setBusy: (b: boolean) => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [f, setF] = useState({ name: '', identifier: '', email: '', phone: '', password: '', otp: '', remember: true, goal: 'Track UPI spends' });
  const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [showPw, setShowPw] = useState(false); const [success, setSuccess] = useState('');
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }));
  const switchMode = (m: AuthMode) => { setErr(''); setMsg(''); setMode(m); };

  const submit = async () => {
    setErr(''); setMsg('');
    try {
      if (mode === 'login') {
        if (!f.identifier.trim()) return setErr('Please enter your email or mobile number.');
        if (!f.password) return setErr('Please enter your password.');
        setBusy(true);
        const isEmail = f.identifier.includes('@');
        const data = await publicApi('/api/auth/login', { ...(isEmail ? { email: f.identifier.trim() } : { phone: cleanPhone(f.identifier) }), password: f.password, remember_me: f.remember });
        setSuccess(`Welcome back, ${firstNameOf(data.user?.name) || 'friend'}.`); setTimeout(() => onAuthed(data), 1100);
      } else if (mode === 'register') {
        if (!f.name.trim()) return setErr('Please enter your full name.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr('Please enter a valid email address.');
        if (cleanPhone(f.phone).length !== 10) return setErr('Please enter a valid 10-digit mobile number.');
        if (f.password.length < 8) return setErr(`Password must be at least 8 characters — yours is ${f.password.length}.`);
        setBusy(true);
        const data = await publicApi('/api/auth/register', { name: f.name.trim(), email: f.email.trim(), phone: cleanPhone(f.phone), password: f.password, remember_me: f.remember });
        try { localStorage.setItem('kuberix_goal', f.goal); } catch { /* ignore */ }
        setSuccess(`Welcome, ${firstNameOf(data.user?.name) || 'friend'}.`); setTimeout(() => onAuthed(data), 1100);
      } else if (mode === 'forgot') {
        if (!f.identifier.trim()) return setErr('Please enter your email or mobile number.');
        setBusy(true);
        const data = await publicApi('/api/auth/forgot-password', { identifier: f.identifier.includes('@') ? f.identifier.trim() : cleanPhone(f.identifier) });
        switchMode('reset'); setMsg(data.message || 'Enter the 6-digit code sent to you.');
      } else {
        if (!/^\d{6}$/.test(f.otp.trim())) return setErr('Reset code must be a 6-digit number.');
        if (f.password.length < 8) return setErr('New password must be at least 8 characters.');
        setBusy(true);
        await publicApi('/api/auth/reset-password', { identifier: f.identifier.includes('@') ? f.identifier.trim() : cleanPhone(f.identifier), otp: f.otp.trim(), new_password: f.password });
        switchMode('login'); setMsg('Password updated. Please sign in.');
      }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  if (success) return <div className="success"><div><div className="tick"><svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg></div><h1 style={{ marginTop: 22 }}>{success}</h1><p className="muted">TRACK • SAVE • GROW</p></div></div>;

  return (
    <main className="screen" key={mode} style={{ paddingBottom: 40 }}>
      {mode !== 'login' && <button className="iconBtn" onClick={() => switchMode('login')}>← Back</button>}
      <div className="heroCard" style={{ marginTop: 18 }}>
        <div className="row"><span className="small" style={{ color: '#FFE4D6' }}>Kuberix Balance</span><span>UPI</span></div>
        <div style={{ fontSize: 36, fontWeight: 900, margin: '10px 0 2px' }}>₹48,250</div>
        <div style={{ fontSize: 12, opacity: .9 }}>•••• 4021 · Every rupee tracked</div>
        <div className="chips" style={{ marginTop: 14 }}>{['+₹2,400 UPI Salary', '−₹349 Food', '+₹850 Cashback'].map((p) => <span key={p} className="chip" style={{ background: 'rgba(255,255,255,.22)', color: '#fff', border: 0 }}>{p}</span>)}</div>
      </div>
      <h1 style={{ fontSize: 32, lineHeight: 1.12, margin: '26px 0 6px' }}>Every rupee.<br /><span style={{ color: 'var(--primary)' }}>Fully tracked.</span></h1>
      <p className="muted">{mode === 'login' ? 'Welcome back to your ledger.' : mode === 'register' ? 'One minute. Zero confusion.' : mode === 'forgot' ? 'We will send you a reset code.' : 'Enter the code and set a new password.'}</p>
      <div className="card">
        {mode === 'register' && <><label>Your name</label><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Saurav Kumar" autoComplete="name" />
          <label>Email</label><input value={f.email} onChange={(e) => set('email', e.target.value)} placeholder="you@example.com" autoComplete="email" />
          <label>Mobile number</label><input value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" inputMode="tel" autoComplete="tel" /></>}
        {(mode === 'login' || mode === 'forgot' || mode === 'reset') && <><label>Email or mobile number</label><input value={f.identifier} onChange={(e) => set('identifier', e.target.value)} placeholder="you@example.com or 98765 43210" autoComplete="username" /></>}
        {mode === 'reset' && <><label>Reset code</label><input value={f.otp} onChange={(e) => set('otp', e.target.value)} placeholder="6-digit code" inputMode="numeric" /></>}
        {mode !== 'forgot' && <><label>{mode === 'reset' ? 'New password' : 'Password'}</label>
          <div className="row"><input type={showPw ? 'text' : 'password'} value={f.password} onChange={(e) => set('password', e.target.value)} placeholder="Your password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} style={{ flex: 1 }} />
          <button className="iconBtn" onClick={() => setShowPw(!showPw)}>{showPw ? 'Hide' : 'Show'}</button></div>
          {mode === 'register' && <div className="bar" style={{ marginTop: 10 }}><i style={{ width: `${Math.min(100, f.password.length * 11)}%` }} /></div>}</>}
        {mode === 'register' && <><label>Your goal</label><div className="chips">{['Track UPI spends', 'Save more', 'Split bills easily', 'Build habit'].map((g) => <button key={g} className={`chip ${f.goal === g ? 'on' : ''}`} onClick={() => set('goal', g)}>{g}</button>)}</div></>}
        {(mode === 'login' || mode === 'register') && <label style={{ display: 'flex', gap: 9, alignItems: 'center', textTransform: 'none', letterSpacing: 0, fontSize: 13 }}><input type="checkbox" checked={f.remember} onChange={(e) => set('remember', e.target.checked)} style={{ width: 'auto' }} /> Keep me signed in (30 days)</label>}
        {err && <div className="err">{err}</div>}{msg && <div className="ok">{msg}</div>}
        <button className="btn" style={{ marginTop: 20 }} onClick={submit}>{mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create my account' : mode === 'forgot' ? 'Send reset code' : 'Reset password'}</button>
        {mode === 'login' && <div className="row" style={{ marginTop: 16 }}><button className="iconBtn" onClick={() => switchMode('forgot')}>Forgot password?</button><span className="muted">New here? <b style={{ color: 'var(--primary)', cursor: 'pointer' }} onClick={() => switchMode('register')}>Create account</b></span></div>}
        {mode === 'register' && <p className="muted" style={{ textAlign: 'center', marginTop: 16 }}>Already have an account? <b style={{ color: 'var(--primary)', cursor: 'pointer' }} onClick={() => switchMode('login')}>Sign in</b></p>}
      </div>
      <div className="chips" style={{ marginTop: 16, justifyContent: 'center' }}>{['Secure sign-in', 'No ads', '30-second setup'].map((c) => <span key={c} className="chip">{c}</span>)}</div>
    </main>
  );
}

function MonthPicker({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  return <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto', padding: '9px 12px', borderRadius: 99, fontWeight: 800, fontSize: 12 }}>
    <option value="all">All Time</option>{buildMonthOptions(12).map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
  </select>;
}
function TxRow({ tx, hidden, edit, del }: { tx: Transaction; hidden: boolean; edit: (t: Transaction) => void; del: (t: Transaction) => void }) {
  return <div className="tx"><div style={{ minWidth: 0 }}><b>{tx.title}</b><div className="muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tx.description} · {formatDate(tx.created_at)}</div></div>
    <div style={{ textAlign: 'right', flexShrink: 0 }}><b style={{ color: tx.type === 'income' ? '#059669' : '#DC2626' }}>{tx.type === 'income' ? '+' : '−'}{money(tx.amount, hidden)}</b>
    <div style={{ marginTop: 5 }}><button className="iconBtn" aria-label={`Edit ${tx.title}`} onClick={() => edit(tx)}>Edit</button>{' '}<button className="iconBtn" aria-label={`Delete ${tx.title}`} onClick={() => del(tx)}>Delete</button></div></div></div>;
}

function Home(p: any) {
  const spent = Number(p.dash.current_month_expenses || 0); const limit = p.budgets.overall_limit;
  return <>
    <div className="row"><div className="row" style={{ justifyContent: 'flex-start' }}><Logo size={38} /><div><b>kuber<span style={{ color: 'var(--primary)' }}>ix</span></b><div className="muted">Hi, {firstNameOf(p.user.name)}</div></div></div>
      <div className="row"><button className="iconBtn" onClick={p.toggleHidden} aria-label="Toggle balances">{p.hidden ? 'Show' : 'Hide'}</button><button className="iconBtn" onClick={p.refresh}>Refresh</button></div></div>
    <div className="row" style={{ marginTop: 18 }}><MonthPicker month={p.month} setMonth={p.setMonth} /><button className="iconBtn" onClick={() => p.open('tools')}>More tools</button></div>
    <div className="heroCard" style={{ marginTop: 16, transform: 'none' }}>
      <div className="small" style={{ color: '#FFE4D6' }}>{p.month === 'all' ? 'All Time' : formatMonthLabel(p.month)} · Net Balance</div>
      <div style={{ fontSize: 38, fontWeight: 900, margin: '8px 0' }}>{money(p.dash.balance, p.hidden)}</div>
      <div className="row" style={{ fontSize: 12, fontWeight: 800 }}><span>Income {money(p.dash.total_income, p.hidden)}</span><span>Expenses {money(p.dash.total_expenses, p.hidden)}</span><span>Saved {money(p.dash.savings, p.hidden)}</span></div>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 9, marginTop: 14, textAlign: 'center' }}>
      {[['Voice', 'voice'], ['Scan', 'scan'], ['Import', 'import'], ['Advisor', 'advisor']].map(([label, s]) => <button key={s} className="card" style={{ margin: 0, padding: '15px 2px', fontWeight: 900, fontSize: 12 }} onClick={() => p.open(s)}>{label}</button>)}
    </div>
    <div className="card"><div className="row"><b>Monthly Budget</b><button className="iconBtn" onClick={() => p.open('budgets')}>Configure</button></div>
      {limit ? <><div className="bar" style={{ marginTop: 14 }}><i style={{ width: `${Math.min(100, spent / limit * 100)}%` }} /></div><p className="muted">{money(spent, p.hidden)} of {money(limit, p.hidden)}{spent > limit ? ' · Over budget' : ''}</p></> : <p className="muted">No overall limit set yet.</p>}
    </div>
    <div className="card"><div className="row"><b>Recent Ledger</b><button className="iconBtn" onClick={() => p.setTab('activity')}>View all</button></div>
      {p.txs.length ? p.txs.slice(0, 6).map((t: Transaction) => <TxRow key={`${t.type}-${t.id}`} tx={t} hidden={p.hidden} edit={p.edit} del={p.del} />) : <p className="muted">No entries yet. Tap + to add your first one.</p>}
    </div>
  </>;
}

function Activity(p: any) {
  const downloadCsv = async () => {
    try {
      const res = await authFetch(`/api/transactions/export.csv${p.month !== 'all' ? `?month=${p.month}` : ''}`);
      if (!res?.ok) { const d = await res?.json().catch(() => ({})); throw new Error(formatApiError(d, 'Export failed. Verify your email first.')); }
      const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'kuberix-transactions.csv'; a.click(); URL.revokeObjectURL(a.href);
    } catch (e: any) { p.toast(e.message); }
  };
  return <>
    <div className="row"><h1 style={{ margin: 0 }}>Activity</h1><button className="iconBtn" onClick={downloadCsv}>Export CSV</button></div>
    <label>Search</label><input value={p.search} onChange={(e) => p.setSearch(e.target.value)} placeholder="Category, note or date" />
    <div className="chips" style={{ marginTop: 14 }}>{['all', 'income', 'expense'].map((f) => <button key={f} className={`chip ${p.filter === f ? 'on' : ''}`} onClick={() => p.setFilter(f)}>{f === 'all' ? 'All' : f === 'income' ? 'Income' : 'Expense'}</button>)}</div>
    <p className="muted">{p.txs.length} of {p.total} matching</p>
    <div className="card">{p.txs.length ? p.txs.map((t: Transaction) => <TxRow key={`${t.type}-${t.id}`} tx={t} hidden={p.hidden} edit={p.edit} del={p.del} />) : <p className="muted">No transactions found.</p>}</div>
    {p.txs.length < p.total && <button className="btn ghost" style={{ marginTop: 16 }} onClick={p.loadMore}>Load More</button>}
  </>;
}

function Analytics({ a, month, setMonth, hidden }: any) {
  const cats: AnyRec[] = a.expense_categories || [];
  const total = cats.reduce((s, c) => s + Number(c.amount || 0), 0);
  const income = Number(a.total_income || 0); const savings = Number(a.savings || 0);
  const rate = income > 0 ? Math.round(savings / income * 100) : 0;
  const months: AnyRec[] = a.monthly_expenses || []; const max = Math.max(1, ...months.map((m) => Number(m.amount || 0)));
  let acc = 0; const R = 38, C = 2 * Math.PI * R;
  const colors = ['#FF6A3D', '#FFB25E', '#059669', '#111111', '#F59E0B', '#DC2626', '#8B5CF6', '#0EA5E9'];
  return <>
    <div className="row"><h1 style={{ margin: 0 }}>Analytics</h1><MonthPicker month={month} setMonth={setMonth} /></div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
      {[['Income', money(a.total_income, hidden)], ['Expenses', money(a.total_expenses, hidden)], ['Savings', money(a.savings, hidden)], ['Savings Rate', hidden ? '••••' : `${rate}%`]].map(([k, v]) => <div key={k} className="card" style={{ marginTop: 14 }}><div className="small">{k}</div><b style={{ fontSize: 19 }}>{v}</b></div>)}
    </div>
    {a.monthly_comparison && <div className="card"><b>Month comparison</b><p className="muted">{Number(a.monthly_comparison.difference || 0) === 0 ? 'No change in spending.' : `${Number(a.monthly_comparison.difference) > 0 ? 'Up' : 'Down'} ${money(Math.abs(Number(a.monthly_comparison.difference)), hidden)} vs previous month.`}</p></div>}
    <div className="card" style={{ textAlign: 'center' }}><div className="small">Spending Breakdown</div>
      {total > 0 ? <><svg width="150" height="150" viewBox="0 0 100 100" style={{ marginTop: 12 }}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="#FFE4D6" strokeWidth="13" />
        {cats.map((c, i) => { const frac = Number(c.amount || 0) / total; const el = <circle key={i} cx="50" cy="50" r={R} fill="none" stroke={colors[i % colors.length]} strokeWidth="13" strokeDasharray={`${frac * C} ${C}`} strokeDashoffset={-acc * C} transform="rotate(-90 50 50)" />; acc += frac; return el; })}
        <text x="50" y="54" textAnchor="middle" fontWeight="900" fontSize="11">{hidden ? '••••' : formatCurrency(total)}</text></svg>
        {cats.map((c, i) => <div key={c.category} className="row" style={{ fontSize: 13, padding: '6px 0' }}><span><span style={{ color: colors[i % colors.length] }}>●</span> {c.category}</span><b>{money(c.amount, hidden)} · {Math.round(Number(c.amount || 0) / total * 100)}%</b></div>)}
      </> : <p className="muted">No expenses in this period.</p>}
    </div>
    <div className="card"><b>6-Month Trend</b>
      {months.length ? <div style={{ display: 'flex', alignItems: 'flex-end', gap: 9, height: 92, marginTop: 16 }}>{months.slice(-6).map((m) => <div key={m.month} style={{ flex: 1, textAlign: 'center' }}><div style={{ height: Math.max(6, Number(m.amount || 0) / max * 68), background: 'linear-gradient(180deg,#FFB25E,#FF6A3D)', borderRadius: '8px 8px 3px 3px' }} /><div className="muted" style={{ fontSize: 10, marginTop: 5 }}>{String(m.month).slice(5)}</div></div>)}</div> : <p className="muted">No trend data yet.</p>}
    </div>
  </>;
}

function Profile(p: any) {
  const [name, setName] = useState(p.user.name || ''); const [email, setEmail] = useState(p.user.email || ''); const [phone, setPhone] = useState(p.user.phone || '');
  const [curPw, setCurPw] = useState(''); const [newPw, setNewPw] = useState(''); const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<any>, okMsg: string) => { setErr(''); setMsg(''); p.setBusy(true); try { const r = await fn(); setMsg(r?.message || okMsg); } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); } };
  const download = async (path: string, filename: string) => {
    const res = await authFetch(path);
    if (!res?.ok) { const d = await res?.json().catch(() => ({})); throw new Error(formatApiError(d, 'Export failed. Verify your email first.')); }
    const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
  };
  const photo = (file: File) => { const r = new FileReader(); r.onload = () => run(async () => { const res = await api('/api/auth/profile-photo', { method: 'PUT', body: JSON.stringify({ profile_photo: r.result }) }); p.setUser({ ...p.user, profile_photo: r.result, has_profile_photo: true }); return res; }, 'Photo updated'); r.readAsDataURL(file); };
  return <>
    <div style={{ textAlign: 'center', paddingTop: 8 }}>
      {p.user.profile_photo ? <img src={p.user.profile_photo} alt="Profile" style={{ width: 84, height: 84, borderRadius: '50%', objectFit: 'cover' }} /> : <div style={{ width: 84, height: 84, borderRadius: '50%', background: 'linear-gradient(140deg,#FFB25E,#FF6A3D)', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 32, fontWeight: 900, margin: 'auto' }}>{(p.user.name || 'K')[0]}</div>}
      <h1 style={{ margin: '12px 0 2px' }}>{p.user.name}</h1><p className="muted">{p.user.email} · {p.user.phone}</p>
      <p className="muted">{p.user.email_verified ? 'Email verified ✓' : 'Email not verified'}{p.user.pending_email ? ` · Pending: ${p.user.pending_email}` : ''}{p.user.pending_phone ? ` · Pending phone: ${p.user.pending_phone}` : ''}</p>
    </div>
    {err && <div className="err">{err}</div>}{msg && <div className="ok">{msg}</div>}
    <div className="card"><b>Profile</b>
      <label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} />
      <label>Email</label><input value={email} onChange={(e) => setEmail(e.target.value)} />
      <label>Mobile number</label><input value={phone} onChange={(e) => setPhone(e.target.value)} />
      <label>Current password (for email/phone change)</label><input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
      <button className="btn" style={{ marginTop: 16 }} onClick={() => run(async () => { const r = await api('/api/auth/profile', { method: 'PUT', body: JSON.stringify({ name, email, phone: cleanPhone(phone), current_password: curPw }) }); const me = await api('/api/auth/me'); p.setUser(me); return r; }, 'Profile saved')}>Save Profile</button>
      <label>Profile photo</label><input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && photo(e.target.files[0])} />
      {p.user.has_profile_photo && <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => run(async () => { const r = await api('/api/auth/profile-photo', { method: 'DELETE' }); p.setUser({ ...p.user, profile_photo: null, has_profile_photo: false }); return r; }, 'Photo removed')}>Remove Photo</button>}
    </div>
    <div className="card"><b>Verification</b>
      <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => run(() => api('/api/auth/verify-contact/request', { method: 'POST', body: '{}' }), 'Code sent to your email')}>Send Verification Code</button>
      <label>Verification code</label><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" inputMode="numeric" />
      <button className="btn" style={{ marginTop: 14 }} onClick={() => run(async () => { const r = await api('/api/auth/verify-contact/confirm', { method: 'POST', body: JSON.stringify({ otp: code.trim() }) }); const me = await api('/api/auth/me'); p.setUser(me); return r; }, 'Verified')}>Confirm Code</button>
    </div>
    <div className="card"><b>Change Password</b>
      <label>Current password</label><input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
      <label>New password</label><input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
      <button className="btn" style={{ marginTop: 16 }} onClick={() => run(() => api('/api/auth/password', { method: 'PUT', body: JSON.stringify({ current_password: curPw, new_password: newPw }) }), 'Password updated')}>Update Password</button>
    </div>
    <div className="card"><b>Data & Tools</b>
      <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => run(() => download('/api/transactions/export.csv', 'kuberix-transactions.csv'), 'CSV downloaded')}>Export CSV</button>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => run(() => download('/api/auth/export', 'kuberix-backup.json'), 'Backup downloaded')}>Download JSON Backup</button>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => p.open('autotrack')}>Auto-Track</button>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => p.setTab('invest')}>Invest (Coming Soon)</button>
      <p className="muted" style={{ marginTop: 14 }}>Terms & Privacy: Kuberix stores your ledger securely, never sells your data, and you can export or delete everything anytime.</p>
    </div>
    <div className="card" style={{ borderColor: '#FECACA' }}><div className="small" style={{ color: '#DC2626' }}>Danger Zone</div>
      <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => run(() => api('/api/auth/logout-all', { method: 'POST', body: '{}' }), 'Signed out everywhere')}>Sign Out All Devices</button>
      <button className="btn dark" style={{ marginTop: 10 }} onClick={p.signOut}>Sign Out</button>
      <button className="btn" style={{ marginTop: 10, background: '#DC2626' }} onClick={() => { const pw = prompt('Enter your password to delete your account'); if (!pw) return; if (prompt('Type DELETE to confirm') !== 'DELETE') return; run(async () => { await api('/api/auth/me', { method: 'DELETE', body: JSON.stringify({ password: pw, confirm: 'DELETE' }) }); p.signOut(); }, 'Account deleted'); }}>Delete Account</button>
    </div>
  </>;
}

function Sheets(p: any) {
  return <div className="sheetWrap" onClick={p.close}><div className="sheet" onClick={(e) => e.stopPropagation()}>
    <div className="row"><h2 style={{ margin: 0 }}>{({ add: p.editing ? 'Edit Entry' : 'Add Entry', budgets: 'Budgets', import: 'Import Statement', scan: 'Scan Receipt', voice: 'Voice & Quick Command', advisor: 'AI Advisor', autotrack: 'Auto-Track', tools: 'More Tools' } as AnyRec)[p.sheet]}</h2><button className="iconBtn" onClick={p.close}>✕</button></div>
    {p.sheet === 'add' && <AddForm {...p} />}
    {p.sheet === 'budgets' && <BudgetsForm {...p} />}
    {p.sheet === 'import' && <ImportForm {...p} />}
    {p.sheet === 'scan' && <ScanForm {...p} />}
    {p.sheet === 'voice' && <VoiceForm {...p} />}
    {p.sheet === 'advisor' && <Advisor {...p} />}
    {p.sheet === 'autotrack' && <AutoTrack {...p} />}
    {p.sheet === 'tools' && <div style={{ display: 'grid', gap: 10, marginTop: 18 }}>
      {[['Budgets', 'budgets'], ['Import Statement', 'import'], ['Scan Receipt', 'scan'], ['Voice Entry', 'voice'], ['AI Advisor', 'advisor'], ['Auto-Track', 'autotrack']].map(([label, s]) => <button key={s} className="btn ghost" onClick={() => p.open(s)}>{label}</button>)}
      <button className="btn ghost" onClick={() => { p.close(); p.setTab('invest'); }}>Invest (Coming Soon)</button>
    </div>}
  </div></div>;
}

function AddForm(p: any) {
  const e = p.editing as Transaction | null;
  const [type, setType] = useState<'income' | 'expense'>(e?.type || 'expense');
  const [amount, setAmount] = useState(e?.amount ? String(e.amount) : '');
  const [cat, setCat] = useState(e?.category || e?.source || e?.title || 'Food');
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState(e?.note || e?.description || '');
  const [date, setDate] = useState((e?.created_at || '').slice(0, 10) || todayYmd());
  const [err, setErr] = useState('');
  const cats = type === 'expense' ? [...DEFAULT_EXPENSE_CATEGORIES, ...(p.budgets.custom_categories || [])] : [...INCOME_SOURCES];
  const save = async () => {
    setErr('');
    if (!(Number(amount) > 0)) return setErr('Enter an amount greater than 0.');
    const category = custom.trim() || cat;
    p.setBusy(true);
    try {
      const body = type === 'expense'
        ? { amount: Number(amount), category, description: note, date }
        : { amount: Number(amount), source: category, note, date };
      const path = `/api/${type === 'income' ? 'income' : 'expenses'}${e ? `/${e.id}` : ''}`;
      await api(path, { method: e ? 'PUT' : 'POST', body: JSON.stringify(body), idempotencyKey: createIdempotencyKey() });
      p.toast(e ? 'Entry updated' : 'Entry added'); p.close(); p.reload();
    } catch (ex: any) { setErr(ex.message); } finally { p.setBusy(false); }
  };
  return <>
    <div className="chips" style={{ marginTop: 16 }}>{(['expense', 'income'] as const).map((t) => <button key={t} className={`chip ${type === t ? 'on' : ''}`} onClick={() => { setType(t); setCat(t === 'expense' ? 'Food' : 'Salary'); }}>{t === 'expense' ? 'Expense' : 'Income'}</button>)}</div>
    <label>Amount (₹)</label><input value={amount} onChange={(ev) => setAmount(ev.target.value)} inputMode="decimal" placeholder="500" />
    <label>{type === 'expense' ? 'Category' : 'Source'}</label>
    <div className="chips">{cats.map((c) => <button key={c} className={`chip ${cat === c && !custom ? 'on' : ''}`} onClick={() => { setCat(c); setCustom(''); }}>{c}</button>)}</div>
    {type === 'expense' && <><label>Custom category (optional)</label><input value={custom} onChange={(ev) => setCustom(ev.target.value)} placeholder="e.g. Rent" /></>}
    <label>Note</label><input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="What was this for?" />
    <label>Date</label><input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
    {err && <div className="err">{err}</div>}
    <button className="btn" style={{ marginTop: 20 }} onClick={save}>{e ? 'Save Changes' : 'Add Entry'}</button>
  </>;
}

function BudgetsForm(p: any) {
  const [overall, setOverall] = useState(p.budgets.overall_limit ?? '');
  const [limits, setLimits] = useState<AnyRec>({ ...(p.budgets.category_limits || {}) });
  const [custom, setCustom] = useState<string[]>(p.budgets.custom_categories || []);
  const [newCat, setNewCat] = useState(''); const [err, setErr] = useState('');
  if (p.hidden) return <div className="err">Show balances before editing budget limits.</div>;
  const cats = [...DEFAULT_EXPENSE_CATEGORIES, ...custom];
  const save = async () => {
    setErr(''); p.setBusy(true);
    try {
      const category_limits: AnyRec = {};
      for (const [k, v] of Object.entries(limits)) if (v !== '' && v !== null && v !== undefined) category_limits[k] = Number(v);
      await api('/api/budgets', { method: 'PUT', body: JSON.stringify({ overall_limit: overall === '' ? null : Number(overall), category_limits, custom_categories: custom }) });
      p.toast('Budgets saved'); p.close(); p.reload();
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <label>Overall monthly limit (₹)</label><input value={overall} onChange={(e) => setOverall(e.target.value)} inputMode="decimal" placeholder="20000" />
    {cats.map((c) => <div key={c}><label>{c} limit (₹)</label><div className="row"><input value={limits[c] ?? ''} onChange={(e) => setLimits({ ...limits, [c]: e.target.value })} inputMode="decimal" placeholder="No limit" style={{ flex: 1 }} />
      {custom.includes(c) && <button className="iconBtn" onClick={() => setCustom(custom.filter((x) => x !== c))}>Remove</button>}</div></div>)}
    <label>New custom category</label><div className="row"><input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="e.g. Rent" style={{ flex: 1 }} />
      <button className="iconBtn" onClick={() => { if (newCat.trim()) { setCustom([...custom, newCat.trim()]); setNewCat(''); } }}>Add</button></div>
    {err && <div className="err">{err}</div>}
    <button className="btn" style={{ marginTop: 20 }} onClick={save}>Save Budgets</button>
  </>;
}

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file); });

function ImportForm(p: any) {
  const [rows, setRows] = useState<AnyRec[]>([]); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const parse = async (file: File) => {
    setErr(''); p.setBusy(true);
    try { const data = await fileToDataUrl(file); const r = await api('/api/imports/parse-statement', { method: 'POST', body: JSON.stringify({ file_name: file.name, file_data: data }) });
      setRows((r.transactions || r.rows || []).map((t: AnyRec, i: number) => ({ ...t, _id: i, selected: true })));
      if (!(r.transactions || r.rows)?.length) setErr('No transactions could be extracted from this statement.');
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  const commit = async () => {
    const selected = rows.filter((r) => r.selected);
    if (!selected.length) return setErr('Select at least one row to import.');
    p.setBusy(true);
    try { const r = await api('/api/imports/commit', { method: 'POST', body: JSON.stringify({ transactions: selected }), idempotencyKey: createIdempotencyKey() });
      setMsg(r.message || `Imported ${r.imported ?? selected.length} entries. Skipped ${r.skipped ?? 0}.`); setRows([]); p.reload();
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <p className="muted">CSV, TXT or PDF bank statement, up to 10 MB.</p>
    <label>Statement file</label><input type="file" accept=".csv,.txt,.pdf" onChange={(e) => e.target.files?.[0] && parse(e.target.files[0])} />
    {rows.length > 0 && <><div className="row" style={{ marginTop: 16 }}><b>{rows.filter((r) => r.selected).length} selected</b>
      <span><button className="iconBtn" onClick={() => setRows(rows.map((r) => ({ ...r, selected: true })))}>Select all</button>{' '}<button className="iconBtn" onClick={() => setRows(rows.map((r) => ({ ...r, selected: false })))}>Clear</button></span></div>
      {rows.map((r) => <div key={r._id} className="tx"><label style={{ display: 'flex', gap: 9, margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 13 }}><input type="checkbox" checked={!!r.selected} style={{ width: 'auto' }} onChange={() => setRows(rows.map((x) => x._id === r._id ? { ...x, selected: !x.selected } : x))} />
        <span>{r.description || r.category}<br /><span className="muted">{r.date} · {r.type}</span></span></label><b>{money(r.amount, p.hidden)}</b></div>)}
      <button className="btn" style={{ marginTop: 18 }} disabled={!rows.some((r) => r.selected)} onClick={commit}>Import {rows.filter((r) => r.selected).length} selected</button></>}
    {err && <div className="err">{err}</div>}{msg && <div className="ok">{msg}</div>}
  </>;
}

function ScanForm(p: any) {
  const [result, setResult] = useState<AnyRec | null>(null); const [err, setErr] = useState('');
  const scan = async (file: File) => {
    setErr(''); p.setBusy(true);
    try { const data = await fileToDataUrl(file); const r = await api('/api/imports/scan-receipt', { method: 'POST', body: JSON.stringify({ image_data: data }) }); setResult(r.receipt || r); }
    catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  const save = async () => {
    if (!result) return; p.setBusy(true);
    try {
      const type = result.type === 'income' ? 'income' : 'expense';
      const body = type === 'expense'
        ? { amount: Number(result.amount), category: result.category || 'Other', description: result.description || result.merchant || 'Receipt', date: result.transaction_date || result.date || todayYmd() }
        : { amount: Number(result.amount), source: result.category || 'Other', note: result.description || result.merchant || 'Receipt', date: result.transaction_date || result.date || todayYmd() };
      await api(`/api/${type === 'income' ? 'income' : 'expenses'}`, { method: 'POST', body: JSON.stringify(body), idempotencyKey: createIdempotencyKey() });
      p.toast('Receipt entry added'); p.close(); p.reload();
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <p className="muted">Receipt or UPI screenshot image (PNG, JPG, WebP, HEIC).</p>
    <label>Receipt image</label><input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])} />
    {result && <div className="card"><b>{result.merchant || result.category || 'Receipt'}</b>
      <label>Amount (₹)</label><input value={result.amount ?? ''} onChange={(e) => setResult({ ...result, amount: e.target.value })} inputMode="decimal" />
      <label>Category</label><input value={result.category || ''} onChange={(e) => setResult({ ...result, category: e.target.value })} />
      <label>Note</label><input value={result.description || ''} onChange={(e) => setResult({ ...result, description: e.target.value })} />
      <button className="btn" style={{ marginTop: 16 }} onClick={save}>Add to Ledger</button></div>}
    {err && <div className="err">{err}</div>}
  </>;
}

function VoiceForm(p: any) {
  const [text, setText] = useState(''); const [err, setErr] = useState('');
  const parsed = useMemo(() => {
    const m = text.match(/(\d+(?:\.\d+)?)/); const amount = m ? Number(m[1]) : 0;
    const income = /salary|income|received|credit|freelance/i.test(text);
    const cat = [...DEFAULT_EXPENSE_CATEGORIES, ...INCOME_SOURCES].find((c) => text.toLowerCase().includes(c.toLowerCase())) || (income ? 'Other' : 'Other');
    return { amount, type: income ? 'income' : 'expense', category: cat };
  }, [text]);
  const listen = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return setErr('Speech recognition is not available here. Type the command instead.');
    const rec = new SR(); rec.lang = 'en-IN'; rec.onresult = (e: any) => setText(e.results[0][0].transcript); rec.onerror = () => setErr('Could not hear that. Try typing.'); rec.start();
  };
  const save = async () => {
    if (!(parsed.amount > 0)) return setErr('Say or type an amount, e.g. "Add 500 travel expense".');
    p.setBusy(true);
    try {
      const body = parsed.type === 'expense'
        ? { amount: parsed.amount, category: parsed.category, description: text, date: todayYmd() }
        : { amount: parsed.amount, source: parsed.category, note: text, date: todayYmd() };
      await api(`/api/${parsed.type === 'income' ? 'income' : 'expenses'}`, { method: 'POST', body: JSON.stringify(body), idempotencyKey: createIdempotencyKey() });
      p.toast('Entry added'); p.close(); p.reload();
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <button className="btn" style={{ marginTop: 16 }} onClick={listen}>🎙 Speak</button>
    <label>Or type a command</label><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add 500 travel expense" />
    {text && <div className="card"><b>Preview</b><p className="muted">{parsed.type} · {parsed.category} · {money(parsed.amount, p.hidden)}</p></div>}
    {err && <div className="err">{err}</div>}
    <button className="btn" style={{ marginTop: 18 }} onClick={save}>Add to Ledger</button>
  </>;
}

function Advisor(p: any) {
  const [msgs, setMsgs] = useState<{ role: string; text: string }[]>([{ role: 'ai', text: 'Ask me about your spending, savings or budgets.' }]);
  const [text, setText] = useState(''); const [err, setErr] = useState('');
  const send = async (q = text) => {
    if (!q.trim()) return; setErr(''); setMsgs((m) => [...m, { role: 'me', text: q }]); setText(''); p.setBusy(true);
    try {
      const r = await api('/api/insights/advisor/chat', { method: 'POST', body: JSON.stringify({ message: q, month: p.month, history: msgs }) });
      setMsgs((m) => [...m, { role: 'ai', text: r.reply || r.answer || r.message || 'No answer available.' }]);
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <div style={{ marginTop: 14 }}>{msgs.map((m, i) => <div key={i} className="card" style={{ marginLeft: m.role === 'me' ? 44 : 0, marginRight: m.role === 'me' ? 0 : 44, background: m.role === 'me' ? '#FFE4D6' : '#fff' }}>{m.text}</div>)}</div>
    <div className="chips" style={{ marginTop: 14 }}>{['Where did I spend most?', 'How can I save more?', 'Am I over budget?'].map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
    <label>Your question</label><div className="row"><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask the advisor…" style={{ flex: 1 }} onKeyDown={(e) => e.key === 'Enter' && send()} />
      <button className="iconBtn" onClick={() => send()}>Send</button></div>
    {err && <div className="err">{err}</div>}
    <p className="muted" style={{ marginTop: 14 }}>General guidance only, not financial advice.</p>
  </>;
}

function AutoTrack(p: any) {
  const [enabled, setEnabled] = useState(getAutoTrackEnabledPref());
  const [logs, setLogs] = useState<AnyRec[]>([]); const [status, setStatus] = useState<AnyRec | null>(null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try { const r = await api('/api/notifications/logs'); setLogs(r.logs || r.items || []); } catch (e: any) { setErr(e.message); }
    if (isAndroidNative()) fetchNativeAutoTrackStatus().then((s) => setStatus(s as AnyRec)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const toggle = async () => {
    const next = !enabled; setEnabled(next); setAutoTrackEnabledPref(next);
    try { if (next) { const t = await fetchScopedAutoTrackToken(); await syncNativeAutoTrack(true, t ?? '', undefined, getAutoTrackTokenExpiresAtMs() ?? undefined); } else { await clearNativeAutoTrack(); await api('/api/auth/autotrack-token', { method: 'DELETE' }).catch(() => {}); } } catch { /* web */ }
    p.toast(next ? 'Auto-Track enabled' : 'Auto-Track paused');
  };
  const simulate = async (record: boolean) => {
    p.setBusy(true);
    try {
      const r = await api('/api/notifications/ingest', { method: 'POST', body: JSON.stringify({ app_name: 'Simulator', package_name: 'com.kuberix.simulator', title: 'UPI', text: 'Rs 250 debited via UPI to Test Store', dry_run: !record }) });
      p.toast(r.message || (record ? 'Simulated entry recorded' : 'Dry run complete — OTP messages are ignored')); load(); if (record) p.reload();
    } catch (e: any) { setErr(e.message); } finally { p.setBusy(false); }
  };
  return <>
    <div className="row" style={{ marginTop: 16 }}><div><b>Auto-Track</b><div className="muted">{isAndroidNative() ? (status?.listener_enabled ? 'Notification listener on' : 'Notification listener off') : 'Android app feature — history works here too'}</div></div>
      <button className="iconBtn" onClick={toggle}>{enabled ? 'Pause' : 'Enable'}</button></div>
    {isAndroidNative() && <button className="btn ghost" style={{ marginTop: 14 }} onClick={() => openAndroidNotificationSettings()}>Open Notification Settings</button>}
    <div className="row" style={{ marginTop: 14 }}><button className="btn ghost" onClick={() => simulate(false)}>Simulator Dry-Run</button><button className="btn ghost" onClick={() => simulate(true)}>Record Test Entry</button></div>
    <h3>Captured History</h3>
    {logs.length ? logs.map((l) => <div key={l.id} className="tx"><div><b>{l.counterparty || l.category || l.app_name || 'Notification'}</b><div className="muted">{l.status} · {formatDate(l.received_at)}</div></div>
      <div style={{ textAlign: 'right' }}><b>{l.amount ? money(l.amount, p.hidden) : ''}</b><div><button className="iconBtn" onClick={async () => { await api(`/api/notifications/logs/${l.id}`, { method: 'DELETE' }).catch(() => {}); load(); }}>Remove</button></div></div></div>)
      : <p className="muted">No captured notifications yet.</p>}
    {err && <div className="err">{err}</div>}
  </>;
}
