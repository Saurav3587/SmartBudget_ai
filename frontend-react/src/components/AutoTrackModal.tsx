import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Eye, EyeOff, RefreshCw, Shield, Smartphone, Trash2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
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
  status: string;
  notification_title?: string;
  notification_body?: string;
  dedup_reason?: string | null;
  transaction?: {
    id?: number | string | null;
    type?: string | null;
    amount?: number | null;
    category?: string | null;
    description?: string | null;
  } | null;
}

const SAMPLE_SMS_PRESETS = [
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
  const [webPerm, setWebPerm] = useState(() => getWebNotificationPermission());
  const [logs, setLogs] = useState<AutoTrackLogItem[]>([]);
  const [createdCount, setCreatedCount] = useState(0);
  const [dedupCount, setDedupCount] = useState(0);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsTotal, setLogsTotal] = useState<number | null>(null);
  const [logsHasMore, setLogsHasMore] = useState(false);
  const [deletingLogId, setDeletingLogId] = useState<number | string | null>(null);
  const [toggling, setToggling] = useState(false);

  // Per-row opt-in raw snippet reveal (never shown when balance is hidden)
  const [revealedLogIds, setRevealedLogIds] = useState<Record<string, boolean>>({});

  // Simulator (dry-run by default so users don't accidentally pollute real ledger)
  const [showSimulator, setShowSimulator] = useState(false);
  const [simApp, setSimApp] = useState('GPay');
  const [simTitle, setSimTitle] = useState('Paid to Swiggy');
  const [simText, setSimText] = useState(SAMPLE_SMS_PRESETS[0].text);
  const [recordToLedger, setRecordToLedger] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<SimulatorPreview | null>(null);

  // Android server URL (always editable/clearable when not locked by build-time VITE_API_BASE_URL)
  const [serverUrlInput, setServerUrlInput] = useState(() => getSavedServerUrl());
  const androidNative = isAndroidNative();
  const envUrlLocked = hasEnvApiBaseUrl();

  const loadLogs = useCallback(
    async (append = false) => {
      setLoadingLogs(true);
      try {
        const offset = append ? logs.length : 0;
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
          if (!append) return chunk;
          const seen = new Set(prev.map((l) => l.id));
          return [...prev, ...chunk.filter((l) => !seen.has(l.id))];
        });
        const knownTotal =
          typeof data.total === 'number' ? data.total : append ? null : chunk.length;
        if (knownTotal !== null) setLogsTotal(knownTotal);
        setLogsHasMore(
          typeof data.has_more === 'boolean' ? data.has_more : chunk.length === 25,
        );
      } catch {
        onShowToast('Unable to load Auto-Track history');
      } finally {
        setLoadingLogs(false);
      }
    },
    // logs.length is the pagination cursor for append mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onShowToast, logs.length],
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      setRevealedLogIds({});
      setSimResult(null);
      setWebPerm(getWebNotificationPermission());
      setServerUrlInput(getSavedServerUrl());
      void loadLogs(false);
      if (androidNative) {
        void fetchNativeAutoTrackStatus().then((st) => {
          if (st) setNativeStatus(st);
        });
      }
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, androidNative]);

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
          onShowToast('Could not mint scoped Auto-Track token. Please try again.');
          setToggling(false);
          return;
        }
        setEnabled(true);
        setAutoTrackEnabledPref(true);
        const updated = await syncNativeAutoTrack(true, token, undefined, getAutoTrackTokenExpiresAtMs() ?? undefined);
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

  const handleRequestWebPerm = async () => {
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
            : `Recorded ${payload.transaction?.type || 'transaction'} (${maskCurrency(payload.transaction?.amount || 0, false)})`,
        );
      } else if (!recordToLedger) {
        onShowToast('Preview complete — real ledger was not modified');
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
          onShowToast('Trusted server URL updated, but scoped Auto-Track token could not be minted. Re-enable Auto-Track to sync.');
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

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Auto-Track UPI & SMS"
      badge={<span className="sheet-badge">{enabled ? 'Active' : 'Paused'}</span>}
      cardClassName="autotrack-sheet-card"
    >
      <div className="autotrack-scroll-body">
        <div className="autotrack-hero-banner">
          <div className="autotrack-hero-title">
            <Shield size={16} />
            <strong>Privacy-First Capture</strong>
          </div>
          <p>
            Sensitive OTPs, PINs, card/account numbers, balances, and full UTRs are redacted before
            storage. Removing a captured notification below also removes its linked auto-added
            transaction to keep your ledger reconciled.
          </p>
        </div>

        <div className="autotrack-card">
          <div className="autotrack-toggle-row">
            <div>
              <strong>Automatic Payment Capture</strong>
              <p className="autotrack-sub">Parse incoming UPI &amp; bank debit/credit alerts</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              className={`autotrack-switch${enabled ? ' on' : ''}`}
              disabled={toggling}
              onClick={() => void handleToggleEnabled()}
            >
              <span className="autotrack-switch-knob" />
            </button>
          </div>

          <div className="autotrack-perm-list">
            <div className="autotrack-perm-row">
              <div>
                <strong>Android Notification Listener</strong>
                <p className="autotrack-sub">
                  {androidNative
                    ? nativeStatus?.notificationAccessGranted
                      ? 'Permission granted on this device'
                      : 'Required to read UPI & bank alerts in background'
                    : 'Available inside the Kuberix Android app'}
                </p>
              </div>
              {androidNative ? (
                <button
                  type="button"
                  className="ghost-pill-btn"
                  onClick={() => void openAndroidNotificationSettings()}
                >
                  <Smartphone size={14} />
                  <span>{nativeStatus?.notificationAccessGranted ? 'Manage' : 'Grant'}</span>
                </button>
              ) : (
                <span className="autotrack-badge neutral">Android</span>
              )}
            </div>

            <div className="autotrack-perm-row">
              <div>
                <strong>Confirmation Alerts</strong>
                <p className="autotrack-sub">Notify when a transaction is auto-recorded</p>
              </div>
              <button
                type="button"
                className="ghost-pill-btn"
                onClick={() => void handleRequestWebPerm()}
              >
                <Bell size={14} />
                <span>{webPerm === 'granted' ? 'Enabled' : 'Enable'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="autotrack-card">
          <div className="autotrack-section-head">
            <div>
              <strong>Captured History</strong>
              <span className="autotrack-sub">
                {' '}
                · {createdCount} recorded · {dedupCount} deduped (retained logs)
              </span>
            </div>
            <button
              type="button"
              className="ghost-pill-btn"
              onClick={() => void loadLogs(false)}
              disabled={loadingLogs}
            >
              <RefreshCw size={13} className={loadingLogs ? 'portfolio-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>

          {loadingLogs && logs.length === 0 ? (
            <p className="autotrack-empty">Loading captured notifications...</p>
          ) : logs.length === 0 ? (
            <p className="autotrack-empty">
              No payment notifications captured yet. Test the safe dry-run parser below without
              affecting your real ledger.
            </p>
          ) : (
            <div className="autotrack-log-list">
              {logs.map((log) => {
                const showRaw = !isBalanceHidden && Boolean(revealedLogIds[log.id]);
                return (
                  <div key={log.id} className="autotrack-log-row">
                    <div className="autotrack-log-top">
                      <div>
                        <span className="autotrack-log-app">{log.app_name || 'Bank Alert'}</span>
                        <span className={`autotrack-status-tag ${log.status}`}>{log.status}</span>
                      </div>
                      <strong className="autotrack-log-amt">
                        {log.amount !== null
                          ? maskCurrency(log.amount, isBalanceHidden)
                          : 'No amount'}
                      </strong>
                    </div>

                    <div className="autotrack-log-meta">
                      <span>{log.category || 'Uncategorized'}</span>
                      {log.counterparty && <span>· {redactSensitiveText(log.counterparty, isBalanceHidden)}</span>}
                      {log.utr_ref && <span>· Ref {log.utr_ref}</span>}
                      <span>· {formatDate(log.received_at)}</span>
                    </div>

                    {!isBalanceHidden && log.raw_text && (
                      <div className="autotrack-snippet-wrap">
                        <button
                          type="button"
                          className="autotrack-snippet-toggle"
                          onClick={() =>
                            setRevealedLogIds((prev) => ({ ...prev, [log.id]: !prev[log.id] }))
                          }
                        >
                          {showRaw ? <EyeOff size={13} /> : <Eye size={13} />}
                          <span>{showRaw ? 'Hide redacted snippet' : 'View redacted snippet'}</span>
                        </button>
                        {showRaw && (
                          <div className="autotrack-log-text">
                            {redactSensitiveText(log.raw_text, isBalanceHidden)}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="autotrack-log-foot">
                      <span className="autotrack-reconcile-hint">
                        {log.status === 'created'
                          ? 'Deleting removes linked ledger entry'
                          : log.dedup_reason || 'Log only (no ledger entry)'}
                      </span>
                      <button
                        type="button"
                        className="autotrack-del-btn"
                        disabled={deletingLogId !== null}
                        onClick={() => void handleDeleteLog(log)}
                        aria-label={`Remove ${log.app_name || 'notification'} log`}
                      >
                        <Trash2 size={14} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {logsHasMore && (
            <button
              type="button"
              className="secondary-action-btn"
              disabled={loadingLogs}
              onClick={() => void loadLogs(true)}
            >
              {loadingLogs
                ? 'Loading older captures...'
                : `Load older captures${logsTotal !== null ? ` (${logs.length} of ${logsTotal} shown)` : ''}`}
            </button>
          )}
        </div>

        <button
          type="button"
          className="autotrack-advanced-toggle"
          onClick={() => setShowSimulator((v) => !v)}
        >
          {showSimulator ? 'Hide Parser Simulator & Settings' : 'Test Parser Simulator & Settings'}
        </button>

        {showSimulator && (
          <div className="autotrack-card">
            <div className="autotrack-section-head">
              <strong>Parser Simulator (Safe Dry-Run)</strong>
              <span className="autotrack-badge neutral">
                {recordToLedger ? 'Writes to Ledger' : 'Preview Only'}
              </span>
            </div>

            <div className="sim-presets-row">
              {SAMPLE_SMS_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="sim-preset-chip"
                  onClick={() => {
                    setSimApp(p.app);
                    setSimTitle(p.title);
                    setSimText(p.text);
                    setSimResult(null);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <form className="modal-body-stack" onSubmit={(e) => void handleSimulate(e)}>
              <div className="form-grid-2">
                <label className="field-label">
                  <span>Source App</span>
                  <input
                    type="text"
                    className="ledger-input"
                    value={simApp}
                    onChange={(e) => setSimApp(e.target.value)}
                  />
                </label>
                <label className="field-label">
                  <span>Notification Title</span>
                  <input
                    type="text"
                    className="ledger-input"
                    value={simTitle}
                    onChange={(e) => setSimTitle(e.target.value)}
                  />
                </label>
              </div>

              <label className="field-label">
                <span>Sample SMS / UPI Alert Text</span>
                <textarea
                  className="ledger-input"
                  rows={3}
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                />
              </label>

              <label className="inline-checkbox-row">
                <input
                  type="checkbox"
                  checked={recordToLedger}
                  onChange={(e) => setRecordToLedger(e.target.checked)}
                />
                <span>Also record parsed transaction into my real ledger</span>
              </label>

              <button type="submit" className="primary-action-btn" disabled={simLoading}>
                {simLoading
                  ? 'Testing parser...'
                  : recordToLedger
                    ? 'Parse & Record to Ledger'
                    : 'Preview Parse (No Ledger Change)'}
              </button>
            </form>

            {simResult && (
              <div className="sim-result-box" role="status">
                <strong>
                  Result: {simResult.status.toUpperCase()}
                  {simResult.dry_run ? ' (Dry Run — Ledger Unchanged)' : ''}
                </strong>
                <p>
                  Type: {simResult.transaction?.type || 'Ignored'} · Amount:{' '}
                  {simResult.transaction?.amount !== null && simResult.transaction?.amount !== undefined
                    ? maskCurrency(simResult.transaction.amount, isBalanceHidden)
                    : '—'}{' '}
                  · Category: {simResult.transaction?.category || '—'}
                </p>
                {simResult.notification_body && (
                  <p className="autotrack-sub">
                    {redactSensitiveText(simResult.notification_body, isBalanceHidden)}
                  </p>
                )}
              </div>
            )}

            {androidNative && !envUrlLocked && (
              <form className="autotrack-server-form" onSubmit={(e) => void handleSaveServerUrl(e)}>
                <label className="field-label">
                  <span>Trusted Android API Origin ({getEffectiveApiOrigin() || 'Not set'})</span>
                  <input
                    type="url"
                    className="ledger-input"
                    value={serverUrlInput}
                    onChange={(e) => setServerUrlInput(e.target.value)}
                    placeholder="https://smartbudget-ai-c8sf.onrender.com"
                  />
                </label>
                <div className="modal-actions-dual">
                  <button type="submit" className="primary-action-btn">
                    Save Server URL
                  </button>
                  <button
                    type="button"
                    className="secondary-action-btn"
                    onClick={() => {
                      clearSavedServerUrl();
                      void clearNativeAutoTrack();
                      setServerUrlInput('');
                      onShowToast('Saved server URL cleared');
                    }}
                  >
                    Clear URL
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </ModalDialog>
  );
};

export default AutoTrackModal;
