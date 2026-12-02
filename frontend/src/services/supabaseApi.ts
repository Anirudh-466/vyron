import { supabase } from './supabase';
import { extractRoomIdentifier, isUuid, normalizeShortRoomCode } from '@/utils/roomCode';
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

function sb() {
  if (!supabase) throw new Error('Supabase client is not configured.');
  return supabase;
}

async function currentUserId(): Promise<string> {
  const { data: sessionData } = await sb().auth.getSession();
  if (sessionData.session?.user?.id) return sessionData.session.user.id;
  const { data, error } = await sb().auth.getUser();
  if (error || !data.user) throw new Error('Authentication required');
  return data.user.id;
}

function mapUserProfile(row: Record<string, any>): UserProfile {
  return {
    id: String(row.id),
    vyronId: String(row.vyron_id),
    email: String(row.email || ''),
    username: String(row.username),
    displayName: String(row.display_name),
    avatarUrl: row.avatar_url ?? null,
    bio: String(row.bio ?? ''),
    status: row.status || 'online',
    lastSeen: String(row.last_seen),
    themePreference: row.theme_preference === 'aurora' ? 'aurora' : 'void',
    privacySettings: { ...DEFAULT_PRIVACY, ...(row.privacy_settings || {}) },
    notificationSettings: { ...DEFAULT_NOTIFICATIONS, ...(row.notification_settings || {}) },
    callPreferences: { ...DEFAULT_CALL_PREFS, ...(row.call_preferences || {}) },
    blockedUserIds: Array.isArray(row.blocked_user_ids) ? row.blocked_user_ids : [],
    createdAt: String(row.created_at),
  };
}

function mapPublicProfile(row: Record<string, any>, viewerId?: string): PublicProfile {
  const priv = { ...DEFAULT_PRIVACY, ...(row.privacy_settings || {}) };
  const show = priv.showOnlineStatus || row.id === viewerId;
  return {
    id: String(row.id),
    vyronId: String(row.vyron_id),
    username: String(row.username),
    displayName: String(row.display_name),
    avatarUrl: row.avatar_url ?? null,
    bio: String(row.bio ?? ''),
    status: show ? row.status || 'offline' : 'offline',
    lastSeen: String(row.last_seen),
  };
}

async function fetchProfilesMap(ids: string[], viewerId?: string): Promise<Map<string, PublicProfile>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const map = new Map<string, PublicProfile>();
  if (unique.length === 0) return map;
  const { data } = await sb().from('profiles').select('*').in('id', unique);
  for (const row of data || []) {
    map.set(String(row.id), mapPublicProfile(row, viewerId));
  }
  return map;
}

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'VYR-RM-';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

async function hydrateSupabaseRooms(roomRows: Record<string, any>[], uid: string): Promise<VyronRoom[]> {
  if (roomRows.length === 0) return [];
  const roomIds = roomRows.map((r) => String(r.id));
  const { data: partRows } = await sb().from('room_participants').select('*').in('room_id', roomIds);

  const pMap = await fetchProfilesMap(
    [
      ...roomRows.map((r) => String(r.owner_id)),
      ...(partRows || []).map((p) => String(p.user_id)),
    ],
    uid
  );

  return roomRows.map((r) => ({
    id: String(r.id),
    roomCode: String(r.room_code),
    name: String(r.name),
    description: String(r.description || ''),
    isPrivate: Boolean(r.is_private),
    hasPasscode: Boolean(r.passcode_hash),
    ownerId: String(r.owner_id),
    conversationId: String(r.conversation_id),
    isActive: Boolean(r.is_active),
    maxParticipants: Number(r.max_participants || 25),
    createdAt: String(r.created_at),
    expiresAt: r.expires_at ?? null,
    owner: pMap.get(String(r.owner_id)),
    participants: (partRows || [])
      .filter((p) => p.room_id === r.id)
      .map((p): RoomParticipant => ({
        id: String(p.id),
        roomId: String(p.room_id),
        userId: String(p.user_id),
        role: p.role,
        isMuted: Boolean(p.is_muted),
        isCameraOn: Boolean(p.is_camera_on),
        inCall: Boolean(p.in_call),
        joinedAt: String(p.joined_at),
        profile: pMap.get(String(p.user_id))!,
      }))
      .filter((p) => Boolean(p.profile)),
  }));
}

