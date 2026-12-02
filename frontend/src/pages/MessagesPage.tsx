import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Users,
  Video,
} from 'lucide-react';
import type { Conversation, PublicProfile } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { ChatThread } from '@/components/chat/ChatThread';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';
import { getSocket } from '@/services/socket';

export const MessagesPage: React.FC = () => {
  const { user } = useAuth();
  const { startDirectCall } = useCall();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('conv'));
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [convRes, friendRes] = await Promise.all([
        api.getConversations(),
        api.getFriends(),
      ]);
      setConversations(convRes.conversations);
      setFriends(friendRes.friends);
      setSelectedId((curr) => curr || convRes.conversations[0]?.id || null);
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const socket = getSocket();
    if (!socket) return;

    const refresh = () => loadData();
    socket.on('conversation:new', refresh);
    socket.on('conversation:bump', refresh);
    socket.on('presence:update', refresh);

    return () => {
      socket.off('conversation:new', refresh);
      socket.off('conversation:bump', refresh);
      socket.off('presence:update', refresh);
    };
  }, [loadData]);

  useEffect(() => {
    const paramConv = searchParams.get('conv');
    if (paramConv) setSelectedId(paramConv);
  }, [searchParams]);

  const selectedConv = conversations.find((c) => c.id === selectedId) || null;

  const getConvTitle = (conv: Conversation) => {
    if (conv.type === 'group') return conv.name || 'Group Chat';
    const peer = conv.members.find((m) => m.userId !== user?.id)?.profile;
    return peer?.displayName || 'Conversation';
  };

  const getConvPeer = (conv: Conversation) =>
    conv.type === 'direct' ? conv.members.find((m) => m.userId !== user?.id)?.profile : undefined;

  const filteredConvs = conversations.filter((c) =>
    getConvTitle(c).toLowerCase().includes(search.toLowerCase())
  );

  const handleSelectConv = (id: string) => {
    setSelectedId(id);
    setSearchParams({ conv: id });
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c))
    );
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingGroup(true);
    try {
      const res = await api.createGroupConversation({
        name: groupName,
        memberIds: selectedFriendIds,
      });
      setConversations((prev) => [res.conversation, ...prev]);
      handleSelectConv(res.conversation.id);
      setGroupModalOpen(false);
      setGroupName('');
      setSelectedFriendIds([]);
      showToast('Group chat created', { type: 'success' });
    } catch (err) {
      showToast('Could not create group', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setCreatingGroup(false);
    }
  };

  const activePeer = selectedConv ? getConvPeer(selectedConv) : undefined;

  return (
    <div className="h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-3rem)] flex gap-4 min-h-[520px]">
      {/* Conversation Sidebar */}
      <GlassCard
        className={`w-full md:w-80 lg:w-96 shrink-0 flex flex-col overflow-hidden ${
          selectedConv ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-vyron-border space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-xl font-bold text-vyron-text">Messages</h1>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => setGroupModalOpen(true)}
            >
              Group
            </Button>
          </div>
          <Input
            placeholder="Search conversations..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {loading ? (
            <p className="text-center text-xs text-vyron-textMuted py-8">Loading chats...</p>
          ) : filteredConvs.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="w-6 h-6" />}
              title="No chats found"
              description="Open a chat from your Friends list or create a Group."
            />
          ) : (
            filteredConvs.map((conv) => {
              const peer = getConvPeer(conv);
              const title = getConvTitle(conv);
              const active = conv.id === selectedId;
              return (
                <button
                  key={conv.id}
                  onClick={() => handleSelectConv(conv.id)}
                  className={`w-full text-left rounded-2xl p-3 flex items-center gap-3 transition-all cursor-pointer ${
                    active
                      ? 'vyron-gradient-bg text-white shadow-glow'
                      : 'hover:bg-vyron-surfaceHover text-vyron-text'
                  }`}
                >
                  <Avatar
                    src={resolveMediaUrl(peer?.avatarUrl)}
                    name={title}
                    size="md"
                    status={peer?.status}
                    showStatus={conv.type === 'direct'}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold truncate">{title}</p>
                      {conv.unreadCount > 0 && !active && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-pink-500 text-white">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        active ? 'text-white/80' : 'text-vyron-textMuted'
                      }`}
                    >
                      {conv.lastMessage?.content || `${conv.members.length} participants`}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </GlassCard>

      {/* Active Chat Panel */}
      <GlassCard
        className={`flex-1 flex flex-col overflow-hidden ${
          selectedConv ? 'flex' : 'hidden md:flex'
        }`}
      >
        {selectedConv && user ? (
          <>
            <div className="px-4 py-3 border-b border-vyron-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => {
                    setSelectedId(null);
                    setSearchParams({});
                  }}
                  className="md:hidden p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-text"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <Avatar
                  src={resolveMediaUrl(activePeer?.avatarUrl)}
                  name={getConvTitle(selectedConv)}
                  size="sm"
                  status={activePeer?.status}
                  showStatus={selectedConv.type === 'direct'}
                />
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-vyron-text truncate">
                    {getConvTitle(selectedConv)}
                  </h2>
                  <p className="text-xs text-vyron-textMuted">
                    {selectedConv.type === 'direct'
                      ? activePeer?.status === 'online'
                        ? 'Online now'
                        : `@${activePeer?.username || ''}`
                      : `${selectedConv.members.length} members`}
                  </p>
                </div>
              </div>

              {activePeer && (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => startDirectCall(activePeer, 'audio')}
                    leftIcon={<Phone className="w-4 h-4 text-emerald-400" />}
                  >
                    <span className="hidden sm:inline">Audio</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => startDirectCall(activePeer, 'video')}
                    leftIcon={<Video className="w-4 h-4 text-cyan-400" />}
                  >
                    <span className="hidden sm:inline">Video</span>
                  </Button>
                </div>
              )}
            </div>

            <div className="flex-1 min-h-0">
              <ChatThread
                conversationId={selectedConv.id}
                currentUserId={user.id}
                members={selectedConv.members}
              />
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={<MessageSquare className="w-6 h-6" />}
              title="Select a conversation"
              description="Choose a conversation on the left or start a new group chat."
            />
          </div>
        )}
      </GlassCard>

      {/* New Group Chat Modal */}
      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title="Create Group Chat"
        subtitle="Connect multiple friends in a real-time group thread"
      >
        <form onSubmit={handleCreateGroup} className="space-y-4">
          <Input
            label="Group Name"
            placeholder="Core Team, Weekend Trip, Squad..."
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            required
          />
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-vyron-textMuted">
              Select Friends ({selectedFriendIds.length} selected)
            </p>
            {friends.length === 0 ? (
              <p className="text-xs text-vyron-textMuted">
                Add friends first in the Friends section.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {friends.map((f) => {
                  const checked = selectedFriendIds.includes(f.id);
                  return (
                    <label
                      key={f.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar src={resolveMediaUrl(f.avatarUrl)} name={f.displayName} size="xs" />
                        <span className="text-sm font-medium text-vyron-text">
                          {f.displayName} <span className="text-vyron-textMuted">@{f.username}</span>
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedFriendIds((prev) =>
                            checked ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                          )
                        }
                        className="w-4 h-4 accent-purple-500"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <Button
            type="submit"
            loading={creatingGroup}
            disabled={selectedFriendIds.length === 0}
            className="w-full"
            leftIcon={<Users className="w-4 h-4" />}
          >
            Create Group
          </Button>
        </form>
      </Modal>
    </div>
  );
};
