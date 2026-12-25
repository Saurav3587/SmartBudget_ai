import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash,
  UserPen,
  UserRound,
} from 'lucide-react';
import { ModalDialog } from '../components/Modal';
import { resizeAvatarDataUrl } from '../lib/files';
import { authFetch, setAccessToken } from '../services/authSession';
import {
  downloadTransactionsCsv,
  formatApiError,
  formatDate,
  validatePasswordRule,
  type User,
} from '../utils/format';

interface ProfileScreenProps {
  user: User;
  profilePhoto: string | null;
  isBalanceHidden: boolean;
  onUserUpdated: (user: User) => void;
  onPhotoUpdated: (photo: string | null) => void;
  onLogout: () => void;
  onAllSessionsRevoked: () => void;
  onAccountDeleted: () => void;
  onOpenTerms: () => void;
  onOpenAutoTrack: () => void;
  onShowToast: (msg: string) => void;
}

type ProfileSheet = null | 'edit' | 'verify' | 'password' | 'revoke' | 'delete';

interface ProfileView extends User {
  phone_verified?: boolean;
  pending_phone?: string | null;
}

const PasswordField: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  icon?: React.ReactNode;
}> = ({ id, label, value, onChange, placeholder, autoComplete, icon }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="field__control">
        <span className="field__icon" aria-hidden="true">
          {icon ?? <Lock size={17} />}
        </span>
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required
        />
        <span className="field__trailing">
          <button
            type="button"
            className="field__eye"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? 'Hide password' : 'Show password'}
            aria-pressed={show}
          >
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </div>
    </div>
  );
};

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  user,
  profilePhoto,
  isBalanceHidden,
  onUserUpdated,
  onPhotoUpdated,
  onLogout,
  onAllSessionsRevoked,
  onAccountDeleted,
  onOpenTerms,
  onOpenAutoTrack,
  onShowToast,
}) => {
  const view = user as ProfileView;
  const [sheet, setSheet] = useState<ProfileSheet>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Edit profile
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [contactPassword, setContactPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Verify contact
  const [verifyOtp, setVerifyOtp] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifySent, setVerifySent] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [verifyError, setVerifyError] = useState('');

  // Password change
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState('');

  // Revoke sessions
  const [revoking, setRevoking] = useState(false);

  // Delete account
  const [deletePw, setDeletePw] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const syncedRef = useRef<User>(user);
  const lastSheetRef = useRef<ProfileSheet>(null);

  // Cooldown ticker
  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const timer = window.setTimeout(() => setVerifyCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [verifyCooldown]);

  // Seed forms each time a sheet opens. Account switches also reset any open
  // sheet so one user's typed password never lingers for another.
  useEffect(() => {
    const accountSwitched = syncedRef.current.user_id !== user.user_id;
    syncedRef.current = user;
    if (accountSwitched) {
      setSheet(null);
      setProfilePhotoDraftReset();
    }
    if (sheet === lastSheetRef.current) return;
    lastSheetRef.current = sheet;
    if (sheet === 'edit') {
      setName(user.name || '');
      setEmail(user.email || '');
      setPhone(user.phone || '');
      setContactPassword('');
      setProfileError('');
    } else if (sheet === 'verify') {
      setVerifyOtp('');
      setVerifySent(false);
      setVerifyCooldown(0);
      setVerifyError('');
    } else if (sheet === 'password') {
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwError('');
    } else if (sheet === 'delete') {
      setDeletePw('');
      setDeletePhrase('');
      setDeleteError('');
    }
  }, [sheet, user]);

  function setProfilePhotoDraftReset() {
    setConfirmRemovePhoto(false);
    setContactPassword('');
    setVerifyOtp('');
    setVerifySent(false);
    setVerifyCooldown(0);
    setCurrentPw('');
    setNewPw('');
    setConfirmPw('');
    setDeletePw('');
    setDeletePhrase('');
    setDeleteError('');
  }

  const needsVerification = Boolean(
    (user.email && (!view.email_verified || view.pending_email)) || view.pending_phone,
  );
  const fullyVerified = Boolean(
    user.email && view.email_verified && !view.pending_email && !view.pending_phone,
  );

  const verifyTarget = view.pending_email
    ? view.pending_email
    : view.pending_phone
      ? view.pending_phone
      : user.email || user.phone || 'your contact';

  const contactChanging = useMemo(() => {
    const emailChanged =
      email.trim().toLowerCase() !== String(user.email || '').trim().toLowerCase();
    const phoneDigits = (s: string) => s.replace(/\D/g, '');
    const phoneChanged = phoneDigits(phone) !== phoneDigits(String(user.phone || ''));
    return emailChanged || phoneChanged;
  }, [email, phone, user.email, user.phone]);

  const closeSheet = () => setSheet(null);

  /* ----------------------------- photo ----------------------------- */

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || photoBusy) return;
    if (!file.type.startsWith('image/')) {
      onShowToast('Choose an image file for your profile photo');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onShowToast('Choose an image smaller than 10 MB');
      return;
    }
    setPhotoBusy(true);
    try {
      const dataUrl = await resizeAvatarDataUrl(file);
      if (dataUrl.length > 1_400_000) {
        onShowToast('Compressed image is still too large — choose a smaller photo');
        return;
      }
      const res = await authFetch('/api/auth/profile-photo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile_photo: dataUrl }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(formatApiError(err, 'Could not save profile photo'));
        return;
      }
      setConfirmRemovePhoto(false);
      onPhotoUpdated(dataUrl);
      onShowToast('Profile photo updated');
    } catch {
      onShowToast('Unable to upload photo right now');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    try {
      const res = await authFetch('/api/auth/profile-photo', { method: 'DELETE' });
      if (!res || !res.ok) {
        onShowToast('Could not remove photo');
        return;
      }
      setConfirmRemovePhoto(false);
      onPhotoUpdated(null);
      onShowToast('Profile photo removed');
    } catch {
      onShowToast('Unable to remove photo right now');
    } finally {
      setPhotoBusy(false);
    }
  };

  /* ----------------------------- edit profile ----------------------------- */

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setProfileError('');
    if (!name.trim()) {
      setProfileError('Name cannot be empty.');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileError('Enter a valid email address.');
      return;
    }
    if (contactChanging && !contactPassword) {
      setProfileError('Enter your current password to change your email or phone number.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          ...(contactChanging ? { current_password: contactPassword } : {}),
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as ProfileView & {
        access_token?: string;
        user?: User;
        detail?: string;
      };
      if (!res.ok) {
        setProfileError(formatApiError(body, 'Could not update profile.'));
        return;
      }
      const { access_token, user: nestedUser, ...flat } = body;
      const nextUser = (nestedUser ?? flat) as User;
      if (access_token) setAccessToken(access_token);
      onUserUpdated(nextUser);
      setContactPassword('');
      const stillPending = Boolean(nextUser.pending_email || nextUser.pending_phone);
      if (stillPending) {
        onShowToast('Profile saved — verify the 6-digit code we sent to finalize the change');
        setSheet('verify');
      } else {
        onShowToast('Profile updated');
        setSheet(null);
      }
    } catch {
      setProfileError('Unable to reach the server. Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  /* ----------------------------- verify contact ----------------------------- */

  const handleRequestVerify = async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError('');
    try {
      const res = await authFetch('/api/auth/verify-contact/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        already_verified?: boolean;
        detail?: string;
      };
      if (!res.ok) {
        setVerifyError(formatApiError(body, 'Could not send verification code.'));
        return;
      }
      if (!body.already_verified) {
        setVerifySent(true);
        setVerifyCooldown(45);
      }
      onShowToast(body.message || 'Verification code sent');
    } catch {
      setVerifyError('Unable to request verification code right now.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyBusy) return;
    setVerifyError('');
    if (!/^\d{6}$/.test(verifyOtp.trim())) {
      setVerifyError('Enter the 6-digit verification code.');
      return;
    }
    setVerifyBusy(true);
    try {
      const res = await authFetch('/api/auth/verify-contact/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp: verifyOtp.trim() }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        user?: User;
        access_token?: string;
        detail?: string;
      };
      if (!res.ok) {
        setVerifyError(formatApiError(body, 'Invalid or expired verification code.'));
        return;
      }
      if (body.access_token) setAccessToken(body.access_token);
      if (body.user) onUserUpdated(body.user);
      setVerifyOtp('');
      setVerifySent(false);
      setSheet(null);
      onShowToast(body.message || 'Contact verified successfully');
    } catch {
      setVerifyError('Unable to verify the code right now.');
    } finally {
      setVerifyBusy(false);
    }
  };

  /* ----------------------------- password ----------------------------- */

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPw) return;
    setPwError('');
    if (!currentPw) {
      setPwError('Enter your current password.');
      return;
    }
    const ruleError = validatePasswordRule(newPw);
    if (ruleError) {
      setPwError(ruleError);
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New passwords do not match.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await authFetch('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        access_token?: string;
        detail?: string;
      };
      if (!res.ok) {
        setPwError(formatApiError(body, 'Could not update password.'));
        return;
      }
      // Rotated session token must replace the old one immediately.
      if (body.access_token) setAccessToken(body.access_token);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setSheet(null);
      onShowToast('Password updated — your current session stays active');
    } catch {
      setPwError('Unable to update password right now.');
    } finally {
      setSavingPw(false);
    }
  };

  /* ----------------------------- revoke sessions ----------------------------- */

  const handleRevokeSessions = async () => {
    if (revoking) return;
    setRevoking(true);
    try {
      const res = await authFetch('/api/auth/revoke-sessions', { method: 'POST' });
      if (!res || !res.ok) {
        onShowToast('Could not revoke sessions');
        return;
      }
      setSheet(null);
      onAllSessionsRevoked();
    } catch {
      onShowToast('Unable to revoke sessions right now');
    } finally {
      setRevoking(false);
    }
  };

  /* ----------------------------- exports ----------------------------- */

  const handleExportJson = async () => {
    if (exportingJson) return;
    if (isBalanceHidden) {
      onShowToast('Show balances before exporting — a hidden export would have blank amounts');
      return;
    }
    setExportingJson(true);
    try {
      const res = await authFetch('/api/auth/export');
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(formatApiError(err, 'Could not export account data'));
        return;
      }
      const blob = await res.blob();
      if (blob.size === 0) {
        onShowToast('Account export was empty. Nothing downloaded.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kuberix-account-export.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onShowToast('Account JSON export downloaded');
    } catch {
      onShowToast('Unable to download account export');
    } finally {
      setExportingJson(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingCsv) return;
    if (isBalanceHidden) {
      onShowToast('Show balances before exporting — a hidden export would have blank amounts');
      return;
    }
    setExportingCsv(true);
    try {
      const result = await downloadTransactionsCsv(null);
      onShowToast(result.ok ? 'Full-history CSV downloaded' : result.error || 'CSV export failed');
    } finally {
      setExportingCsv(false);
    }
  };

  /* ----------------------------- delete account ----------------------------- */

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleting) return;
    setDeleteError('');
    if (deletePhrase.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE in capitals to confirm permanent deletion.');
      return;
    }
    if (!deletePw) {
      setDeleteError('Enter your password to confirm account deletion.');
      return;
    }
    setDeleting(true);
    try {
      const res = await authFetch('/api/auth/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: deletePw }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setDeleteError(formatApiError(err, 'Could not delete account.'));
        return;
      }
      setSheet(null);
      onAccountDeleted();
    } catch {
      setDeleteError('Unable to delete account right now.');
    } finally {
      setDeleting(false);
    }
  };

  const initial = (user.name || 'K').trim().charAt(0).toUpperCase() || 'K';
  const memberSince = user.created_at ? formatDate(user.created_at) : null;

  return (
    <div className="screen profile-screen">
      <div className="page-head">
        <div className="page-head__copy">
          <span className="eyebrow eyebrow--brand">Account</span>
          <h1 className="page-title">Profile</h1>
          <p className="page-sub">Your identity, security, data, and privacy controls.</p>
        </div>
      </div>

      <section className="card profile-hero" aria-label="Profile overview">
        <div className="profile-hero__glow" aria-hidden="true" />
        <div className="profile-hero__row">
          <div className="profile-avatar">
            {profilePhoto ? (
              <img src={profilePhoto} alt={`${user.name}'s profile photo`} />
            ) : (
              <span aria-hidden="true">{initial}</span>
            )}
            <label className={`profile-avatar__edit${photoBusy ? ' is-busy' : ''}`}>
              {photoBusy ? <span className="spinner spinner--light" /> : <Camera size={15} />}
              <input
                type="file"
                accept="image/*"
                disabled={photoBusy}
                onChange={(e) => void handlePhotoUpload(e)}
                aria-label="Change profile photo"
                hidden
              />
            </label>
          </div>
          <div className="profile-info">
            <h2 className="profile-name">{user.name || 'Kuberix member'}</h2>
            <p className="profile-contact">{user.email || user.phone || 'Kuberix Ledger member'}</p>
            <div className="profile-badges">
              {fullyVerified ? (
                <span className="badge badge--green">
                  <Check size={12} />
                  Verified
                </span>
              ) : needsVerification ? (
                <button
                  type="button"
                  className="badge badge--brand profile-badge-btn"
                  onClick={() => setSheet('verify')}
                >
                  <MailCheck size={12} />
                  Verify contact
                </button>
              ) : (
                <span className="badge badge--neutral">Ledger member</span>
              )}
              {memberSince && <span className="profile-since">Since {memberSince}</span>}
            </div>
          </div>
        </div>

        {profilePhoto && (
          <div className="profile-photo-strip">
            {confirmRemovePhoto ? (
              <>
                <span>Remove your profile photo?</span>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  disabled={photoBusy}
                  onClick={() => void handleRemovePhoto()}
                >
                  {photoBusy ? 'Removing…' : 'Remove'}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={photoBusy}
                  onClick={() => setConfirmRemovePhoto(false)}
                >
                  Keep
                </button>
              </>
            ) : (
              <>
                <label className="btn btn--soft btn--sm profile-photo-btn">
                  <Camera size={14} />
                  {photoBusy ? 'Uploading…' : 'Change photo'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={photoBusy}
                    onChange={(e) => void handlePhotoUpload(e)}
                    hidden
                  />
                </label>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm profile-photo-btn"
                  disabled={photoBusy}
                  onClick={() => setConfirmRemovePhoto(true)}
                >
                  <Trash size={14} />
                  Remove
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {needsVerification && (
        <button
          type="button"
          className="profile-alert"
          onClick={() => setSheet('verify')}
          aria-label={`Verify ${verifyTarget}`}
        >
          <span className="profile-alert__ico" aria-hidden="true">
            <MailCheck size={18} />
          </span>
          <span className="profile-alert__body">
            <strong>{sheet === 'verify' ? 'Verification in progress' : 'Verify your contact'}</strong>
            <small>
              Confirm {verifyTarget} with a 6-digit code to unlock JSON export and account recovery.
            </small>
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}

      <section className="profile-group" aria-label="Account settings">
        <h3 className="profile-group__title">Your account</h3>
        <div className="card card--flush profile-list">
          <button type="button" className="profile-row" onClick={() => setSheet('edit')}>
            <span className="profile-row__ico tone-coral" aria-hidden="true">
              <UserPen size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Edit profile</span>
              <span className="profile-row__sub">Name, email address, phone number</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>

          <button type="button" className="profile-row" onClick={() => setSheet('verify')}>
            <span className="profile-row__ico tone-mint" aria-hidden="true">
              <MailCheck size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Verify contact</span>
              <span className="profile-row__sub">
                {fullyVerified ? 'Email and phone are verified' : `Verify ${verifyTarget}`}
              </span>
            </span>
            {fullyVerified ? (
              <span className="badge badge--green">Verified</span>
            ) : (
              <span className="badge badge--brand">Action needed</span>
            )}
          </button>

          <button type="button" className="profile-row" onClick={() => setSheet('password')}>
            <span className="profile-row__ico tone-amber" aria-hidden="true">
              <KeyRound size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Change password</span>
              <span className="profile-row__sub">Keep your current session signed in</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>

          <button type="button" className="profile-row" onClick={onOpenAutoTrack}>
            <span className="profile-row__ico tone-violet" aria-hidden="true">
              <ShieldCheck size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Auto-Track UPI &amp; SMS</span>
              <span className="profile-row__sub">Automatic payment capture &amp; privacy</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="profile-group" aria-label="Data and privacy">
        <h3 className="profile-group__title">Data &amp; privacy</h3>
        <div className="card card--flush profile-list">
          <button
            type="button"
            className="profile-row"
            disabled={exportingJson}
            onClick={() => void handleExportJson()}
          >
            <span className="profile-row__ico tone-blue" aria-hidden="true">
              {exportingJson ? <span className="spinner" /> : <Download size={18} />}
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">
                {exportingJson ? 'Preparing JSON…' : 'Export account data'}
              </span>
              <span className="profile-row__sub">
                {isBalanceHidden
                  ? 'Show balances to export a complete backup'
                  : 'Every record as a JSON backup file'}
              </span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="profile-row"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
          >
            <span className="profile-row__ico tone-teal" aria-hidden="true">
              {exportingCsv ? <span className="spinner" /> : <FileSpreadsheet size={18} />}
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">
                {exportingCsv ? 'Preparing CSV…' : 'Export all transactions (CSV)'}
              </span>
              <span className="profile-row__sub">
                {isBalanceHidden
                  ? 'Show balances to export your full history'
                  : 'Full-history spreadsheet for Excel or Sheets'}
              </span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>

          <button type="button" className="profile-row" onClick={onOpenTerms}>
            <span className="profile-row__ico tone-sand" aria-hidden="true">
              <FileText size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Terms &amp; privacy notice</span>
              <span className="profile-row__sub">How Kuberix stores and protects your data</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="profile-group" aria-label="Security">
        <h3 className="profile-group__title">Security</h3>
        <div className="card card--flush profile-list">
          <button type="button" className="profile-row" onClick={() => setSheet('revoke')}>
            <span className="profile-row__ico tone-mint" aria-hidden="true">
              <Smartphone size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label">Sign out all sessions</span>
              <span className="profile-row__sub">Revoke every active device, including this one</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>

          <button type="button" className="profile-row" onClick={() => setSheet('delete')}>
            <span className="profile-row__ico profile-row__ico--danger" aria-hidden="true">
              <Trash size={18} />
            </span>
            <span className="profile-row__body">
              <span className="profile-row__label profile-row__label--danger">
                Delete account
              </span>
              <span className="profile-row__sub">Permanently erase your ledger and records</span>
            </span>
            <ChevronRight size={16} className="profile-row__chev" aria-hidden="true" />
          </button>
        </div>
      </section>

      <button type="button" className="btn btn--soft btn--block profile-logout" onClick={onLogout}>
        <LogOut size={17} />
        Sign out of Kuberix
      </button>

      <p className="profile-foot">
        <Sparkles size={13} aria-hidden="true" />
        Kuberix · SmartBudget AI · Private by design
      </p>

      {/* ------------------------------ Edit profile ------------------------------ */}
      <ModalDialog
        open={sheet === 'edit'}
        onClose={closeSheet}
        title="Edit profile"
        badge={<span className="badge badge--neutral">Account</span>}
      >
        <form className="form-stack" onSubmit={(e) => void handleSaveProfile(e)} noValidate>
          {profileError && (
            <div className="form-error" role="alert">
              <CircleAlert size={15} />
              <span>{profileError}</span>
            </div>
          )}
          <div className="field">
            <label className="field__label" htmlFor="profile-name">
              Full name
            </label>
            <div className="field__control">
              <span className="field__icon" aria-hidden="true">
                <UserRound size={17} />
              </span>
              <input
                id="profile-name"
                data-autofocus
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                autoComplete="name"
                required
              />
            </div>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="profile-email">
              Email address
            </label>
            <div className="field__control">
              <span className="field__icon" aria-hidden="true">
                <AtSign size={16} />
              </span>
              <input
                id="profile-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            {view.email_verified && !view.pending_email && (
              <p className="field__hint">Changing your email requires verification and your password.</p>
            )}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="profile-phone">
              Phone number
            </label>
            <div className="field__control">
              <span className="field__icon" aria-hidden="true">
                <Phone size={16} />
              </span>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98765 43210"
                autoComplete="tel"
                inputMode="tel"
              />
            </div>
          </div>

          {contactChanging && (
            <PasswordField
              id="profile-contact-password"
              label="Current password to confirm contact change"
              value={contactPassword}
              onChange={setContactPassword}
              placeholder="Enter your password"
              autoComplete="current-password"
              icon={<KeyRound size={17} />}
            />
          )}

          <div className="sheet-actions">
            <button type="button" className="btn btn--soft" onClick={closeSheet} disabled={savingProfile}>
              Cancel
            </button>
            <button type="submit" className="btn btn--brand" disabled={savingProfile}>
              {savingProfile ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                'Save changes'
              )}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ------------------------------ Verify contact ------------------------------ */}
      <ModalDialog
        open={sheet === 'verify'}
        onClose={closeSheet}
        title="Verify contact"
        badge={
          <span className={`badge ${fullyVerified ? 'badge--green' : 'badge--brand'}`}>
            {fullyVerified ? 'Verified' : '6-digit code'}
          </span>
        }
      >
        <div className="form-stack">
          <div className="verify-box">
            <span className="verify-box__ico" aria-hidden="true">
              <MailCheck size={20} />
            </span>
            <div>
              <strong>
                {fullyVerified ? 'Your contact details are verified' : `Confirm ${verifyTarget}`}
              </strong>
              <p>
                {fullyVerified
                  ? 'Your email and phone are confirmed. JSON account export and account recovery are unlocked.'
                  : 'We will send a 6-digit code to this contact. Enter it below to finish verification.'}
              </p>
            </div>
          </div>

          {verifyError && (
            <div className="form-error" role="alert">
              <CircleAlert size={15} />
              <span>{verifyError}</span>
            </div>
          )}

          {!fullyVerified && (
            <>
              <button
                type="button"
                className="btn btn--soft btn--block"
                disabled={verifyBusy || verifyCooldown > 0}
                onClick={() => void handleRequestVerify()}
              >
                {verifyBusy && !verifySent ? (
                  <>
                    <span className="btn__spinner" aria-hidden="true" />
                    Sending code…
                  </>
                ) : verifyCooldown > 0 ? (
                  <>Resend code in {verifyCooldown}s</>
                ) : verifySent ? (
                  'Resend verification code'
                ) : (
                  'Send verification code'
                )}
              </button>

              {(verifySent || verifyCooldown > 0) && (
                <form className="form-stack" onSubmit={(e) => void handleConfirmVerify(e)} noValidate>
                  <div className="field">
                    <label className="field__label" htmlFor="verify-otp">
                      6-digit code
                    </label>
                    <div className="field__control">
                      <span className="field__icon" aria-hidden="true">
                        <ShieldCheck size={17} />
                      </span>
                      <input
                        id="verify-otp"
                        type="text"
                        value={verifyOtp}
                        onChange={(e) => setVerifyOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="••••••"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        className="otp-input"
                        required
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn btn--brand btn--block" disabled={verifyBusy}>
                    {verifyBusy ? (
                      <>
                        <span className="btn__spinner" aria-hidden="true" />
                        Verifying…
                      </>
                    ) : (
                      <>
                        <Check size={17} />
                        Confirm &amp; verify
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          )}

          <div className="sheet-actions sheet-actions--tight">
            <button type="button" className="btn btn--ghost btn--sm" onClick={closeSheet}>
              Close
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* ------------------------------ Change password ------------------------------ */}
      <ModalDialog
        open={sheet === 'password'}
        onClose={closeSheet}
        title="Change password"
        badge={<span className="badge badge--neutral">8–64 chars</span>}
      >
        <form className="form-stack" onSubmit={(e) => void handleChangePassword(e)} noValidate>
          {pwError && (
            <div className="form-error" role="alert">
              <CircleAlert size={15} />
              <span>{pwError}</span>
            </div>
          )}
          <PasswordField
            id="pw-current"
            label="Current password"
            value={currentPw}
            onChange={setCurrentPw}
            placeholder="Your current password"
            autoComplete="current-password"
            icon={<KeyRound size={17} />}
          />
          <PasswordField
            id="pw-new"
            label="New password"
            value={newPw}
            onChange={setNewPw}
            placeholder="Letters, digit & symbol"
            autoComplete="new-password"
          />
          <PasswordField
            id="pw-confirm"
            label="Confirm new password"
            value={confirmPw}
            onChange={setConfirmPw}
            placeholder="Repeat your new password"
            autoComplete="new-password"
          />
          <p className="fine-print">
            Use 8–64 characters with at least one letter, one digit, and one symbol. Other devices stay
            signed in unless you revoke sessions.
          </p>
          <div className="sheet-actions">
            <button type="button" className="btn btn--soft" onClick={closeSheet} disabled={savingPw}>
              Cancel
            </button>
            <button type="submit" className="btn btn--brand" disabled={savingPw}>
              {savingPw ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Updating…
                </>
              ) : (
                'Update password'
              )}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ------------------------------ Revoke sessions ------------------------------ */}
      <ModalDialog
        open={sheet === 'revoke'}
        onClose={closeSheet}
        title="Sign out all sessions"
        badge={<span className="badge badge--brand">Security</span>}
      >
        <div className="confirm-box">
          <div className="confirm-box__head">
            <span className="confirm-box__ico" aria-hidden="true">
              <Smartphone size={18} />
            </span>
            <div>
              <strong>Revoke every active session?</strong>
              <p>
                This signs you out on all devices, including this one. You will need to sign in again
                with your password. Auto-Track on Android will re-sync after your next sign-in.
              </p>
            </div>
          </div>
          <div className="sheet-actions">
            <button
              type="button"
              className="btn btn--soft"
              onClick={closeSheet}
              disabled={revoking}
            >
              Keep sessions
            </button>
            <button
              type="button"
              className="btn btn--danger-solid"
              disabled={revoking}
              onClick={() => void handleRevokeSessions()}
            >
              {revoking ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Signing out…
                </>
              ) : (
                'Sign out everywhere'
              )}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* ------------------------------ Delete account ------------------------------ */}
      <ModalDialog
        open={sheet === 'delete'}
        onClose={closeSheet}
        title="Delete account"
        badge={<span className="badge badge--red">Permanent</span>}
      >
        <form className="form-stack" onSubmit={(e) => void handleDeleteAccount(e)} noValidate>
          <div className="danger-box">
            <span className="danger-box__ico" aria-hidden="true">
              <CircleAlert size={19} />
            </span>
            <div>
              <strong>This cannot be undone</strong>
              <p>
                Your profile, income, expenses, budgets, custom categories, Auto-Track history, and
                uploaded photos are erased. Download a JSON export first if you want a copy.
              </p>
            </div>
          </div>

          {deleteError && (
            <div className="form-error" role="alert">
              <CircleAlert size={15} />
              <span>{deleteError}</span>
            </div>
          )}

          <PasswordField
            id="delete-password"
            label="Current password"
            value={deletePw}
            onChange={setDeletePw}
            placeholder="Enter your password"
            autoComplete="current-password"
            icon={<KeyRound size={17} />}
          />

          <div className="field">
            <label className="field__label" htmlFor="delete-phrase">
              Type <b>DELETE</b> to confirm
            </label>
            <div className="field__control">
              <span className="field__icon" aria-hidden="true">
                <Trash size={16} />
              </span>
              <input
                id="delete-phrase"
                type="text"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
              />
            </div>
          </div>

          <div className="sheet-actions">
            <button type="button" className="btn btn--soft" onClick={closeSheet} disabled={deleting}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--danger-solid"
              disabled={deleting || deletePhrase.trim().toUpperCase() !== 'DELETE' || !deletePw}
            >
              {deleting ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash size={16} />
                  Delete forever
                </>
              )}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};

export default ProfileScreen;
