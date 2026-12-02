import crypto from 'node:crypto';
import type { Server as SocketIOServer } from 'socket.io';
import { db, mapPublicProfile, safeJsonParse } from './db.js';
import {
  extractRoomIdentifier,
  normalizeShortRoomCode,
} from '../utils/roomCode.js';
import type {
  CallRecord,
  ChatMessage,
  Conversation,
  ConversationMember,
  NotificationType,
  PublicProfile,
  RoomParticipant,
  VyronNotification,
  VyronRoom,
} from '../shared/types.js';

export function getPublicProfileById(id: string, viewerId?: string): PublicProfile | null {
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapPublicProfile(row, viewerId) : null;
}

export function hydrateMessage(
  row: Record<string, unknown>,
  viewerId?: string
): ChatMessage {
  const sender = getPublicProfileById(String(row.sender_id), viewerId) ?? undefined;
  let replyTo: ChatMessage['replyTo'] = null;

  if (row.reply_to_id) {
    const replyRow = db
      .prepare('SELECT id, sender_id, content, message_type, deleted_at FROM messages WHERE id = ?')
      .get(String(row.reply_to_id)) as Record<string, unknown> | undefined;
    if (replyRow) {
      const replySender = getPublicProfileById(String(replyRow.sender_id), viewerId);
      replyTo = {
        id: String(replyRow.id),
        senderName: replySender?.displayName || 'Unknown',
        content: replyRow.deleted_at ? 'Message deleted' : String(replyRow.content),
        messageType: String(replyRow.message_type),
      };
    }
  }

  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    senderId: String(row.sender_id),
    content: row.deleted_at ? 'This message was deleted' : String(row.content),
    messageType: row.message_type as ChatMessage['messageType'],
    fileUrl: row.deleted_at ? null : row.file_url ? String(row.file_url) : null,
    fileName: row.deleted_at ? null : row.file_name ? String(row.file_name) : null,
    fileSize: row.deleted_at ? null : row.file_size ? Number(row.file_size) : null,
    replyToId: row.reply_to_id ? String(row.reply_to_id) : null,
    replyTo,
    reactions: safeJsonParse<Record<string, string[]>>(row.reactions, {}),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at),
    sender,
  };
}

export function hydrateConversation(conversationId: string, viewerId: string): Conversation | null {
  const convRow = db
    .prepare('SELECT * FROM conversations WHERE id = ?')
    .get(conversationId) as Record<string, unknown> | undefined;
  if (!convRow) return null;

  const memberRows = db
    .prepare(
      `SELECT cm.user_id, cm.role, cm.last_read_at, p.*
       FROM conversation_members cm
       JOIN profiles p ON p.id = cm.user_id
       WHERE cm.conversation_id = ?`
    )
    .all(conversationId) as Array<Record<string, unknown>>;

  const members: ConversationMember[] = memberRows.map((m) => ({
    userId: String(m.user_id),
    role: m.role as ConversationMember['role'],
    lastReadAt: m.last_read_at ? String(m.last_read_at) : null,
    profile: mapPublicProfile(m, viewerId),
  }));

  const viewerMember = members.find((m) => m.userId === viewerId);
  const lastMsgRow = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(conversationId) as Record<string, unknown> | undefined;

  const lastMessage = lastMsgRow ? hydrateMessage(lastMsgRow, viewerId) : null;

  let unreadCount = 0;
  if (viewerMember) {
    if (viewerMember.lastReadAt) {
      const countRow = db
        .prepare(
          'SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND created_at > ? AND sender_id != ?'
        )
        .get(conversationId, viewerMember.lastReadAt, viewerId) as { cnt: number };
      unreadCount = Number(countRow.cnt || 0);
    } else {
      const countRow = db
        .prepare('SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND sender_id != ?')
        .get(conversationId, viewerId) as { cnt: number };
      unreadCount = Number(countRow.cnt || 0);
    }
  }

  return {
    id: String(convRow.id),
    type: convRow.type as Conversation['type'],
    name: convRow.name ? String(convRow.name) : null,
    avatarUrl: convRow.avatar_url ? String(convRow.avatar_url) : null,
    roomId: convRow.room_id ? String(convRow.room_id) : null,
    createdBy: String(convRow.created_by),
    createdAt: String(convRow.created_at),
    updatedAt: String(convRow.updated_at),
    members,
    lastMessage,
    unreadCount,
  };
}

