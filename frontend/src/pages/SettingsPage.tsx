import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Camera,
  Headphones,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Sparkles,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { PublicProfile } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Avatar } from '@/components/ui/Avatar';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';

export const SettingsPage: React.FC = () => {
  const { user, updateProfile, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [blockedUsers, setBlockedUsers] = useState<PublicProfile[]>([]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadBlocked = () => {
    api
      .getBlockedUsers()
      .then((res) => setBlockedUsers(res.blockedUsers))
      .catch(() => {});
  };

  const enumerateMediaDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    loadBlocked();
    enumerateMediaDevices();
  }, []);

  if (!user) return null;

  const handleThemeChange = async (next: 'void' | 'aurora') => {
    setTheme(next);
    try {
      await updateProfile({ themePreference: next });
      showToast(`Theme switched to ${next.toUpperCase()}`, { type: 'success' });
    } catch {
      // Local theme still applied
    }
  };

  const handlePrivacyToggle = async (
    key: keyof typeof user.privacySettings,
    value: boolean | string
  ) => {
    try {
      await updateProfile({
        privacySettings: { ...user.privacySettings, [key]: value },
      });
      showToast('Privacy setting updated', { type: 'success' });
    } catch (err) {
      showToast('Update failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleNotificationToggle = async (
    key: keyof typeof user.notificationSettings,
    value: boolean
  ) => {
    try {
      await updateProfile({
        notificationSettings: { ...user.notificationSettings, [key]: value },
      });
      showToast('Notification preference updated', { type: 'success' });
    } catch {
      // Ignore
    }
  };

  const handleCallPrefChange = async (
    key: keyof typeof user.callPreferences,
    value: string | boolean
  ) => {
    try {
      await updateProfile({
        callPreferences: { ...user.callPreferences, [key]: value },
      });
      showToast('Call preference saved', { type: 'success' });
    } catch {
      // Ignore
    }
  };

  const handleUnblock = async (id: string) => {
    try {
      await api.unblockUser(id);
      loadBlocked();
      showToast('User unblocked', { type: 'info' });
    } catch {
      // Ignore
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPass(true);
    try {
      const res = await api.changePassword({ currentPassword, newPassword });
      showToast(res.message, { type: 'success' });
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      showToast('Password change failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setChangingPass(false);
    }
  };

  const audioInputs = devices.filter((d) => d.kind === 'audioinput');
  const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
  const videoInputs = devices.filter((d) => d.kind === 'videoinput');

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">Settings</h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Themes, privacy, notifications, audio/video hardware, and security
          </p>
        </div>
        <Link to="/app/profile">
          <Button variant="secondary" size="sm">
            Edit Profile
          </Button>
        </Link>
      </div>

      {/* Theme Selector */}
      <GlassCard className="p-6 space-y-4">
        <h2 className="font-display text-lg font-bold text-vyron-text">Visual Theme</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <button
            onClick={() => handleThemeChange('void')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer bg-[#070916] text-white ${
              theme === 'void'
                ? 'border-purple-500 ring-2 ring-purple-500/30 shadow-glow'
                : 'border-white/10 opacity-80'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <Moon className="w-5 h-5 text-purple-400" />
              {theme === 'void' && <span className="text-xs font-bold text-cyan-400">ACTIVE</span>}
            </div>
            <p className="font-display font-bold">VOID (Dark Theme)</p>
            <p className="text-xs text-slate-400 mt-1">
              Deep futuristic midnight interface with purple &amp; neon blue lighting
            </p>
          </button>

          <button
            onClick={() => handleThemeChange('aurora')}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer bg-[#f5f8ff] text-slate-900 ${
              theme === 'aurora'
                ? 'border-cyan-500 ring-2 ring-cyan-500/30 shadow-glow'
                : 'border-indigo-200 opacity-85'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <Sparkles className="w-5 h-5 text-cyan-600" />
              {theme === 'aurora' && (
                <span className="text-xs font-bold text-indigo-600">ACTIVE</span>
              )}
            </div>
            <p className="font-display font-bold">AURORA (Light Theme)</p>
            <p className="text-xs text-slate-600 mt-1">
              Clean, crystal-inspired prism interface with subtle gradients
            </p>
          </button>
        </div>
      </GlassCard>

      {/* Audio, Camera & Call Preferences */}
      <GlassCard className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-vyron-text flex items-center gap-2">
            <Headphones className="w-5 h-5 text-cyan-400" />
            Audio, Camera &amp; Call Preferences
          </h2>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={enumerateMediaDevices}
          >
            Detect Devices
          </Button>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-vyron-textMuted">
              Microphone
            </label>
            <select
              value={user.callPreferences.preferredAudioInput}
              onChange={(e) => handleCallPrefChange('preferredAudioInput', e.target.value)}
              className="w-full rounded-xl bg-[var(--vyron-input-bg)] border border-vyron-border px-3 py-2.5 text-sm text-vyron-text outline-none"
            >
              <option value="">System Default</option>
              {audioInputs.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-vyron-textMuted">
              Speaker / Output
            </label>
            <select
              value={user.callPreferences.preferredAudioOutput}
              onChange={(e) => handleCallPrefChange('preferredAudioOutput', e.target.value)}
              className="w-full rounded-xl bg-[var(--vyron-input-bg)] border border-vyron-border px-3 py-2.5 text-sm text-vyron-text outline-none"
            >
              <option value="">System Default</option>
              {audioOutputs.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Speaker ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-vyron-textMuted flex items-center gap-1">
              <Camera className="w-3.5 h-3.5" /> Camera
            </label>
            <select
              value={user.callPreferences.preferredVideoInput}
              onChange={(e) => handleCallPrefChange('preferredVideoInput', e.target.value)}
              className="w-full rounded-xl bg-[var(--vyron-input-bg)] border border-vyron-border px-3 py-2.5 text-sm text-vyron-text outline-none"
            >
              <option value="">System Default</option>
              {videoInputs.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 pt-2">
          {(
            [
              ['noiseSuppression', 'Noise Suppression'],
              ['echoCancellation', 'Echo Cancellation'],
              ['autoGainControl', 'Auto Gain Control'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer"
            >
              <span className="text-xs font-semibold text-vyron-text">{label}</span>
              <input
                type="checkbox"
                checked={user.callPreferences[key]}
                onChange={(e) => handleCallPrefChange(key, e.target.checked)}
                className="w-4 h-4 accent-purple-500"
              />
            </label>
          ))}
        </div>
      </GlassCard>

      {/* Notifications & Privacy */}
      <div className="grid md:grid-cols-2 gap-6">
        <GlassCard className="p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-vyron-text flex items-center gap-2">
            <Bell className="w-5 h-5 text-purple-400" />
            Notification Preferences
          </h2>
          {(
            [
              ['soundEnabled', 'In-app sound effects'],
              ['desktopNotifications', 'Desktop notifications'],
              ['messagePreviews', 'Show message previews'],
              ['callAlerts', 'Incoming call alerts'],
              ['roomAlerts', 'Room invitation alerts'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer"
            >
              <span className="text-sm text-vyron-text">{label}</span>
              <input
                type="checkbox"
                checked={user.notificationSettings[key]}
                onChange={(e) => handleNotificationToggle(key, e.target.checked)}
                className="w-4 h-4 accent-purple-500"
              />
            </label>
          ))}
        </GlassCard>

        <GlassCard className="p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-vyron-text flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-400" />
            Privacy Settings
          </h2>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer">
            <span className="text-sm text-vyron-text">Show my online status</span>
            <input
              type="checkbox"
              checked={user.privacySettings.showOnlineStatus}
              onChange={(e) => handlePrivacyToggle('showOnlineStatus', e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer">
            <span className="text-sm text-vyron-text">Discoverable by VYR-ID</span>
            <input
              type="checkbox"
              checked={user.privacySettings.searchableById}
              onChange={(e) => handlePrivacyToggle('searchableById', e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
          </label>

          <div className="p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-2">
            <span className="text-sm text-vyron-text">Allow messages from</span>
            <select
              value={user.privacySettings.allowMessagesFrom}
              onChange={(e) => handlePrivacyToggle('allowMessagesFrom', e.target.value)}
              className="rounded-lg bg-[var(--vyron-input-bg)] border border-vyron-border px-2.5 py-1 text-xs text-vyron-text"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends Only</option>
            </select>
          </div>

          <div className="p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-2">
            <span className="text-sm text-vyron-text">Allow calls from</span>
            <select
              value={user.privacySettings.allowCallsFrom}
              onChange={(e) => handlePrivacyToggle('allowCallsFrom', e.target.value)}
              className="rounded-lg bg-[var(--vyron-input-bg)] border border-vyron-border px-2.5 py-1 text-xs text-vyron-text"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends Only</option>
            </select>
          </div>
        </GlassCard>
      </div>

      {/* Blocked Users & Account Security */}
      <div className="grid md:grid-cols-2 gap-6">
        <GlassCard className="p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-vyron-text flex items-center gap-2">
            <UserX className="w-5 h-5 text-rose-400" />
            Blocked Users ({blockedUsers.length})
          </h2>
          {blockedUsers.length === 0 ? (
            <p className="text-sm text-vyron-textMuted">You haven&apos;t blocked any users.</p>
          ) : (
            <div className="space-y-2">
              {blockedUsers.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar src={resolveMediaUrl(b.avatarUrl)} name={b.displayName} size="xs" />
                    <span className="text-sm font-medium text-vyron-text">{b.displayName}</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<UserCheck className="w-3.5 h-3.5" />}
                    onClick={() => handleUnblock(b.id)}
                  >
                    Unblock
                  </Button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-vyron-text flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-amber-400" />
            Account Security
          </h2>
          <form onSubmit={handlePasswordChange} className="space-y-3">
            <Input
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <Input
              label="New Password (8+ chars)"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <div className="flex items-center justify-between gap-3 pt-1">
              <Button type="submit" size="sm" loading={changingPass}>
                Update Password
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                leftIcon={<LogOut className="w-3.5 h-3.5" />}
                onClick={logout}
              >
                Sign Out
              </Button>
            </div>
          </form>
        </GlassCard>
      </div>
    </div>
  );
};
