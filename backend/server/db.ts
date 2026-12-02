import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CallPreferences,
  NotificationSettings,
  PrivacySettings,
  PublicProfile,
  UserProfile,
} from '../shared/types.js';

const dbPath = path.resolve(process.env.SQLITE_PATH || './server/data/vyron.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const uploadDir = path.resolve(process.env.UPLOAD_DIR || './server/uploads');
fs.mkdirSync(uploadDir, { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    vyron_id TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    bio TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'online',
    last_seen TEXT NOT NULL,
    theme_preference TEXT NOT NULL DEFAULT 'void',
    privacy_settings TEXT NOT NULL,
    notification_settings TEXT NOT NULL,
    call_preferences TEXT NOT NULL,
    blocked_user_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_profiles_username ON profiles(username);
  CREATE INDEX IF NOT EXISTS idx_profiles_vyron_id ON profiles(vyron_id);

  CREATE TABLE IF NOT EXISTS friend_requests (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(sender_id, receiver_id)
  );

  CREATE TABLE IF NOT EXISTS friendships (
    id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    user_b TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(user_a, user_b)
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT,
    avatar_url TEXT,
    room_id TEXT,
    created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversation_members (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    last_read_at TEXT,
    joined_at TEXT NOT NULL,
    PRIMARY KEY(conversation_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    message_type TEXT NOT NULL DEFAULT 'text',
    file_url TEXT,
    file_name TEXT,
    file_size INTEGER,
    reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
    reactions TEXT NOT NULL DEFAULT '{}',
    deleted_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_private INTEGER NOT NULL DEFAULT 0,
    passcode_hash TEXT,
    owner_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    is_active INTEGER NOT NULL DEFAULT 1,
    max_participants INTEGER NOT NULL DEFAULT 25,
    created_at TEXT NOT NULL,
    expires_at TEXT
  );

  CREATE TABLE IF NOT EXISTS room_participants (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    is_muted INTEGER NOT NULL DEFAULT 0,
    is_camera_on INTEGER NOT NULL DEFAULT 0,
    in_call INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT NOT NULL,
    UNIQUE(room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS call_history (
    id TEXT PRIMARY KEY,
    caller_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    callee_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
    call_type TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
`);

export const DEFAULT_PRIVACY: PrivacySettings = {
  showOnlineStatus: true,
  allowMessagesFrom: 'everyone',
  allowCallsFrom: 'everyone',
  searchableById: true,
};

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  soundEnabled: true,
  desktopNotifications: true,
  messagePreviews: true,
  callAlerts: true,
  roomAlerts: true,
};

export const DEFAULT_CALL_PREFS: CallPreferences = {
  preferredAudioInput: '',
  preferredAudioOutput: '',
  preferredVideoInput: '',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
};

export function mapUserProfile(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    vyronId: String(row.vyron_id),
    email: String(row.email),
    username: String(row.username),
    displayName: String(row.display_name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    bio: String(row.bio ?? ''),
    status: (row.status as UserProfile['status']) || 'online',
    lastSeen: String(row.last_seen),
    themePreference: (row.theme_preference as UserProfile['themePreference']) || 'void',
    privacySettings: safeJsonParse<PrivacySettings>(row.privacy_settings, DEFAULT_PRIVACY),
    notificationSettings: safeJsonParse<NotificationSettings>(row.notification_settings, DEFAULT_NOTIFICATIONS),
    callPreferences: safeJsonParse<CallPreferences>(row.call_preferences, DEFAULT_CALL_PREFS),
    blockedUserIds: safeJsonParse<string[]>(row.blocked_user_ids, []),
    createdAt: String(row.created_at),
  };
}

export function mapPublicProfile(row: Record<string, unknown>, viewerId?: string): PublicProfile {
  const privacy = safeJsonParse<PrivacySettings>(row.privacy_settings, DEFAULT_PRIVACY);
  const rawStatus = (row.status as PublicProfile['status']) || 'offline';
  const showStatus = privacy.showOnlineStatus || String(row.id) === viewerId;
  return {
    id: String(row.id),
    vyronId: String(row.vyron_id),
    username: String(row.username),
    displayName: String(row.display_name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    bio: String(row.bio ?? ''),
    status: showStatus ? rawStatus : 'offline',
    lastSeen: String(row.last_seen),
  };
}

export function safeJsonParse<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function areFriends(userId1: string, userId2: string): boolean {
  const [a, b] = userId1 < userId2 ? [userId1, userId2] : [userId2, userId1];
  const row = db
    .prepare('SELECT id FROM friendships WHERE user_a = ? AND user_b = ?')
    .get(a, b);
  return Boolean(row);
}

export function isBlockedBetween(userId1: string, userId2: string): boolean {
  const rows = db
    .prepare('SELECT id, blocked_user_ids FROM profiles WHERE id IN (?, ?)')
    .all(userId1, userId2) as Array<{ id: string; blocked_user_ids: string }>;
  for (const r of rows) {
    const blocked = safeJsonParse<string[]>(r.blocked_user_ids, []);
    if (r.id === userId1 && blocked.includes(userId2)) return true;
    if (r.id === userId2 && blocked.includes(userId1)) return true;
  }
  return false;
}
