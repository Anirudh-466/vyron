import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  Globe,
  KeyRound,
  Lock,
  LogIn,
  Plus,
  Radio,
  Users,
} from 'lucide-react';
import type { VyronRoom } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import {
  ensureBackendMode,
  getBackendModeSync,
  isLocalhostOrigin,
  subscribeBackendMode,
  type BackendMode,
} from '@/services/backendMode';
import { getSocket } from '@/services/socket';
import { extractRoomIdentifier } from '@/utils/roomCode';

export const RoomsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [rooms, setRooms] = useState<VyronRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendMode, setBackendMode] = useState<BackendMode>(() => getBackendModeSync());

  // Create Room State
  const [createOpen, setCreateOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<VyronRoom | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Join Room State
  const [joinInput, setJoinInput] = useState(searchParams.get('join') || '');
  const [joinPasscode, setJoinPasscode] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupPreview, setLookupPreview] = useState<{
    id: string;
    roomCode: string;
    name: string;
    description: string;
    isPrivate: boolean;
    requiresPasscode: boolean;
    alreadyMember: boolean;
    participantCount: number;
    maxParticipants: number;
  } | null>(null);
  const [validating, setValidating] = useState(false);
  const [joining, setJoining] = useState(false);

  const loadRooms = useCallback(async () => {
    try {
      const res = await api.getRooms();
      setRooms(res.rooms);
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    ensureBackendMode().then(setBackendMode);
    return subscribeBackendMode(setBackendMode);
  }, []);

  useEffect(() => {
    loadRooms();
    const socket = getSocket();
    if (!socket) return;
    socket.on('room:created', loadRooms);
    socket.on('room:updated', loadRooms);
    return () => {
      socket.off('room:created', loadRooms);
      socket.off('room:updated', loadRooms);
    };
  }, [loadRooms]);

  const formatRoomError = useCallback(
    (err: unknown, fallback: string) => {
      const msg = err instanceof Error ? err.message : fallback;
      if (
        backendMode === 'browser' &&
        !isLocalhostOrigin() &&
        /invalid|not found|no vyron room/i.test(msg)
      ) {
        return `${msg} (This deployment has no shared backend/Supabase connected — rooms only exist in the browser where they were created.)`;
      }
      return msg;
    },
    [backendMode]
  );

  const handleValidateCode = useCallback(
    async (rawOverride?: string, preserveError = false, autoEnterIfOpen = false) => {
      const code = extractRoomIdentifier(rawOverride ?? joinInput);
      if (!code) {
        setLookupError('Please enter or paste a Room ID.');
        setLookupPreview(null);
        return;
      }
      setValidating(true);
      if (!preserveError) setLookupError(null);
      try {
        const res = await api.lookupRoom(code);
        setLookupPreview(res.preview);
        if (autoEnterIfOpen && !res.preview.requiresPasscode) {
          setJoining(true);
          try {
            const joined = await api.joinRoom({ roomCode: res.preview.roomCode });
            showToast(`Joined ${joined.room.name}`, { type: 'success' });
            navigate(`/app/rooms/${joined.room.id}`, { replace: true });
            return;
          } catch (joinErr) {
            setLookupError(formatRoomError(joinErr, 'Unable to join room.'));
          } finally {
            setJoining(false);
          }
        }
      } catch (err) {
        setLookupPreview(null);
        if (!preserveError) {
          setLookupError(formatRoomError(err, 'Room could not be verified.'));
        }
      } finally {
        setValidating(false);
      }
    },
    [joinInput, formatRoomError, navigate, showToast]
  );

  // Auto-lookup (and auto-enter if no passcode) when ?join=CODE is present
  useEffect(() => {
    const paramCode = searchParams.get('join');
    if (paramCode) {
      setJoinInput(paramCode);
      handleValidateCode(paramCode, false, true);
    }
  }, [searchParams]);

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractRoomIdentifier(joinInput) || lookupPreview?.roomCode || '';
    if (!code) {
      setLookupError('Please enter a valid Room ID.');
      return;
    }
    setJoining(true);
    setLookupError(null);
    try {
      const res = await api.joinRoom({
        roomCode: lookupPreview?.roomCode || code,
        passcode: joinPasscode.trim() || undefined,
      });
      showToast(`Joined ${res.room.name}`, { type: 'success' });
      navigate(`/app/rooms/${res.room.id}`);
    } catch (err) {
      setLookupError(formatRoomError(err, 'Unable to join room.'));
      if (!lookupPreview) {
        handleValidateCode(code, true);
      }
    } finally {
      setJoining(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.createRoom({
        name: roomName,
        description: roomDesc,
        isPrivate,
        passcode: passcode || undefined,
      });
      setCreatedRoom(res.room);
      setRoomName('');
      setRoomDesc('');
      setPasscode('');
      loadRooms();
      showToast('VYRON Room created!', { description: res.room.roomCode, type: 'success' });
    } catch (err) {
      showToast('Failed to create room', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const getInviteLink = (roomCode: string) =>
    `${window.location.origin}/join/${roomCode}`;

  const copyRoomId = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const copyInviteLink = (code: string) => {
    navigator.clipboard?.writeText(getInviteLink(code)).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">
            VYRON Rooms
          </h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Create private or public spaces with live group chat, audio, and HD video
          </p>
        </div>
        <Button
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setCreatedRoom(null);
            setCreateOpen(true);
          }}
        >
          Create Room
        </Button>
      </div>

      {backendMode === 'browser' && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Same-Browser Mode Active:</strong> No shared backend is connected on this{' '}
              {isLocalhostOrigin() ? 'page' : 'deployment'}, so rooms only work inside this
              browser. To let users join rooms across different devices, deploy with the Node
              server (or set <code className="font-mono">VITE_API_URL</code> /{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> +{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>).
            </span>
          </div>
        )}

      {/* Two-Card Action Row: Create Room + Join Room */}
      <div className="grid lg:grid-cols-12 gap-6">
        <GlassCard glow className="lg:col-span-7 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl vyron-gradient-bg flex items-center justify-center text-white shadow-glow">
              <LogIn className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-vyron-text">Join a Room</h2>
              <p className="text-xs text-vyron-textMuted">
                Paste a Room ID (e.g. VYR-RM-XXXXXX) or invitation link
              </p>
            </div>
          </div>

          <form onSubmit={handleJoinRoom} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Input
                placeholder="Enter Room ID or paste invite link..."
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value);
                  setLookupError(null);
                  setLookupPreview(null);
                }}
                className="font-mono"
              />
              <Button
                type="button"
                variant="secondary"
                loading={validating}
                onClick={() => handleValidateCode()}
                className="shrink-0"
              >
                Validate ID
              </Button>
              <Button type="submit" loading={joining} className="shrink-0">
                Join Room
              </Button>
            </div>

            {lookupPreview?.requiresPasscode && (
              <Input
                label="Room Passcode Required"
                type="password"
                placeholder="Enter private room passcode"
                value={joinPasscode}
                onChange={(e) => setJoinPasscode(e.target.value)}
                leftIcon={<KeyRound className="w-4 h-4" />}
              />
            )}

            {lookupPreview && (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-vyron-text">{lookupPreview.name}</p>
                    <Badge variant={lookupPreview.isPrivate ? 'purple' : 'emerald'}>
                      {lookupPreview.isPrivate ? 'Private' : 'Public'}
                    </Badge>
                  </div>
                  <p className="text-xs text-vyron-textMuted mt-0.5">
                    {lookupPreview.participantCount}/{lookupPreview.maxParticipants} members •{' '}
                    <span className="font-mono text-cyan-400">{lookupPreview.roomCode}</span>
                  </p>
                </div>
                <Button size="sm" type="submit" loading={joining}>
                  Enter
                </Button>
              </div>
            )}

            {lookupError && (
              <div className="rounded-2xl bg-rose-500/15 border border-rose-500/40 px-4 py-2.5 text-xs font-medium text-rose-300">
                {lookupError}
              </div>
            )}
          </form>
        </GlassCard>

        <GlassCard className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <Badge variant="purple">Host Controls</Badge>
            <h2 className="font-display text-lg font-bold text-vyron-text">
              Launch Your Own Space
            </h2>
            <p className="text-sm text-vyron-textMuted">
              Every room generates a unique Room ID and shareable invitation link with optional
              privacy and passcode lock.
            </p>
          </div>
          <Button
            variant="secondary"
            size="lg"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setCreatedRoom(null);
              setCreateOpen(true);
            }}
          >
            Create New VYRON Room
          </Button>
        </GlassCard>
      </div>

      {/* Active Rooms List */}
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400" />
            Available &amp; Joined Rooms ({rooms.length})
          </h2>
        </div>

        {loading ? (
          <p className="text-center text-sm text-vyron-textMuted py-10">Loading rooms...</p>
        ) : rooms.length === 0 ? (
          <EmptyState
            icon={<Radio className="w-6 h-6" />}
            title="No active rooms yet"
            description="Create the first room or join one using a Room ID."
            action={<Button onClick={() => setCreateOpen(true)}>Create Room</Button>}
          />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => (
              <GlassCard
                key={room.id}
                hoverable
                className="p-4 flex flex-col justify-between gap-4 bg-[var(--vyron-bg-secondary)]/75"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display font-bold text-vyron-text truncate">
                      {room.name}
                    </h3>
                    <Badge variant={room.isPrivate ? 'purple' : 'emerald'}>
                      {room.isPrivate ? (
                        <>
                          <Lock className="w-3 h-3" /> Private
                        </>
                      ) : (
                        <>
                          <Globe className="w-3 h-3" /> Public
                        </>
                      )}
                    </Badge>
                  </div>
                  <p className="text-xs text-vyron-textMuted line-clamp-2">
                    {room.description || 'Real-time chat, audio & video room'}
                  </p>
                  <p className="text-xs font-mono text-cyan-400">{room.roomCode}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-vyron-border/60 gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-vyron-textMuted">
                    <Users className="w-3.5 h-3.5" />
                    {room.participants.length}/{room.maxParticipants}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Copy invite link"
                      onClick={() => {
                        copyInviteLink(room.roomCode);
                        showToast('Invite link copied', {
                          description: getInviteLink(room.roomCode),
                          type: 'success',
                        });
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                      onClick={() => navigate(`/app/rooms/${room.id}`)}
                    >
                      Enter
                    </Button>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Create Room Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={createdRoom ? 'Room Ready to Share!' : 'Create VYRON Room'}
        subtitle={
          createdRoom
            ? 'Copy your Room ID or invitation link below'
            : 'Configure room visibility and access controls'
        }
      >
        {createdRoom ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border p-4 space-y-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-vyron-textMuted font-semibold">
                  Room ID
                </p>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <code className="font-mono text-base font-bold text-cyan-400">
                    {createdRoom.roomCode}
                  </code>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyRoomId(createdRoom.roomCode)}
                    leftIcon={
                      copiedId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copiedId ? 'Copied' : 'Copy ID'}
                  </Button>
                </div>
              </div>

              <div className="pt-2 border-t border-vyron-border">
                <p className="text-[11px] uppercase tracking-wider text-vyron-textMuted font-semibold">
                  Invitation Link
                </p>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="text-xs text-vyron-text truncate">
                    {getInviteLink(createdRoom.roomCode)}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyInviteLink(createdRoom.roomCode)}
                    leftIcon={
                      copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copiedLink ? 'Copied' : 'Copy Link'}
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <Button
                className="flex-1"
                onClick={() => {
                  setCreateOpen(false);
                  navigate(`/app/rooms/${createdRoom.id}`);
                }}
              >
                Enter Room Now
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateRoom} className="space-y-4">
            <Input
              label="Room Name"
              placeholder="Product Sync, Chill Hub, Night Watch..."
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
            />
            <Input
              label="Description (optional)"
              placeholder="What is this space for?"
              value={roomDesc}
              onChange={(e) => setRoomDesc(e.target.value)}
            />
            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-vyron-text">Private Room</p>
                <p className="text-xs text-vyron-textMuted">
                  Hidden from public directory; joinable via Room ID or invite link
                </p>
              </div>
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="w-4 h-4 accent-purple-500"
              />
            </label>
            <Input
              label="Passcode (optional, 4+ chars)"
              type="password"
              placeholder="Leave blank for no passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              leftIcon={<KeyRound className="w-4 h-4" />}
            />
            <Button type="submit" loading={creating} className="w-full">
              Create &amp; Generate Room ID
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
};
