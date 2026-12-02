import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { verifyAuthToken } from './auth.js';
import {
  areFriends,
  db,
  DEFAULT_PRIVACY,
  isBlockedBetween,
  safeJsonParse,
} from './db.js';
import {
  createNotification,
  getPublicProfileById,
  hydrateCallRecord,
  hydrateMessage,
} from './helpers.js';
import type { PrivacySettings } from '../shared/types.js';

interface AuthedSocket extends Socket {
  userId?: string;
}

const activeSocketsByUser = new Map<string, Set<string>>();

export function isUserOnline(userId: string): boolean {
  const set = activeSocketsByUser.get(userId);
  return Boolean(set && set.size > 0);
}

export function initSocketServer(httpServer: HttpServer, clientOrigin: string): SocketIOServer {
  const corsOrigin =
    clientOrigin.trim() === '*'
      ? true
      : clientOrigin
          .split(',')
          .map((s) => s.trim().replace(/\/$/, ''))
          .filter(Boolean);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
    maxHttpBufferSize: 1e6,
  });

  io.use((socket: AuthedSocket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : '';
    if (!token) {
      next(new Error('Authentication token required'));
      return;
    }
    const userId = verifyAuthToken(token);
    if (!userId) {
      next(new Error('Invalid authentication token'));
      return;
    }
    const profile = db.prepare('SELECT id FROM profiles WHERE id = ?').get(userId);
    if (!profile) {
      next(new Error('User profile not found'));
      return;
    }
    socket.userId = userId;
    next();
  });

  io.on('connection', (socket: AuthedSocket) => {
    const userId = socket.userId!;
    socket.join(`user:${userId}`);

    let sockets = activeSocketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set<string>();
      activeSocketsByUser.set(userId, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);

    // Join all conversations and rooms the user belongs to
    const memberConvs = db
      .prepare('SELECT conversation_id FROM conversation_members WHERE user_id = ?')
      .all(userId) as Array<{ conversation_id: string }>;
    for (const row of memberConvs) {
      socket.join(`conv:${row.conversation_id}`);
    }

    const memberRooms = db
      .prepare('SELECT room_id FROM room_participants WHERE user_id = ?')
      .all(userId) as Array<{ room_id: string }>;
    for (const row of memberRooms) {
      socket.join(`room:${row.room_id}`);
    }

    if (wasOffline) {
      const now = new Date().toISOString();
      db.prepare("UPDATE profiles SET status = CASE WHEN status = 'offline' THEN 'online' ELSE status END, last_seen = ? WHERE id = ?").run(
        now,
        userId
      );
      const profile = getPublicProfileById(userId, userId);
      io.emit('presence:update', {
        userId,
        status: profile?.status ?? 'online',
        lastSeen: now,
      });
    }

    // Allow client to join newly created conversation/room channels
    socket.on('channel:join', (payload: { conversationId?: string; roomId?: string }) => {
      if (payload?.conversationId) {
        const isMember = db
          .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
          .get(payload.conversationId, userId);
        if (isMember) socket.join(`conv:${payload.conversationId}`);
      }
      if (payload?.roomId) {
        const isParticipant = db
          .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
          .get(payload.roomId, userId);
        if (isParticipant) socket.join(`room:${payload.roomId}`);
      }
    });

    // Messaging: send
    socket.on(
      'message:send',
      (
        payload: {
          conversationId: string;
          content: string;
          messageType?: 'text' | 'image' | 'file';
          fileUrl?: string | null;
          fileName?: string | null;
          fileSize?: number | null;
          replyToId?: string | null;
        },
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        try {
          const conversationId = String(payload?.conversationId || '');
          const isMember = db
            .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
            .get(conversationId, userId);
          if (!isMember) {
            ack?.({ ok: false, error: 'Not a member of this conversation' });
            return;
          }

          const conv = db
            .prepare('SELECT type FROM conversations WHERE id = ?')
            .get(conversationId) as { type: string } | undefined;

          const members = db
            .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
            .all(conversationId) as Array<{ user_id: string }>;

          if (conv?.type === 'direct') {
            const peer = members.find((m) => m.user_id !== userId);
            if (peer && isBlockedBetween(userId, peer.user_id)) {
              ack?.({ ok: false, error: 'Messaging is blocked between these users' });
              return;
            }
          }

          const content = String(payload.content ?? '').trim();
          const messageType = payload.messageType || 'text';
          if (!content && !payload.fileUrl) {
            ack?.({ ok: false, error: 'Message cannot be empty' });
            return;
          }

          const id = crypto.randomUUID();
          const now = new Date().toISOString();

          db.prepare(
            `INSERT INTO messages (
              id, conversation_id, sender_id, content, message_type,
              file_url, file_name, file_size, reply_to_id, reactions, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
          ).run(
            id,
            conversationId,
            userId,
            content.slice(0, 4000),
            messageType,
            payload.fileUrl ?? null,
            payload.fileName ?? null,
            payload.fileSize ?? null,
            payload.replyToId ?? null,
            now
          );

          db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
          db.prepare('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?').run(
            now,
            conversationId,
            userId
          );

          const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<
            string,
            unknown
          >;
          const hydrated = hydrateMessage(row, userId);

          io.to(`conv:${conversationId}`).emit('message:new', hydrated);
          for (const m of members) {
            io.to(`user:${m.user_id}`).emit('conversation:bump', {
              conversationId,
              lastMessage: hydrated,
              senderId: userId,
            });
            if (m.user_id !== userId) {
              const sender = getPublicProfileById(userId, m.user_id);
              createNotification({
                io,
                userId: m.user_id,
                actorId: userId,
                type: 'message',
                title: sender?.displayName || 'New message',
                body:
                  messageType === 'text'
                    ? content.slice(0, 120)
                    : `Sent ${messageType === 'image' ? 'an image' : 'a file'}`,
                metadata: { conversationId, messageId: id },
              });
            }
          }

          ack?.({ ok: true, message: hydrated });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to send message',
          });
        }
      }
    );

    // Messaging: react
    socket.on('message:react', (payload: { messageId: string; emoji: string }) => {
      const msgRow = db
        .prepare('SELECT * FROM messages WHERE id = ?')
        .get(payload?.messageId) as Record<string, unknown> | undefined;
      if (!msgRow || msgRow.deleted_at) return;

      const convId = String(msgRow.conversation_id);
      const isMember = db
        .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
        .get(convId, userId);
      if (!isMember) return;

      const emoji = String(payload.emoji || '').slice(0, 16);
      if (!emoji) return;

      const reactions = safeJsonParse<Record<string, string[]>>(msgRow.reactions, {});
      const list = reactions[emoji] ?? [];
      if (list.includes(userId)) {
        const filtered = list.filter((id) => id !== userId);
        if (filtered.length === 0) delete reactions[emoji];
        else reactions[emoji] = filtered;
      } else {
        reactions[emoji] = [...list, userId];
      }

      db.prepare('UPDATE messages SET reactions = ? WHERE id = ?').run(
        JSON.stringify(reactions),
        String(msgRow.id)
      );

      const updatedRow = db
        .prepare('SELECT * FROM messages WHERE id = ?')
        .get(String(msgRow.id)) as Record<string, unknown>;
      io.to(`conv:${convId}`).emit('message:updated', hydrateMessage(updatedRow, userId));
    });

    // Messaging: delete
    socket.on('message:delete', (payload: { messageId: string }) => {
      const msgRow = db
        .prepare('SELECT * FROM messages WHERE id = ?')
        .get(payload?.messageId) as Record<string, unknown> | undefined;
      if (!msgRow || String(msgRow.sender_id) !== userId) return;

      const now = new Date().toISOString();
      db.prepare('UPDATE messages SET deleted_at = ?, content = ? WHERE id = ?').run(
        now,
        '',
        String(msgRow.id)
      );
      const updatedRow = db
        .prepare('SELECT * FROM messages WHERE id = ?')
        .get(String(msgRow.id)) as Record<string, unknown>;
      io.to(`conv:${String(msgRow.conversation_id)}`).emit(
        'message:updated',
        hydrateMessage(updatedRow, userId)
      );
    });

    // Typing indicators
    socket.on('typing:start', (payload: { conversationId: string }) => {
      if (!payload?.conversationId) return;
      socket.to(`conv:${payload.conversationId}`).emit('typing:update', {
        conversationId: payload.conversationId,
        userId,
        isTyping: true,
      });
    });

    socket.on('typing:stop', (payload: { conversationId: string }) => {
      if (!payload?.conversationId) return;
      socket.to(`conv:${payload.conversationId}`).emit('typing:update', {
        conversationId: payload.conversationId,
        userId,
        isTyping: false,
      });
    });

    // Read receipts
    socket.on('conversation:read', (payload: { conversationId: string }) => {
      if (!payload?.conversationId) return;
      const now = new Date().toISOString();
      db.prepare(
        'UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?'
      ).run(now, payload.conversationId, userId);
      socket.to(`conv:${payload.conversationId}`).emit('conversation:read_receipt', {
        conversationId: payload.conversationId,
        userId,
        readAt: now,
      });
    });

    // =========================================================================
    // WebRTC 1-to-1 & Room Call Signaling
    // =========================================================================
    socket.on(
      'call:initiate',
      (
        payload: { calleeId: string; callType: 'audio' | 'video' },
        ack?: (res: { ok: boolean; call?: unknown; error?: string }) => void
      ) => {
        const calleeId = String(payload?.calleeId || '');
        if (!calleeId || calleeId === userId) {
          ack?.({ ok: false, error: 'Invalid callee' });
          return;
        }
        if (isBlockedBetween(userId, calleeId)) {
          ack?.({ ok: false, error: 'Cannot call this user due to block settings' });
          return;
        }
        const calleeRow = db
          .prepare('SELECT privacy_settings FROM profiles WHERE id = ?')
          .get(calleeId) as { privacy_settings: string } | undefined;
        if (!calleeRow) {
          ack?.({ ok: false, error: 'Recipient not found' });
          return;
        }
        const privacy = safeJsonParse<PrivacySettings>(
          calleeRow.privacy_settings,
          DEFAULT_PRIVACY
        );
        if (privacy.allowCallsFrom === 'friends' && !areFriends(userId, calleeId)) {
          ack?.({ ok: false, error: 'This user only accepts calls from friends' });
          return;
        }

        const callId = crypto.randomUUID();
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO call_history (id, caller_id, callee_id, call_type, status, started_at, duration_seconds)
           VALUES (?, ?, ?, ?, 'ringing', ?, 0)`
        ).run(callId, userId, calleeId, payload.callType, now);

        const callRow = db.prepare('SELECT * FROM call_history WHERE id = ?').get(callId) as Record<
          string,
          unknown
        >;
        const record = hydrateCallRecord(callRow, userId);
        const callerProfile = getPublicProfileById(userId, calleeId);

        io.to(`user:${calleeId}`).emit('call:incoming', {
          callId,
          callType: payload.callType,
          caller: callerProfile,
          startedAt: now,
        });

        ack?.({ ok: true, call: record });
      }
    );

    socket.on('call:accept', (payload: { callId: string; callerId: string }) => {
      const now = new Date().toISOString();
      db.prepare(
        "UPDATE call_history SET status = 'active', started_at = ? WHERE id = ? AND callee_id = ?"
      ).run(now, payload.callId, userId);
      io.to(`user:${payload.callerId}`).emit('call:accepted', {
        callId: payload.callId,
        calleeId: userId,
        callee: getPublicProfileById(userId, payload.callerId),
      });
    });

    socket.on('call:reject', (payload: { callId: string; callerId: string; reason?: string }) => {
      const now = new Date().toISOString();
      db.prepare(
        "UPDATE call_history SET status = 'rejected', ended_at = ? WHERE id = ?"
      ).run(now, payload.callId);
      io.to(`user:${payload.callerId}`).emit('call:rejected', {
        callId: payload.callId,
        reason: payload.reason || 'Call declined',
      });
    });

    socket.on(
      'call:end',
      (payload: { callId: string; peerId?: string; durationSeconds?: number; missed?: boolean }) => {
        const now = new Date().toISOString();
        const callRow = db
          .prepare('SELECT * FROM call_history WHERE id = ?')
          .get(payload.callId) as Record<string, unknown> | undefined;
        if (!callRow) return;

        const nextStatus = payload.missed
          ? 'missed'
          : callRow.status === 'ringing'
          ? 'missed'
          : 'ended';
        const duration = Math.max(0, Math.round(payload.durationSeconds || 0));

        db.prepare(
          'UPDATE call_history SET status = ?, ended_at = ?, duration_seconds = ? WHERE id = ?'
        ).run(nextStatus, now, duration, payload.callId);

        if (payload.peerId) {
          io.to(`user:${payload.peerId}`).emit('call:ended', {
            callId: payload.callId,
            endedBy: userId,
            durationSeconds: duration,
          });
        }

        if (nextStatus === 'missed' && callRow.callee_id) {
          const caller = getPublicProfileById(String(callRow.caller_id), String(callRow.callee_id));
          createNotification({
            io,
            userId: String(callRow.callee_id),
            actorId: String(callRow.caller_id),
            type: 'missed_call',
            title: 'Missed call',
            body: `${caller?.displayName || 'Someone'} tried to ${
              callRow.call_type === 'video' ? 'video call' : 'call'
            } you`,
            metadata: { callId: payload.callId, callType: callRow.call_type },
          });
        }
      }
    );

    // Direct & Mesh WebRTC SDP / ICE forwarding
    socket.on(
      'webrtc:offer',
      (payload: { targetUserId: string; sdp: unknown; callId?: string; roomId?: string }) => {
        io.to(`user:${payload.targetUserId}`).emit('webrtc:offer', {
          fromUserId: userId,
          sdp: payload.sdp,
          callId: payload.callId,
          roomId: payload.roomId,
        });
      }
    );

    socket.on(
      'webrtc:answer',
      (payload: { targetUserId: string; sdp: unknown; callId?: string; roomId?: string }) => {
        io.to(`user:${payload.targetUserId}`).emit('webrtc:answer', {
          fromUserId: userId,
          sdp: payload.sdp,
          callId: payload.callId,
          roomId: payload.roomId,
        });
      }
    );

    socket.on(
      'webrtc:ice-candidate',
      (payload: { targetUserId: string; candidate: unknown; callId?: string; roomId?: string }) => {
        io.to(`user:${payload.targetUserId}`).emit('webrtc:ice-candidate', {
          fromUserId: userId,
          candidate: payload.candidate,
          callId: payload.callId,
          roomId: payload.roomId,
        });
      }
    );

    socket.on(
      'webrtc:media-state',
      (payload: {
        targetUserId?: string;
        roomId?: string;
        isMuted: boolean;
        isCameraOn: boolean;
        isScreenSharing?: boolean;
      }) => {
        if (payload.roomId) {
          db.prepare(
            'UPDATE room_participants SET is_muted = ?, is_camera_on = ? WHERE room_id = ? AND user_id = ?'
          ).run(payload.isMuted ? 1 : 0, payload.isCameraOn ? 1 : 0, payload.roomId, userId);

          socket.to(`room:${payload.roomId}`).emit('webrtc:media-state', {
            userId,
            roomId: payload.roomId,
            isMuted: payload.isMuted,
            isCameraOn: payload.isCameraOn,
            isScreenSharing: Boolean(payload.isScreenSharing),
          });
        } else if (payload.targetUserId) {
          io.to(`user:${payload.targetUserId}`).emit('webrtc:media-state', {
            userId,
            isMuted: payload.isMuted,
            isCameraOn: payload.isCameraOn,
            isScreenSharing: Boolean(payload.isScreenSharing),
          });
        }
      }
    );

    // Room mesh call join/leave
    socket.on(
      'room:call-join',
      (
        payload: { roomId: string; isMuted?: boolean; isCameraOn?: boolean },
        ack?: (res: { ok: boolean; peers?: Array<{ userId: string; profile: unknown }>; error?: string }) => void
      ) => {
        const roomId = String(payload?.roomId || '');
        const participant = db
          .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
          .get(roomId, userId);
        if (!participant) {
          ack?.({ ok: false, error: 'You must join the room before joining the call' });
          return;
        }

        const existingCallPeers = db
          .prepare(
            'SELECT user_id FROM room_participants WHERE room_id = ? AND in_call = 1 AND user_id != ?'
          )
          .all(roomId, userId) as Array<{ user_id: string }>;

        db.prepare(
          'UPDATE room_participants SET in_call = 1, is_muted = ?, is_camera_on = ? WHERE room_id = ? AND user_id = ?'
        ).run(payload.isMuted ? 1 : 0, payload.isCameraOn ? 1 : 0, roomId, userId);

        const profile = getPublicProfileById(userId, userId);
        socket.to(`room:${roomId}`).emit('room:call-peer-joined', {
          roomId,
          userId,
          profile,
          isMuted: Boolean(payload.isMuted),
          isCameraOn: Boolean(payload.isCameraOn),
        });

        const peers = existingCallPeers.map((p) => ({
          userId: p.user_id,
          profile: getPublicProfileById(p.user_id, userId),
        }));

        ack?.({ ok: true, peers });
      }
    );

    socket.on('room:call-leave', (payload: { roomId: string }) => {
      const roomId = String(payload?.roomId || '');
      db.prepare(
        'UPDATE room_participants SET in_call = 0, is_muted = 0, is_camera_on = 0 WHERE room_id = ? AND user_id = ?'
      ).run(roomId, userId);
      socket.to(`room:${roomId}`).emit('room:call-peer-left', {
        roomId,
        userId,
      });
    });

    socket.on('disconnect', () => {
      const set = activeSocketsByUser.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          activeSocketsByUser.delete(userId);
          const now = new Date().toISOString();
          db.prepare("UPDATE profiles SET status = 'offline', last_seen = ? WHERE id = ?").run(
            now,
            userId
          );
          // Clean up any active room call flags for disconnected user
          const activeRooms = db
            .prepare('SELECT room_id FROM room_participants WHERE user_id = ? AND in_call = 1')
            .all(userId) as Array<{ room_id: string }>;
          db.prepare('UPDATE room_participants SET in_call = 0 WHERE user_id = ?').run(userId);
          for (const r of activeRooms) {
            io.to(`room:${r.room_id}`).emit('room:call-peer-left', {
              roomId: r.room_id,
              userId,
            });
          }

          io.emit('presence:update', {
            userId,
            status: 'offline',
            lastSeen: now,
          });
        }
      }
    });
  });

  return io;
}
