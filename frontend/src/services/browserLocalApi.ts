import type {
  CallPreferences,
  CallRecord,
  ChatMessage,
  Conversation,
  ConversationMember,
  FriendRequest,
  NotificationSettings,
  PrivacySettings,
  PublicProfile,
  RoomParticipant,
  UserProfile,
  VyronNotification,
  VyronRoom,
} from '@/types/vyron';
import { extractRoomIdentifier, normalizeShortRoomCode } from '@/utils/roomCode';

const STORE_KEY = 'vyron_local_store_v1';
const TOKEN_KEY = 'vyron_auth_token';

interface StoredUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  profile: UserProfile;
}

interface StoredConvRecord {
  id: string;
  type: 'direct' | 'group' | 'room';
  name: string | null;
  avatarUrl: string | null;
  roomId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  members: Array<{
    userId: string;
    role: 'owner' | 'admin' | 'member';
    lastReadAt: string | null;
  }>;
}

interface StoredRoomRecord {
  id: string;
  roomCode: string;
  name: string;
  description: string;
  isPrivate: boolean;
  passcodeHash: string | null;
  ownerId: string;
  conversationId: string;
  isActive: boolean;
  maxParticipants: number;
  createdAt: string;
  expiresAt: string | null;
  participants: Array<{
    id: string;
    roomId: string;
    userId: string;
    role: 'owner' | 'moderator' | 'member';
    isMuted: boolean;
    isCameraOn: boolean;
    inCall: boolean;
    joinedAt: string;
  }>;
}

interface LocalStore {
  users: Record<string, StoredUserRecord>;
  friendRequests: FriendRequest[];
  friendships: Array<{ id: string; userA: string; userB: string; createdAt: string }>;
  conversations: Record<string, StoredConvRecord>;
  messages: ChatMessage[];
  rooms: Record<string, StoredRoomRecord>;
  calls: CallRecord[];
  notifications: VyronNotification[];
  resets: Record<string, { userId: string; expiresAt: number }>;
}

const DEFAULT_PRIVACY: PrivacySettings = {
  showOnlineStatus: true,
  allowMessagesFrom: 'everyone',
  allowCallsFrom: 'everyone',
  searchableById: true,
};

const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  soundEnabled: true,
  desktopNotifications: true,
  messagePreviews: true,
  callAlerts: true,
  roomAlerts: true,
};

const DEFAULT_CALL_PREFS: CallPreferences = {
  preferredAudioInput: '',
  preferredAudioOutput: '',
  preferredVideoInput: '',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
};

export function readLocalStore(): LocalStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as LocalStore;
  } catch {
    // Fallback to clean store
  }
  return {
    users: {},
    friendRequests: [],
    friendships: [],
    conversations: {},
    messages: [],
    rooms: {},
    calls: [],
    notifications: [],
    resets: {},
  };
}