export const supabaseApi = {
  async register(payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
  }) {
    const { data, error } = await sb().auth.signUp({
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      options: {
        data: {
          username: payload.username.trim().toLowerCase(),
          display_name: payload.displayName.trim(),
        },
      },
    });
    if (error) throw new Error(error.message);
    if (!data.session) {
      throw new Error(
        'Account created! Please check your email to confirm your address before signing in (or disable Confirm Email in Supabase Auth settings).'
      );
    }
    const user = await this.me();
    return { token: data.session.access_token, user: user.user };
  },

  async login(payload: { email: string; password: string }) {
    let email = payload.email.trim().toLowerCase();
    if (!email.includes('@')) {
      const { data: resolved } = await sb().rpc('resolve_login_email', {
        identifier: email.replace(/^@/, ''),
      });
      if (resolved) email = String(resolved);
    }
    const { data, error } = await sb().auth.signInWithPassword({
      email,
      password: payload.password,
    });
    if (error) throw new Error(error.message);
    await sb()
      .from('profiles')
      .update({ status: 'online', last_seen: new Date().toISOString() })
      .eq('id', data.user.id);
    const meRes = await this.me();
    return { token: data.session.access_token, user: meRes.user };
  },

  async forgotPassword(email: string): Promise<{ message: string; devResetCode?: string }> {
    const { error } = await sb().auth.resetPasswordForEmail(email.trim().toLowerCase());
    if (error) throw new Error(error.message);
    return { message: 'Password reset link sent to your email address.' };
  },

  async resetPassword(_payload: { code: string; newPassword: string }) {
    throw new Error('Use the password reset link sent to your email.');
  },

  async me(): Promise<{ user: UserProfile }> {
    const uid = await currentUserId();
    const { data, error } = await sb().from('profiles').select('*').eq('id', uid).single();
    if (error || !data) throw new Error(error?.message || 'Profile not found');
    return { user: mapUserProfile(data) };
  },

  async updateProfile(payload: Partial<UserProfile>): Promise<{ user: UserProfile }> {
    const uid = await currentUserId();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (payload.displayName !== undefined) patch.display_name = payload.displayName;
    if (payload.username !== undefined) patch.username = payload.username.toLowerCase();
    if (payload.bio !== undefined) patch.bio = payload.bio;
    if (payload.avatarUrl !== undefined) patch.avatar_url = payload.avatarUrl;
    if (payload.status !== undefined) patch.status = payload.status;
    if (payload.themePreference !== undefined) patch.theme_preference = payload.themePreference;
    if (payload.privacySettings !== undefined) patch.privacy_settings = payload.privacySettings;
    if (payload.notificationSettings !== undefined)
      patch.notification_settings = payload.notificationSettings;
    if (payload.callPreferences !== undefined) patch.call_preferences = payload.callPreferences;

    const { data, error } = await sb()
      .from('profiles')
      .update(patch)
      .eq('id', uid)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return { user: mapUserProfile(data) };
  },

  async changePassword(payload: { currentPassword: string; newPassword: string }) {
    const { error } = await sb().auth.updateUser({ password: payload.newPassword });
    if (error) throw new Error(error.message);
    return { message: 'Password updated successfully.' };
  },

  async getBlockedUsers(): Promise<{ blockedUsers: PublicProfile[] }> {
    const { user } = await this.me();
    const map = await fetchProfilesMap(user.blockedUserIds, user.id);
    return { blockedUsers: Array.from(map.values()) };
  },

  async blockUser(targetId: string) {
    const { user } = await this.me();
    const next = Array.from(new Set([...user.blockedUserIds, targetId]));
    await sb().from('profiles').update({ blocked_user_ids: next }).eq('id', user.id);
    return { blockedUserIds: next };
  },

  async unblockUser(targetId: string) {
    const { user } = await this.me();
    const next = user.blockedUserIds.filter((id) => id !== targetId);
    await sb().from('profiles').update({ blocked_user_ids: next }).eq('id', user.id);
    return { blockedUserIds: next };
  },

  async uploadFile(file: File) {
    const uid = await currentUserId();
    const safeName = `${uid}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error } = await sb().storage.from('vyron-media').upload(safeName, file);
    if (error) throw new Error(error.message);
    const { data } = sb().storage.from('vyron-media').getPublicUrl(safeName);
    return {
      fileUrl: data.publicUrl,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
    };
  },

  async searchUsers(q: string): Promise<{ users: PublicProfile[] }> {
    const uid = await currentUserId();
    const clean = q.trim().replace(/^@/, '');
    if (!clean) return { users: [] };
    const { data, error } = await sb()
      .from('profiles')
      .select('*')
      .neq('id', uid)
      .or(`username.ilike.%${clean}%,vyron_id.ilike.%${clean}%,display_name.ilike.%${clean}%`)
      .limit(20);
    if (error) throw new Error(error.message);
    return { users: (data || []).map((r) => mapPublicProfile(r, uid)) };
  },

  async getUser(id: string): Promise<{ user: PublicProfile }> {
    const uid = await currentUserId();
    const { data, error } = await sb().from('profiles').select('*').eq('id', id).single();
    if (error || !data) throw new Error('User not found');
    return { user: mapPublicProfile(data, uid) };
  },

  async getFriends(): Promise<{
    friends: PublicProfile[];
    incoming: FriendRequest[];
    outgoing: FriendRequest[];
  }> {
    const uid = await currentUserId();
    const { data: fsRows } = await sb()
      .from('friendships')
      .select('*')
      .or(`user_a.eq.${uid},user_b.eq.${uid}`);
    const friendIds = (fsRows || []).map((r) =>
      r.user_a === uid ? String(r.user_b) : String(r.user_a)
    );

    const { data: reqRows } = await sb()
      .from('friend_requests')
      .select('*')
      .eq('status', 'pending')
      .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`);

    const profileIds = [
      ...friendIds,
      ...(reqRows || []).flatMap((r) => [String(r.sender_id), String(r.receiver_id)]),
    ];
    const pMap = await fetchProfilesMap(profileIds, uid);

    const friends = friendIds
      .map((id) => pMap.get(id))
      .filter((p): p is PublicProfile => Boolean(p));

    const incoming: FriendRequest[] = (reqRows || [])
      .filter((r) => r.receiver_id === uid)
      .map((r) => ({
        id: String(r.id),
        senderId: String(r.sender_id),
        receiverId: String(r.receiver_id),
        status: 'pending',
        createdAt: String(r.created_at),
        sender: pMap.get(String(r.sender_id)),
      }));

    const outgoing: FriendRequest[] = (reqRows || [])
      .filter((r) => r.sender_id === uid)
      .map((r) => ({
        id: String(r.id),
        senderId: String(r.sender_id),
        receiverId: String(r.receiver_id),
        status: 'pending',
        createdAt: String(r.created_at),
        receiver: pMap.get(String(r.receiver_id)),
      }));

    return { friends, incoming, outgoing };
  },

  async sendFriendRequest(targetUserId: string): Promise<{ request: FriendRequest }> {
    const uid = await currentUserId();
    const { data, error } = await sb()
      .from('friend_requests')
      .upsert(
        {
          sender_id: uid,
          receiver_id: targetUserId,
          status: 'pending',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'sender_id,receiver_id' }
      )
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    const meRes = await this.me();
    await sb().from('notifications').insert({
      user_id: targetUserId,
      actor_id: uid,
      type: 'friend_request',
      title: 'New friend request',
      body: `${meRes.user.displayName} (@${meRes.user.username}) sent you a friend request.`,
      metadata: { requestId: data.id, senderId: uid },
    });

    return {
      request: {
        id: String(data.id),
        senderId: uid,
        receiverId: targetUserId,
        status: 'pending',
        createdAt: String(data.created_at),
      },
    };
  },

  async respondFriendRequest(requestId: string, action: 'accept' | 'reject') {
    const uid = await currentUserId();
    const { data: reqRow, error: fetchErr } = await sb()
      .from('friend_requests')
      .select('*')
      .eq('id', requestId)
      .single();
    if (fetchErr || !reqRow) throw new Error('Friend request not found');

    const status = action === 'accept' ? 'accepted' : 'rejected';
    await sb()
      .from('friend_requests')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', requestId);

    if (action === 'accept') {
      const senderId = String(reqRow.sender_id);
      const [a, b] = uid < senderId ? [uid, senderId] : [senderId, uid];
      await sb().from('friendships').upsert({ user_a: a, user_b: b }, { onConflict: 'user_a,user_b' });

      const meRes = await this.me();
      await sb().from('notifications').insert({
        user_id: senderId,
        actor_id: uid,
        type: 'friend_accepted',
        title: 'Friend request accepted',
        body: `${meRes.user.displayName} accepted your friend request.`,
        metadata: { friendId: uid },
      });
    }

    return { ok: true, status };
  },

  async removeFriend(friendId: string) {
    const uid = await currentUserId();
    const [a, b] = uid < friendId ? [uid, friendId] : [friendId, uid];
    await sb().from('friendships').delete().eq('user_a', a).eq('user_b', b);
    return { ok: true };
  },

  async getConversations(): Promise<{ conversations: Conversation[] }> {
    const uid = await currentUserId();
    const { data: memRows } = await sb()
      .from('conversation_members')
      .select('conversation_id')
      .eq('user_id', uid);
    const convIds = (memRows || []).map((m) => String(m.conversation_id));
    if (convIds.length === 0) return { conversations: [] };

    const { data: convRows } = await sb()
      .from('conversations')
      .select('*')
      .in('id', convIds)
      .in('type', ['direct', 'group'])
      .order('updated_at', { ascending: false });

    const { data: allMembers } = await sb()
      .from('conversation_members')
      .select('*')
      .in('conversation_id', convIds);

    const pMap = await fetchProfilesMap(
      (allMembers || []).map((m) => String(m.user_id)),
      uid
    );

    const convRowsList = convRows || [];
    const lastMessages = await Promise.all(
      convRowsList.map(async (c) => {
        const { data: lastMsgRows } = await sb()
          .from('messages')
          .select('*')
          .eq('conversation_id', c.id)
          .order('created_at', { ascending: false })
          .limit(1);
        return lastMsgRows?.[0] || null;
      })
    );

    const conversations: Conversation[] = convRowsList.map((c, idx) => {
      const members: ConversationMember[] = (allMembers || [])
        .filter((m) => m.conversation_id === c.id)
        .map((m) => ({
          userId: String(m.user_id),
          role: m.role,
          lastReadAt: m.last_read_at ?? null,
          profile: pMap.get(String(m.user_id)) || {
            id: String(m.user_id),
            vyronId: '',
            username: 'user',
            displayName: 'VYRON User',
            avatarUrl: null,
            bio: '',
            status: 'offline',
            lastSeen: c.created_at,
          },
        }));

      const lastRaw = lastMessages[idx];
      const lastMessage: ChatMessage | null = lastRaw
        ? {
            id: String(lastRaw.id),
            conversationId: String(lastRaw.conversation_id),
            senderId: String(lastRaw.sender_id),
            content: lastRaw.deleted_at ? 'This message was deleted' : String(lastRaw.content),
            messageType: lastRaw.message_type,
            fileUrl: lastRaw.file_url ?? null,
            fileName: lastRaw.file_name ?? null,
            fileSize: lastRaw.file_size ?? null,
            replyToId: lastRaw.reply_to_id ?? null,
            reactions: lastRaw.reactions || {},
            deletedAt: lastRaw.deleted_at ?? null,
            createdAt: String(lastRaw.created_at),
            sender: pMap.get(String(lastRaw.sender_id)),
          }
        : null;

      return {
        id: String(c.id),
        type: c.type,
        name: c.name ?? null,
        avatarUrl: c.avatar_url ?? null,
        roomId: c.room_id ?? null,
        createdBy: String(c.created_by),
        createdAt: String(c.created_at),
        updatedAt: String(c.updated_at),
        members,
        lastMessage,
        unreadCount: 0,
      };
    });
    return { conversations };
  },

  async startDirectConversation(targetUserId: string): Promise<{ conversation: Conversation }> {
    const uid = await currentUserId();
    const existing = await this.getConversations();
    const found = existing.conversations.find(
      (c) =>
        c.type === 'direct' &&
        c.members.some((m) => m.userId === targetUserId) &&
        c.members.some((m) => m.userId === uid)
    );
    if (found) return { conversation: found };

    const { data: conv, error } = await sb()
      .from('conversations')
      .insert({ type: 'direct', created_by: uid })
      .select('*')
      .single();
    if (error || !conv) throw new Error(error?.message || 'Failed to create conversation');

    await sb().from('conversation_members').insert([
      { conversation_id: conv.id, user_id: uid, role: 'member', last_read_at: new Date().toISOString() },
      { conversation_id: conv.id, user_id: targetUserId, role: 'member' },
    ]);

    const refreshed = await this.getConversations();
    const created = refreshed.conversations.find((c) => c.id === conv.id);
    if (!created) throw new Error('Conversation created but could not be loaded');
    return { conversation: created };
  },

  async createGroupConversation(payload: { name: string; memberIds: string[] }) {
    const uid = await currentUserId();
    const uniqueMembers = Array.from(new Set([uid, ...payload.memberIds]));
    const { data: conv, error } = await sb()
      .from('conversations')
      .insert({ type: 'group', name: payload.name.trim(), created_by: uid })
      .select('*')
      .single();
    if (error || !conv) throw new Error(error?.message || 'Failed to create group');

    await sb().from('conversation_members').insert(
      uniqueMembers.map((id) => ({
        conversation_id: conv.id,
        user_id: id,
        role: id === uid ? 'owner' : 'member',
        last_read_at: id === uid ? new Date().toISOString() : null,
      }))
    );

    const refreshed = await this.getConversations();
    const created = refreshed.conversations.find((c) => c.id === conv.id);
    if (!created) throw new Error('Group created but could not be loaded');
    return { conversation: created };
  },

  async getMessages(conversationId: string): Promise<{ messages: ChatMessage[] }> {
    const uid = await currentUserId();
    const { data, error } = await sb()
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);

    const pMap = await fetchProfilesMap(
      (data || []).map((m) => String(m.sender_id)),
      uid
    );
    const messages: ChatMessage[] = (data || []).map((m) => ({
      id: String(m.id),
      conversationId: String(m.conversation_id),
      senderId: String(m.sender_id),
      content: m.deleted_at ? 'This message was deleted' : String(m.content),
      messageType: m.message_type,
      fileUrl: m.deleted_at ? null : m.file_url ?? null,
      fileName: m.deleted_at ? null : m.file_name ?? null,
      fileSize: m.deleted_at ? null : m.file_size ?? null,
      replyToId: m.reply_to_id ?? null,
      reactions: m.reactions || {},
      deletedAt: m.deleted_at ?? null,
      createdAt: String(m.created_at),
      sender: pMap.get(String(m.sender_id)),
    }));
    return { messages };
  },

  async markConversationRead(conversationId: string) {
    const uid = await currentUserId();
    await sb()
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('user_id', uid);
    return { ok: true };
  },

  async getRooms(): Promise<{ rooms: VyronRoom[] }> {
    const uid = await currentUserId();
    const { data: roomRows, error } = await sb()
      .from('rooms')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);

    return { rooms: await hydrateSupabaseRooms(roomRows || [], uid) };
  },

  async createRoom(payload: {
    name: string;
    description?: string;
    isPrivate: boolean;
    passcode?: string;
    maxParticipants?: number;
  }): Promise<{ room: VyronRoom }> {
    const uid = await currentUserId();
    const name = payload.name.trim();
    if (name.length < 2 || name.length > 60) {
      throw new Error('Room name must be between 2 and 60 characters.');
    }
    const passcode = payload.passcode?.trim() || '';
    if (passcode && passcode.length < 4) {
      throw new Error('Room passcode must be at least 4 characters.');
    }

    const roomCode = randomRoomCode();
    const { data: conv, error: convErr } = await sb()
      .from('conversations')
      .insert({ type: 'room', name, created_by: uid })
      .select('*')
      .single();
    if (convErr || !conv) throw new Error(convErr?.message || 'Failed to initialize room chat');

    const { error: memErr } = await sb().from('conversation_members').insert({
      conversation_id: conv.id,
      user_id: uid,
      role: 'owner',
      last_read_at: new Date().toISOString(),
    });
    if (memErr) throw new Error(memErr.message);

    const { data: roomRow, error } = await sb()
      .from('rooms')
      .insert({
        room_code: roomCode,
        name,
        description: payload.description?.trim() || '',
        is_private: payload.isPrivate,
        passcode_hash: passcode || null,
        owner_id: uid,
        conversation_id: conv.id,
        max_participants: Math.min(50, Math.max(2, payload.maxParticipants || 25)),
      })
      .select('*')
      .single();
    if (error || !roomRow) throw new Error(error?.message || 'Failed to create room');

    const { error: partErr } = await sb().from('room_participants').insert({
      room_id: roomRow.id,
      user_id: uid,
      role: 'owner',
    });
    if (partErr) throw new Error(partErr.message);

    return this.getRoom(String(roomRow.id));
  },

  async lookupRoom(code: string) {
    const uid = await currentUserId();
    const extracted = extractRoomIdentifier(code);
    if (!extracted) throw new Error('Please enter a valid Room ID.');
    const normalized = normalizeShortRoomCode(extracted);

    let row: Record<string, any> | null = null;
    const { data, error } = await sb().rpc('lookup_room_by_code', { code_input: normalized });
    if (error) {
      const msg = error.message || '';
      const isMissingRpc =
        error.code === 'PGRST202' || msg.toLowerCase().includes('could not find the function');
      if (!isMissingRpc) throw new Error(msg);
      // Fallback for deployments where RPC function hasn't been created
      const q = isUuid(extracted)
        ? sb().from('rooms').select('*').eq('id', extracted).maybeSingle()
        : sb().from('rooms').select('*').ilike('room_code', normalized).maybeSingle();
      const { data: directRoom } = await q;
      if (directRoom) {
        const { count } = await sb()
          .from('room_participants')
          .select('*', { count: 'exact', head: true })
          .eq('room_id', directRoom.id);
        row = {
          ...directRoom,
          requires_passcode: Boolean(directRoom.passcode_hash),
          participant_count: count || 0,
        };
      }
    } else {
      row = Array.isArray(data) ? data[0] : data;
    }

    // Fallback: if a room UUID was passed against an older schema where RPC only checks room_code
    if (!row && isUuid(extracted)) {
      const { data: roomById } = await sb()
        .from('rooms')
        .select('id, room_code, name, description, is_private, passcode_hash, is_active, max_participants')
        .eq('id', extracted)
        .maybeSingle();
      if (roomById?.room_code) {
        const retry = await sb().rpc('lookup_room_by_code', {
          code_input: String(roomById.room_code),
        });
        row = Array.isArray(retry.data) ? retry.data[0] : retry.data;
      }
    }

    if (!row) throw new Error('No VYRON room found with that Room ID.');
    if (!row.is_active) throw new Error('This room has been closed by its host.');

    const { data: memberRow } = await sb()
      .from('room_participants')
      .select('id')
      .eq('room_id', row.id)
      .eq('user_id', uid)
      .maybeSingle();

    return {
      preview: {
        id: String(row.id),
        roomCode: String(row.room_code),
        name: String(row.name),
        description: String(row.description || ''),
        isPrivate: Boolean(row.is_private),
        requiresPasscode: Boolean(row.requires_passcode) && !memberRow,
        alreadyMember: Boolean(memberRow),
        participantCount: Number(row.participant_count || 0),
        maxParticipants: Number(row.max_participants || 25),
      },
    };
  },

  async joinRoom(payload: { roomCode: string; passcode?: string }): Promise<{ room: VyronRoom }> {
    const uid = await currentUserId();
    const extracted = extractRoomIdentifier(payload.roomCode);
    if (!extracted) throw new Error('Please enter a valid Room ID.');
    let codeToJoin = normalizeShortRoomCode(extracted);

    if (isUuid(extracted)) {
      const { data: roomById } = await sb()
        .from('rooms')
        .select('room_code')
        .eq('id', extracted)
        .maybeSingle();
      if (roomById?.room_code) {
        codeToJoin = String(roomById.room_code);
      }
    }

    const { data: roomId, error } = await sb().rpc('join_room_by_code', {
      code_input: codeToJoin,
      passcode_input: payload.passcode?.trim() || null,
    });
    if (error) {
      const msg = error.message || '';
      const isMissingRpc =
        error.code === 'PGRST202' || msg.toLowerCase().includes('could not find the function');
      if (!isMissingRpc) throw new Error(msg);

      // Direct fallback when RPC is unavailable (works for public rooms under RLS)
      const q = isUuid(extracted)
        ? sb().from('rooms').select('*').eq('id', extracted).maybeSingle()
        : sb().from('rooms').select('*').ilike('room_code', codeToJoin).maybeSingle();
      const { data: targetRoom } = await q;
      if (!targetRoom) throw new Error('Invalid Room ID. Please double-check and try again.');
      if (!targetRoom.is_active) throw new Error('This room is no longer active.');
      if (
        targetRoom.passcode_hash &&
        String(targetRoom.passcode_hash) !== (payload.passcode?.trim() || '')
      ) {
        throw new Error(
          payload.passcode?.trim()
            ? 'Incorrect room passcode.'
            : 'This private room requires a passcode.'
        );
      }
      await sb()
        .from('room_participants')
        .upsert({ room_id: targetRoom.id, user_id: uid, role: 'member' }, { onConflict: 'room_id,user_id' });
      await sb()
        .from('conversation_members')
        .upsert(
          { conversation_id: targetRoom.conversation_id, user_id: uid, role: 'member' },
          { onConflict: 'conversation_id,user_id' }
        );
      return this.getRoom(String(targetRoom.id));
    }

    return this.getRoom(String(roomId));
  },

  async getRoom(id: string): Promise<{ room: VyronRoom }> {
    const uid = await currentUserId();
    const extracted = extractRoomIdentifier(id) || id.trim();
    const normalized = normalizeShortRoomCode(extracted);

    const query = isUuid(extracted)
      ? sb().from('rooms').select('*').eq('id', extracted).maybeSingle()
      : sb().from('rooms').select('*').ilike('room_code', normalized).maybeSingle();

    const { data: row, error } = await query;
    if (error) throw new Error(error.message);
    if (!row) throw new Error('Room not found or access denied.');
    if (!row.is_active) throw new Error('This room has been closed by its host.');

    const [hydrated] = await hydrateSupabaseRooms([row], uid);
    if (!hydrated) throw new Error('Room not found or access denied.');
    return { room: hydrated };
  },

  async leaveRoom(id: string) {
    const uid = await currentUserId();
    const { data: roomRow } = await sb()
      .from('rooms')
      .select('conversation_id')
      .eq('id', id)
      .maybeSingle();
    await sb().from('room_participants').delete().eq('room_id', id).eq('user_id', uid);
    if (roomRow?.conversation_id) {
      await sb()
        .from('conversation_members')
        .delete()
        .eq('conversation_id', roomRow.conversation_id)
        .eq('user_id', uid);
    }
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
  ): Promise<{ room: VyronRoom }> {
    const patch: Record<string, unknown> = {};
    if (payload.name !== undefined) patch.name = payload.name.trim();
    if (payload.description !== undefined) patch.description = payload.description.trim();
    if (payload.isPrivate !== undefined) patch.is_private = payload.isPrivate;
    if (payload.isActive !== undefined) patch.is_active = payload.isActive;
    if (payload.clearPasscode) patch.passcode_hash = null;
    else if (payload.passcode?.trim()) patch.passcode_hash = payload.passcode.trim();

    const { error } = await sb().from('rooms').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
    return this.getRoom(id);
  },

  async kickFromRoom(roomId: string, targetUserId: string) {
    await sb()
      .from('room_participants')
      .delete()
      .eq('room_id', roomId)
      .eq('user_id', targetUserId);
    return { ok: true };
  },

  async inviteToRoom(roomId: string, targetUserIds: string[]) {
    const uid = await currentUserId();
    const [{ user }, { room }] = await Promise.all([this.me(), this.getRoom(roomId)]);
    if (targetUserIds.length > 0) {
      await sb().from('notifications').insert(
        targetUserIds.map((targetId) => ({
          user_id: targetId,
          actor_id: uid,
          type: 'room_invite',
          title: 'Room invitation',
          body: `${user.displayName} invited you to "${room.name}" (${room.roomCode})`,
          metadata: { roomId, roomCode: room.roomCode, roomName: room.name },
        }))
      );
    }
    return { ok: true, invitedCount: targetUserIds.length };
  },

  async getCallHistory(): Promise<{ calls: CallRecord[] }> {
    const uid = await currentUserId();
    const { data, error } = await sb()
      .from('call_history')
      .select('*')
      .or(`caller_id.eq.${uid},callee_id.eq.${uid}`)
      .order('started_at', { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);

    const pMap = await fetchProfilesMap(
      (data || []).flatMap((c) => [String(c.caller_id), String(c.callee_id || '')]),
      uid
    );
    const calls: CallRecord[] = (data || []).map((c) => ({
      id: String(c.id),
      callerId: String(c.caller_id),
      calleeId: c.callee_id ?? null,
      roomId: c.room_id ?? null,
      callType: c.call_type,
      status: c.status,
      startedAt: String(c.started_at),
      endedAt: c.ended_at ?? null,
      durationSeconds: Number(c.duration_seconds || 0),
      caller: pMap.get(String(c.caller_id)),
      callee: c.callee_id ? pMap.get(String(c.callee_id)) ?? null : null,
      roomName: null,
    }));
    return { calls };
  },

  async getNotifications(): Promise<{ notifications: VyronNotification[] }> {
    const uid = await currentUserId();
    const { data, error } = await sb()
      .from('notifications')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(60);
    if (error) throw new Error(error.message);

    const pMap = await fetchProfilesMap(
      (data || []).map((n) => String(n.actor_id || '')),
      uid
    );

    const notifications: VyronNotification[] = (data || []).map((n) => ({
      id: String(n.id),
      userId: String(n.user_id),
      actorId: n.actor_id ?? null,
      type: n.type,
      title: String(n.title),
      body: String(n.body),
      metadata: (n.metadata as Record<string, unknown>) || {},
      isRead: Boolean(n.is_read),
      createdAt: String(n.created_at),
      actor: n.actor_id ? pMap.get(String(n.actor_id)) ?? null : null,
    }));
    return { notifications };
  },

  async markNotificationRead(notificationId?: string) {
    const uid = await currentUserId();
    let q = sb().from('notifications').update({ is_read: true }).eq('user_id', uid);
    if (notificationId) q = q.eq('id', notificationId);
    await q;
    return { ok: true };
  },
};
