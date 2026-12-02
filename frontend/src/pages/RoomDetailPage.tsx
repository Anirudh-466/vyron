import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  PhoneCall,
  Settings,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import type { PublicProfile, VyronRoom } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { ChatThread } from '@/components/chat/ChatThread';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';
import { getBackendModeSync, isLocalhostOrigin } from '@/services/backendMode';
import { getSocket } from '@/services/socket';

export const RoomDetailPage: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const { activeCall, joinRoomCall, endCall } = useCall();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [room, setRoom] = useState<VyronRoom | null>(null);
  const roomRef = useRef<VyronRoom | null>(null);
  roomRef.current = room;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joinPrompt, setJoinPrompt] = useState<{
    id: string;
    roomCode: string;
    name: string;
    description: string;
    isPrivate: boolean;
    requiresPasscode: boolean;
    participantCount: number;
    maxParticipants: number;
  } | null>(null);
  const [joinPasscode, setJoinPasscode] = useState('');
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [inviteIds, setInviteIds] = useState<string[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPrivate, setEditPrivate] = useState(false);
  const [editPasscode, setEditPasscode] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const applyLoadedRoom = useCallback((loaded: VyronRoom) => {
    setRoom(loaded);
    setJoinPrompt(null);
    setError(null);
    setEditName(loaded.name);
    setEditDesc(loaded.description);
    setEditPrivate(loaded.isPrivate);
    getSocket()?.emit('channel:join', {
      roomId: loaded.id,
      conversationId: loaded.conversationId,
    });
  }, []);

  const loadRoom = useCallback(async () => {
    if (!roomId) return;
    try {
      const res = await api.getRoom(roomId);
      const isParticipant = user
        ? res.room.participants.some((p) => p.userId === user.id)
        : true;

      if (!isParticipant && user) {
        if (!res.room.hasPasscode) {
          const joined = await api.joinRoom({ roomCode: res.room.roomCode });
          applyLoadedRoom(joined.room);
          return;
        }
        setRoom(null);
        setError(null);
        setJoinPrompt({
          id: res.room.id,
          roomCode: res.room.roomCode,
          name: res.room.name,
          description: res.room.description,
          isPrivate: res.room.isPrivate,
          requiresPasscode: true,
          participantCount: res.room.participants.length,
          maxParticipants: res.room.maxParticipants,
        });
        return;
      }

      applyLoadedRoom(res.room);
    } catch (err) {
      // If user opened /app/rooms/:roomId directly without joining yet, look up the room
      // and offer a direct join prompt instead of showing "Room unavailable".
      try {
        const lookup = await api.lookupRoom(roomId);
        setRoom(null);
        setError(null);
        setJoinPrompt(lookup.preview);
      } catch (lookupErr) {
        setRoom(null);
        setJoinPrompt(null);
        const rawMsg =
          (lookupErr instanceof Error ? lookupErr.message : '') ||
          (err instanceof Error ? err.message : 'Unable to load room.');
        const hint =
          getBackendModeSync() === 'browser' && !isLocalhostOrigin()
            ? ' (This deployment has no shared backend/Supabase connected — rooms only exist in the browser where they were created.)'
            : '';
        setError(`${rawMsg}${hint}`);
      }
    } finally {
      setLoading(false);
    }
  }, [roomId, user, applyLoadedRoom]);

  const handleJoinFromDetail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinPrompt) return;
    setJoiningRoom(true);
    setJoinError(null);
    try {
      const res = await api.joinRoom({
        roomCode: joinPrompt.roomCode,
        passcode: joinPasscode.trim() || undefined,
      });
      setJoinPasscode('');
      applyLoadedRoom(res.room);
      showToast(`Joined ${res.room.name}`, { type: 'success' });
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setJoiningRoom(false);
    }
  };

  useEffect(() => {
    loadRoom();
    const socket = getSocket();
    if (!socket) return;

    const onUpdated = (updated: VyronRoom) => {
      const currentId = roomRef.current?.id;
      const matches =
        (currentId && updated.id === currentId) ||
        updated.id === roomId ||
        updated.roomCode.toUpperCase() === (roomId || '').toUpperCase();
      if (matches) setRoom(updated);
    };
    const onKicked = (payload: { roomId: string; roomName: string }) => {
      const currentId = roomRef.current?.id;
      if ((currentId && payload.roomId === currentId) || payload.roomId === roomId) {
        showToast(`Removed from ${payload.roomName}`, { type: 'info' });
        navigate('/app/rooms');
      }
    };

    socket.on('room:updated', onUpdated);
    socket.on('room:kicked', onKicked);
    socket.on('room:call-peer-joined', loadRoom);
    socket.on('room:call-peer-left', loadRoom);

    return () => {
      socket.off('room:updated', onUpdated);
      socket.off('room:kicked', onKicked);
      socket.off('room:call-peer-joined', loadRoom);
      socket.off('room:call-peer-left', loadRoom);
    };
  }, [roomId, loadRoom, navigate, showToast]);

  const openInviteModal = async () => {
    setInviteOpen(true);
    try {
      const res = await api.getFriends();
      setFriends(res.friends);
    } catch {
      // Ignore
    }
  };

  const handleSendInvites = async () => {
    if (!room || inviteIds.length === 0) return;
    try {
      await api.inviteToRoom(room.id, inviteIds);
      showToast(`Invited ${inviteIds.length} friend(s)`, { type: 'success' });
      setInviteIds([]);
      setInviteOpen(false);
    } catch (err) {
      showToast('Failed to send invitations', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    setSavingSettings(true);
    try {
      const res = await api.updateRoom(room.id, {
        name: editName,
        description: editDesc,
        isPrivate: editPrivate,
        passcode: editPasscode || undefined,
      });
      setRoom(res.room);
      setEditPasscode('');
      setSettingsOpen(false);
      showToast('Room settings updated', { type: 'success' });
    } catch (err) {
      showToast('Could not update room', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCloseRoom = async () => {
    if (!room) return;
    try {
      await api.updateRoom(room.id, { isActive: false });
      showToast('Room closed', { type: 'info' });
      navigate('/app/rooms');
    } catch (err) {
      showToast('Failed to close room', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleLeaveRoom = async () => {
    if (!room) return;
    if (activeCall?.roomId === room.id) {
      endCall();
    }
    await api.leaveRoom(room.id);
    navigate('/app/rooms');
  };

  const handleKick = async (targetUserId: string) => {
    if (!room) return;
    try {
      await api.kickFromRoom(room.id, targetUserId);
      showToast('Member removed from room', { type: 'info' });
      loadRoom();
    } catch (err) {
      showToast('Action failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  if (loading) {
    return (
      <GlassCard className="p-10 text-center text-sm text-vyron-textMuted">
        Connecting to VYRON room...
      </GlassCard>
    );
  }

  if (joinPrompt && user) {
    return (
      <GlassCard glow className="max-w-lg mx-auto p-6 sm:p-8 space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl font-bold text-vyron-text">{joinPrompt.name}</h1>
            <Badge variant={joinPrompt.isPrivate ? 'purple' : 'emerald'}>
              {joinPrompt.isPrivate ? 'Private' : 'Public'}
            </Badge>
          </div>
          {joinPrompt.description && (
            <p className="text-sm text-vyron-textMuted">{joinPrompt.description}</p>
          )}
          <p className="text-xs text-vyron-textMuted">
            {joinPrompt.participantCount}/{joinPrompt.maxParticipants} members •{' '}
            <span className="font-mono text-cyan-400">{joinPrompt.roomCode}</span>
          </p>
        </div>

        <form onSubmit={handleJoinFromDetail} className="space-y-4">
          {joinPrompt.requiresPasscode && (
            <Input
              label="Room Passcode Required"
              type="password"
              placeholder="Enter private room passcode"
              value={joinPasscode}
              onChange={(e) => setJoinPasscode(e.target.value)}
              leftIcon={<KeyRound className="w-4 h-4" />}
              required
            />
          )}

          {joinError && (
            <div className="rounded-2xl bg-rose-500/15 border border-rose-500/40 px-4 py-2.5 text-xs font-medium text-rose-300">
              {joinError}
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button type="submit" loading={joiningRoom} className="flex-1">
              Join &amp; Enter Room
            </Button>
            <Button type="button" variant="secondary" onClick={() => navigate('/app/rooms')}>
              Back to Rooms
            </Button>
          </div>
        </form>
      </GlassCard>
    );
  }

  if (error || !room || !user) {
    return (
      <GlassCard className="p-8 text-center space-y-4">
        <p className="text-rose-400 font-semibold">{error || 'Room unavailable'}</p>
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            onClick={() => {
              setLoading(true);
              setError(null);
              loadRoom();
            }}
          >
            Retry
          </Button>
          <Button onClick={() => navigate('/app/rooms')}>Back to Rooms</Button>
        </div>
      </GlassCard>
    );
  }

  const isOwner = room.ownerId === user.id;
  const inThisRoomCall = activeCall?.mode === 'room' && activeCall.roomId === room.id;
  const inviteLink = `${window.location.origin}/join/${room.roomCode}`;

  const membersForChat = room.participants.map((p) => ({
    userId: p.userId,
    role: p.role === 'owner' ? ('owner' as const) : ('member' as const),
    lastReadAt: null,
    profile: p.profile,
  }));

  return (
    <div className="space-y-4 h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-3rem)] flex flex-col min-h-[560px]">
      {/* Room Header */}
      <GlassCard className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            onClick={() => navigate('/app/rooms')}
            className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold text-vyron-text truncate">
                {room.name}
              </h1>
              <Badge variant={room.isPrivate ? 'purple' : 'emerald'}>
                {room.isPrivate ? (
                  <>
                    <Lock className="w-3 h-3" /> Private
                  </>
                ) : (
                  'Public'
                )}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-xs">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(room.roomCode).catch(() => {});
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1800);
                }}
                className="inline-flex items-center gap-1 font-mono font-semibold text-cyan-400 hover:underline cursor-pointer"
              >
                {room.roomCode}
                {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(inviteLink).catch(() => {});
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 1800);
                }}
                className="inline-flex items-center gap-1 text-vyron-textMuted hover:text-vyron-text cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                {copiedLink ? 'Invite Link Copied!' : 'Copy Invite Link'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!inThisRoomCall ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<PhoneCall className="w-4 h-4 text-emerald-400" />}
                onClick={() => joinRoomCall(room.id, room.name, false)}
              >
                Join Audio
              </Button>
              <Button
                size="sm"
                leftIcon={<Video className="w-4 h-4" />}
                onClick={() => joinRoomCall(room.id, room.name, true)}
              >
                Join Video
              </Button>
            </>
          ) : (
            <Button size="sm" variant="danger" onClick={endCall}>
              Leave Voice/Video
            </Button>
          )}

          <Button
            size="sm"
            variant="outline"
            leftIcon={<UserPlus className="w-4 h-4" />}
            onClick={openInviteModal}
          >
            Invite
          </Button>

          {isOwner && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSettingsOpen(true)}
              title="Room settings"
            >
              <Settings className="w-4 h-4" />
            </Button>
          )}

          <Button
            size="sm"
            variant="ghost"
            className="text-rose-400"
            onClick={handleLeaveRoom}
            leftIcon={<LogOut className="w-4 h-4" />}
          >
            Leave
          </Button>
        </div>
      </GlassCard>

      {/* Main Split: Real-Time Room Chat + Participants */}
      <div className="flex-1 min-h-0 grid lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-8 flex flex-col overflow-hidden min-h-[340px]">
          <div className="px-4 py-3 border-b border-vyron-border flex items-center justify-between">
            <span className="font-display text-sm font-bold text-vyron-text">Room Live Chat</span>
            <Badge variant="cyan">
              {room.participants.filter((p) => p.inCall).length} in voice/video
            </Badge>
          </div>
          <div className="flex-1 min-h-0">
            <ChatThread
              conversationId={room.conversationId}
              currentUserId={user.id}
              members={membersForChat}
            />
          </div>
        </GlassCard>

        <GlassCard className="lg:col-span-4 p-4 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-bold text-sm text-vyron-text flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400" />
              Participants ({room.participants.length})
            </h2>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2">
            {room.participants.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl p-3 bg-[var(--vyron-bg-secondary)]/75 border border-vyron-border flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    src={resolveMediaUrl(p.profile.avatarUrl)}
                    name={p.profile.displayName}
                    size="sm"
                    status={p.profile.status}
                    showStatus
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-vyron-text truncate">
                        {p.profile.displayName}
                      </p>
                      {p.role === 'owner' && (
                        <span title="Room Owner">
                          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-vyron-textMuted truncate">
                      {p.inCall ? 'In live call' : `@${p.profile.username}`}
                    </p>
                  </div>
                </div>

                {isOwner && p.userId !== user.id && (
                  <button
                    onClick={() => handleKick(p.userId)}
                    title="Remove from room"
                    className="p-1.5 rounded-lg hover:bg-rose-500/15 text-vyron-textMuted hover:text-rose-400 cursor-pointer"
                  >
                    <UserMinus className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Invite Friends Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite to Room"
        subtitle={`Share ${room.roomCode} or send an instant notification`}
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border p-3 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-cyan-400 truncate">{inviteLink}</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(inviteLink).catch(() => {});
                showToast('Invitation link copied', { type: 'success' });
              }}
            >
              Copy Link
            </Button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {friends.length === 0 ? (
              <p className="text-xs text-vyron-textMuted">No friends to invite yet.</p>
            ) : (
              friends.map((f) => {
                const checked = inviteIds.includes(f.id);
                return (
                  <label
                    key={f.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={resolveMediaUrl(f.avatarUrl)} name={f.displayName} size="xs" />
                      <span className="text-sm font-medium text-vyron-text">{f.displayName}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setInviteIds((prev) =>
                          checked ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                        )
                      }
                      className="w-4 h-4 accent-purple-500"
                    />
                  </label>
                );
              })
            )}
          </div>

          <Button
            className="w-full"
            disabled={inviteIds.length === 0}
            onClick={handleSendInvites}
          >
            Send Invitations
          </Button>
        </div>
      </Modal>

      {/* Room Settings Modal (Owner) */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Room Settings"
        subtitle="Manage privacy, passcode, and room status"
      >
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <Input
            label="Room Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />
          <Input
            label="Description"
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
          />
          <label className="flex items-center justify-between p-3 rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer">
            <span className="text-sm font-semibold text-vyron-text">Private Room</span>
            <input
              type="checkbox"
              checked={editPrivate}
              onChange={(e) => setEditPrivate(e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
          </label>
          <Input
            label="Set New Passcode (optional)"
            type="password"
            placeholder="Leave blank to keep existing"
            value={editPasscode}
            onChange={(e) => setEditPasscode(e.target.value)}
          />
          <div className="flex items-center gap-3">
            <Button type="submit" loading={savingSettings} className="flex-1">
              Save Changes
            </Button>
            <Button type="button" variant="danger" onClick={handleCloseRoom}>
              Close Room
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