export function writeLocalStore(store: LocalStore): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function randomCode(prefix: string, len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = prefix;
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

async function hashSecret(secret: string): Promise<string> {
  const bytes = new TextEncoder().encode(`vyron-salt:${secret}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return btoa(secret);
}

function currentSessionUserId(store: LocalStore): string {
  const token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
  if (!token.startsWith('local:')) throw new Error('Authentication required');
  const userId = token.slice(6);
  if (!store.users[userId]) throw new Error('Session expired. Please sign in again.');
  return userId;
}

export function toPublicProfile(profile: UserProfile, viewerId?: string): PublicProfile {
  const show = profile.privacySettings.showOnlineStatus || profile.id === viewerId;
  return {
    id: profile.id,
    vyronId: profile.vyronId,
    username: profile.username,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
    status: show ? profile.status : 'offline',
    lastSeen: profile.lastSeen,
  };
}

function isBlockedBetween(store: LocalStore, a: string, b: string): boolean {
  const ua = store.users[a]?.profile.blockedUserIds || [];
  const ub = store.users[b]?.profile.blockedUserIds || [];
  return ua.includes(b) || ub.includes(a);
}

function areFriends(store: LocalStore, a: string, b: string): boolean {
  const [x, y] = a < b ? [a, b] : [b, a];
  return store.friendships.some((f) => f.userA === x && f.userB === y);
}

function hydrateConversation(
  store: LocalStore,
  conv: StoredConvRecord,
  viewerId: string
): Conversation {
  const members: ConversationMember[] = conv.members
    .map((m) => {
      const u = store.users[m.userId]?.profile;
      if (!u) return null;
      return {
        userId: m.userId,
        role: m.role,
        lastReadAt: m.lastReadAt,
        profile: toPublicProfile(u, viewerId),
      };
    })
    .filter((m): m is ConversationMember => Boolean(m));

  const convMsgs = store.messages
    .filter((m) => m.conversationId === conv.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const lastMessage = convMsgs[convMsgs.length - 1] || null;
  const viewerMem = conv.members.find((m) => m.userId === viewerId);
  const unreadCount = convMsgs.filter(
    (m) => m.senderId !== viewerId && (!viewerMem?.lastReadAt || m.createdAt > viewerMem.lastReadAt)
  ).length;

  return {
    ...conv,
    members,
    lastMessage,
    unreadCount,
  };
}

function hydrateRoom(store: LocalStore, room: StoredRoomRecord, viewerId: string): VyronRoom {
  const owner = store.users[room.ownerId]?.profile;
  const participants: RoomParticipant[] = room.participants
    .map((p) => {
      const u = store.users[p.userId]?.profile;
      if (!u) return null;
      return {
        ...p,
        profile: toPublicProfile(u, viewerId),
      };
    })
    .filter((p): p is RoomParticipant => Boolean(p));

  return {
    id: room.id,
    roomCode: room.roomCode,
    name: room.name,
    description: room.description,
    isPrivate: room.isPrivate,
    hasPasscode: Boolean(room.passcodeHash),
    ownerId: room.ownerId,
    conversationId: room.conversationId,
    isActive: room.isActive,
    maxParticipants: room.maxParticipants,
    createdAt: room.createdAt,
    expiresAt: room.expiresAt,
    owner: owner ? toPublicProfile(owner, viewerId) : undefined,
    participants,
  };
}

export function broadcastLocalEvent(event: string, data: unknown) {
  try {
    const ch = new BroadcastChannel('vyron-realtime');
    ch.postMessage({ event, data });
    ch.close();
  } catch {
    // BroadcastChannel unavailable in older browsers
  }
}

export const browserLocalApi = {
  async register(payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
  }) {
    const email = payload.email.trim().toLowerCase();
    const username = payload.username.trim().toLowerCase();
    const displayName = payload.displayName.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Please enter a valid email address.');
    }
    if (payload.password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
      throw new Error(
        'Username must be 3-24 characters using only letters, numbers, or underscores.'
      );
    }
    if (displayName.length < 2 || displayName.length > 40) {
      throw new Error('Display name must be between 2 and 40 characters.');
    }

    const store = readLocalStore();
    const allUsers = Object.values(store.users);
    if (allUsers.some((u) => u.email === email)) {
      throw new Error('An account with this email already exists.');
    }
    if (allUsers.some((u) => u.profile.username.toLowerCase() === username)) {
      throw new Error('This username is already taken.');
    }

    const id = uuid();
    const now = new Date().toISOString();
    const profile: UserProfile = {
      id,
      vyronId: randomCode('VYR-'),
      email,
      username,
      displayName,
      avatarUrl: payload.avatarUrl ?? null,
      bio: '',
      status: 'online',
      lastSeen: now,
      themePreference: 'void',
      privacySettings: { ...DEFAULT_PRIVACY },
      notificationSettings: { ...DEFAULT_NOTIFICATIONS },
      callPreferences: { ...DEFAULT_CALL_PREFS },
      blockedUserIds: [],
      createdAt: now,
    };

    store.users[id] = {
      id,
      email,
      passwordHash: await hashSecret(payload.password),
      profile,
    };
    writeLocalStore(store);

    return { token: `local:${id}`, user: profile };
  },

  async login(payload: { email: string; password: string }) {
    const identifier = payload.email.trim().toLowerCase().replace(/^@/, '');
    const store = readLocalStore();
    const found = Object.values(store.users).find(
      (u) => u.email === identifier || u.profile.username.toLowerCase() === identifier
    );
    const hash = await hashSecret(payload.password);
    if (!found || found.passwordHash !== hash) {
      throw new Error('Invalid credentials. Please check your email and password.');
    }
    found.profile.status = 'online';
    found.profile.lastSeen = new Date().toISOString();
    writeLocalStore(store);
    return { token: `local:${found.id}`, user: found.profile };
  },

  async forgotPassword(emailInput: string) {
    const email = emailInput.trim().toLowerCase();
    const store = readLocalStore();
    const found = Object.values(store.users).find((u) => u.email === email);
    if (!found) {
      return {
        message: 'If an account matches that email, a password reset code has been generated.',
      };
    }
    const code = randomCode('', 8);
    store.resets[code] = { userId: found.id, expiresAt: Date.now() + 15 * 60 * 1000 };
    writeLocalStore(store);
    return {
      message: 'Password reset code generated (valid for 15 minutes).',
      devResetCode: code,
    };
  },

  async resetPassword(payload: { code: string; newPassword: string }) {
    const code = payload.code.trim().toUpperCase();
    if (payload.newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    const store = readLocalStore();
    const rec = store.resets[code];
    if (!rec || rec.expiresAt < Date.now() || !store.users[rec.userId]) {
      throw new Error('Reset code is invalid or has expired.');
    }
    store.users[rec.userId].passwordHash = await hashSecret(payload.newPassword);
    delete store.resets[code];
    writeLocalStore(store);
    return { message: 'Password updated successfully. You can now sign in.' };
  },

  async me() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    return { user: store.users[uid].profile };
  },

  async updateProfile(payload: Partial<UserProfile>) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const current = store.users[uid].profile;

    if (payload.username && payload.username.toLowerCase() !== current.username.toLowerCase()) {
      const nextUsername = payload.username.trim().toLowerCase();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(nextUsername)) {
        throw new Error('Username must be 3-24 characters (letters, numbers, underscores).');
      }
      if (
        Object.values(store.users).some(
          (u) => u.id !== uid && u.profile.username.toLowerCase() === nextUsername
        )
      ) {
        throw new Error('Username is already in use.');
      }
      payload.username = nextUsername;
    }

    const updated: UserProfile = {
      ...current,
      ...payload,
      privacySettings: payload.privacySettings
        ? { ...current.privacySettings, ...payload.privacySettings }
        : current.privacySettings,
      notificationSettings: payload.notificationSettings
        ? { ...current.notificationSettings, ...payload.notificationSettings }
        : current.notificationSettings,
      callPreferences: payload.callPreferences
        ? { ...current.callPreferences, ...payload.callPreferences }
        : current.callPreferences,
    };
    store.users[uid].profile = updated;
    writeLocalStore(store);
    broadcastLocalEvent('presence:update', {
      userId: uid,
      status: updated.status,
      lastSeen: updated.lastSeen,
    });
    return { user: updated };
  },

  async changePassword(payload: { currentPassword: string; newPassword: string }) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const curHash = await hashSecret(payload.currentPassword);
    if (store.users[uid].passwordHash !== curHash) {
      throw new Error('Current password is incorrect.');
    }
    if (payload.newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    store.users[uid].passwordHash = await hashSecret(payload.newPassword);
    writeLocalStore(store);
    return { message: 'Password updated successfully.' };
  },

  async getBlockedUsers() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const blockedUsers = store.users[uid].profile.blockedUserIds
      .map((id) => store.users[id]?.profile)
      .filter((p): p is UserProfile => Boolean(p))
      .map((p) => toPublicProfile(p, uid));
    return { blockedUsers };
  },

  async blockUser(targetId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const blocked = store.users[uid].profile.blockedUserIds;
    if (!blocked.includes(targetId)) {
      blocked.push(targetId);
      writeLocalStore(store);
    }
    return { blockedUserIds: blocked };
  },

  async unblockUser(targetId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    store.users[uid].profile.blockedUserIds = store.users[uid].profile.blockedUserIds.filter(
      (id) => id !== targetId
    );
    writeLocalStore(store);
    return { blockedUserIds: store.users[uid].profile.blockedUserIds };
  },

  async uploadFile(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('File must be 5 MB or smaller.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    return {
      fileUrl: dataUrl,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
    };
  },

  async searchUsers(q: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const clean = q.trim().replace(/^@/, '').toLowerCase();
    if (!clean) return { users: [] };

    const users = Object.values(store.users)
      .filter((u) => {
        if (u.id === uid || isBlockedBetween(store, uid, u.id)) return false;
        const p = u.profile;
        if (!p.privacySettings.searchableById && clean.startsWith('vyr-')) return false;
        return (
          p.username.toLowerCase().includes(clean) ||
          p.vyronId.toLowerCase().includes(clean) ||
          p.displayName.toLowerCase().includes(clean)
        );
      })
      .map((u) => toPublicProfile(u.profile, uid));
    return { users };
  },

  async getUser(id: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const found = store.users[id]?.profile;
    if (!found) throw new Error('User not found.');
    return { user: toPublicProfile(found, uid) };
  },

  async getFriends() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);

    const friends = store.friendships
      .filter((f) => f.userA === uid || f.userB === uid)
      .map((f) => store.users[f.userA === uid ? f.userB : f.userA]?.profile)
      .filter((p): p is UserProfile => Boolean(p))
      .map((p) => toPublicProfile(p, uid));

    const incoming = store.friendRequests
      .filter((r) => r.receiverId === uid && r.status === 'pending')
      .map((r) => ({
        ...r,
        sender: store.users[r.senderId]?.profile
          ? toPublicProfile(store.users[r.senderId].profile, uid)
          : undefined,
      }));

    const outgoing = store.friendRequests
      .filter((r) => r.senderId === uid && r.status === 'pending')
      .map((r) => ({
        ...r,
        receiver: store.users[r.receiverId]?.profile
          ? toPublicProfile(store.users[r.receiverId].profile, uid)
          : undefined,
      }));

    return { friends, incoming, outgoing };
  },

  async sendFriendRequest(targetUserId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    if (!targetUserId || targetUserId === uid || !store.users[targetUserId]) {
      throw new Error('Target user not found.');
    }
    if (isBlockedBetween(store, uid, targetUserId)) {
      throw new Error('Cannot send a friend request to this user.');
    }
    if (areFriends(store, uid, targetUserId)) {
      throw new Error('You are already friends.');
    }
    const pending = store.friendRequests.find(
      (r) =>
        r.status === 'pending' &&
        ((r.senderId === uid && r.receiverId === targetUserId) ||
          (r.senderId === targetUserId && r.receiverId === uid))
    );
    if (pending) throw new Error('A pending friend request already exists.');

    const req: FriendRequest = {
      id: uuid(),
      senderId: uid,
      receiverId: targetUserId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    store.friendRequests.push(req);

    const sender = store.users[uid].profile;
    const notif: VyronNotification = {
      id: uuid(),
      userId: targetUserId,
      actorId: uid,
      type: 'friend_request',
      title: 'New friend request',
      body: `${sender.displayName} (@${sender.username}) sent you a friend request.`,
      metadata: { requestId: req.id, senderId: uid },
      isRead: false,
      createdAt: new Date().toISOString(),
      actor: toPublicProfile(sender, targetUserId),
    };
    store.notifications.unshift(notif);
    writeLocalStore(store);

    broadcastLocalEvent('notification:new', notif);
    broadcastLocalEvent('friend:update', { type: 'request_received' });
    return { request: req };
  },

  async respondFriendRequest(requestId: string, action: 'accept' | 'reject') {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const req = store.friendRequests.find(
      (r) => r.id === requestId && r.receiverId === uid && r.status === 'pending'
    );
    if (!req) throw new Error('Pending friend request not found.');

    req.status = action === 'accept' ? 'accepted' : 'rejected';
    if (action === 'accept') {
      const [a, b] = uid < req.senderId ? [uid, req.senderId] : [req.senderId, uid];
      if (!areFriends(store, a, b)) {
        store.friendships.push({ id: uuid(), userA: a, userB: b, createdAt: new Date().toISOString() });
      }
      const acceptor = store.users[uid].profile;
      const notif: VyronNotification = {
        id: uuid(),
        userId: req.senderId,
        actorId: uid,
        type: 'friend_accepted',
        title: 'Friend request accepted',
        body: `${acceptor.displayName} accepted your friend request.`,
        metadata: { friendId: uid },
        isRead: false,
        createdAt: new Date().toISOString(),
        actor: toPublicProfile(acceptor, req.senderId),
      };
      store.notifications.unshift(notif);
      broadcastLocalEvent('notification:new', notif);
    }
    writeLocalStore(store);
    broadcastLocalEvent('friend:update', { type: req.status });
    return { ok: true, status: req.status };
  },

  async removeFriend(friendId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const [a, b] = uid < friendId ? [uid, friendId] : [friendId, uid];
    store.friendships = store.friendships.filter((f) => !(f.userA === a && f.userB === b));
    writeLocalStore(store);
    broadcastLocalEvent('friend:update', { type: 'friend_removed' });
    return { ok: true };
  },

  async getConversations() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const conversations = Object.values(store.conversations)
      .filter((c) => c.type !== 'room' && c.members.some((m) => m.userId === uid))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => hydrateConversation(store, c, uid));
    return { conversations };
  },

  async startDirectConversation(targetUserId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const target = store.users[targetUserId]?.profile;
    if (!target || targetUserId === uid) throw new Error('User not found.');
    if (isBlockedBetween(store, uid, targetUserId)) {
      throw new Error('Cannot start conversation with a blocked user.');
    }
    if (target.privacySettings.allowMessagesFrom === 'friends' && !areFriends(store, uid, targetUserId)) {
      throw new Error('This user only accepts messages from friends.');
    }

    const existing = Object.values(store.conversations).find(
      (c) =>
        c.type === 'direct' &&
        c.members.some((m) => m.userId === uid) &&
        c.members.some((m) => m.userId === targetUserId)
    );
    if (existing) {
      return { conversation: hydrateConversation(store, existing, uid) };
    }

    const now = new Date().toISOString();
    const conv: StoredConvRecord = {
      id: uuid(),
      type: 'direct',
      name: null,
      avatarUrl: null,
      roomId: null,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: uid, role: 'member', lastReadAt: now },
        { userId: targetUserId, role: 'member', lastReadAt: null },
      ],
    };
    store.conversations[conv.id] = conv;
    writeLocalStore(store);
    const hydrated = hydrateConversation(store, conv, uid);
    broadcastLocalEvent('conversation:new', hydrated);
    return { conversation: hydrated };
  },

  async createGroupConversation(payload: { name: string; memberIds: string[] }) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const name = payload.name.trim();
    if (name.length < 2 || name.length > 60) {
      throw new Error('Group name must be between 2 and 60 characters.');
    }
    const members = Array.from(new Set([uid, ...payload.memberIds]));
    const now = new Date().toISOString();
    const conv: StoredConvRecord = {
      id: uuid(),
      type: 'group',
      name,
      avatarUrl: null,
      roomId: null,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
      members: members.map((id) => ({
        userId: id,
        role: id === uid ? 'owner' : 'member',
        lastReadAt: id === uid ? now : null,
      })),
    };
    store.conversations[conv.id] = conv;
    const creator = store.users[uid].profile;
    store.messages.push({
      id: uuid(),
      conversationId: conv.id,
      senderId: uid,
      content: `${creator.displayName} created "${name}"`,
      messageType: 'system',
      fileUrl: null,
      fileName: null,
      fileSize: null,
      replyToId: null,
      reactions: {},
      deletedAt: null,
      createdAt: now,
      sender: toPublicProfile(creator, uid),
    });
    writeLocalStore(store);
    const hydrated = hydrateConversation(store, conv, uid);
    broadcastLocalEvent('conversation:new', hydrated);
    return { conversation: hydrated };
  },

  async getMessages(conversationId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const conv = store.conversations[conversationId];
    if (!conv || !conv.members.some((m) => m.userId === uid)) {
      throw new Error('You do not have access to this conversation.');
    }
    const messages = store.messages
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((m) => ({
        ...m,
        sender: store.users[m.senderId]?.profile
          ? toPublicProfile(store.users[m.senderId].profile, uid)
          : m.sender,
      }));
    return { messages };
  },

  async markConversationRead(conversationId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const conv = store.conversations[conversationId];
    if (conv) {
      const m = conv.members.find((mem) => mem.userId === uid);
      if (m) m.lastReadAt = new Date().toISOString();
      writeLocalStore(store);
    }
    return { ok: true };
  },

  async getRooms() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const rooms = Object.values(store.rooms)
      .filter(
        (r) =>
          r.isActive &&
          (!r.isPrivate ||
            r.ownerId === uid ||
            r.participants.some((p) => p.userId === uid))
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => hydrateRoom(store, r, uid));
    return { rooms };
  },

  async createRoom(payload: {
    name: string;
    description?: string;
    isPrivate: boolean;
    passcode?: string;
    maxParticipants?: number;
  }) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const name = payload.name.trim();
    if (name.length < 2 || name.length > 60) {
      throw new Error('Room name must be between 2 and 60 characters.');
    }
    if (payload.passcode && payload.passcode.trim().length < 4) {
      throw new Error('Room passcode must be at least 4 characters.');
    }

    const now = new Date().toISOString();
    const roomId = uuid();
    const convId = uuid();
    const roomCode = randomCode('VYR-RM-');

    store.conversations[convId] = {
      id: convId,
      type: 'room',
      name,
      avatarUrl: null,
      roomId,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
      members: [{ userId: uid, role: 'owner', lastReadAt: now }],
    };

    const room: StoredRoomRecord = {
      id: roomId,
      roomCode,
      name,
      description: payload.description?.trim() || '',
      isPrivate: payload.isPrivate,
      passcodeHash: payload.passcode?.trim() ? await hashSecret(payload.passcode.trim()) : null,
      ownerId: uid,
      conversationId: convId,
      isActive: true,
      maxParticipants: Math.min(50, Math.max(2, payload.maxParticipants || 25)),
      createdAt: now,
      expiresAt: null,
      participants: [
        {
          id: uuid(),
          roomId,
          userId: uid,
          role: 'owner',
          isMuted: false,
          isCameraOn: false,
          inCall: false,
          joinedAt: now,
        },
      ],
    };
    store.rooms[roomId] = room;

    const owner = store.users[uid].profile;
    store.messages.push({
      id: uuid(),
      conversationId: convId,
      senderId: uid,
      content: `${owner.displayName} initialized room ${roomCode}`,
      messageType: 'system',
      fileUrl: null,
      fileName: null,
      fileSize: null,
      replyToId: null,
      reactions: {},
      deletedAt: null,
      createdAt: now,
      sender: toPublicProfile(owner, uid),
    });

    writeLocalStore(store);
    const hydrated = hydrateRoom(store, room, uid);
    if (!room.isPrivate) broadcastLocalEvent('room:created', hydrated);
    return { room: hydrated };
  },

  async lookupRoom(code: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const extracted = extractRoomIdentifier(code);
    const normalized = normalizeShortRoomCode(extracted);
    const room = Object.values(store.rooms).find(
      (r) =>
        r.roomCode.toUpperCase() === normalized.toUpperCase() ||
        r.id.toLowerCase() === extracted.toLowerCase()
    );
    if (!room) throw new Error('No VYRON room found with that Room ID.');
    if (!room.isActive) throw new Error('This room has been closed by its host.');
    const alreadyMember = room.participants.some((p) => p.userId === uid);
    return {
      preview: {
        id: room.id,
        roomCode: room.roomCode,
        name: room.name,
        description: room.description,
        isPrivate: room.isPrivate,
        requiresPasscode: Boolean(room.passcodeHash) && !alreadyMember,
        alreadyMember,
        participantCount: room.participants.length,
        maxParticipants: room.maxParticipants,
      },
    };
  },

  async joinRoom(payload: { roomCode: string; passcode?: string }) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const extracted = extractRoomIdentifier(payload.roomCode);
    const normalized = normalizeShortRoomCode(extracted);
    const room = Object.values(store.rooms).find(
      (r) =>
        r.roomCode.toUpperCase() === normalized.toUpperCase() ||
        r.id.toLowerCase() === extracted.toLowerCase()
    );
    if (!room) throw new Error('Invalid Room ID. Please double-check and try again.');
    if (!room.isActive) throw new Error('This room is no longer active.');

    const existing = room.participants.some((p) => p.userId === uid);
    if (!existing) {
      if (isBlockedBetween(store, uid, room.ownerId)) {
        throw new Error('You do not have permission to join this room.');
      }
      if (room.passcodeHash) {
        const hash = payload.passcode ? await hashSecret(payload.passcode.trim()) : '';
        if (hash !== room.passcodeHash) {
          throw new Error(
            payload.passcode ? 'Incorrect room passcode.' : 'This private room requires a passcode.'
          );
        }
      }
      if (room.participants.length >= room.maxParticipants) {
        throw new Error('This room is currently full.');
      }
      const now = new Date().toISOString();
      room.participants.push({
        id: uuid(),
        roomId: room.id,
        userId: uid,
        role: 'member',
        isMuted: false,
        isCameraOn: false,
        inCall: false,
        joinedAt: now,
      });
      const conv = store.conversations[room.conversationId];
      if (conv && !conv.members.some((m) => m.userId === uid)) {
        conv.members.push({ userId: uid, role: 'member', lastReadAt: now });
      }
      const joiner = store.users[uid].profile;
      const sysMsg: ChatMessage = {
        id: uuid(),
        conversationId: room.conversationId,
        senderId: uid,
        content: `${joiner.displayName} joined the room`,
        messageType: 'system',
        fileUrl: null,
        fileName: null,
        fileSize: null,
        replyToId: null,
        reactions: {},
        deletedAt: null,
        createdAt: now,
        sender: toPublicProfile(joiner, uid),
      };
      store.messages.push(sysMsg);
      writeLocalStore(store);
      broadcastLocalEvent('message:new', sysMsg);
    }

    const hydrated = hydrateRoom(store, room, uid);
    broadcastLocalEvent('room:updated', hydrated);
    return { room: hydrated };
  },

  async getRoom(id: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const extracted = extractRoomIdentifier(id) || id.trim();
    const normalized = normalizeShortRoomCode(extracted);
    const room =
      store.rooms[id] ||
      Object.values(store.rooms).find(
        (r) =>
          r.id.toLowerCase() === extracted.toLowerCase() ||
          r.roomCode.toUpperCase() === normalized.toUpperCase()
      );
    if (!room) throw new Error('Room not found.');
    if (!room.isActive) throw new Error('This room has been closed by its host.');
    const isPart = room.participants.some((p) => p.userId === uid);
    if ((room.isPrivate || room.passcodeHash) && !isPart && room.ownerId !== uid) {
      throw new Error(
        room.passcodeHash
          ? 'This room requires a passcode to join.'
          : 'Access denied. Join this private room with its Room ID.'
      );
    }
    return { room: hydrateRoom(store, room, uid) };
  },

  async leaveRoom(id: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const room = store.rooms[id];
    if (!room) throw new Error('Room not found.');
    room.participants = room.participants.filter((p) => p.userId !== uid);
    const conv = store.conversations[room.conversationId];
    if (conv) conv.members = conv.members.filter((m) => m.userId !== uid);
    writeLocalStore(store);
    broadcastLocalEvent('room:updated', hydrateRoom(store, room, uid));
    return { ok: true };
  },

  async updateRoom(
    id: string,
    payload: {
      name?: string;
      description?: string;
      isPrivate?: boolean;
      isActive?: boolean;
      passcode?: string;
      clearPasscode?: boolean;
    }
  ) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const room = store.rooms[id];
    if (!room || room.ownerId !== uid) {
      throw new Error('Only the room owner can modify room settings.');
    }
    if (payload.name && payload.name.trim().length >= 2) room.name = payload.name.trim();
    if (payload.description !== undefined) room.description = payload.description.trim();
    if (payload.isPrivate !== undefined) room.isPrivate = payload.isPrivate;
    if (payload.isActive !== undefined) room.isActive = payload.isActive;
    if (payload.clearPasscode) room.passcodeHash = null;
    else if (payload.passcode && payload.passcode.trim().length >= 4) {
      room.passcodeHash = await hashSecret(payload.passcode.trim());
    }
    writeLocalStore(store);
    const hydrated = hydrateRoom(store, room, uid);
    broadcastLocalEvent('room:updated', hydrated);
    return { room: hydrated };
  },

  async kickFromRoom(roomId: string, targetUserId: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const room = store.rooms[roomId];
    if (!room || room.ownerId !== uid) throw new Error('Only the room owner can remove participants.');
    room.participants = room.participants.filter((p) => p.userId !== targetUserId);
    const conv = store.conversations[room.conversationId];
    if (conv) conv.members = conv.members.filter((m) => m.userId !== targetUserId);
    writeLocalStore(store);
    broadcastLocalEvent('room:kicked', { roomId, roomName: room.name, targetUserId });
    broadcastLocalEvent('room:updated', hydrateRoom(store, room, uid));
    return { ok: true };
  },

  async inviteToRoom(roomId: string, targetUserIds: string[]) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const room = store.rooms[roomId];
    if (!room) throw new Error('Room not found.');
    const inviter = store.users[uid].profile;
    for (const targetId of targetUserIds) {
      if (targetId === uid || isBlockedBetween(store, uid, targetId)) continue;
      const notif: VyronNotification = {
        id: uuid(),
        userId: targetId,
        actorId: uid,
        type: 'room_invite',
        title: 'Room invitation',
        body: `${inviter.displayName} invited you to "${room.name}" (${room.roomCode})`,
        metadata: { roomId, roomCode: room.roomCode, roomName: room.name },
        isRead: false,
        createdAt: new Date().toISOString(),
        actor: toPublicProfile(inviter, targetId),
      };
      store.notifications.unshift(notif);
      broadcastLocalEvent('notification:new', notif);
    }
    writeLocalStore(store);
    return { ok: true, invitedCount: targetUserIds.length };
  },

  async getCallHistory() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    const calls = store.calls
      .filter((c) => c.callerId === uid || c.calleeId === uid)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return { calls };
  },

  async getNotifications() {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    return { notifications: store.notifications.filter((n) => n.userId === uid) };
  },

  async markNotificationRead(notificationId?: string) {
    const store = readLocalStore();
    const uid = currentSessionUserId(store);
    for (const n of store.notifications) {
      if (n.userId === uid && (!notificationId || n.id === notificationId)) {
        n.isRead = true;
      }
    }
    writeLocalStore(store);
    return { ok: true };
  },
};
