import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  LogIn,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  Radio,
  Users,
  Video,
} from 'lucide-react';
import type { CallRecord, Conversation, PublicProfile, VyronRoom } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';
import { getSocket } from '@/services/socket';
import { extractRoomIdentifier } from '@/utils/roomCode';

export const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const { startDirectCall } = useCall();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [rooms, setRooms] = useState<VyronRoom[]>([]);

  const [quickCallMode, setQuickCallMode] = useState<'audio' | 'video' | null>(null);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [joinRoomOpen, setJoinRoomOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomPrivate, setRoomPrivate] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');
  const [joinNeedsPasscode, setJoinNeedsPasscode] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const [friendRes, convRes, callRes, roomRes] = await Promise.all([
        api.getFriends(),
        api.getConversations(),
        api.getCallHistory(),
        api.getRooms(),
      ]);
      setFriends(friendRes.friends);
      setConversations(convRes.conversations.slice(0, 5));
      setCalls(callRes.calls.slice(0, 5));
      setRooms(roomRes.rooms.slice(0, 5));
    } catch {
      // Ignore partial error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    const socket = getSocket();
    if (!socket) return;
    socket.on('presence:update', loadDashboard);
    socket.on('conversation:bump', loadDashboard);
    socket.on('room:created', loadDashboard);
    return () => {
      socket.off('presence:update', loadDashboard);
      socket.off('conversation:bump', loadDashboard);
      socket.off('room:created', loadDashboard);
    };
  }, [loadDashboard]);

  const onlineFriends = friends.filter((f) => f.status !== 'offline');

  const handleOpenChat = async (friendId: string) => {
    try {
      const res = await api.startDirectConversation(friendId);
      navigate(`/app/messages?conv=${res.conversation.id}`);
    } catch (err) {
      showToast('Could not open chat', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.createRoom({ name: roomName, isPrivate: roomPrivate });
      showToast('Room created!', { description: `Room ID: ${res.room.roomCode}`, type: 'success' });
      setCreateRoomOpen(false);
      setRoomName('');
      navigate(`/app/rooms/${res.room.id}`);
    } catch (err) {
      showToast('Failed to create room', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractRoomIdentifier(joinCode);
    if (!code) {
      showToast('Please enter a valid Room ID or invite link', { type: 'error' });
      return;
    }
    setBusy(true);
    try {
      const res = await api.joinRoom({
        roomCode: code,
        passcode: joinPasscode.trim() || undefined,
      });
      setJoinRoomOpen(false);
      setJoinCode('');
      setJoinPasscode('');
      setJoinNeedsPasscode(false);
      navigate(`/app/rooms/${res.room.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : undefined;
      if (msg?.toLowerCase().includes('passcode')) {
        setJoinNeedsPasscode(true);
      }
      showToast('Unable to join room', {
        description: msg,
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">
            Welcome back, <span className="vyron-gradient-text">{user?.displayName}</span>
          </h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Your real-time communication hub • {onlineFriends.length} friends online now
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PhoneCall className="w-4 h-4 text-cyan-400" />}
            onClick={() => setQuickCallMode('audio')}
          >
            Quick Audio
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Video className="w-4 h-4 text-purple-400" />}
            onClick={() => setQuickCallMode('video')}
          >
            Quick Video
          </Button>
          <Button
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => setCreateRoomOpen(true)}
          >
            Create Room
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<LogIn className="w-4 h-4" />}
            onClick={() => setJoinRoomOpen(true)}
          >
            Join Room
          </Button>
        </div>
      </motion.div>

      {/* Online Friends Strip */}
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display font-bold text-vyron-text">Online Friends</h2>
            <Badge variant="emerald">{onlineFriends.length}</Badge>
          </div>
          <Link to="/app/friends" className="text-xs font-semibold text-cyan-400 hover:underline">
            Manage Friends
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : onlineFriends.length === 0 ? (
          <div className="text-sm text-vyron-textMuted py-3 flex flex-wrap items-center justify-between gap-2">
            <span>No friends are online right now. Add friends by username or VYR-ID!</span>
            <Link to="/app/friends">
              <Button size="sm" variant="outline">
                Find People
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {onlineFriends.map((friend) => (
              <div
                key={friend.id}
                className="rounded-2xl bg-[var(--vyron-bg-secondary)]/75 border border-vyron-border p-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    src={resolveMediaUrl(friend.avatarUrl)}
                    name={friend.displayName}
                    size="sm"
                    status={friend.status}
                    showStatus
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-vyron-text truncate">
                      {friend.displayName}
                    </p>
                    <p className="text-xs text-vyron-textMuted truncate">@{friend.username}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleOpenChat(friend.id)}
                    title="Message"
                    className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted hover:text-cyan-400 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => startDirectCall(friend, 'audio')}
                    title="Audio Call"
                    className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted hover:text-emerald-400 cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => startDirectCall(friend, 'video')}
                    title="Video Call"
                    className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted hover:text-purple-400 cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Main 3-Column Widgets */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Recent Conversations */}
        <GlassCard className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-purple-400" />
              Recent Chats
            </h2>
            <Link to="/app/messages" className="text-xs font-semibold text-cyan-400 hover:underline">
              Open All
            </Link>
          </div>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : conversations.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="w-6 h-6" />}
              title="No conversations yet"
              description="Start a private or group chat with your friends."
              action={
                <Link to="/app/messages">
                  <Button size="sm">Start Messaging</Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {conversations.map((conv) => {
                const peer = conv.members.find((m) => m.userId !== user?.id)?.profile;
                const title = conv.type === 'group' ? conv.name || 'Group Chat' : peer?.displayName || 'Chat';
                return (
                  <button
                    key={conv.id}
                    onClick={() => navigate(`/app/messages?conv=${conv.id}`)}
                    className="w-full text-left rounded-2xl p-3 hover:bg-vyron-surfaceHover border border-transparent hover:border-vyron-border transition-all flex items-center gap-3 cursor-pointer"
                  >
                    <Avatar
                      src={resolveMediaUrl(peer?.avatarUrl)}
                      name={title}
                      size="sm"
                      status={peer?.status}
                      showStatus={conv.type === 'direct'}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold text-vyron-text truncate">{title}</p>
                        {conv.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-pink-500 text-white">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-vyron-textMuted truncate">
                        {conv.lastMessage?.content || 'No messages yet'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </GlassCard>

        {/* Active Rooms */}
        <GlassCard className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
              <Radio className="w-4 h-4 text-cyan-400" />
              Active Rooms
            </h2>
            <Link to="/app/rooms" className="text-xs font-semibold text-cyan-400 hover:underline">
              Explore Rooms
            </Link>
          </div>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : rooms.length === 0 ? (
            <EmptyState
              icon={<Radio className="w-6 h-6" />}
              title="No active rooms"
              description="Create a public or private VYRON room and invite friends."
              action={
                <Button size="sm" onClick={() => setCreateRoomOpen(true)}>
                  Create Room
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {rooms.map((room) => (
                <button
                  key={room.id}
                  onClick={() => navigate(`/app/rooms/${room.id}`)}
                  className="w-full text-left rounded-2xl p-3 bg-[var(--vyron-bg-secondary)]/60 hover:bg-vyron-surfaceHover border border-vyron-border transition-all flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-vyron-text truncate">{room.name}</p>
                    <p className="text-xs font-mono text-cyan-400">{room.roomCode}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant={room.isPrivate ? 'purple' : 'emerald'}>
                      {room.participants.length} members
                    </Badge>
                    <ArrowRight className="w-4 h-4 text-vyron-textMuted" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </GlassCard>

        {/* Recent Calls */}
        <GlassCard className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
              <Phone className="w-4 h-4 text-pink-400" />
              Recent Calls
            </h2>
            <Link to="/app/calls" className="text-xs font-semibold text-cyan-400 hover:underline">
              Call History
            </Link>
          </div>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : calls.length === 0 ? (
            <EmptyState
              icon={<Phone className="w-6 h-6" />}
              title="No calls recorded"
              description="Start a crystal-clear WebRTC audio or video call anytime."
            />
          ) : (
            <div className="space-y-2.5">
              {calls.map((c) => {
                const other = c.callerId === user?.id ? c.callee : c.caller;
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl p-3 bg-[var(--vyron-bg-secondary)]/60 border border-vyron-border flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={resolveMediaUrl(other?.avatarUrl)}
                        name={other?.displayName || c.roomName || 'Call'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-vyron-text truncate">
                          {other?.displayName || c.roomName || 'Call'}
                        </p>
                        <p className="text-xs text-vyron-textMuted capitalize">
                          {c.callType} • {c.status}
                          {c.durationSeconds > 0 ? ` (${c.durationSeconds}s)` : ''}
                        </p>
                      </div>
                    </div>
                    {other && (
                      <button
                        onClick={() =>
                          startDirectCall(other, c.callType === 'video' ? 'video' : 'audio')
                        }
                        className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-cyan-400 cursor-pointer"
                        title="Call back"
                      >
                        {c.callType === 'video' ? (
                          <Video className="w-4 h-4" />
                        ) : (
                          <Phone className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      </div>

      {/* Quick Audio/Video Friend Selector Modal */}
      <Modal
        open={Boolean(quickCallMode)}
        onClose={() => setQuickCallMode(null)}
        title={quickCallMode === 'video' ? 'Start Quick Video Call' : 'Start Quick Audio Call'}
        subtitle="Choose a friend to connect with in real time"
      >
        {friends.length === 0 ? (
          <EmptyState
            icon={<Users className="w-6 h-6" />}
            title="No friends added yet"
            description="Add friends first to start a direct call."
            action={
              <Button
                onClick={() => {
                  setQuickCallMode(null);
                  navigate('/app/friends');
                }}
              >
                Go to Friends
              </Button>
            }
          />
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {friends.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between p-3 rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border"
              >
                <div className="flex items-center gap-3">
                  <Avatar
                    src={resolveMediaUrl(f.avatarUrl)}
                    name={f.displayName}
                    size="sm"
                    status={f.status}
                    showStatus
                  />
                  <div>
                    <p className="text-sm font-semibold text-vyron-text">{f.displayName}</p>
                    <p className="text-xs text-vyron-textMuted">@{f.username}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    const mode = quickCallMode || 'audio';
                    setQuickCallMode(null);
                    startDirectCall(f, mode);
                  }}
                >
                  {quickCallMode === 'video' ? 'Video Call' : 'Audio Call'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Quick Create Room Modal */}
      <Modal
        open={createRoomOpen}
        onClose={() => setCreateRoomOpen(false)}
        title="Create VYRON Room"
        subtitle="Spin up a space with chat, audio, and WebRTC video"
      >
        <form onSubmit={handleCreateRoom} className="space-y-4">
          <Input
            label="Room Name"
            placeholder="Design Orbit, Study Lounge, Gaming Squad..."
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            required
          />
          <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-vyron-text">Private Room</p>
              <p className="text-xs text-vyron-textMuted">Only people with the Room ID can join</p>
            </div>
            <input
              type="checkbox"
              checked={roomPrivate}
              onChange={(e) => setRoomPrivate(e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
          </label>
          <Button type="submit" loading={busy} className="w-full">
            Launch Room
          </Button>
        </form>
      </Modal>

      {/* Quick Join Room Modal */}
      <Modal
        open={joinRoomOpen}
        onClose={() => {
          setJoinRoomOpen(false);
          setJoinNeedsPasscode(false);
          setJoinPasscode('');
        }}
        title="Join Room by ID"
        subtitle="Enter a VYRON Room ID (VYR-RM-XXXXXX) or invitation link"
      >
        <form onSubmit={handleJoinRoom} className="space-y-4">
          <Input
            label="Room ID or Invite Link"
            placeholder="VYR-RM-84X2K9 or https://.../join/..."
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            className="font-mono"
            required
          />
          {joinNeedsPasscode && (
            <Input
              label="Room Passcode"
              type="password"
              placeholder="Enter private room passcode"
              value={joinPasscode}
              onChange={(e) => setJoinPasscode(e.target.value)}
              required
            />
          )}
          <Button type="submit" loading={busy} className="w-full">
            Validate &amp; Join Room
          </Button>
        </form>
      </Modal>
    </div>
  );
};
