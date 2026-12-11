import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  LogOut,
  MailCheck,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../services/authSession';
import {
  downloadTransactionsCsv,
  formatApiError,
  validatePasswordRule,
  type User,
} from '../utils/format';

interface ProfileViewProps {
  user: User;
  profilePhoto: string | null;
  onUserUpdated: (user: User, rotatedAccessToken?: string) => void;
  onTokenRotated: (accessToken: string) => void;
  onPhotoUpdated: (photo: string | null) => void;
  onLogout: () => void;
  onAccountDeleted: () => void;
  onOpenTerms: () => void;
  onShowToast: (msg: string) => void;
  onBackHome: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  profilePhoto,
  onUserUpdated,
  onTokenRotated,
  onPhotoUpdated,
  onLogout,
  onAccountDeleted,
  onOpenTerms,
  onShowToast,
  onBackHome,
}) => {
  // Profile details form
  const [name, setName] = useState(user.name || '');
  const [email, setEmail] = useState(user.email || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Email verification flow
  const [verifyingStep, setVerifyingStep] = useState<'idle' | 'code_sent'>('idle');
  const [verifyOtp, setVerifyOtp] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Password change form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Account actions
  const [revokingAll, setRevokingAll] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(user.name || '');
    setEmail(user.email || '');
    setPhone(user.phone || '');
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onShowToast('Name cannot be empty');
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
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as User & {
        access_token?: string;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Could not update profile'));
        return;
      }
      const { access_token, ...nextUser } = body;
      onUserUpdated(nextUser, access_token);
      onShowToast(
        nextUser.pending_email
          ? 'Profile saved — verify your new email below to finalize the change'
          : 'Profile updated',
      );
    } catch {
      onShowToast('Unable to update profile right now');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRequestVerifyCode = async () => {
    setVerifyBusy(true);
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
        onShowToast(formatApiError(body, 'Could not send verification code'));
        return;
      }
      if (!body.already_verified) {
        setVerifyingStep('code_sent');
      }
      onShowToast(body.message || 'Verification code sent');
    } catch {
      onShowToast('Unable to request verification code');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(verifyOtp.trim())) {
      onShowToast('Enter the 6-digit verification code');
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
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Invalid or expired verification code'));
        return;
      }
      if (body.user) {
        onUserUpdated(body.user);
      }
      setVerifyOtp('');
      setVerifyingStep('idle');
      onShowToast(body.message || 'Email verified successfully');
    } catch {
      onShowToast('Unable to verify code right now');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      onShowToast('Enter your current password');
      return;
    }
    const pwErr = validatePasswordRule(newPassword);
    if (pwErr) {
      onShowToast(pwErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onShowToast('New passwords do not match');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await authFetch('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        access_token?: string;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Could not update password'));
        return;
      }
      // Critical fix (#8): immediately adopt the rotated access token so subsequent calls don't 401!
      if (body.access_token) {
        onTokenRotated(body.access_token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onShowToast('Password updated — your current session stays active');
    } catch {
      onShowToast('Unable to update password right now');
    } finally {
      setSavingPassword(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.2 * 1024 * 1024) {
      onShowToast('Choose a profile photo under 1.2 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      try {
        const res = await authFetch('/api/auth/profile-photo', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile_photo: dataUrl }),
        });
        if (!res || !res.ok) {
          onShowToast('Could not save profile photo');
          return;
        }
        onPhotoUpdated(dataUrl);
        onShowToast('Profile photo updated');
      } catch {
        onShowToast('Unable to upload photo');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = async () => {
    try {
      const res = await authFetch('/api/auth/profile-photo', { method: 'DELETE' });
      if (!res || !res.ok) {
        onShowToast('Could not remove photo');
        return;
      }
      onPhotoUpdated(null);
      onShowToast('Profile photo removed');
    } catch {
      onShowToast('Unable to remove photo');
    }
  };

  const handleRevokeAllSessions = async () => {
    setRevokingAll(true);
    try {
      const res = await authFetch('/api/auth/revoke-sessions', { method: 'POST' });
      if (!res || !res.ok) {
        onShowToast('Could not revoke sessions');
        return;
      }
      onShowToast('All sessions signed out');
      onLogout();
    } catch {
      onShowToast('Unable to revoke sessions right now');
    } finally {
      setRevokingAll(false);
    }
  };

  const handleExportJson = async () => {
    setExportingJson(true);
    try {
      const res = await authFetch('/api/auth/export');
      if (!res || !res.ok) {
        onShowToast('Could not export account data');
        return;
      }
      const blob = await res.blob();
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
    setExportingCsv(true);
    const result = await downloadTransactionsCsv(null);
    setExportingCsv(false);
    onShowToast(result.ok ? 'Full-history CSV downloaded' : result.error || 'CSV export failed');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      onShowToast('Enter your password to confirm deletion');
      return;
    }
    setDeleting(true);
    try {
      const res = await authFetch('/api/auth/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: deletePassword }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(formatApiError(err, 'Could not delete account'));
        return;
      }
      onAccountDeleted();
    } catch {
      onShowToast('Unable to delete account right now');
    } finally {
      setDeleting(false);
    }
  };

  const needsEmailVerification = Boolean(user.email && (!user.email_verified || user.pending_email));

  return (
    <div className="app-page profile-page">
      <section className="section-card profile-hero-card">
        <div className="profile-hero-row">
          <div className="profile-avatar-lg">
            {profilePhoto ? (
              <img src={profilePhoto} alt={user.name} />
            ) : (
              <span>{(user.name || 'K').charAt(0).toUpperCase()}</span>
            )}
          </div>
          <div className="profile-hero-info">
            <h1>{user.name}</h1>
            <p>{user.email || user.phone || 'Kuberix Ledger Member'}</p>
            <div className="profile-status-badges">
              {user.email_verified && !user.pending_email ? (
                <span className="status-chip verified">
                  <CheckCircle2 size={12} />
                  <span>Email Verified</span>
                </span>
              ) : (
                <span className="status-chip pending">
                  <MailCheck size={12} />
                  <span>
                    {user.pending_email ? `Verify ${user.pending_email}` : 'Email Unverified'}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="profile-photo-actions">
          <label className="ghost-pill-btn">
            <Camera size={14} />
            <span>Change Photo</span>
            <input type="file" accept="image/*" onChange={(e) => void handlePhotoUpload(e)} hidden />
          </label>
          {profilePhoto && (
            <button type="button" className="ghost-pill-btn danger" onClick={() => void handleRemovePhoto()}>
              Remove Photo
            </button>
          )}
        </div>
      </section>

      {needsEmailVerification && (
        <section className="section-card verify-email-card">
          <div className="section-head-row">
            <h2>Verify Your Email</h2>
            <span className="muted-tag">Identity Protection</span>
          </div>
          <p className="profile-helper-text">
            {user.pending_email
              ? `Confirm ownership of ${user.pending_email} with a 6-digit code to switch your login email.`
              : `Verify ${user.email} to protect password recovery and account ownership.`}
          </p>
          {verifyingStep === 'idle' ? (
            <button
              type="button"
              className="primary-action-btn"
              disabled={verifyBusy}
              onClick={() => void handleRequestVerifyCode()}
            >
              {verifyBusy ? 'Sending code...' : 'Send 6-Digit Verification Code'}
            </button>
          ) : (
            <form className="modal-body-stack" onSubmit={(e) => void handleConfirmVerifyCode(e)}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="ledger-input"
                placeholder="Enter 6-digit code"
                value={verifyOtp}
                onChange={(e) => setVerifyOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
              <div className="modal-actions-dual">
                <button type="submit" className="primary-action-btn" disabled={verifyBusy}>
                  {verifyBusy ? 'Verifying...' : 'Confirm Code'}
                </button>
                <button
                  type="button"
                  className="secondary-action-btn"
                  disabled={verifyBusy}
                  onClick={() => void handleRequestVerifyCode()}
                >
                  Resend
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <div className="desktop-two-col">
        <section className="section-card">
          <div className="section-head-row">
            <h2>Account Details</h2>
          </div>
          <form className="modal-body-stack" onSubmit={(e) => void handleSaveProfile(e)}>
            <label className="field-label">
              <span>Full Name</span>
              <input
                type="text"
                className="ledger-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="field-label">
              <span>Email Address</span>
              <input
                type="email"
                className="ledger-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Phone Number</span>
              <input
                type="tel"
                className="ledger-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
            <button type="submit" className="primary-action-btn" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </section>

        <section className="section-card">
          <div className="section-head-row">
            <h2>Change Password</h2>
            <KeyRound size={15} />
          </div>
          <form className="modal-body-stack" onSubmit={(e) => void handleChangePassword(e)}>
            <label className="field-label">
              <span>Current Password</span>
              <input
                type="password"
                className="ledger-input"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label className="field-label">
              <span>New Password</span>
              <input
                type="password"
                className="ledger-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8–64 chars, letter, number & symbol"
                autoComplete="new-password"
                required
              />
            </label>
            <label className="field-label">
              <span>Confirm New Password</span>
              <input
                type="password"
                className="ledger-input"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <button type="submit" className="primary-action-btn" disabled={savingPassword}>
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </section>
      </div>

      <section className="section-card">
        <div className="section-head-row">
          <h2>Data, Privacy &amp; Sessions</h2>
        </div>
        <div className="profile-actions-grid">
          <button
            type="button"
            className="secondary-action-btn"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
          >
            <Download size={15} />
            <span>{exportingCsv ? 'Exporting CSV...' : 'Export Full History CSV'}</span>
          </button>
          <button
            type="button"
            className="secondary-action-btn"
            disabled={exportingJson}
            onClick={() => void handleExportJson()}
          >
            <Download size={15} />
            <span>{exportingJson ? 'Exporting JSON...' : 'Download JSON Backup'}</span>
          </button>
          <button type="button" className="secondary-action-btn" onClick={onOpenTerms}>
            <FileText size={15} />
            <span>Terms &amp; Privacy Notice</span>
          </button>
          <button
            type="button"
            className="secondary-action-btn"
            disabled={revokingAll}
            onClick={() => void handleRevokeAllSessions()}
          >
            <ShieldAlert size={15} />
            <span>{revokingAll ? 'Signing out...' : 'Sign Out All Devices'}</span>
          </button>
          <button type="button" className="secondary-action-btn" onClick={onLogout}>
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>

        <div className="danger-zone-box">
          {!showDeleteConfirm ? (
            <button
              type="button"
              className="danger-outline-btn"
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 size={15} />
              <span>Delete Account Permanently</span>
            </button>
          ) : (
            <form className="modal-body-stack" onSubmit={(e) => void handleDeleteAccount(e)}>
              <p className="profile-helper-text">
                This permanently deletes your account, transactions, budgets, holdings, watchlist,
                and Auto-Track history. Enter your password to confirm.
              </p>
              <input
                type="password"
                className="ledger-input"
                placeholder="Confirm your password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
              />
              <div className="modal-actions-dual">
                <button type="submit" className="danger-solid-btn" disabled={deleting}>
                  {deleting ? 'Deleting...' : 'Confirm Permanent Delete'}
                </button>
                <button
                  type="button"
                  className="secondary-action-btn"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletePassword('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      <button type="button" className="back-dashboard-btn" onClick={onBackHome}>
        Back to Home
      </button>
    </div>
  );
};

export default ProfileView;
