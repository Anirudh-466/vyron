import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Router } from 'express';
import multer from 'multer';
import type { Server as SocketIOServer } from 'socket.io';
import {
  generateRoomCode,
  generateVyronId,
  hashPassword,
  requireAuth,
  signAuthToken,
  validateEmail,
  validateUsername,
  verifyPassword,
  type AuthedRequest,
} from './auth.js';
import {
  areFriends,
  db,
  DEFAULT_CALL_PREFS,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_PRIVACY,
  isBlockedBetween,
  mapPublicProfile,
  mapUserProfile,
  safeJsonParse,
  uploadDir,
} from './db.js';
import {
  createNotification,
  findRoomByIdentifier,
  getPublicProfileById,
  hydrateCallRecord,
  hydrateConversation,
  hydrateMessage,
  hydrateRoom,
} from './helpers.js';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'audio/webm',
  'video/webm',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Allowed: images, PDF, TXT, DOCX, ZIP.'));
    }
  },
});

export function createApiRouter(io: SocketIOServer): Router {
  const router = express.Router();

  // =========================================================================
  // AUTHENTICATION
  // =========================================================================
  router.post('/auth/register', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const displayName = String(req.body?.displayName ?? '').trim();
    const avatarUrl = req.body?.avatarUrl ? String(req.body.avatarUrl).trim() : null;

    if (!validateEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!validateUsername(username)) {
      res.status(400).json({
        error: 'Username must be 3-24 characters using only letters, numbers, or underscores.',
      });
      return;
    }
    if (displayName.length < 2 || displayName.length > 40) {
      res.status(400).json({ error: 'Display name must be between 2 and 40 characters.' });
      return;
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const existingUser = db
      .prepare('SELECT id FROM profiles WHERE LOWER(username) = LOWER(?)')
      .get(username);
    if (existingUser) {
      res.status(409).json({ error: 'This username is already taken.' });
      return;
    }

    const id = crypto.randomUUID();
    const vyronId = generateVyronId();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      email,
      passwordHash,
      now
    );

    db.prepare(
      `INSERT INTO profiles (
        id, vyron_id, email, username, display_name, avatar_url, bio, status, last_seen,
        theme_preference, privacy_settings, notification_settings, call_preferences,
        blocked_user_ids, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, '', 'online', ?, 'void', ?, ?, ?, '[]', ?)`
    ).run(
      id,
      vyronId,
      email,
      username,
      displayName,
      avatarUrl,
      now,
      JSON.stringify(DEFAULT_PRIVACY),
      JSON.stringify(DEFAULT_NOTIFICATIONS),
      JSON.stringify(DEFAULT_CALL_PREFS),
      now
    );

    const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown>;
    const token = signAuthToken(id);
    res.status(201).json({ token, user: mapUserProfile(row) });
  });

  router.post('/auth/login', (req, res) => {
    const identifier = String(req.body?.email ?? req.body?.identifier ?? '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }

    let userRow = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
      .get(identifier) as { id: string; password_hash: string } | undefined;

    if (!userRow) {
      const profileRow = db
        .prepare('SELECT id FROM profiles WHERE LOWER(username) = LOWER(?)')
        .get(identifier) as { id: string } | undefined;
      if (profileRow) {
        userRow = db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(profileRow.id) as { id: string; password_hash: string } | undefined;
      }
    }

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials. Please check your email and password.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE profiles SET status = 'online', last_seen = ? WHERE id = ?").run(
      now,
      userRow.id
    );

    const profile = db
      .prepare('SELECT * FROM profiles WHERE id = ?')
      .get(userRow.id) as Record<string, unknown>;
    const token = signAuthToken(userRow.id);
    res.json({ token, user: mapUserProfile(profile) });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!validateEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const userRow = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
      | { id: string }
      | undefined;

    if (!userRow) {
      res.json({
        message: 'If an account matches that email, a password reset code has been generated.',
      });
      return;
    }

    const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO password_resets (token, user_id, expires_at, used) VALUES (?, ?, ?, 0)'
    ).run(resetToken, userRow.id, expiresAt);

    // Note: In production, send via SMTP/email provider instead of returning token in response.
    res.json({
      message: 'Password reset code generated (valid for 15 minutes).',
      devResetCode: process.env.NODE_ENV === 'production' ? undefined : resetToken,
    });
  });

  router.post('/auth/reset-password', (req, res) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!code || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset code and 8+ character password are required.' });
      return;
    }

    const resetRow = db
      .prepare('SELECT * FROM password_resets WHERE token = ? AND used = 0')
      .get(code) as { token: string; user_id: string; expires_at: string } | undefined;

    if (!resetRow || new Date(resetRow.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Reset code is invalid or has expired.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      resetRow.user_id
    );
    db.prepare('UPDATE password_resets SET used = 1 WHERE token = ?').run(code);

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const row = db
      .prepare('SELECT * FROM profiles WHERE id = ?')
      .get(req.userId!) as Record<string, unknown>;
    res.json({ user: mapUserProfile(row) });
  });

  // =========================================================================
  // PROFILE & SETTINGS
  // =========================================================================
  router.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const current = db
      .prepare('SELECT * FROM profiles WHERE id = ?')
      .get(userId) as Record<string, unknown>;

    const updates: Record<string, unknown> = {};

    if (typeof req.body?.displayName === 'string') {
      const val = req.body.displayName.trim();
      if (val.length < 2 || val.length > 40) {
        res.status(400).json({ error: 'Display name must be 2-40 characters.' });
        return;
      }
      updates.display_name = val;
    }

    if (typeof req.body?.username === 'string') {
      const val = req.body.username.trim().toLowerCase();
      if (!validateUsername(val)) {
        res.status(400).json({
          error: 'Username must be 3-24 characters (letters, numbers, underscores).',
        });
        return;
      }
      const conflict = db
        .prepare('SELECT id FROM profiles WHERE LOWER(username) = LOWER(?) AND id != ?')
        .get(val, userId);
      if (conflict) {
        res.status(409).json({ error: 'Username is already in use.' });
        return;
      }
      updates.username = val;
    }

    if (typeof req.body?.bio === 'string') {
      updates.bio = req.body.bio.trim().slice(0, 280);
    }

    if (req.body?.avatarUrl !== undefined) {
      updates.avatar_url = req.body.avatarUrl ? String(req.body.avatarUrl) : null;
    }

    if (['online', 'idle', 'dnd', 'offline'].includes(req.body?.status)) {
      updates.status = req.body.status;
    }

    if (['void', 'aurora'].includes(req.body?.themePreference)) {
      updates.theme_preference = req.body.themePreference;
    }

    if (req.body?.privacySettings && typeof req.body.privacySettings === 'object') {
      const existing = safeJsonParse(current.privacy_settings, DEFAULT_PRIVACY);
      updates.privacy_settings = JSON.stringify({ ...existing, ...req.body.privacySettings });
    }

    if (req.body?.notificationSettings && typeof req.body.notificationSettings === 'object') {
      const existing = safeJsonParse(current.notification_settings, DEFAULT_NOTIFICATIONS);
      updates.notification_settings = JSON.stringify({
        ...existing,
        ...req.body.notificationSettings,
      });
    }

    if (req.body?.callPreferences && typeof req.body.callPreferences === 'object') {
      const existing = safeJsonParse(current.call_preferences, DEFAULT_CALL_PREFS);
      updates.call_preferences = JSON.stringify({ ...existing, ...req.body.callPreferences });
    }

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const setClause = keys.map((k) => `${k} = ?`).join(', ');
      const values = keys.map((k) => updates[k]) as (string | null)[];
      db.prepare(`UPDATE profiles SET ${setClause} WHERE id = ?`).run(...values, userId);
    }

    const updated = db
      .prepare('SELECT * FROM profiles WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    const mapped = mapUserProfile(updated);

    if (updates.status || updates.privacy_settings) {
      const pub = mapPublicProfile(updated);
      io.emit('presence:update', {
        userId,
        status: pub.status,
        lastSeen: pub.lastSeen,
      });
    }

    res.json({ user: mapped });
  });

  router.post('/profile/change-password', requireAuth, (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    const userRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(req.userId!) as { password_hash: string };

    if (!verifyPassword(currentPassword, userRow.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.userId!
    );
    res.json({ message: 'Password updated successfully.' });
  });

  router.get('/profile/blocked', requireAuth, (req: AuthedRequest, res) => {
    const row = db
      .prepare('SELECT blocked_user_ids FROM profiles WHERE id = ?')
      .get(req.userId!) as { blocked_user_ids: string };
    const ids = safeJsonParse<string[]>(row.blocked_user_ids, []);
    const users = ids
      .map((id) => getPublicProfileById(id, req.userId!))
      .filter((u): u is NonNullable<typeof u> => Boolean(u));
    res.json({ blockedUsers: users });
  });

  router.post('/profile/block/:targetId', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const targetId = String(req.params.targetId);
    if (targetId === userId) {
      res.status(400).json({ error: 'Cannot block yourself.' });
      return;
    }
    const row = db
      .prepare('SELECT blocked_user_ids FROM profiles WHERE id = ?')
      .get(userId) as { blocked_user_ids: string };
    const blocked = safeJsonParse<string[]>(row.blocked_user_ids, []);
    if (!blocked.includes(targetId)) {
      blocked.push(targetId);
      db.prepare('UPDATE profiles SET blocked_user_ids = ? WHERE id = ?').run(
        JSON.stringify(blocked),
        userId
      );
    }
    res.json({ blockedUserIds: blocked });
  });

  router.delete('/profile/block/:targetId', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const targetId = String(req.params.targetId);
    const row = db
      .prepare('SELECT blocked_user_ids FROM profiles WHERE id = ?')
      .get(userId) as { blocked_user_ids: string };
    const blocked = safeJsonParse<string[]>(row.blocked_user_ids, []).filter(
      (id) => id !== targetId
    );
    db.prepare('UPDATE profiles SET blocked_user_ids = ? WHERE id = ?').run(
      JSON.stringify(blocked),
      userId
    );
    res.json({ blockedUserIds: blocked });
  });

  // =========================================================================
  // SECURE FILE UPLOADS
  // =========================================================================
  router.post('/uploads', requireAuth, (req: AuthedRequest, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Upload failed' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }
      res.status(201).json({
        fileUrl: `/uploads/${req.file.filename}`,
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype,
      });
    });
  });

  // =========================================================================
  // USER SEARCH & PROFILES
  // =========================================================================
  router.get('/users/search', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ users: [] });
      return;
    }

    const pattern = `%${q.replace(/^@/, '')}%`;
    const rows = db
      .prepare(
        `SELECT * FROM profiles
         WHERE id != ?
           AND (LOWER(username) LIKE LOWER(?) OR LOWER(vyron_id) LIKE LOWER(?) OR LOWER(display_name) LIKE LOWER(?))
         LIMIT 20`
      )
      .all(userId, pattern, pattern, pattern) as Array<Record<string, unknown>>;

    const users = rows
      .filter((r) => {
        const otherId = String(r.id);
        if (isBlockedBetween(userId, otherId)) return false;
        const priv = safeJsonParse(r.privacy_settings, DEFAULT_PRIVACY);
        if (!priv.searchableById && q.toUpperCase().startsWith('VYR-')) return false;
        return true;
      })
      .map((r) => mapPublicProfile(r, userId));

    res.json({ users });
  });

  router.get('/users/:id', requireAuth, (req: AuthedRequest, res) => {
    const profile = getPublicProfileById(String(req.params.id), req.userId!);
    if (!profile) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: profile });
  });

  // =========================================================================
  // FRIENDS & REQUESTS
  // =========================================================================
  router.get('/friends', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const friendRows = db
      .prepare(
        `SELECT CASE WHEN user_a = ? THEN user_b ELSE user_a END as friend_id
         FROM friendships WHERE user_a = ? OR user_b = ?`
      )
      .all(userId, userId, userId) as Array<{ friend_id: string }>;

    const friends = friendRows
      .map((r) => getPublicProfileById(r.friend_id, userId))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    const reqRows = db
      .prepare(
        `SELECT * FROM friend_requests
         WHERE (sender_id = ? OR receiver_id = ?) AND status = 'pending'
         ORDER BY created_at DESC`
      )
      .all(userId, userId) as Array<Record<string, unknown>>;

    const incoming = reqRows
      .filter((r) => String(r.receiver_id) === userId)
      .map((r) => ({
        id: String(r.id),
        senderId: String(r.sender_id),
        receiverId: String(r.receiver_id),
        status: r.status,
        createdAt: String(r.created_at),
        sender: getPublicProfileById(String(r.sender_id), userId) ?? undefined,
      }));

    const outgoing = reqRows
      .filter((r) => String(r.sender_id) === userId)
      .map((r) => ({
        id: String(r.id),
        senderId: String(r.sender_id),
        receiverId: String(r.receiver_id),
        status: r.status,
        createdAt: String(r.created_at),
        receiver: getPublicProfileById(String(r.receiver_id), userId) ?? undefined,
      }));

    res.json({ friends, incoming, outgoing });
  });

  router.post('/friends/request', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const targetUserId = String(req.body?.targetUserId ?? '');
    if (!targetUserId || targetUserId === userId) {
      res.status(400).json({ error: 'Invalid target user.' });
      return;
    }
    const target = getPublicProfileById(targetUserId, userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (isBlockedBetween(userId, targetUserId)) {
      res.status(403).json({ error: 'Cannot send a friend request to this user.' });
      return;
    }
    if (areFriends(userId, targetUserId)) {
      res.status(409).json({ error: 'You are already friends.' });
      return;
    }

    const existing = db
      .prepare(
        `SELECT * FROM friend_requests
         WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
           AND status = 'pending'`
      )
      .get(userId, targetUserId, targetUserId, userId);
    if (existing) {
      res.status(409).json({ error: 'A pending friend request already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO friend_requests (id, sender_id, receiver_id, status, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', ?, ?)
       ON CONFLICT(sender_id, receiver_id) DO UPDATE SET status = 'pending', updated_at = ?`
    ).run(id, userId, targetUserId, now, now, now);

    const reqRow = db
      .prepare('SELECT * FROM friend_requests WHERE sender_id = ? AND receiver_id = ?')
      .get(userId, targetUserId) as Record<string, unknown>;

    const senderProfile = getPublicProfileById(userId, targetUserId);
    createNotification({
      io,
      userId: targetUserId,
      actorId: userId,
      type: 'friend_request',
      title: 'New friend request',
      body: `${senderProfile?.displayName || 'Someone'} (@${senderProfile?.username}) sent you a friend request.`,
      metadata: { requestId: String(reqRow.id), senderId: userId },
    });
    io.to(`user:${targetUserId}`).emit('friend:update', { type: 'request_received' });

    res.status(201).json({
      request: {
        id: String(reqRow.id),
        senderId: userId,
        receiverId: targetUserId,
        status: 'pending',
        createdAt: String(reqRow.created_at),
        receiver: target,
      },
    });
  });

  router.post('/friends/respond', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const requestId = String(req.body?.requestId ?? '');
    const action = req.body?.action;
    if (!['accept', 'reject'].includes(action)) {
      res.status(400).json({ error: 'Action must be accept or reject.' });
      return;
    }

    const reqRow = db
      .prepare('SELECT * FROM friend_requests WHERE id = ?')
      .get(requestId) as Record<string, unknown> | undefined;

    if (!reqRow || String(reqRow.receiver_id) !== userId || reqRow.status !== 'pending') {
      res.status(404).json({ error: 'Pending friend request not found.' });
      return;
    }

    const now = new Date().toISOString();
    const senderId = String(reqRow.sender_id);

    if (action === 'accept') {
      db.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?").run(
        now,
        requestId
      );
      const [a, b] = userId < senderId ? [userId, senderId] : [senderId, userId];
      db.prepare(
        'INSERT OR IGNORE INTO friendships (id, user_a, user_b, created_at) VALUES (?, ?, ?, ?)'
      ).run(crypto.randomUUID(), a, b, now);

      const acceptor = getPublicProfileById(userId, senderId);
      createNotification({
        io,
        userId: senderId,
        actorId: userId,
        type: 'friend_accepted',
        title: 'Friend request accepted',
        body: `${acceptor?.displayName || 'Someone'} accepted your friend request.`,
        metadata: { friendId: userId },
      });
      io.to(`user:${senderId}`).emit('friend:update', { type: 'request_accepted', userId });
      io.to(`user:${userId}`).emit('friend:update', { type: 'request_accepted', userId: senderId });
    } else {
      db.prepare("UPDATE friend_requests SET status = 'rejected', updated_at = ? WHERE id = ?").run(
        now,
        requestId
      );
      io.to(`user:${senderId}`).emit('friend:update', { type: 'request_rejected' });
    }

    res.json({ ok: true, status: action === 'accept' ? 'accepted' : 'rejected' });
  });

  router.delete('/friends/:friendId', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const friendId = String(req.params.friendId);
    const [a, b] = userId < friendId ? [userId, friendId] : [friendId, userId];
    db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(a, b);
    io.to(`user:${friendId}`).emit('friend:update', { type: 'friend_removed', userId });
    res.json({ ok: true });
  });

  // =========================================================================
  // CONVERSATIONS & MESSAGES
  // =========================================================================
  router.get('/conversations', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const rows = db
      .prepare(
        `SELECT c.id FROM conversations c
         JOIN conversation_members cm ON cm.conversation_id = c.id
         WHERE cm.user_id = ? AND c.type IN ('direct', 'group')
         ORDER BY c.updated_at DESC`
      )
      .all(userId) as Array<{ id: string }>;

    const conversations = rows
      .map((r) => hydrateConversation(r.id, userId))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    res.json({ conversations });
  });

  router.post('/conversations/direct', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const targetUserId = String(req.body?.targetUserId ?? '');
    if (!targetUserId || targetUserId === userId) {
      res.status(400).json({ error: 'Invalid recipient.' });
      return;
    }
    const target = db
      .prepare('SELECT privacy_settings FROM profiles WHERE id = ?')
      .get(targetUserId) as { privacy_settings: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (isBlockedBetween(userId, targetUserId)) {
      res.status(403).json({ error: 'Cannot start conversation with a blocked user.' });
      return;
    }
    const privacy = safeJsonParse(target.privacy_settings, DEFAULT_PRIVACY);
    if (privacy.allowMessagesFrom === 'friends' && !areFriends(userId, targetUserId)) {
      res.status(403).json({ error: 'This user only accepts messages from friends.' });
      return;
    }

    const existing = db
      .prepare(
        `SELECT c.id FROM conversations c
         JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
         JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
         WHERE c.type = 'direct'
         LIMIT 1`
      )
      .get(userId, targetUserId) as { id: string } | undefined;

    if (existing) {
      res.json({ conversation: hydrateConversation(existing.id, userId) });
      return;
    }

    const convId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO conversations (id, type, name, created_by, created_at, updated_at)
       VALUES (?, 'direct', NULL, ?, ?, ?)`
    ).run(convId, userId, now, now);
    db.prepare(
      'INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, ?, ?)'
    ).run(convId, userId, 'member', now, now);
    db.prepare(
      'INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, NULL, ?)'
    ).run(convId, targetUserId, 'member', now);

    const conv = hydrateConversation(convId, userId);
    io.to(`user:${userId}`).emit('conversation:new', conv);
    io.to(`user:${targetUserId}`).emit('conversation:new', hydrateConversation(convId, targetUserId));
    res.status(201).json({ conversation: conv });
  });

  router.post('/conversations/group', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const name = String(req.body?.name ?? '').trim();
    const rawIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
    const memberIds = Array.from(new Set<string>([userId, ...rawIds.map(String)]));

    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Group name must be between 2 and 60 characters.' });
      return;
    }
    if (memberIds.length < 2) {
      res.status(400).json({ error: 'Select at least one friend for a group chat.' });
      return;
    }

    const convId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO conversations (id, type, name, created_by, created_at, updated_at)
       VALUES (?, 'group', ?, ?, ?, ?)`
    ).run(convId, name, userId, now, now);

    for (const memberId of memberIds) {
      db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, ?, ?)'
      ).run(convId, memberId, memberId === userId ? 'owner' : 'member', memberId === userId ? now : null, now);
    }

    const creator = getPublicProfileById(userId, userId);
    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, reactions, created_at)
       VALUES (?, ?, ?, ?, 'system', '{}', ?)`
    ).run(crypto.randomUUID(), convId, userId, `${creator?.displayName || 'User'} created "${name}"`, now);

    const conv = hydrateConversation(convId, userId);
    for (const memberId of memberIds) {
      io.to(`user:${memberId}`).emit('conversation:new', hydrateConversation(convId, memberId));
    }
    res.status(201).json({ conversation: conv });
  });

  router.get('/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const convId = String(req.params.id);
    const isMember = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, userId);
    if (!isMember) {
      res.status(403).json({ error: 'You do not have access to this conversation.' });
      return;
    }

    const rows = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 200')
      .all(convId) as Array<Record<string, unknown>>;
    const messages = rows.map((r) => hydrateMessage(r, userId));
    res.json({ messages });
  });

  router.post('/conversations/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const convId = String(req.params.id);
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?'
    ).run(now, convId, userId);
    res.json({ ok: true, readAt: now });
  });

  // =========================================================================
  // VYRON ROOMS
  // =========================================================================
  router.get('/rooms', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const rows = db
      .prepare(
        `SELECT DISTINCT r.* FROM rooms r
         LEFT JOIN room_participants rp ON rp.room_id = r.id AND rp.user_id = ?
         WHERE r.is_active = 1 AND (r.is_private = 0 OR r.owner_id = ? OR rp.user_id IS NOT NULL)
         ORDER BY r.created_at DESC`
      )
      .all(userId, userId) as Array<Record<string, unknown>>;

    const rooms = rows.map((r) => hydrateRoom(r, userId));
    res.json({ rooms });
  });

  router.post('/rooms', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 300);
    const isPrivate = Boolean(req.body?.isPrivate);
    const passcode = req.body?.passcode ? String(req.body.passcode).trim() : '';
    const maxParticipants = Math.min(50, Math.max(2, Number(req.body?.maxParticipants || 25)));

    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Room name must be between 2 and 60 characters.' });
      return;
    }
    if (passcode && passcode.length < 4) {
      res.status(400).json({ error: 'Room passcode must be at least 4 characters.' });
      return;
    }

    const roomId = crypto.randomUUID();
    const convId = crypto.randomUUID();
    const roomCode = generateRoomCode();
    const now = new Date().toISOString();
    const passcodeHash = passcode ? hashPassword(passcode) : null;

    db.prepare(
      `INSERT INTO conversations (id, type, name, room_id, created_by, created_at, updated_at)
       VALUES (?, 'room', ?, ?, ?, ?, ?)`
    ).run(convId, name, roomId, userId, now, now);

    db.prepare(
      'INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, ?, ?)'
    ).run(convId, userId, 'owner', now, now);

    db.prepare(
      `INSERT INTO rooms (
        id, room_code, name, description, is_private, passcode_hash,
        owner_id, conversation_id, is_active, max_participants, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      roomId,
      roomCode,
      name,
      description,
      isPrivate ? 1 : 0,
      passcodeHash,
      userId,
      convId,
      maxParticipants,
      now
    );

    db.prepare(
      `INSERT INTO room_participants (id, room_id, user_id, role, is_muted, is_camera_on, in_call, joined_at)
       VALUES (?, ?, ?, 'owner', 0, 0, 0, ?)`
    ).run(crypto.randomUUID(), roomId, userId, now);

    const owner = getPublicProfileById(userId, userId);
    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, reactions, created_at)
       VALUES (?, ?, ?, ?, 'system', '{}', ?)`
    ).run(
      crypto.randomUUID(),
      convId,
      userId,
      `${owner?.displayName || 'Host'} initialized room ${roomCode}`,
      now
    );

    const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as Record<
      string,
      unknown
    >;
    const hydrated = hydrateRoom(roomRow, userId);
    if (!isPrivate) {
      io.emit('room:created', hydrated);
    }
    res.status(201).json({ room: hydrated });
  });

  router.get('/rooms/lookup/:code', requireAuth, (req: AuthedRequest, res) => {
    const code = String(req.params.code ?? '').trim();
    const roomRow = findRoomByIdentifier(code);

    if (!roomRow) {
      res.status(404).json({ error: 'No VYRON room found with that Room ID.' });
      return;
    }
    if (!roomRow.is_active) {
      res.status(410).json({ error: 'This room has been closed by its host.' });
      return;
    }
    if (roomRow.expires_at && new Date(String(roomRow.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This room invitation has expired.' });
      return;
    }

    const alreadyMember = Boolean(
      db
        .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
        .get(String(roomRow.id), req.userId!)
    );

    const participantCountRow = db
      .prepare('SELECT COUNT(*) as cnt FROM room_participants WHERE room_id = ?')
      .get(String(roomRow.id)) as { cnt: number };

    res.json({
      preview: {
        id: String(roomRow.id),
        roomCode: String(roomRow.room_code),
        name: String(roomRow.name),
        description: String(roomRow.description ?? ''),
        isPrivate: Boolean(roomRow.is_private),
        requiresPasscode: Boolean(roomRow.passcode_hash) && !alreadyMember,
        alreadyMember,
        participantCount: Number(participantCountRow.cnt || 0),
        maxParticipants: Number(roomRow.max_participants || 25),
      },
    });
  });

  router.post('/rooms/join', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const rawCode = String(req.body?.roomCode ?? '').trim();
    const passcode = String(req.body?.passcode ?? '').trim();

    if (!rawCode) {
      res.status(400).json({ error: 'Please enter a valid Room ID.' });
      return;
    }

    const roomRow = findRoomByIdentifier(rawCode);

    if (!roomRow) {
      res.status(404).json({ error: 'Invalid Room ID. Please double-check and try again.' });
      return;
    }
    if (!roomRow.is_active) {
      res.status(410).json({ error: 'This room is no longer active.' });
      return;
    }
    if (roomRow.expires_at && new Date(String(roomRow.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This room has expired.' });
      return;
    }

    const roomId = String(roomRow.id);
    const convId = String(roomRow.conversation_id);

    const existing = db
      .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
      .get(roomId, userId);

    if (!existing) {
      if (isBlockedBetween(userId, String(roomRow.owner_id))) {
        res.status(403).json({ error: 'You do not have permission to join this room.' });
        return;
      }

      if (roomRow.passcode_hash) {
        if (!passcode || !verifyPassword(passcode, String(roomRow.passcode_hash))) {
          res.status(403).json({
            error: passcode ? 'Incorrect room passcode.' : 'This private room requires a passcode.',
            requiresPasscode: true,
          });
          return;
        }
      }

      const countRow = db
        .prepare('SELECT COUNT(*) as cnt FROM room_participants WHERE room_id = ?')
        .get(roomId) as { cnt: number };
      if (Number(countRow.cnt) >= Number(roomRow.max_participants || 25)) {
        res.status(403).json({ error: 'This room is currently full.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO room_participants (id, room_id, user_id, role, is_muted, is_camera_on, in_call, joined_at)
         VALUES (?, ?, ?, 'member', 0, 0, 0, ?)`
      ).run(crypto.randomUUID(), roomId, userId, now);

      db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, ?, ?)'
      ).run(convId, userId, 'member', now, now);

      const joiner = getPublicProfileById(userId, userId);
      const sysMsgId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, reactions, created_at)
         VALUES (?, ?, ?, ?, 'system', '{}', ?)`
      ).run(sysMsgId, convId, userId, `${joiner?.displayName || 'Someone'} joined the room`, now);

      const sysRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(sysMsgId) as Record<
        string,
        unknown
      >;
      io.to(`conv:${convId}`).emit('message:new', hydrateMessage(sysRow, userId));
    }

    const hydrated = hydrateRoom(roomRow, userId);
    io.to(`room:${roomId}`).emit('room:updated', hydrated);
    res.json({ room: hydrated });
  });

  router.get('/rooms/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const roomRow = findRoomByIdentifier(String(req.params.id ?? ''));
    if (!roomRow) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (!roomRow.is_active) {
      res.status(410).json({ error: 'This room has been closed by its host.' });
      return;
    }
    if (roomRow.expires_at && new Date(String(roomRow.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This room has expired.' });
      return;
    }

    const roomId = String(roomRow.id);
    const isParticipant = db
      .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
      .get(roomId, userId);
    if (
      (roomRow.is_private || roomRow.passcode_hash) &&
      !isParticipant &&
      String(roomRow.owner_id) !== userId
    ) {
      res.status(403).json({
        error: roomRow.passcode_hash
          ? 'This room requires a passcode to join.'
          : 'Access denied. Join this private room with its Room ID.',
      });
      return;
    }

    res.json({ room: hydrateRoom(roomRow, userId) });
  });

  router.post('/rooms/:id/leave', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const roomId = String(req.params.id);
    const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as
      | Record<string, unknown>
      | undefined;
    if (!roomRow) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    db.prepare('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?').run(
      roomId,
      userId
    );
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(
      String(roomRow.conversation_id),
      userId
    );

    const leaver = getPublicProfileById(userId, userId);
    const now = new Date().toISOString();
    const sysMsgId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, reactions, created_at)
       VALUES (?, ?, ?, ?, 'system', '{}', ?)`
    ).run(
      sysMsgId,
      String(roomRow.conversation_id),
      userId,
      `${leaver?.displayName || 'Someone'} left the room`,
      now
    );
    const sysRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(sysMsgId) as Record<
      string,
      unknown
    >;

    io.to(`room:${roomId}`).emit('room:call-peer-left', { roomId, userId });
    io.to(`conv:${String(roomRow.conversation_id)}`).emit(
      'message:new',
      hydrateMessage(sysRow, userId)
    );
    io.to(`room:${roomId}`).emit('room:updated', hydrateRoom(roomRow, userId));
    res.json({ ok: true });
  });

  router.patch('/rooms/:id', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const roomId = String(req.params.id);
    const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as
      | Record<string, unknown>
      | undefined;

    if (!roomRow) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (String(roomRow.owner_id) !== userId) {
      res.status(403).json({ error: 'Only the room owner can modify room settings.' });
      return;
    }

    const name =
      typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
        ? req.body.name.trim().slice(0, 60)
        : String(roomRow.name);
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 300)
        : String(roomRow.description ?? '');
    const isPrivate =
      typeof req.body?.isPrivate === 'boolean'
        ? req.body.isPrivate
          ? 1
          : 0
        : Number(roomRow.is_private);
    const isActive =
      typeof req.body?.isActive === 'boolean'
        ? req.body.isActive
          ? 1
          : 0
        : Number(roomRow.is_active);

    let passcodeHash = roomRow.passcode_hash ? String(roomRow.passcode_hash) : null;
    if (req.body?.clearPasscode) {
      passcodeHash = null;
    } else if (typeof req.body?.passcode === 'string' && req.body.passcode.trim().length >= 4) {
      passcodeHash = hashPassword(req.body.passcode.trim());
    }

    db.prepare(
      'UPDATE rooms SET name = ?, description = ?, is_private = ?, is_active = ?, passcode_hash = ? WHERE id = ?'
    ).run(name, description, isPrivate, isActive, passcodeHash, roomId);
    db.prepare('UPDATE conversations SET name = ? WHERE id = ?').run(
      name,
      String(roomRow.conversation_id)
    );

    const updated = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as Record<
      string,
      unknown
    >;
    const hydrated = hydrateRoom(updated, userId);
    io.to(`room:${roomId}`).emit('room:updated', hydrated);
    res.json({ room: hydrated });
  });

  router.post('/rooms/:id/kick', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const roomId = String(req.params.id);
    const targetUserId = String(req.body?.targetUserId ?? '');
    const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as
      | Record<string, unknown>
      | undefined;
    if (!roomRow || String(roomRow.owner_id) !== userId) {
      res.status(403).json({ error: 'Only the room owner can remove participants.' });
      return;
    }
    if (targetUserId === userId) {
      res.status(400).json({ error: 'Owner cannot remove themselves.' });
      return;
    }

    db.prepare('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?').run(
      roomId,
      targetUserId
    );
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(
      String(roomRow.conversation_id),
      targetUserId
    );

    io.to(`user:${targetUserId}`).emit('room:kicked', { roomId, roomName: roomRow.name });
    io.to(`room:${roomId}`).emit('room:updated', hydrateRoom(roomRow, userId));
    res.json({ ok: true });
  });

  router.post('/rooms/:id/invite', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const roomId = String(req.params.id);
    const targetUserIds = Array.isArray(req.body?.targetUserIds)
      ? req.body.targetUserIds.map(String)
      : [];

    const roomRow = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as
      | Record<string, unknown>
      | undefined;
    if (!roomRow) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const inviter = getPublicProfileById(userId, userId);
    for (const targetId of targetUserIds) {
      if (targetId === userId || isBlockedBetween(userId, targetId)) continue;
      createNotification({
        io,
        userId: targetId,
        actorId: userId,
        type: 'room_invite',
        title: 'Room invitation',
        body: `${inviter?.displayName || 'A friend'} invited you to "${roomRow.name}" (${roomRow.room_code})`,
        metadata: {
          roomId,
          roomCode: roomRow.room_code,
          roomName: roomRow.name,
        },
      });
    }
    res.json({ ok: true, invitedCount: targetUserIds.length });
  });

  // =========================================================================
  // CALL HISTORY & NOTIFICATIONS
  // =========================================================================
  router.get('/calls/history', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const rows = db
      .prepare(
        `SELECT * FROM call_history
         WHERE caller_id = ? OR callee_id = ?
         ORDER BY started_at DESC
         LIMIT 50`
      )
      .all(userId, userId) as Array<Record<string, unknown>>;

    const calls = rows.map((r) => hydrateCallRecord(r, userId));
    res.json({ calls });
  });

  router.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const rows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(userId) as Array<Record<string, unknown>>;

    const notifications = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      actorId: r.actor_id ? String(r.actor_id) : null,
      type: r.type,
      title: String(r.title),
      body: String(r.body),
      metadata: safeJsonParse<Record<string, unknown>>(r.metadata, {}),
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
      actor: r.actor_id ? getPublicProfileById(String(r.actor_id), userId) : null,
    }));

    res.json({ notifications });
  });

  router.post('/notifications/read', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const notificationId = req.body?.notificationId ? String(req.body.notificationId) : null;
    if (notificationId) {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
        notificationId,
        userId
      );
    } else {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(userId);
    }
    res.json({ ok: true });
  });

  return router;
}
