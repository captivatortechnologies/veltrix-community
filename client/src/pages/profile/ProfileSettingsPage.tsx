import React, { useState, useEffect } from 'react';
import { User, Lock, Bell, Save, Check } from 'lucide-react';
import { getSettings, updateSettings, UserSettings } from '../../services/profileService';
import { changePassword } from '../../services/authService';
import { TwoFactorSection } from './TwoFactorSection';

const ProfileSettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [retry, setRetry] = useState(0);
  const [saved, setSaved] = useState<UserSettings['notifications']>();
  const [saving, setSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    let active = true;
    setError(null);
    const fetchSettings = async () => {
      setIsLoading(true);
      try {
        const settingsData = await getSettings();
        if (!active) return;
        setSaved(settingsData.notifications);
        setSettings(settingsData);
      } catch (err) {
        console.error('Error fetching settings:', err);
        if (active) setError('Failed to load settings. Please try again later.');
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void fetchSettings();
    return () => { active = false; };
  }, [retry]);

  const handleNotificationChange = (type: 'email' | 'browser' | 'mobile') => {
    if (!settings) return;

    setSuccessMessage(null);
    setError(null);
    setSettings({
      ...settings,
      notifications: {
        ...settings.notifications,
        [type]: !settings.notifications[type]
      }
    });
  };

  // 2FA state is server-owned and only changes through the code-verified
  // /auth/2fa/* endpoints (see TwoFactorSection) — this merely syncs the
  // local copy after the section reports a change.
  const handleTwoFactorStatusChange = (enabled: boolean) => {
    setSettings((prev) => (prev ? { ...prev, twoFactorEnabled: enabled } : prev));
  };

  const handleSaveSettings = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await updateSettings({ notifications: settings.notifications });
      setSaved(settings.notifications);
      setSuccessMessage('Notification preferences saved.');
    } catch {
      setError('Could not save preferences. Your changes are still here. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPassword) return;

    // Reset messages
    setPasswordError(null);
    setPasswordSuccess(null);

    // Validate passwords
    if (!currentPassword) {
      setPasswordError('Current password is required');
      return;
    }

    if (!newPassword) {
      setPasswordError('New password is required');
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match');
      return;
    }

    setChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);

      setPasswordSuccess('Password changed successfully!');

      // Clear form
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      console.error('Error changing password:', err);
      setPasswordError('Failed to change password. Please try again.');
    } finally {
      setChangingPassword(false);
    }
  };

  if (isLoading) return <p role="status">Loading account settings…</p>;
  if (!settings) return (
    <div role="alert" className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface-raised p-5">
      {error || 'Could not load account settings.'}
      <button type="button" className="min-h-10 px-3 font-medium underline" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>
  );

  const channels = ['email', 'browser', 'mobile'] as const;
  const dirty = channels.some(channel => saved?.[channel] !== settings.notifications[channel]);
  const card = 'min-w-0 scroll-mt-20 rounded-xl border border-border bg-surface-raised p-4 shadow-sm sm:p-6';
  const link = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover';

  return (
    <div className="mx-auto max-w-6xl space-y-5 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Account Settings</h1>
          <p className="mt-1 text-sm text-content-secondary">Manage sign-in security and notification preferences.</p>
        </div>
        <nav aria-label="Account shortcuts" className="flex flex-wrap gap-2">
          <a href="/profile" className={link}><User size={16} aria-hidden />Profile</a>
          <a href="#change-password" className={link}><Lock size={16} aria-hidden />Password</a>
          <a href="#notification-preferences" className={link}><Bell size={16} aria-hidden />Notifications</a>
        </nav>
      </header>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <section className={card}>
            <h2 className="mb-4 text-lg font-semibold">Security Settings</h2>
            <TwoFactorSection enabled={settings.twoFactorEnabled} onStatusChange={handleTwoFactorStatusChange} />
          </section>
          <section className={card} id="notification-preferences">
            <h2 className="text-lg font-semibold">Notification Preferences</h2>
            <p className="mt-2 text-sm text-content-secondary">Your choices are saved to your account, but they are not used to deliver notifications yet.</p>
            <div className="my-4 divide-y divide-border border-y border-border">
              {channels.map(channel => (
                <label key={channel} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
                  {{ email: 'Email notifications', browser: 'Browser notifications', mobile: 'Mobile notifications' }[channel]}
                  <input type="checkbox" className="h-5 w-5 accent-primary" disabled={saving}
                    checked={settings.notifications[channel]} onChange={() => handleNotificationChange(channel)} />
                </label>
              ))}
            </div>
            {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span role="status" className="text-sm text-content-secondary">{dirty ? 'Unsaved changes' : successMessage}</span>
              <button type="button" onClick={handleSaveSettings} disabled={!dirty || saving}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
                <Save size={16} aria-hidden />{saving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </section>
        </div>
        <section className={card} id="change-password">
          <h2 className="mb-4 text-lg font-semibold">Change Password</h2>
          {passwordSuccess && <p role="status" className="mb-4 flex items-center gap-2 text-sm text-success"><Check size={16} aria-hidden />{passwordSuccess}</p>}
          {passwordError && <p role="alert" className="mb-4 text-sm text-danger">{passwordError}</p>}
          <form onSubmit={handlePasswordChange} onChange={() => { setPasswordSuccess(null); setPasswordError(null); }}>
            <div className="mb-4">
              <label htmlFor="current-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Current Password
              </label>
              <input
                id="current-password" autoComplete="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="block w-full min-h-11 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm placeholder-gray-400 dark:placeholder-gray-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-amber-500 focus:border-amber-500"
              />
            </div>

            <div className="mb-4">
              <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                New Password
              </label>
              <input
                id="new-password" autoComplete="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="block w-full min-h-11 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm placeholder-gray-400 dark:placeholder-gray-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-amber-500 focus:border-amber-500"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Password must be at least 8 characters long
              </p>
            </div>

            <div className="mb-6">
              <label htmlFor="confirm-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Confirm New Password
              </label>
              <input
                id="confirm-password" autoComplete="new-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="block w-full min-h-11 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm placeholder-gray-400 dark:placeholder-gray-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-amber-500 focus:border-amber-500"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="bg-amber-500 text-amber-950 hover:bg-amber-600 px-4 py-2 rounded-md flex items-center"
                disabled={changingPassword}
              >
                <Lock size={16} className="mr-2" />
                {changingPassword ? 'Changing…' : 'Change Password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

export default ProfileSettingsPage;
