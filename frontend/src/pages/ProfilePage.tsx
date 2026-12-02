import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Check, Copy, Save, Settings, Users } from 'lucide-react';
import type { PresenceStatus, PublicProfile } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';

export const ProfilePage: React.FC = () => {
  const { user, updateProfile } = useAuth();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [status, setStatus] = useState<PresenceStatus>(user?.status || 'online');
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setUsername(user.username);
      setBio(user.bio);
      setStatus(user.status);
    }
  }, [user]);

  useEffect(() => {
    api
      .getFriends()
      .then((res) => setFriends(res.friends))
      .catch(() => {});
  }, []);

  if (!user) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const uploaded = await api.uploadFile(file);
      await updateProfile({ avatarUrl: uploaded.fileUrl });
      showToast('Profile picture updated', { type: 'success' });
    } catch (err) {
      showToast('Avatar upload failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ displayName, username, bio, status });
      showToast('Profile saved', { type: 'success' });
    } catch (err) {
      showToast('Could not update profile', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">
            My Profile
          </h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Customize your public VYRON identity and presence
          </p>
        </div>
        <Link to="/app/settings">
          <Button variant="secondary" size="sm" leftIcon={<Settings className="w-4 h-4" />}>
            Account Settings
          </Button>
        </Link>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Identity Summary Card */}
        <GlassCard glow className="lg:col-span-5 p-6 flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <Avatar
              src={resolveMediaUrl(user.avatarUrl)}
              name={user.displayName}
              size="xl"
              status={status}
              showStatus
              className="!w-24 !h-24 !text-3xl"
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileRef.current?.click()}
              className="absolute -bottom-1 -right-1 p-2 rounded-xl vyron-gradient-bg text-white shadow-glow cursor-pointer"
              title="Upload profile picture"
            >
              <Camera className="w-4 h-4" />
            </button>
          </div>

          <div>
            <h2 className="font-display text-xl font-bold text-vyron-text">{user.displayName}</h2>
            <p className="text-sm text-vyron-textMuted">@{user.username}</p>
          </div>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(user.vyronId).catch(() => {});
              setCopiedId(true);
              setTimeout(() => setCopiedId(false), 1800);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--vyron-bg-secondary)] border border-vyron-border font-mono text-xs font-bold text-cyan-400 cursor-pointer"
          >
            {user.vyronId}
            {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <p className="text-xs text-vyron-textMuted leading-relaxed">
            {user.bio || 'Add a short bio so friends know what you are building or exploring.'}
          </p>

          <div className="w-full pt-4 border-t border-vyron-border flex items-center justify-around text-center">
            <div>
              <p className="font-display text-xl font-bold text-vyron-text">{friends.length}</p>
              <p className="text-xs text-vyron-textMuted">Friends</p>
            </div>
            <div>
              <p className="font-display text-xl font-bold text-vyron-text capitalize">{status}</p>
              <p className="text-xs text-vyron-textMuted">Status</p>
            </div>
          </div>
        </GlassCard>

        {/* Edit Profile Form */}
        <GlassCard className="lg:col-span-7 p-6">
          <form onSubmit={handleSave} className="space-y-4">
            <h3 className="font-display text-lg font-bold text-vyron-text">Edit Details</h3>

            <Input
              label="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />

            <Input
              label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
              required
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-vyron-textMuted">
                Bio
              </label>
              <textarea
                rows={3}
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell your connections about yourself..."
                className="w-full rounded-xl bg-[var(--vyron-input-bg)] border border-vyron-border focus:border-cyan-400/70 text-vyron-text placeholder:text-vyron-textMuted/60 text-sm p-3 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-vyron-textMuted">
                Presence Status
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['online', 'idle', 'dnd', 'offline'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(s)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold capitalize border cursor-pointer transition-all ${
                      status === s
                        ? 'vyron-gradient-bg text-white border-transparent shadow-glow'
                        : 'bg-[var(--vyron-bg-secondary)] border-vyron-border text-vyron-textMuted'
                    }`}
                  >
                    {s === 'dnd' ? 'Do Not Disturb' : s}
                  </button>
                ))}
              </div>
            </div>

            <Button type="submit" loading={saving} leftIcon={<Save className="w-4 h-4" />}>
              Save Profile Changes
            </Button>
          </form>
        </GlassCard>
      </div>

      {/* Friends List Preview */}
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold text-vyron-text flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400" />
            Connections ({friends.length})
          </h3>
          <Link to="/app/friends" className="text-xs font-semibold text-cyan-400 hover:underline">
            View All
          </Link>
        </div>
        {friends.length === 0 ? (
          <p className="text-sm text-vyron-textMuted">No connections yet.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {friends.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border"
              >
                <Avatar
                  src={resolveMediaUrl(f.avatarUrl)}
                  name={f.displayName}
                  size="xs"
                  status={f.status}
                  showStatus
                />
                <span className="text-xs font-semibold text-vyron-text">{f.displayName}</span>
                <Badge variant="neutral" className="font-mono">
                  {f.vyronId}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
