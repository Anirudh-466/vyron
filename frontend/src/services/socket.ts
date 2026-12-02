import { io, type Socket } from 'socket.io-client';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';
import { API_BASE, getBackendModeSync, normalizeOriginUrl } from './backendMode';
import { readLocalStore, toPublicProfile, writeLocalStore } from './browserLocalApi';
import type { ChatMessage } from '@/types/vyron';

const SOCKET_URL =
  normalizeOriginUrl(import.meta.env.VITE_SOCKET_URL as string | undefined) ||
  API_BASE ||
  undefined;

export interface RealtimeClient {
  connected: boolean;
  on: (event: string, listener: (...args: any[]) => void) => void;
  off: (event: string, listener?: (...args: any[]) => void) => void;
  emit: (event: string, ...args: any[]) => void;
  disconnect: () => void;
}

class BrowserBroadcastRealtimeAdapter implements RealtimeClient {
  connected = true;
  private listeners = new Map<string, Set<(...args: any[]) => void>>();
  private bc: BroadcastChannel | null = null;
  private userId: string;

  constructor(token: string) {
    this.userId = token.startsWith('local:') ? token.slice(6) : token;
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel('vyron-realtime');
      this.bc.onmessage = (ev) => {
        const msg = ev.data as { event: string; data: any } | null;
        if (!msg) return;
        if (msg.data?.targetUserId && msg.data.targetUserId !== this.userId) return;
        if (msg.event === 'notification:new' && msg.data?.userId !== this.userId) return;
        this.dispatch(msg.event, msg.data);
      };
    }
  }

  private dispatch(event: string, data: any) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) fn(data);
  }

  private broadcast(event: string, data: any) {
    this.bc?.postMessage({ event, data });
  }

  on(event: string, listener: (...args: any[]) => void) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  off(event: string, listener?: (...args: any[]) => void) {
    if (!listener) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.get(event)?.delete(listener);
  }

  emit(event: string, ...args: any[]) {
    const payload = args[0] || {};
    const ack = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : undefined;

    if (event === 'message:send') {
      const store = readLocalStore();
      const conv = store.conversations[payload.conversationId];
      if (!conv || !conv.members.some((m) => m.userId === this.userId)) {
        ack?.({ ok: false, error: 'Not a member of this conversation' });
        return;
      }
      const content = String(payload.content ?? '').trim();
      if (!content && !payload.fileUrl) {
        ack?.({ ok: false, error: 'Message cannot be empty' });
        return;
      }
      const sender = store.users[this.userId]?.profile;
      const now = new Date().toISOString();
      const replyTarget = payload.replyToId
        ? store.messages.find((m) => m.id === payload.replyToId)
        : null;
      const replySender = replyTarget ? store.users[replyTarget.senderId]?.profile : null;

      const msg: ChatMessage = {
        id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        conversationId: payload.conversationId,
        senderId: this.userId,
        content,
        messageType: payload.messageType || 'text',
        fileUrl: payload.fileUrl ?? null,
        fileName: payload.fileName ?? null,
        fileSize: payload.fileSize ?? null,
        replyToId: payload.replyToId ?? null,
        replyTo: replyTarget
          ? {
              id: replyTarget.id,
              senderName: replySender?.displayName || 'User',
              content: replyTarget.deletedAt ? 'Message deleted' : replyTarget.content,
              messageType: replyTarget.messageType,
            }
          : null,
        reactions: {},
        deletedAt: null,
        createdAt: now,
        sender: sender ? toPublicProfile(sender, this.userId) : undefined,
      };

      store.messages.push(msg);
      conv.updatedAt = now;
      const mem = conv.members.find((m) => m.userId === this.userId);
      if (mem) mem.lastReadAt = now;
      writeLocalStore(store);

      this.dispatch('message:new', msg);
      this.broadcast('message:new', msg);
      this.dispatch('conversation:bump', { conversationId: conv.id, lastMessage: msg });
      this.broadcast('conversation:bump', { conversationId: conv.id, lastMessage: msg });
      ack?.({ ok: true, message: msg });
      return;
    }

    if (event === 'message:react') {
      const store = readLocalStore();
      const msg = store.messages.find((m) => m.id === payload.messageId);
      if (!msg || msg.deletedAt) return;
      const list = msg.reactions[payload.emoji] || [];
      if (list.includes(this.userId)) {
        const next = list.filter((id) => id !== this.userId);
        if (next.length === 0) delete msg.reactions[payload.emoji];
        else msg.reactions[payload.emoji] = next;
      } else {
        msg.reactions[payload.emoji] = [...list, this.userId];
      }
      writeLocalStore(store);
      this.dispatch('message:updated', msg);
      this.broadcast('message:updated', msg);
      return;
    }

    if (event === 'message:delete') {
      const store = readLocalStore();
      const msg = store.messages.find(
        (m) => m.id === payload.messageId && m.senderId === this.userId
      );
      if (!msg) return;
      msg.deletedAt = new Date().toISOString();
      msg.content = 'This message was deleted';
      msg.fileUrl = null;
      writeLocalStore(store);
      this.dispatch('message:updated', msg);
      this.broadcast('message:updated', msg);
      return;
    }

    if (event === 'typing:start' || event === 'typing:stop') {
      this.broadcast('typing:update', {
        conversationId: payload.conversationId,
        userId: this.userId,
        isTyping: event === 'typing:start',
      });
      return;
    }

    if (event === 'conversation:read') {
      const store = readLocalStore();
      const conv = store.conversations[payload.conversationId];
      const now = new Date().toISOString();
      if (conv) {
        const mem = conv.members.find((m) => m.userId === this.userId);
        if (mem) mem.lastReadAt = now;
        writeLocalStore(store);
      }
      this.broadcast('conversation:read_receipt', {
        conversationId: payload.conversationId,
        userId: this.userId,
        readAt: now,
      });
      return;
    }

    if (event === 'call:initiate') {
      const store = readLocalStore();
      const callId = crypto.randomUUID?.() || `${Date.now()}`;
      const now = new Date().toISOString();
      const caller = store.users[this.userId]?.profile;
      const callee = store.users[payload.calleeId]?.profile;

      const record = {
        id: callId,
        callerId: this.userId,
        calleeId: payload.calleeId,
        roomId: null,
        callType: payload.callType,
        status: 'ringing' as const,
        startedAt: now,
        endedAt: null,
        durationSeconds: 0,
        caller: caller ? toPublicProfile(caller, this.userId) : undefined,
        callee: callee ? toPublicProfile(callee, this.userId) : null,
      };
      store.calls.unshift(record);
      writeLocalStore(store);

      this.broadcast('call:incoming', {
        targetUserId: payload.calleeId,
        callId,
        callType: payload.callType,
        startedAt: now,
        caller: caller ? toPublicProfile(caller, payload.calleeId) : undefined,
      });
      ack?.({ ok: true, call: record });
      return;
    }

    if (event === 'call:accept') {
      const store = readLocalStore();
      const rec = store.calls.find((c) => c.id === payload.callId);
      if (rec) rec.status = 'active';
      const callee = store.users[this.userId]?.profile;
      writeLocalStore(store);
      this.broadcast('call:accepted', {
        targetUserId: payload.callerId,
        callId: payload.callId,
        calleeId: this.userId,
        callee: callee ? toPublicProfile(callee, payload.callerId) : undefined,
      });
      return;
    }

    if (event === 'call:reject') {
      const store = readLocalStore();
      const rec = store.calls.find((c) => c.id === payload.callId);
      if (rec) {
        rec.status = 'rejected';
        rec.endedAt = new Date().toISOString();
      }
      writeLocalStore(store);
      this.broadcast('call:rejected', {
        targetUserId: payload.callerId,
        callId: payload.callId,
        reason: payload.reason,
      });
      return;
    }

    if (event === 'call:end') {
      const store = readLocalStore();
      const rec = store.calls.find((c) => c.id === payload.callId);
      if (rec) {
        rec.status = payload.missed ? 'missed' : 'ended';
        rec.endedAt = new Date().toISOString();
        rec.durationSeconds = Math.max(0, Math.round(payload.durationSeconds || 0));
      }
      writeLocalStore(store);
      if (payload.peerId) {
        this.broadcast('call:ended', {
          targetUserId: payload.peerId,
          callId: payload.callId,
        });
      }
      return;
    }

    if (event === 'webrtc:offer' || event === 'webrtc:answer' || event === 'webrtc:ice-candidate') {
      this.broadcast(event, { ...payload, fromUserId: this.userId });
      return;
    }

    if (event === 'webrtc:media-state') {
      this.broadcast('webrtc:media-state', { ...payload, userId: this.userId });
      return;
    }

    if (event === 'room:call-join') {
      const store = readLocalStore();
      const room = store.rooms[payload.roomId];
      const peers: Array<{ userId: string; profile: unknown }> = [];
      if (room) {
        for (const p of room.participants) {
          if (p.userId === this.userId) {
            p.inCall = true;
            p.isMuted = Boolean(payload.isMuted);
            p.isCameraOn = Boolean(payload.isCameraOn);
          } else if (p.inCall) {
            const prof = store.users[p.userId]?.profile;
            peers.push({
              userId: p.userId,
              profile: prof ? toPublicProfile(prof, this.userId) : null,
            });
          }
        }
        writeLocalStore(store);
        const me = store.users[this.userId]?.profile;
        this.broadcast('room:call-peer-joined', {
          roomId: payload.roomId,
          userId: this.userId,
          profile: me ? toPublicProfile(me) : null,
          isMuted: Boolean(payload.isMuted),
          isCameraOn: Boolean(payload.isCameraOn),
        });
      }
      ack?.({ ok: true, peers });
      return;
    }

    if (event === 'room:call-leave') {
      const store = readLocalStore();
      const room = store.rooms[payload.roomId];
      if (room) {
        for (const p of room.participants) {
          if (p.userId === this.userId) {
            p.inCall = false;
            p.isMuted = false;
            p.isCameraOn = false;
          }
        }
        writeLocalStore(store);
        this.broadcast('room:call-peer-left', {
          roomId: payload.roomId,
          userId: this.userId,
        });
      }
    }
  }

  disconnect() {
    this.connected = false;
    this.bc?.close();
    this.bc = null;
  }
}

