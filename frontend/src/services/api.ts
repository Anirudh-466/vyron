import type {
  CallRecord,
  ChatMessage,
  Conversation,
  FriendRequest,
  PublicProfile,
  UserProfile,
  VyronNotification,
  VyronRoom,
} from '@/types/vyron';
import { API_BASE, ensureBackendMode } from './backendMode';
import { browserLocalApi } from './browserLocalApi';
import { supabaseApi } from './supabaseApi';

export { API_BASE };
const TOKEN_KEY = 'vyron_auth_token';

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return API_BASE ? `${API_BASE}${url}` : url;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();
  const isRetryablePost =
    method === 'POST' && (path === '/rooms/join' || path.startsWith('/auth/'));
  const maxAttempts = method === 'GET' || isRetryablePost ? 3 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${API_BASE}/api${path}`, {
        ...options,
        headers,
      });

      const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
      if (isTransientGateway && attempt < maxAttempts) {
        await new Promise((r) => window.setTimeout(r, 1500 * attempt));
        continue;
      }

      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct && !ct.includes('application/json')) {
        throw new Error(
          'Unexpected response from server. Verify VITE_API_URL or backend server configuration.'
        );
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
          status?: number;
          data?: unknown;
        };
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data as T;
    } catch (err) {
      if (err instanceof TypeError && attempt < maxAttempts) {
        await new Promise((r) => window.setTimeout(r, 1500 * attempt));
        continue;
      }
      throw err;
    }
  }

  throw new Error('Request failed');
}

const restApi = {
  register: (payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
  }) =>
    request<{ token: string; user: UserProfile }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  forgotPassword: (email: string) =>
    request<{ message: string; devResetCode?: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { code: string; newPassword: string }) =>
    request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: UserProfile }>('/auth/me'),

  updateProfile: (payload: Partial<UserProfile>) =>
    request<{ user: UserProfile }>('/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ message: string }>('/profile/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBlockedUsers: () => request<{ blockedUsers: PublicProfile[] }>('/profile/blocked'),

  blockUser: (targetId: string) =>
    request<{ blockedUserIds: string[] }>(`/profile/block/${targetId}`, { method: 'POST' }),

  unblockUser: (targetId: string) =>
    request<{ blockedUserIds: string[] }>(`/profile/block/${targetId}`, { method: 'DELETE' }),

  uploadFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ fileUrl: string; fileName: string; fileSize: number; mimeType: string }>(
      '/uploads',
      { method: 'POST', body: form }
    );
  },

  searchUsers: (q: string) =>
    request<{ users: PublicProfile[] }>(`/users/search?q=${encodeURIComponent(q)}`),

  getUser: (id: string) => request<{ user: PublicProfile }>(`/users/${id}`),

  getFriends: () =>
    request<{
      friends: PublicProfile[];
      incoming: FriendRequest[];
      outgoing: FriendRequest[];
    }>('/friends'),

  sendFriendRequest: (targetUserId: string) =>
    request<{ request: FriendRequest }>('/friends/request', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  respondFriendRequest: (requestId: string, action: 'accept' | 'reject') =>
    request<{ ok: boolean; status: string }>('/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ requestId, action }),
    }),

  removeFriend: (friendId: string) =>
    request<{ ok: boolean }>(`/friends/${friendId}`, { method: 'DELETE' }),

  getConversations: () => request<{ conversations: Conversation[] }>('/conversations'),

  startDirectConversation: (targetUserId: string) =>
    request<{ conversation: Conversation }>('/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  createGroupConversation: (payload: { name: string; memberIds: string[] }) =>
    request<{ conversation: Conversation }>('/conversations/group', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMessages: (conversationId: string) =>
    request<{ messages: ChatMessage[] }>(`/conversations/${conversationId}/messages`),

  markConversationRead: (conversationId: string) =>
    request<{ ok: boolean }>(`/conversations/${conversationId}/read`, { method: 'POST' }),

  getRooms: () => request<{ rooms: VyronRoom[] }>('/rooms'),

  createRoom: (payload: {
    name: string;
    description?: string;
    isPrivate: boolean;
    passcode?: string;
    maxParticipants?: number;
  }) =>
    request<{ room: VyronRoom }>('/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupRoom: (code: string) =>
    request<{
      preview: {
        id: string;
        roomCode: string;
        name: string;
        description: string;
        isPrivate: boolean;
        requiresPasscode: boolean;
        alreadyMember: boolean;
        participantCount: number;
        maxParticipants: number;
      };
    }>(`/rooms/lookup/${encodeURIComponent(code)}`),

  joinRoom: (payload: { roomCode: string; passcode?: string }) =>
    request<{ room: VyronRoom }>('/rooms/join', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRoom: (id: string) => request<{ room: VyronRoom }>(`/rooms/${id}`),

  leaveRoom: (id: string) => request<{ ok: boolean }>(`/rooms/${id}/leave`, { method: 'POST' }),

  updateRoom: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      isPrivate?: boolean;
      isActive?: boolean;
      passcode?: string;
      clearPasscode?: boolean;
    }
  ) =>
    request<{ room: VyronRoom }>(`/rooms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  kickFromRoom: (roomId: string, targetUserId: string) =>
    request<{ ok: boolean }>(`/rooms/${roomId}/kick`, {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  inviteToRoom: (roomId: string, targetUserIds: string[]) =>
    request<{ ok: boolean; invitedCount: number }>(`/rooms/${roomId}/invite`, {
      method: 'POST',
      body: JSON.stringify({ targetUserIds }),
    }),

  getCallHistory: () => request<{ calls: CallRecord[] }>('/calls/history'),

  getNotifications: () => request<{ notifications: VyronNotification[] }>('/notifications'),

  markNotificationRead: (notificationId?: string) =>
    request<{ ok: boolean }>('/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ notificationId }),
    }),
};