export function hydrateRoom(roomRow: Record<string, unknown>, viewerId?: string): VyronRoom {
  const roomId = String(roomRow.id);
  const participantRows = db
    .prepare(
      `SELECT rp.id as rp_id, rp.room_id, rp.user_id, rp.role, rp.is_muted, rp.is_camera_on, rp.in_call, rp.joined_at, p.*
       FROM room_participants rp
       JOIN profiles p ON p.id = rp.user_id
       WHERE rp.room_id = ?
       ORDER BY rp.joined_at ASC`
    )
    .all(roomId) as Array<Record<string, unknown>>;

  const participants: RoomParticipant[] = participantRows.map((p) => ({
    id: String(p.rp_id),
    roomId: String(p.room_id),
    userId: String(p.user_id),
    role: p.role as RoomParticipant['role'],
    isMuted: Boolean(p.is_muted),
    isCameraOn: Boolean(p.is_camera_on),
    inCall: Boolean(p.in_call),
    joinedAt: String(p.joined_at),
    profile: mapPublicProfile(p, viewerId),
  }));

  return {
    id: roomId,
    roomCode: String(roomRow.room_code),
    name: String(roomRow.name),
    description: String(roomRow.description ?? ''),
    isPrivate: Boolean(roomRow.is_private),
    hasPasscode: Boolean(roomRow.passcode_hash),
    ownerId: String(roomRow.owner_id),
    conversationId: String(roomRow.conversation_id),
    isActive: Boolean(roomRow.is_active),
    maxParticipants: Number(roomRow.max_participants || 25),
    createdAt: String(roomRow.created_at),
    expiresAt: roomRow.expires_at ? String(roomRow.expires_at) : null,
    owner: getPublicProfileById(String(roomRow.owner_id), viewerId) ?? undefined,
    participants,
  };
}

export function hydrateCallRecord(row: Record<string, unknown>, viewerId: string): CallRecord {
  let roomName: string | null = null;
  if (row.room_id) {
    const room = db
      .prepare('SELECT name FROM rooms WHERE id = ?')
      .get(String(row.room_id)) as { name: string } | undefined;
    roomName = room?.name ?? null;
  }

  return {
    id: String(row.id),
    callerId: String(row.caller_id),
    calleeId: row.callee_id ? String(row.callee_id) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    callType: row.call_type as CallRecord['callType'],
    status: row.status as CallRecord['status'],
    startedAt: String(row.started_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    durationSeconds: Number(row.duration_seconds || 0),
    caller: getPublicProfileById(String(row.caller_id), viewerId) ?? undefined,
    callee: row.callee_id ? getPublicProfileById(String(row.callee_id), viewerId) : null,
    roomName,
  };
}

export function createNotification(params: {
  io?: SocketIOServer;
  userId: string;
  actorId?: string | null;
  type: NotificationType;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}): VyronNotification {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const metadata = params.metadata ?? {};

  db.prepare(
    `INSERT INTO notifications (id, user_id, actor_id, type, title, body, metadata, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    params.userId,
    params.actorId ?? null,
    params.type,
    params.title,
    params.body,
    JSON.stringify(metadata),
    createdAt
  );

  const actor = params.actorId ? getPublicProfileById(params.actorId, params.userId) : null;
  const notification: VyronNotification = {
    id,
    userId: params.userId,
    actorId: params.actorId ?? null,
    type: params.type,
    title: params.title,
    body: params.body,
    metadata,
    isRead: false,
    createdAt,
    actor,
  };

  if (params.io) {
    params.io.to(`user:${params.userId}`).emit('notification:new', notification);
  }
  return notification;
}

export function extractServerRoomIdentifier(raw: string): string {
  return extractRoomIdentifier(raw);
}

export function findRoomByIdentifier(raw: string): Record<string, unknown> | undefined {
  const identifier = extractServerRoomIdentifier(raw);
  if (!identifier) return undefined;

  const upper = identifier.toUpperCase();
  const lower = identifier.toLowerCase();
  const prefixed = normalizeShortRoomCode(upper).toUpperCase();

  return db
    .prepare(
      'SELECT * FROM rooms WHERE UPPER(room_code) = ? OR UPPER(room_code) = ? OR LOWER(id) = ? LIMIT 1'
    )
    .get(upper, prefixed, lower) as Record<string, unknown> | undefined;
}

