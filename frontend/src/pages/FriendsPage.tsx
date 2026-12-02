import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ban,
  Check,
  MessageSquare,
  Phone,
  Search,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { FriendRequest, PublicProfile } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { useCall } from '@/contexts/CallContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';
import { getSocket } from '@/services/socket';

export const FriendsPage: React.FC = () => {
  const { startDirectCall } = useCall();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<PublicProfile | null>(null);

  const loadFriends = useCallback(async () => {
    try {
      const res = await api.getFriends();
      setFriends(res.friends);
      setIncoming(res.incoming);
      setOutgoing(res.outgoing);
    } catch {
      // Ignore transient error
    }
  }, []);

  useEffect(() => {
    loadFriends();
    const socket = getSocket();
    if (!socket) return;
    socket.on('friend:update', loadFriends);
    socket.on('presence:update', loadFriends);
    return () => {
      socket.off('friend:update', loadFriends);
      socket.off('presence:update', loadFriends);
    };
  }, [loadFriends]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchUsers(searchQuery.trim());
      setSearchResults(res.users);
    } catch (err) {
      showToast('Search failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (targetId: string) => {
    try {
      await api.sendFriendRequest(targetId);
      showToast('Friend request sent', { type: 'success' });
      await loadFriends();
    } catch (err) {
      showToast('Could not send request', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'reject') => {
    try {
      await api.respondFriendRequest(requestId, action);
      showToast(action === 'accept' ? 'Friend request accepted!' : 'Request declined', {
        type: 'success',
      });
      await loadFriends();
    } catch (err) {
      showToast('Action failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleRemoveFriend = async (friendId: string) => {
    try {
      await api.removeFriend(friendId);
      showToast('Friend removed', { type: 'info' });
      setSelectedProfile(null);
      await loadFriends();
    } catch (err) {
      showToast('Failed to remove friend', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const handleBlockUser = async (targetId: string) => {
    try {
      await api.blockUser(targetId);
      await api.removeFriend(targetId).catch(() => {});
      showToast('User blocked', { type: 'info' });
      setSelectedProfile(null);
      await loadFriends();
    } catch (err) {
      showToast('Block failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const openChat = async (targetId: string) => {
    try {
      const res = await api.startDirectConversation(targetId);
      navigate(`/app/messages?conv=${res.conversation.id}`);
    } catch (err) {
      showToast('Unable to open chat', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    }
  };

  const friendIds = new Set(friends.map((f) => f.id));
  const pendingIds = new Set([
    ...incoming.map((r) => r.senderId),
    ...outgoing.map((r) => r.receiverId),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">
          Friends &amp; Connections
        </h1>
        <p className="text-sm text-vyron-textMuted mt-1">
          Find people by @username or unique VYR-XXXXXX User ID
        </p>
      </div>

      {/* Search Users */}
      <GlassCard className="p-5 space-y-4">
        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
          <Input
            placeholder="Search by @username, display name, or VYR-XXXXXX..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
          <Button type="submit" loading={searching} className="shrink-0">
            Find People
          </Button>
        </form>

        {searchResults.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
            {searchResults.map((u) => {
              const isFriend = friendIds.has(u.id);
              const isPending = pendingIds.has(u.id);
              return (
                <div
                  key={u.id}
                  className="rounded-2xl p-3.5 bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-3"
                >
                  <button
                    onClick={() => setSelectedProfile(u)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <Avatar
                      src={resolveMediaUrl(u.avatarUrl)}
                      name={u.displayName}
                      size="sm"
                      status={u.status}
                      showStatus
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-vyron-text truncate">{u.displayName}</p>
                      <p className="text-xs text-vyron-textMuted truncate">
                        @{u.username} • <span className="font-mono text-cyan-400">{u.vyronId}</span>
                      </p>
                    </div>
                  </button>
                  {isFriend ? (
                    <Badge variant="emerald">Friends</Badge>
                  ) : isPending ? (
                    <Badge variant="amber">Pending</Badge>
                  ) : (
                    <Button
                      size="sm"
                      leftIcon={<UserPlus className="w-3.5 h-3.5" />}
                      onClick={() => handleSendRequest(u.id)}
                    >
                      Add
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* Incoming & Outgoing Requests */}
      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="grid md:grid-cols-2 gap-6">
          <GlassCard className="p-5 space-y-3">
            <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
              Incoming Requests <Badge variant="cyan">{incoming.length}</Badge>
            </h2>
            {incoming.length === 0 ? (
              <p className="text-xs text-vyron-textMuted">No pending incoming requests.</p>
            ) : (
              incoming.map((req) => (
                <div
                  key={req.id}
                  className="rounded-2xl p-3 bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={resolveMediaUrl(req.sender?.avatarUrl)}
                      name={req.sender?.displayName || 'User'}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-vyron-text truncate">
                        {req.sender?.displayName}
                      </p>
                      <p className="text-xs text-vyron-textMuted">@{req.sender?.username}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => handleRespond(req.id, 'accept')}
                      leftIcon={<Check className="w-3.5 h-3.5" />}
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleRespond(req.id, 'reject')}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </GlassCard>

          <GlassCard className="p-5 space-y-3">
            <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
              Sent Requests <Badge variant="neutral">{outgoing.length}</Badge>
            </h2>
            {outgoing.length === 0 ? (
              <p className="text-xs text-vyron-textMuted">No pending sent requests.</p>
            ) : (
              outgoing.map((req) => (
                <div
                  key={req.id}
                  className="rounded-2xl p-3 bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={resolveMediaUrl(req.receiver?.avatarUrl)}
                      name={req.receiver?.displayName || 'User'}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-vyron-text truncate">
                        {req.receiver?.displayName}
                      </p>
                      <p className="text-xs text-vyron-textMuted">@{req.receiver?.username}</p>
                    </div>
                  </div>
                  <Badge variant="amber">Awaiting Reply</Badge>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {/* Friends Grid */}
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-bold text-vyron-text flex items-center gap-2">
            <Users className="w-4 h-4 text-purple-400" />
            All Friends ({friends.length})
          </h2>
        </div>

        {friends.length === 0 ? (
          <EmptyState
            icon={<UserPlus className="w-6 h-6" />}
            title="Your network starts here"
            description="Search for friends above using their @username or unique VYR-XXXXXX ID."
          />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {friends.map((friend) => (
              <GlassCard
                key={friend.id}
                hoverable
                className="p-4 flex flex-col justify-between gap-4 bg-[var(--vyron-bg-secondary)]/70"
              >
                <button
                  onClick={() => setSelectedProfile(friend)}
                  className="flex items-center gap-3 text-left cursor-pointer"
                >
                  <Avatar
                    src={resolveMediaUrl(friend.avatarUrl)}
                    name={friend.displayName}
                    size="md"
                    status={friend.status}
                    showStatus
                  />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-vyron-text truncate">
                      {friend.displayName}
                    </p>
                    <p className="text-xs text-vyron-textMuted truncate">@{friend.username}</p>
                    <p className="text-[11px] font-mono text-cyan-400 mt-0.5">{friend.vyronId}</p>
                  </div>
                </button>

                <div className="flex items-center gap-2 pt-2 border-t border-vyron-border/60">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    leftIcon={<MessageSquare className="w-3.5 h-3.5" />}
                    onClick={() => openChat(friend.id)}
                  >
                    Chat
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => startDirectCall(friend, 'audio')}
                    title="Audio Call"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-400" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => startDirectCall(friend, 'video')}
                    title="Video Call"
                  >
                    <Video className="w-3.5 h-3.5 text-purple-400" />
                  </Button>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Profile Detail Modal */}
      <Modal
        open={Boolean(selectedProfile)}
        onClose={() => setSelectedProfile(null)}
        title="User Profile"
      >
        {selectedProfile && (
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <Avatar
                src={resolveMediaUrl(selectedProfile.avatarUrl)}
                name={selectedProfile.displayName}
                size="xl"
                status={selectedProfile.status}
                showStatus
              />
              <div>
                <h3 className="font-display text-xl font-bold text-vyron-text">
                  {selectedProfile.displayName}
                </h3>
                <p className="text-sm text-vyron-textMuted">@{selectedProfile.username}</p>
                <Badge variant="cyan" className="mt-1.5 font-mono">
                  {selectedProfile.vyronId}
                </Badge>
              </div>
            </div>
            <p className="text-sm text-vyron-textMuted bg-[var(--vyron-bg-secondary)] p-3.5 rounded-2xl border border-vyron-border">
              {selectedProfile.bio || 'No bio added yet.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="flex-1"
                leftIcon={<MessageSquare className="w-4 h-4" />}
                onClick={() => {
                  const id = selectedProfile.id;
                  setSelectedProfile(null);
                  openChat(id);
                }}
              >
                Message
              </Button>
              <Button
                variant="secondary"
                leftIcon={<Phone className="w-4 h-4" />}
                onClick={() => {
                  const p = selectedProfile;
                  setSelectedProfile(null);
                  startDirectCall(p, 'audio');
                }}
              >
                Audio
              </Button>
              <Button
                variant="secondary"
                leftIcon={<Video className="w-4 h-4" />}
                onClick={() => {
                  const p = selectedProfile;
                  setSelectedProfile(null);
                  startDirectCall(p, 'video');
                }}
              >
                Video
              </Button>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-vyron-border">
              {friendIds.has(selectedProfile.id) && (
                <button
                  onClick={() => handleRemoveFriend(selectedProfile.id)}
                  className="text-xs font-semibold text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserMinus className="w-3.5 h-3.5" /> Remove Friend
                </button>
              )}
              <button
                onClick={() => handleBlockUser(selectedProfile.id)}
                className="text-xs font-semibold text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer ml-auto"
              >
                <Ban className="w-3.5 h-3.5" /> Block User
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
