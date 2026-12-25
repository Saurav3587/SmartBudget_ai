import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash,
} from 'lucide-react';
import { ModalDialog } from './Modal';
import {
  authFetch,
  clearAutoTrackToken,
  fetchScopedAutoTrackToken,
  getAutoTrackToken,
  getAutoTrackTokenExpiresAtMs,
} from '../services/authSession';
import {
  clearNativeAutoTrack,
  clearSavedServerUrl,
  fetchNativeAutoTrackStatus,
  getAutoTrackEnabledPref,
  getEffectiveApiOrigin,
  getSavedServerUrl,
  getWebNotificationPermission,
  hasEnvApiBaseUrl,
  isAllowedCustomServerUrl,
  isAndroidNative,
  openAndroidNotificationSettings,
  requestAlertNotificationPermission,
  setAutoTrackEnabledPref,
  setSavedServerUrl,
  syncNativeAutoTrack,
  type NativeAutoTrackStatus,
} from '../services/autoTrack';
import {
  formatApiError,
  formatDate,
  maskCurrency,
  redactSensitiveText,
  type AutoTrackLogItem,
} from '../utils/format';

interface AutoTrackModalProps {
  open: boolean;
  onClose: () => void;
  isBalanceHidden: boolean;
  onLedgerChanged: () => void;
  onShowToast: (msg: string) => void;
}

interface SimulatorPreview {
  dry_run?: boolean;
  status?: string;
  notification_body?: string;
  detail?: string;
  transaction?: {
    type?: string;
    amount?: number | null;
    category?: string | null;
  };
}

const SAMPLE_SMS_PRESETS: Array<{ label: string; app: string; title: string; text: string }> = [
  {
    label: 'UPI Debit (Swiggy)',
    app: 'GPay',
    title: 'Paid to Swiggy',
    text: 'Rs. 485.00 debited from A/c XX4021 via UPI to Swiggy Food Delivery. Ref No 412345678901. Avl Bal Rs. 24,510.',
  },
  {
    label: 'Salary Credit',
    app: 'HDFC Bank',
    title: 'Account Credited',
    text: 'INR 45,000.00 credited to your A/c XX4021 on 01-Apr towards Salary. Ref 998877665544.',
  },
  {
    label: 'OTP Alert (Ignored)',
    app: 'Messages',
    title: 'Bank Alert',
    text: 'Your OTP for transaction of Rs. 2,500 is 482910. Do not share this OTP with anyone.',
  },
];

