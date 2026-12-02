export type VyronTheme = 'void' | 'aurora';

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface PrivacySettings {
  showOnlineStatus: boolean;
  allowMessagesFrom: 'everyone' | 'friends';
  allowCallsFrom: 'everyone' | 'friends';
  searchableById: boolean;
}

export interface NotificationSettings {
  soundEnabled: boolean;
  desktopNotifications: boolean;
  messagePreviews: boolean;
  callAlerts: boolean;
  roomAlerts: boolean;
}

export interface CallPreferences {
  preferredAudioInput: string;
  preferredAudioOutput: string;
  preferredVideoInput: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
}

export interface UserProfile {
  id: string;
  vyronId: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  status: PresenceStatus;
  lastSeen: string;
  themePreference: VyronTheme;
  privacySettings: PrivacySettings;
  notificationSettings: NotificationSettings;
  callPreferences: CallPreferences;
  blockedUserIds: string[];
  createdAt: string;
}

export interface PublicProfile {
  id: string;
  vyronId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  status: PresenceStatus;
  lastSeen: string;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'rejected';

export interface FriendRequest {
  id: string;
  senderId: string;
  receiverId: string;
  status: FriendRequestStatus;
  createdAt: string;
  sender?: PublicProfile;
  receiver?: PublicProfile;
}

export type ConversationType = 'direct' | 'group' | 'room';

export interface ConversationMember {
  userId: string;
  role: 'owner' | 'admin' | 'member';
  lastReadAt: string | null;
  profile: PublicProfile;
}

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  messageType: 'text' | 'image' | 'file' | 'system';
  fileUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  replyToId: string | null;
  replyTo?: {
    id: string;
    senderName: string;
    content: string;
    messageType: string;
  } | null;
  reactions: Record<string, string[]>;
  deletedAt: string | null;
  createdAt: string;
  sender?: PublicProfile;
}

export interface Conversation {
  id: string;
  type: ConversationType;
  name: string | null;
  avatarUrl: string | null;
  roomId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  members: ConversationMember[];
  lastMessage: ChatMessage | null;
  unreadCount: number;
}

export interface VyronRoom {
  id: string;
  roomCode: string;
  name: string;
  description: string;
  isPrivate: boolean;
  hasPasscode: boolean;
  ownerId: string;
  conversationId: string;
  isActive: boolean;
  maxParticipants: number;
  createdAt: string;
  expiresAt: string | null;
  owner?: PublicProfile;
  participants: RoomParticipant[];
}

export interface RoomParticipant {
  id: string;
  roomId: string;
  userId: string;
  role: 'owner' | 'moderator' | 'member';
  isMuted: boolean;
  isCameraOn: boolean;
  inCall: boolean;
  joinedAt: string;
  profile: PublicProfile;
}

export type CallType = 'audio' | 'video' | 'group';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'missed' | 'rejected';

export interface CallRecord {
  id: string;
  callerId: string;
  calleeId: string | null;
  roomId: string | null;
  callType: CallType;
  status: CallStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  caller?: PublicProfile;
  callee?: PublicProfile | null;
  roomName?: string | null;
}

export type NotificationType =
  | 'message'
  | 'friend_request'
  | 'friend_accepted'
  | 'incoming_call'
  | 'missed_call'
  | 'room_invite'
  | 'room_activity';

export interface VyronNotification {
  id: string;
  userId: string;
  actorId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
  actor?: PublicProfile | null;
}
