import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  CheckCheck,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Reply,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatMessage, ConversationMember } from '@/types/vyron';
import { Avatar } from '@/components/ui/Avatar';
import { api, resolveMediaUrl } from '@/services/api';
import { getSocket } from '@/services/socket';
import { useToast } from '@/contexts/ToastContext';

const EMOJI_GROUPS = [
  '😀', '😂', '🥹', '😍', '🤩', '😎', '🤔', '🔥',
  '🚀', '💜', '🩵', '✨', '👏', '🙌', '🎉', '💯',
  '👍', '👀', '⚡', '🎧', '🎮', '💻', '🌙', '☀️',
];

const QUICK_REACTIONS = ['❤️', '🔥', '👍', '😂', '🚀', '😮'];

interface ChatThreadProps {
  conversationId: string;
  currentUserId: string;
  members: ConversationMember[];
  initialMessages?: ChatMessage[];
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  conversationId,
  currentUserId,
  members,
}) => {
  const { showToast } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [uploading, setUploading] = useState(false);
  const [readReceipts, setReadReceipts] = useState<Record<string, string>>({});

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const initialReads: Record<string, string> = {};
    for (const m of members) {
      if (m.userId !== currentUserId && m.lastReadAt) {
        initialReads[m.userId] = m.lastReadAt;
      }
    }
    setReadReceipts(initialReads);
  }, [members, currentUserId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessages([]);
    setReplyTo(null);

    const load = async () => {
      try {
        const res = await api.getMessages(conversationId);
        if (!active) return;
        setMessages(res.messages);
        await api.markConversationRead(conversationId);
        getSocket()?.emit('channel:join', { conversationId });
        getSocket()?.emit('conversation:read', { conversationId });
      } catch (err) {
        if (active) {
          showToast('Failed to load messages', {
            description: err instanceof Error ? err.message : undefined,
            type: 'error',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();

    const socket = getSocket();
    if (!socket) return;

    const onNewMessage = (msg: ChatMessage) => {
      if (msg.conversationId !== conversationId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      if (msg.senderId !== currentUserId) {
        socket.emit('conversation:read', { conversationId });
      }
    };

    const onUpdatedMessage = (msg: ChatMessage) => {
      if (msg.conversationId !== conversationId) return;
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    };

    const onTyping = (payload: {
      conversationId: string;
      userId: string;
      isTyping: boolean;
    }) => {
      if (payload.conversationId !== conversationId || payload.userId === currentUserId) return;
      setTypingUsers((prev) => ({ ...prev, [payload.userId]: payload.isTyping }));
    };

    const onReadReceipt = (payload: {
      conversationId: string;
      userId: string;
      readAt: string;
    }) => {
      if (payload.conversationId !== conversationId) return;
      setReadReceipts((prev) => ({ ...prev, [payload.userId]: payload.readAt }));
    };

    socket.on('message:new', onNewMessage);
    socket.on('message:updated', onUpdatedMessage);
    socket.on('typing:update', onTyping);
    socket.on('conversation:read_receipt', onReadReceipt);

    return () => {
      active = false;
      socket.off('message:new', onNewMessage);
      socket.off('message:updated', onUpdatedMessage);
      socket.off('typing:update', onTyping);
      socket.off('conversation:read_receipt', onReadReceipt);
    };
  }, [conversationId, currentUserId, showToast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, typingUsers]);

  const emitTyping = () => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('typing:start', { conversationId });
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      socket.emit('typing:stop', { conversationId });
    }, 1500);
  };

  const sendMessage = (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = text.trim();
    if (!content) return;

    const socket = getSocket();
    if (!socket) {
      showToast('Socket disconnected', { type: 'error' });
      return;
    }

    socket.emit(
      'message:send',
      {
        conversationId,
        content,
        messageType: 'text',
        replyToId: replyTo?.id ?? null,
      },
      (ack: { ok: boolean; error?: string }) => {
        if (!ack?.ok) {
          showToast('Message failed', { description: ack?.error, type: 'error' });
        }
      }
    );
    socket.emit('typing:stop', { conversationId });
    setText('');
    setReplyTo(null);
    setShowEmojiPicker(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    try {
      const uploaded = await api.uploadFile(file);
      const isImg = uploaded.mimeType.startsWith('image/');
      getSocket()?.emit(
        'message:send',
        {
          conversationId,
          content: isImg ? 'Shared an image' : uploaded.fileName,
          messageType: isImg ? 'image' : 'file',
          fileUrl: uploaded.fileUrl,
          fileName: uploaded.fileName,
          fileSize: uploaded.fileSize,
          replyToId: replyTo?.id ?? null,
        },
        (ack: { ok: boolean; error?: string }) => {
          if (!ack?.ok) showToast('Upload send failed', { description: ack?.error, type: 'error' });
        }
      );
      setReplyTo(null);
    } catch (err) {
      showToast('File upload failed', {
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      });
    } finally {
      setUploading(false);
    }
  };

  const toggleReaction = (messageId: string, emoji: string) => {
    getSocket()?.emit('message:react', { messageId, emoji });
    setReactionTargetId(null);
  };

  const deleteMessage = (messageId: string) => {
    getSocket()?.emit('message:delete', { messageId });
  };

  const typingNames = Object.entries(typingUsers)
    .filter(([, isTyping]) => isTyping)
    .map(([uid]) => members.find((m) => m.userId === uid)?.profile.displayName || 'Someone');

  const isMessageReadByPeer = (msg: ChatMessage) => {
    if (msg.senderId !== currentUserId) return false;
    return Object.values(readReceipts).some((readAt) => readAt >= msg.createdAt);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3">
        {loading ? (
          <div className="text-center text-sm text-vyron-textMuted py-10">
            Syncing encrypted timeline...
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center text-sm text-vyron-textMuted py-12">
            No messages yet. Say hello to spark the conversation!
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.messageType === 'system') {
              return (
                <div key={msg.id} className="flex justify-center py-1">
                  <span className="text-[11px] font-medium px-3 py-1 rounded-full bg-[var(--vyron-pill-bg)] text-vyron-textMuted border border-vyron-border">
                    {msg.content}
                  </span>
                </div>
              );
            }

            const isOwn = msg.senderId === currentUserId;
            const deleted = Boolean(msg.deletedAt);
            const read = isMessageReadByPeer(msg);
            const reactionEntries = Object.entries(msg.reactions || {});

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`group flex gap-2.5 ${isOwn ? 'justify-end' : 'justify-start'}`}
              >
                {!isOwn && (
                  <Avatar
                    src={resolveMediaUrl(msg.sender?.avatarUrl)}
                    name={msg.sender?.displayName || 'User'}
                    size="xs"
                    className="mt-1"
                  />
                )}

                <div className={`max-w-[80%] sm:max-w-[70%] space-y-1 ${isOwn ? 'items-end flex flex-col' : ''}`}>
                  {!isOwn && (
                    <span className="text-[11px] font-semibold text-vyron-textMuted px-1">
                      {msg.sender?.displayName || 'User'}
                    </span>
                  )}

                  <div className="relative flex items-center gap-1.5">
                    {isOwn && !deleted && (
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                        <button
                          onClick={() => setReactionTargetId(reactionTargetId === msg.id ? null : msg.id)}
                          className="p-1.5 rounded-lg hover:bg-vyron-surfaceHover text-vyron-textMuted cursor-pointer"
                          title="React"
                        >
                          <Smile className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setReplyTo(msg)}
                          className="p-1.5 rounded-lg hover:bg-vyron-surfaceHover text-vyron-textMuted cursor-pointer"
                          title="Reply"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteMessage(msg.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/15 text-vyron-textMuted hover:text-rose-400 cursor-pointer"
                          title="Delete message"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                        deleted
                          ? 'bg-vyron-surface border border-vyron-border italic text-vyron-textMuted'
                          : isOwn
                          ? 'vyron-gradient-bg text-white rounded-tr-sm shadow-glow'
                          : 'bg-[var(--vyron-surface-solid)] border border-vyron-border text-vyron-text rounded-tl-sm'
                      }`}
                    >
                      {msg.replyTo && !deleted && (
                        <div
                          className={`mb-2 px-2.5 py-1.5 rounded-xl text-xs border-l-2 ${
                            isOwn
                              ? 'bg-black/20 border-cyan-300 text-white/90'
                              : 'bg-[var(--vyron-bg-secondary)] border-purple-400 text-vyron-textMuted'
                          }`}
                        >
                          <p className="font-semibold">{msg.replyTo.senderName}</p>
                          <p className="truncate max-w-[240px]">{msg.replyTo.content}</p>
                        </div>
                      )}

                      {!deleted && msg.messageType === 'image' && msg.fileUrl && (
                        <a
                          href={resolveMediaUrl(msg.fileUrl) || '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="block mb-2"
                        >
                          <img
                            src={resolveMediaUrl(msg.fileUrl) || ''}
                            alt={msg.fileName || 'Shared image'}
                            className="max-h-64 rounded-xl object-cover border border-white/15"
                          />
                        </a>
                      )}

                      {!deleted && msg.messageType === 'file' && msg.fileUrl && (
                        <a
                          href={resolveMediaUrl(msg.fileUrl) || '#'}
                          target="_blank"
                          rel="noreferrer"
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl mb-1.5 border ${
                            isOwn
                              ? 'bg-black/20 border-white/20 text-white'
                              : 'bg-[var(--vyron-bg-secondary)] border-vyron-border text-vyron-text'
                          }`}
                        >
                          <FileText className="w-5 h-5 shrink-0 text-cyan-400" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{msg.fileName}</p>
                            {msg.fileSize && (
                              <p className="text-[10px] opacity-75">
                                {(msg.fileSize / 1024).toFixed(1)} KB
                              </p>
                            )}
                          </div>
                        </a>
                      )}

                      {msg.messageType !== 'file' && (
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.content}
                        </p>
                      )}

                      <div
                        className={`mt-1 flex items-center gap-1 text-[10px] ${
                          isOwn && !deleted ? 'justify-end text-white/75' : 'text-vyron-textMuted'
                        }`}
                      >
                        <span>
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isOwn && !deleted && (
                          read ? (
                            <CheckCheck className="w-3.5 h-3.5 text-cyan-200" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )
                        )}
                      </div>
                    </div>

                    {!isOwn && !deleted && (
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                        <button
                          onClick={() => setReactionTargetId(reactionTargetId === msg.id ? null : msg.id)}
                          className="p-1.5 rounded-lg hover:bg-vyron-surfaceHover text-vyron-textMuted cursor-pointer"
                          title="React"
                        >
                          <Smile className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setReplyTo(msg)}
                          className="p-1.5 rounded-lg hover:bg-vyron-surfaceHover text-vyron-textMuted cursor-pointer"
                          title="Reply"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Reaction Popover */}
                  {reactionTargetId === msg.id && (
                    <div className="inline-flex items-center gap-1 px-2 py-1 rounded-full vyron-glass border border-vyron-border shadow-glow">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => toggleReaction(msg.id, emoji)}
                          className="hover:scale-125 transition-transform px-1 text-sm cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Aggregated Reaction Pills */}
                  {reactionEntries.length > 0 && !deleted && (
                    <div className="flex flex-wrap gap-1 px-1">
                      {reactionEntries.map(([emoji, userIds]) => {
                        const reacted = userIds.includes(currentUserId);
                        return (
                          <button
                            key={emoji}
                            onClick={() => toggleReaction(msg.id, emoji)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border cursor-pointer transition-colors ${
                              reacted
                                ? 'bg-purple-500/25 border-purple-400/60 text-vyron-text'
                                : 'bg-vyron-surface border-vyron-border text-vyron-textMuted'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="text-[10px] font-bold">{userIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}

        {typingNames.length > 0 && (
          <div className="text-xs text-cyan-400 font-medium px-2 flex items-center gap-2">
            <span className="flex gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:0.15s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:0.3s]" />
            </span>
            {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply Banner */}
      {replyTo && (
        <div className="mx-4 mb-2 px-3.5 py-2 rounded-xl bg-[var(--vyron-bg-secondary)] border border-vyron-border flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-cyan-400">
              Replying to {replyTo.sender?.displayName || 'message'}:
            </span>{' '}
            <span className="text-vyron-textMuted truncate">{replyTo.content}</span>
          </div>
          <button
            onClick={() => setReplyTo(null)}
            className="text-vyron-textMuted hover:text-vyron-text cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={sendMessage}
        className="relative p-3 sm:p-4 border-t border-vyron-border flex items-center gap-2"
      >
        {showEmojiPicker && (
          <div className="absolute bottom-20 left-4 z-20 vyron-glass rounded-2xl p-3 grid grid-cols-8 gap-1.5 shadow-glow-lg">
            {EMOJI_GROUPS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setText((t) => `${t}${emoji}`)}
                className="w-8 h-8 rounded-lg hover:bg-vyron-surfaceHover text-lg flex items-center justify-center cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileUpload}
          accept="image/*,.pdf,.txt,.docx,.zip"
        />

        <button
          type="button"
          onClick={() => setShowEmojiPicker((s) => !s)}
          className="p-2.5 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted hover:text-cyan-400 cursor-pointer"
          title="Emoji picker"
        >
          <Smile className="w-5 h-5" />
        </button>

        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="p-2.5 rounded-xl hover:bg-vyron-surfaceHover text-vyron-textMuted hover:text-purple-400 cursor-pointer disabled:opacity-50"
          title="Attach image or file"
        >
          {uploading ? <ImageIcon className="w-5 h-5 animate-pulse" /> : <Paperclip className="w-5 h-5" />}
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            emitTyping();
          }}
          placeholder="Transmit a message..."
          className="flex-1 rounded-xl bg-[var(--vyron-input-bg)] border border-vyron-border focus:border-cyan-400/70 px-4 py-2.5 text-sm text-vyron-text placeholder:text-vyron-textMuted/60 outline-none"
        />

        <button
          type="submit"
          disabled={!text.trim()}
          className="p-2.5 sm:px-4 rounded-xl vyron-gradient-bg text-white shadow-glow disabled:opacity-40 cursor-pointer flex items-center gap-1.5 text-sm font-semibold"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
};