export const AutoTrackModal: React.FC<AutoTrackModalProps> = ({
  open,
  onClose,
  isBalanceHidden,
  onLedgerChanged,
  onShowToast,
}) => {
  const [enabled, setEnabled] = useState<boolean>(() => getAutoTrackEnabledPref());
  const [nativeStatus, setNativeStatus] = useState<NativeAutoTrackStatus | null>(null);
  const [webPerm, setWebPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getWebNotificationPermission(),
  );
  const [logs, setLogs] = useState<AutoTrackLogItem[]>([]);
  const [createdCount, setCreatedCount] = useState(0);
  const [dedupCount, setDedupCount] = useState(0);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsTotal, setLogsTotal] = useState<number | null>(null);
  const [logsHasMore, setLogsHasMore] = useState(false);
  const [deletingLogId, setDeletingLogId] = useState<number | string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [revealedLogIds, setRevealedLogIds] = useState<Record<string, boolean>>({});
  const logsLenRef = useRef(0);

  const [showSimulator, setShowSimulator] = useState(false);
  const [simApp, setSimApp] = useState('GPay');
  const [simTitle, setSimTitle] = useState('Paid to Swiggy');
  const [simText, setSimText] = useState(SAMPLE_SMS_PRESETS[0].text);
  const [recordToLedger, setRecordToLedger] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<SimulatorPreview | null>(null);

  const [serverUrlInput, setServerUrlInput] = useState(() => getSavedServerUrl());
  const androidNative = isAndroidNative();
  const envUrlLocked = hasEnvApiBaseUrl();

  const loadLogs = useCallback(
    async (append = false) => {
      setLoadingLogs(true);
      try {
        const offset = append ? logsLenRef.current : 0;
        const res = await authFetch(`/api/notifications/logs?limit=25&offset=${offset}`);
        if (!res || !res.ok) {
          onShowToast('Could not load Auto-Track history');
          return;
        }
        const data = (await res.json()) as {
          created_count?: number;
          deduplicated_count?: number;
          total?: number;
          has_more?: boolean;
          logs?: AutoTrackLogItem[];
        };
        const chunk = Array.isArray(data.logs) ? data.logs : [];
        setCreatedCount(Number(data.created_count || 0));
        setDedupCount(Number(data.deduplicated_count || 0));
        setLogs((prev) => {
          if (!append) {
            logsLenRef.current = chunk.length;
            return chunk;
          }
          const seen = new Set(prev.map((l) => l.id));
          const merged = [...prev, ...chunk.filter((l) => !seen.has(l.id))];
          logsLenRef.current = merged.length;
          return merged;
        });
        const knownTotal =
          typeof data.total === 'number' ? data.total : append ? null : chunk.length;
        if (knownTotal !== null) setLogsTotal(knownTotal);
        setLogsHasMore(typeof data.has_more === 'boolean' ? data.has_more : chunk.length === 25);
      } catch {
        onShowToast('Unable to load Auto-Track history');
      } finally {
        setLoadingLogs(false);
      }
    },
    [onShowToast],
  );

  useEffect(() => {
    if (!open) return;
    setEnabled(getAutoTrackEnabledPref());
    setRevealedLogIds({});
    setSimResult(null);
    setWebPerm(getWebNotificationPermission());
    setServerUrlInput(getSavedServerUrl());
    logsLenRef.current = 0;
    setLogs([]);
    setLogsTotal(null);
    setLogsHasMore(false);
    setShowSimulator(false);
    void loadLogs(false);
    if (isAndroidNative()) {
      void fetchNativeAutoTrackStatus().then((st) => {
        if (st) setNativeStatus(st);
      });
    }
  }, [open, loadLogs]);

  const handleToggleEnabled = async () => {
    if (toggling) return;
    setToggling(true);
    const next = !enabled;
    if (androidNative) {
      if (next) {
        const token = await fetchScopedAutoTrackToken();
        if (!token) {
          setEnabled(false);
          setAutoTrackEnabledPref(false);
          await clearNativeAutoTrack();
          onShowToast('Could not mint a scoped Auto-Track token. Please try again.');
          setToggling(false);
          return;
        }
        setEnabled(true);
        setAutoTrackEnabledPref(true);
        const updated = await syncNativeAutoTrack(
          true,
          token,
          undefined,
          getAutoTrackTokenExpiresAtMs() ?? undefined,
        );
        if (updated) setNativeStatus(updated);
      } else {
        setEnabled(false);
        setAutoTrackEnabledPref(false);
        const atToken = getAutoTrackToken();
        clearAutoTrackToken();
        await authFetch('/api/auth/autotrack-token', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(atToken ? { autotrack_token: atToken } : {}),
        }).catch(() => {});
        const updated = await syncNativeAutoTrack(false, '');
        if (updated) setNativeStatus(updated);
      }
    } else {
      setEnabled(next);
      setAutoTrackEnabledPref(next);
    }
    onShowToast(next ? 'Auto-Track enabled' : 'Auto-Track paused');
    setToggling(false);
  };

  const handleRequestAlertPerm = async () => {
    const res = await requestAlertNotificationPermission();
    setWebPerm(getWebNotificationPermission());
    onShowToast(
      res === 'granted'
        ? 'Alert notifications enabled'
        : res === 'unsupported'
          ? 'Browser notifications are not supported here'
          : 'Notification permission was declined',
    );
  };

  const handleDeleteLog = async (log: AutoTrackLogItem) => {
    if (deletingLogId !== null) return;
    setDeletingLogId(log.id);
    try {
      const res = await authFetch(`/api/notifications/logs/${log.id}`, { method: 'DELETE' });
      if (!res || !res.ok) {
        onShowToast('Could not remove captured alert');
        return;
      }
      setLogs((prev) => prev.filter((item) => item.id !== log.id));
      logsLenRef.current = Math.max(0, logsLenRef.current - 1);
      setLogsTotal((t) => (t === null ? t : Math.max(0, t - 1)));
      if (log.status === 'created') {
        setCreatedCount((c) => Math.max(0, c - 1));
        onLedgerChanged();
        onShowToast('Alert and linked ledger entry removed');
      } else {
        onShowToast('Captured alert log removed');
      }
    } catch {
      onShowToast('Unable to remove alert log right now');
    } finally {
      setDeletingLogId(null);
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (simLoading) return;
    if (!simText.trim()) {
      onShowToast('Enter a sample payment alert message first');
      return;
    }
    setSimLoading(true);
    setSimResult(null);
    try {
      const res = await authFetch('/api/notifications/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          package_name: 'com.kuberix.simulator',
          app_name: simApp.trim() || 'Simulator',
          title: simTitle.trim() || 'Payment Alert',
          text: simText.trim(),
          timestamp_ms: Date.now(),
          dry_run: !recordToLedger,
        }),
      });
      if (!res) return;
      const payload = (await res.json().catch(() => ({}))) as SimulatorPreview & { detail?: string };
      if (!res.ok) {
        onShowToast(formatApiError(payload, 'Could not parse sample alert'));
        return;
      }
      setSimResult(payload);
      if (recordToLedger && payload.status === 'created') {
        onLedgerChanged();
        void loadLogs(false);
        onShowToast(
          isBalanceHidden
            ? 'Sample transaction added to ledger'
            : `Recorded ${payload.transaction?.type || 'transaction'} (${maskCurrency(
                payload.transaction?.amount || 0,
                false,
              )})`,
        );
      } else if (!recordToLedger) {
        onShowToast('Preview complete — the real ledger was not modified');
      }
    } catch {
      onShowToast('Simulator request failed');
    } finally {
      setSimLoading(false);
    }
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = serverUrlInput.trim().replace(/\/+$/, '');
    if (!cleaned) {
      clearSavedServerUrl();
      await clearNativeAutoTrack();
      setServerUrlInput('');
      onShowToast('Custom server URL cleared');
      return;
    }
    if (!isAllowedCustomServerUrl(cleaned)) {
      onShowToast('Only trusted Kuberix HTTPS origins or local dev hosts are allowed');
      return;
    }
    const saved = setSavedServerUrl(cleaned);
    setServerUrlInput(saved);
    if (androidNative) {
      if (enabled) {
        const token = await fetchScopedAutoTrackToken();
        if (!token) {
          await clearNativeAutoTrack();
          onShowToast('Server URL updated, but Auto-Track could not mint a token. Re-enable to sync.');
          return;
        }
        const st = await syncNativeAutoTrack(
          true,
          token,
          saved,
          getAutoTrackTokenExpiresAtMs() ?? undefined,
        );
        if (st) setNativeStatus(st);
      } else {
        const st = await syncNativeAutoTrack(false, '', saved);
        if (st) setNativeStatus(st);
      }
    }
    onShowToast('Trusted server URL updated');
  };

  const alertEnabled = androidNative
    ? Boolean(nativeStatus?.postNotificationsGranted) || webPerm === 'granted'
    : webPerm === 'granted';

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Auto-Track UPI & SMS"
      badge={
        <span className={`badge ${enabled ? 'badge--green' : 'badge--neutral'}`}>
          {enabled ? 'Active' : 'Paused'}
        </span>
      }
      className="autotrack-sheet"
    >
      <div className="form-stack">
        <div className="at-privacy">
          <span className="at-privacy__ico" aria-hidden="true">
            <ShieldCheck size={19} />
          </span>
          <div>
            <strong>Privacy-first capture</strong>
            <p>
              OTPs, PINs, card numbers, balances, and full UTRs are redacted before storage. Removing
              a captured alert below also removes its linked auto-added transaction.
            </p>
          </div>
        </div>

        <section className="at-card">
          <div className="at-toggle-row">
            <div>
              <strong>Automatic payment capture</strong>
              <p>Parse incoming UPI &amp; bank debit / credit alerts into your ledger.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Automatic payment capture"
              className={`switch${enabled ? ' is-on' : ''}`}
              disabled={toggling}
              onClick={() => void handleToggleEnabled()}
            >
              <span className="switch__knob" />
            </button>
          </div>

          <div className="at-perms">
            <div className="at-perm">
              <div>
                <strong>Android notification listener</strong>
                <p>
                  {androidNative
                    ? nativeStatus?.notificationAccessGranted
                      ? 'Permission granted on this device'
                      : 'Required to read UPI & bank alerts in the background'
                    : 'Available inside the Kuberix Android app'}
                </p>
              </div>
              {androidNative ? (
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => void openAndroidNotificationSettings()}
                >
                  <Smartphone size={14} />
                  {nativeStatus?.notificationAccessGranted ? 'Manage' : 'Grant'}
                </button>
              ) : (
                <span className="badge badge--neutral">Android</span>
              )}
            </div>

            <div className="at-perm">
              <div>
                <strong>Confirmation alerts</strong>
                <p>
                  {webPerm === 'denied'
                    ? 'Notifications are blocked in this browser’s site settings'
                    : 'Get a gentle ping when a transaction is auto-recorded'}
                </p>
              </div>
              <button
                type="button"
                className={`btn btn--sm ${alertEnabled ? 'btn--soft' : 'btn--soft'}`}
                onClick={() => void handleRequestAlertPerm()}
                disabled={webPerm === 'unsupported' && !androidNative}
              >
                <Bell size={14} />
                {alertEnabled ? 'Enabled' : webPerm === 'unsupported' ? 'Unavailable' : 'Enable'}
              </button>
            </div>
          </div>
        </section>

        <section className="at-card">
          <div className="at-history-head">
            <div>
              <strong>Captured history</strong>
              <p>
                {createdCount} recorded · {dedupCount} deduped
                {logsTotal !== null ? ` · ${logsTotal} total` : ''}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => void loadLogs(false)}
              disabled={loadingLogs}
              aria-label="Refresh Auto-Track history"
            >
              <RefreshCw size={15} className={loadingLogs ? 'spin' : ''} />
            </button>
          </div>

          {loadingLogs && logs.length === 0 ? (
            <div className="at-empty">
              <span className="spinner" aria-hidden="true" />
              <span>Loading captured alerts…</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="at-empty">
              <span className="at-empty__ico" aria-hidden="true">
                <Bell size={17} />
              </span>
              <p>
                No payment alerts captured yet. Try the safe dry-run parser below — it never touches
                your real ledger unless you ask it to.
              </p>
            </div>
          ) : (
            <div className="at-logs">
              {logs.map((log) => {
                const showRaw = !isBalanceHidden && Boolean(revealedLogIds[log.id]);
                return (
                  <article key={log.id} className="at-log">
                    <div className="at-log__top">
                      <div className="at-log__who">
                        <span className="at-log__app">{log.app_name || 'Bank alert'}</span>
                        <span className={`at-status at-status--${log.status || 'ignored'}`}>
                          {log.status || 'logged'}
                        </span>
                      </div>
                      <strong className="at-log__amt">
                        {log.amount !== null && log.amount !== undefined
                          ? maskCurrency(Number(log.amount), isBalanceHidden)
                          : 'No amount'}
                      </strong>
                    </div>

                    <div className="at-log__meta">
                      <span>{isBalanceHidden ? '••••' : log.category || 'Uncategorized'}</span>
                      {log.counterparty && (
                        <span>· {redactSensitiveText(log.counterparty, isBalanceHidden)}</span>
                      )}
                      <span>· {formatDate(log.received_at)}</span>
                    </div>

                    {!isBalanceHidden && log.raw_text && (
                      <div className="at-log__snippet">
                        <button
                          type="button"
                          className="at-snippet-toggle"
                          onClick={() =>
                            setRevealedLogIds((prev) => ({
                              ...prev,
                              [String(log.id)]: !prev[String(log.id)],
                            }))
                          }
                        >
                          {showRaw ? <EyeOff size={13} /> : <Eye size={13} />}
                          <span>{showRaw ? 'Hide redacted snippet' : 'View redacted snippet'}</span>
                        </button>
                        {showRaw && (
                          <p className="at-log__raw">{redactSensitiveText(log.raw_text, false)}</p>
                        )}
                      </div>
                    )}

                    <div className="at-log__foot">
                      <span className="at-log__hint">
                        {log.status === 'created'
                          ? 'Deleting removes linked ledger entry'
                          : log.dedup_reason || 'Log only · no ledger entry'}
                      </span>
                      <button
                        type="button"
                        className="at-del"
                        disabled={deletingLogId !== null}
                        onClick={() => void handleDeleteLog(log)}
                        aria-label={`Remove ${log.app_name || 'notification'} log`}
                      >
                        <Trash size={14} />
                        Remove
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {logsHasMore && (
            <button
              type="button"
              className="btn btn--soft btn--block btn--sm"
              disabled={loadingLogs}
              onClick={() => void loadLogs(true)}
            >
              {loadingLogs
                ? 'Loading older captures…'
                : `Load older captures${logsTotal !== null ? ` (${logs.length} of ${logsTotal})` : ''}`}
            </button>
          )}
        </section>

        <button
          type="button"
          className="at-advanced-toggle"
          onClick={() => setShowSimulator((v) => !v)}
          aria-expanded={showSimulator}
        >
          <span>Test the parser &amp; server settings</span>
          {showSimulator ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </button>

        {showSimulator && (
          <section className="at-card at-sim">
            <div className="at-history-head">
              <div>
                <strong>Parser simulator</strong>
                <p>Safe dry-run by default — nothing is recorded unless you opt in.</p>
              </div>
              <span className={`badge ${recordToLedger ? 'badge--brand' : 'badge--neutral'}`}>
                {recordToLedger ? 'Writes to ledger' : 'Preview only'}
              </span>
            </div>

            <div className="chip-row">
              {SAMPLE_SMS_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="chip chip--sm"
                  onClick={() => {
                    setSimApp(preset.app);
                    setSimTitle(preset.title);
                    setSimText(preset.text);
                    setSimResult(null);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form className="form-stack" onSubmit={(e) => void handleSimulate(e)}>
              <div className="form-row">
                <div className="field">
                  <label className="field__label" htmlFor="sim-app">
                    Source app
                  </label>
                  <div className="field__control">
                    <input
                      id="sim-app"
                      type="text"
                      value={simApp}
                      onChange={(e) => setSimApp(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sim-title">
                    Notification title
                  </label>
                  <div className="field__control">
                    <input
                      id="sim-title"
                      type="text"
                      value={simTitle}
                      onChange={(e) => setSimTitle(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="sim-text">
                  Sample SMS / UPI alert text
                </label>
                <div className="field__control field__control--textarea">
                  <textarea
                    id="sim-text"
                    rows={3}
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                  />
                </div>
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={recordToLedger}
                  onChange={(e) => setRecordToLedger(e.target.checked)}
                />
                <span className="check-row__box" aria-hidden="true">
                  {recordToLedger && <Check size={13} strokeWidth={3} />}
                </span>
                <span>Also record the parsed transaction into my real ledger</span>
              </label>

              <button type="submit" className="btn btn--ink btn--block" disabled={simLoading}>
                {simLoading ? (
                  <>
                    <span className="btn__spinner" aria-hidden="true" />
                    Testing parser…
                  </>
                ) : recordToLedger ? (
                  'Parse & record to ledger'
                ) : (
                  'Preview parse (no ledger change)'
                )}
              </button>
            </form>

            {simResult && (
              <div className="sim-result" role="status">
                <strong>
                  Result: {(simResult.status || 'unknown').toUpperCase()}
                  {simResult.dry_run ? ' · dry run, ledger unchanged' : ''}
                </strong>
                <p>
                  Type: {simResult.transaction?.type || 'ignored'} · Amount:{' '}
                  {simResult.transaction?.amount !== null &&
                  simResult.transaction?.amount !== undefined
                    ? maskCurrency(Number(simResult.transaction.amount), isBalanceHidden)
                    : '—'}{' '}
                  · Category: {isBalanceHidden ? '••••' : simResult.transaction?.category || '—'}
                </p>
                {simResult.notification_body && (
                  <p className="sim-result__body">
                    {redactSensitiveText(simResult.notification_body, isBalanceHidden)}
                  </p>
                )}
                {simResult.detail && <p className="sim-result__body">{simResult.detail}</p>}
              </div>
            )}

            {androidNative && !envUrlLocked && (
              <form className="at-server-form" onSubmit={(e) => void handleSaveServerUrl(e)}>
                <div className="field">
                  <label className="field__label" htmlFor="at-server-url">
                    Trusted Android API origin ({getEffectiveApiOrigin() || 'not set'})
                  </label>
                  <div className="field__control">
                    <input
                      id="at-server-url"
                      type="url"
                      value={serverUrlInput}
                      onChange={(e) => setServerUrlInput(e.target.value)}
                      placeholder="https://smartbudget-ai-c8sf.onrender.com"
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                  </div>
                </div>
                <div className="sheet-actions sheet-actions--tight">
                  <button
                    type="button"
                    className="btn btn--soft btn--sm"
                    onClick={() => {
                      clearSavedServerUrl();
                      void clearNativeAutoTrack();
                      setServerUrlInput('');
                      onShowToast('Saved server URL cleared');
                    }}
                  >
                    Clear URL
                  </button>
                  <button type="submit" className="btn btn--ink btn--sm">
                    Save server URL
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
      </div>
    </ModalDialog>
  );
};

export default AutoTrackModal;