class SupabaseRealtimeAdapter implements RealtimeClient {
  connected = true;
  private listeners = new Map<string, Set<(...args: any[]) => void>>();
  private channels = new Map<string, RealtimeChannel>();
  private globalChannel: RealtimeChannel | null = null;
  private userId = '';
  private initPromise: Promise<string> | null = null;

  constructor(tokenOrUserId: string) {
    this.initPromise = this.init(tokenOrUserId);
  }

  private async ensureUserId(): Promise<string> {
    if (this.userId) return this.userId;
    if (this.initPromise) return this.initPromise;
    return '';
  }

  private async init(fallback: string): Promise<string> {
    if (!supabase) return '';
    const { data: sessionData } = await supabase.auth.getSession();
    let uid = sessionData.session?.user?.id || '';
    if (!uid) {
      const { data } = await supabase.auth.getUser();
      uid = data.user?.id || fallback;
    }
    this.userId = uid;

    const ch = supabase
      .channel('vyron-global-signal', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'signal' }, ({ payload }) => {
        if (!payload) return;
        if (payload.targetUserId && payload.targetUserId !== this.userId) return;
        this.dispatch(payload.event, payload.data);
      })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${this.userId}` },
        ({ new: row }) => {
          this.dispatch('notification:new', {
            id: row.id,
            userId: row.user_id,
            actorId: row.actor_id,
            type: row.type,
            title: row.title,
            body: row.body,
            metadata: row.metadata || {},
            isRead: row.is_read,
            createdAt: row.created_at,
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => this.dispatch('friend:update', {})
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'rooms' },
        () => this.dispatch('room:created', {})
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${this.userId}` },
        () => this.dispatch('conversation:new', {})
      )
      .subscribe();

    this.globalChannel = ch;
    return this.userId;
  }

  private dispatch(event: string, ...args: any[]) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) fn(...args);
  }

  on(event: string, listener: (...args: any[]) => void) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  off(event: string, listener?: (...args: any[]) => void) {
    if (!listener) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.get(event)?.delete(listener);
  }

  private ensureChannel(key: string, conversationId?: string, roomId?: string) {
    if (!supabase || this.channels.has(key)) return;
    const ch = supabase.channel(`vyron-${key}`, { config: { broadcast: { self: false } } });

    if (conversationId) {
      ch.on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        async ({ new: row }) => {
          const { data: sender } = await supabase!
            .from('profiles')
            .select('id, vyron_id, username, display_name, avatar_url, bio, status, last_seen')
            .eq('id', row.sender_id)
            .maybeSingle();
          this.dispatch('message:new', {
            id: row.id,
            conversationId: row.conversation_id,
            senderId: row.sender_id,
            content: row.deleted_at ? 'This message was deleted' : row.content,
            messageType: row.message_type,
            fileUrl: row.file_url,
            fileName: row.file_name,
            fileSize: row.file_size,
            replyToId: row.reply_to_id,
            reactions: row.reactions || {},
            deletedAt: row.deleted_at,
            createdAt: row.created_at,
            sender: sender
              ? {
                  id: sender.id,
                  vyronId: sender.vyron_id,
                  username: sender.username,
                  displayName: sender.display_name,
                  avatarUrl: sender.avatar_url,
                  bio: sender.bio || '',
                  status: sender.status || 'online',
                  lastSeen: sender.last_seen,
                }
              : undefined,
          });
        }
      ).on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        ({ new: row }) => {
          this.dispatch('message:updated', {
            id: row.id,
            conversationId: row.conversation_id,
            senderId: row.sender_id,
            content: row.deleted_at ? 'This message was deleted' : row.content,
            messageType: row.message_type,
            fileUrl: row.deleted_at ? null : row.file_url,
            fileName: row.deleted_at ? null : row.file_name,
            fileSize: row.deleted_at ? null : row.file_size,
            replyToId: row.reply_to_id,
            reactions: row.reactions || {},
            deletedAt: row.deleted_at,
            createdAt: row.created_at,
          });
        }
      );
    }

    if (roomId) {
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_participants', filter: `room_id=eq.${roomId}` },
        () => this.dispatch('room:call-peer-joined', { roomId })
      );
    }

    ch.on('broadcast', { event: 'conv-event' }, ({ payload }) => {
      if (payload) this.dispatch(payload.event, payload.data);
    });

    ch.subscribe();
    this.channels.set(key, ch);
  }

  emit(event: string, ...args: any[]) {
    if (!supabase) return;
    const payload = args[0] || {};
    const ack = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : undefined;
    void this.emitAsync(event, payload, ack);
  }

  private async emitAsync(
    event: string,
    payload: any,
    ack?: (...args: any[]) => void
  ) {
    if (!supabase) return;
    const userId = await this.ensureUserId();
    if (!userId && event !== 'channel:join') {
      ack?.({ ok: false, error: 'Authentication required' });
      return;
    }

    if (event === 'channel:join') {
      if (payload.conversationId) this.ensureChannel(`conv-${payload.conversationId}`, payload.conversationId);
      if (payload.roomId) this.ensureChannel(`room-${payload.roomId}`, undefined, payload.roomId);
      return;
    }

    if (event === 'message:send') {
      supabase
        .from('messages')
        .insert({
          conversation_id: payload.conversationId,
          sender_id: userId,
          content: String(payload.content ?? '').trim(),
          message_type: payload.messageType || 'text',
          file_url: payload.fileUrl ?? null,
          file_name: payload.fileName ?? null,
          file_size: payload.fileSize ?? null,
          reply_to_id: payload.replyToId ?? null,
        })
        .select('*')
        .single()
        .then(({ data, error }) => {
          if (error) ack?.({ ok: false, error: error.message });
          else ack?.({ ok: true, message: data });
        });
      return;
    }

    if (event === 'message:react') {
      supabase
        .from('messages')
        .select('reactions')
        .eq('id', payload.messageId)
        .single()
        .then(({ data }) => {
          const reactions: Record<string, string[]> = { ...(data?.reactions || {}) };
          const arr = reactions[payload.emoji] || [];
          reactions[payload.emoji] = arr.includes(userId)
            ? arr.filter((id) => id !== userId)
            : [...arr, userId];
          if (reactions[payload.emoji].length === 0) delete reactions[payload.emoji];
          supabase!.from('messages').update({ reactions }).eq('id', payload.messageId).then(() => {});
        });
      return;
    }

    if (event === 'message:delete') {
      supabase
        .from('messages')
        .update({ deleted_at: new Date().toISOString(), content: '' })
        .eq('id', payload.messageId)
        .eq('sender_id', userId)
        .then(() => {});
      return;
    }

    if (event === 'typing:start' || event === 'typing:stop') {
      const ch = this.channels.get(`conv-${payload.conversationId}`);
      ch?.send({
        type: 'broadcast',
        event: 'conv-event',
        payload: {
          event: 'typing:update',
          data: {
            conversationId: payload.conversationId,
            userId,
            isTyping: event === 'typing:start',
          },
        },
      });
      return;
    }

    if (event === 'conversation:read') {
      supabase
        .from('conversation_members')
        .update({ last_read_at: new Date().toISOString() })
        .eq('conversation_id', payload.conversationId)
        .eq('user_id', userId)
        .then(() => {});
      return;
    }

    if (event === 'call:initiate') {
      supabase
        .from('call_history')
        .insert({
          caller_id: userId,
          callee_id: payload.calleeId,
          call_type: payload.callType,
          status: 'ringing',
        })
        .select('*')
        .single()
        .then(async ({ data, error }) => {
          if (error || !data) {
            ack?.({ ok: false, error: error?.message || 'Failed to initiate call' });
            return;
          }
          const { data: caller } = await supabase!
            .from('profiles')
            .select('id, vyron_id, username, display_name, avatar_url, bio, status, last_seen')
            .eq('id', userId)
            .single();
          this.globalChannel?.send({
            type: 'broadcast',
            event: 'signal',
            payload: {
              targetUserId: payload.calleeId,
              event: 'call:incoming',
              data: {
                callId: data.id,
                callType: payload.callType,
                startedAt: data.started_at,
                caller: caller
                  ? {
                      id: caller.id,
                      vyronId: caller.vyron_id,
                      username: caller.username,
                      displayName: caller.display_name,
                      avatarUrl: caller.avatar_url,
                      bio: caller.bio || '',
                      status: caller.status || 'online',
                      lastSeen: caller.last_seen,
                    }
                  : { id: userId, vyronId: '', username: 'user', displayName: 'User', avatarUrl: null, bio: '', status: 'online', lastSeen: '' },
              },
            },
          });
          ack?.({ ok: true, call: { id: data.id } });
        });
      return;
    }

    if (event === 'call:accept') {
      supabase.from('call_history').update({ status: 'active' }).eq('id', payload.callId).then(() => {});
      supabase
        .from('profiles')
        .select('id, vyron_id, username, display_name, avatar_url, bio, status, last_seen')
        .eq('id', userId)
        .single()
        .then(({ data: callee }) => {
          this.globalChannel?.send({
            type: 'broadcast',
            event: 'signal',
            payload: {
              targetUserId: payload.callerId,
              event: 'call:accepted',
              data: {
                callId: payload.callId,
                calleeId: userId,
                callee: callee
                  ? {
                      id: callee.id,
                      vyronId: callee.vyron_id,
                      username: callee.username,
                      displayName: callee.display_name,
                      avatarUrl: callee.avatar_url,
                      bio: callee.bio || '',
                      status: callee.status || 'online',
                      lastSeen: callee.last_seen,
                    }
                  : null,
              },
            },
          });
        });
      return;
    }

    if (event === 'call:reject') {
      supabase
        .from('call_history')
        .update({ status: 'rejected', ended_at: new Date().toISOString() })
        .eq('id', payload.callId)
        .then(() => {});
      this.globalChannel?.send({
        type: 'broadcast',
        event: 'signal',
        payload: {
          targetUserId: payload.callerId,
          event: 'call:rejected',
          data: { callId: payload.callId, reason: payload.reason },
        },
      });
      return;
    }

    if (event === 'call:end') {
      supabase
        .from('call_history')
        .update({
          status: payload.missed ? 'missed' : 'ended',
          ended_at: new Date().toISOString(),
          duration_seconds: payload.durationSeconds || 0,
        })
        .eq('id', payload.callId)
        .then(() => {});
      if (payload.peerId) {
        this.globalChannel?.send({
          type: 'broadcast',
          event: 'signal',
          payload: {
            targetUserId: payload.peerId,
            event: 'call:ended',
            data: { callId: payload.callId },
          },
        });
      }
      return;
    }

    if (event === 'webrtc:offer' || event === 'webrtc:answer' || event === 'webrtc:ice-candidate') {
      this.globalChannel?.send({
        type: 'broadcast',
        event: 'signal',
        payload: {
          targetUserId: payload.targetUserId,
          event,
          data: { ...payload, fromUserId: userId },
        },
      });
      return;
    }

    if (event === 'webrtc:media-state') {
      if (payload.roomId) {
        supabase
          .from('room_participants')
          .update({ is_muted: Boolean(payload.isMuted), is_camera_on: Boolean(payload.isCameraOn) })
          .eq('room_id', payload.roomId)
          .eq('user_id', userId)
          .then(() => {});
        this.channels.get(`room-${payload.roomId}`)?.send({
          type: 'broadcast',
          event: 'conv-event',
          payload: {
            event: 'webrtc:media-state',
            data: { ...payload, userId },
          },
        });
      } else if (payload.targetUserId) {
        this.globalChannel?.send({
          type: 'broadcast',
          event: 'signal',
          payload: {
            targetUserId: payload.targetUserId,
            event: 'webrtc:media-state',
            data: { ...payload, userId },
          },
        });
      }
      return;
    }

    if (event === 'room:call-join') {
      this.ensureChannel(`room-${payload.roomId}`, undefined, payload.roomId);
      supabase
        .from('room_participants')
        .update({ in_call: true, is_muted: Boolean(payload.isMuted), is_camera_on: Boolean(payload.isCameraOn) })
        .eq('room_id', payload.roomId)
        .eq('user_id', userId)
        .then(async () => {
          const { data: peers } = await supabase!
            .from('room_participants')
            .select('user_id')
            .eq('room_id', payload.roomId)
            .eq('in_call', true)
            .neq('user_id', userId);
          const peerIds = (peers || []).map((p) => String(p.user_id));
          const { data: profs } = peerIds.length
            ? await supabase!
                .from('profiles')
                .select('id, vyron_id, username, display_name, avatar_url, bio, status, last_seen')
                .in('id', peerIds)
            : { data: [] as any[] };
          const { data: myProf } = await supabase!
            .from('profiles')
            .select('id, vyron_id, username, display_name, avatar_url, bio, status, last_seen')
            .eq('id', userId)
            .single();

          this.channels.get(`room-${payload.roomId}`)?.send({
            type: 'broadcast',
            event: 'conv-event',
            payload: {
              event: 'room:call-peer-joined',
              data: {
                roomId: payload.roomId,
                userId,
                isMuted: Boolean(payload.isMuted),
                isCameraOn: Boolean(payload.isCameraOn),
                profile: myProf
                  ? {
                      id: myProf.id,
                      vyronId: myProf.vyron_id,
                      username: myProf.username,
                      displayName: myProf.display_name,
                      avatarUrl: myProf.avatar_url,
                      bio: myProf.bio || '',
                      status: myProf.status || 'online',
                      lastSeen: myProf.last_seen,
                    }
                  : null,
              },
            },
          });

          ack?.({
            ok: true,
            peers: peerIds.map((id) => {
              const p = (profs || []).find((x) => x.id === id);
              return {
                userId: id,
                profile: p
                  ? {
                      id: p.id,
                      vyronId: p.vyron_id,
                      username: p.username,
                      displayName: p.display_name,
                      avatarUrl: p.avatar_url,
                      bio: p.bio || '',
                      status: p.status || 'online',
                      lastSeen: p.last_seen,
                    }
                  : null,
              };
            }),
          });
        });
      return;
    }

    if (event === 'room:call-leave') {
      supabase
        .from('room_participants')
        .update({ in_call: false, is_muted: false, is_camera_on: false })
        .eq('room_id', payload.roomId)
        .eq('user_id', userId)
        .then(() => {
          this.channels.get(`room-${payload.roomId}`)?.send({
            type: 'broadcast',
            event: 'conv-event',
            payload: {
              event: 'room:call-peer-left',
              data: { roomId: payload.roomId, userId },
            },
          });
        });
    }
  }

  disconnect() {
    this.connected = false;
    this.globalChannel?.unsubscribe();
    this.channels.forEach((ch) => ch.unsubscribe());
    this.channels.clear();
  }
}

let socketInstance: Socket | RealtimeClient | null = null;

export function connectSocket(token: string): RealtimeClient {
  if (isSupabaseConfigured) {
    if (!socketInstance) {
      socketInstance = new SupabaseRealtimeAdapter(token);
    }
    return socketInstance;
  }

  if (getBackendModeSync() === 'browser' || (!API_BASE && token.startsWith('local:'))) {
    if (!socketInstance) {
      socketInstance = new BrowserBroadcastRealtimeAdapter(token);
    }
    return socketInstance;
  }

  if (socketInstance && 'auth' in socketInstance) {
    (socketInstance as Socket).auth = { token };
    if (!socketInstance.connected) {
      (socketInstance as Socket).connect();
    }
    return socketInstance;
  }

  socketInstance = io(SOCKET_URL || window.location.origin, {
    auth: { token },
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
  });

  return socketInstance;
}

export function getSocket(): RealtimeClient | null {
  return socketInstance;
}

export function disconnectSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