type ApiClient = typeof restApi;

async function resolveImpl(): Promise<ApiClient> {
  const mode = await ensureBackendMode();
  if (mode === 'supabase') return supabaseApi;
  if (mode === 'browser') return browserLocalApi;
  return restApi;
}

export const api: ApiClient = {
  register: async (p) => (await resolveImpl()).register(p),
  login: async (p) => (await resolveImpl()).login(p),
  forgotPassword: async (e) => (await resolveImpl()).forgotPassword(e),
  resetPassword: async (p) => (await resolveImpl()).resetPassword(p),
  me: async () => (await resolveImpl()).me(),
  updateProfile: async (p) => (await resolveImpl()).updateProfile(p),
  changePassword: async (p) => (await resolveImpl()).changePassword(p),
  getBlockedUsers: async () => (await resolveImpl()).getBlockedUsers(),
  blockUser: async (id) => (await resolveImpl()).blockUser(id),
  unblockUser: async (id) => (await resolveImpl()).unblockUser(id),
  uploadFile: async (f) => (await resolveImpl()).uploadFile(f),
  searchUsers: async (q) => (await resolveImpl()).searchUsers(q),
  getUser: async (id) => (await resolveImpl()).getUser(id),
  getFriends: async () => (await resolveImpl()).getFriends(),
  sendFriendRequest: async (id) => (await resolveImpl()).sendFriendRequest(id),
  respondFriendRequest: async (id, a) => (await resolveImpl()).respondFriendRequest(id, a),
  removeFriend: async (id) => (await resolveImpl()).removeFriend(id),
  getConversations: async () => (await resolveImpl()).getConversations(),
  startDirectConversation: async (id) => (await resolveImpl()).startDirectConversation(id),
  createGroupConversation: async (p) => (await resolveImpl()).createGroupConversation(p),
  getMessages: async (id) => (await resolveImpl()).getMessages(id),
  markConversationRead: async (id) => (await resolveImpl()).markConversationRead(id),
  getRooms: async () => (await resolveImpl()).getRooms(),
  createRoom: async (p) => (await resolveImpl()).createRoom(p),
  lookupRoom: async (c) => (await resolveImpl()).lookupRoom(c),
  joinRoom: async (p) => (await resolveImpl()).joinRoom(p),
  getRoom: async (id) => (await resolveImpl()).getRoom(id),
  leaveRoom: async (id) => (await resolveImpl()).leaveRoom(id),
  updateRoom: async (id, p) => (await resolveImpl()).updateRoom(id, p),
  kickFromRoom: async (id, t) => (await resolveImpl()).kickFromRoom(id, t),
  inviteToRoom: async (id, t) => (await resolveImpl()).inviteToRoom(id, t),
  getCallHistory: async () => (await resolveImpl()).getCallHistory(),
  getNotifications: async () => (await resolveImpl()).getNotifications(),
  markNotificationRead: async (id) => (await resolveImpl()).markNotificationRead(id),
};
