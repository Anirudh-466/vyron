import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { io as createSocketClient, type Socket } from 'socket.io-client';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vyron-test-'));
process.env.VYRON_TEST_MODE = '1';
process.env.SQLITE_PATH = path.join(tmpDir, 'vyron-test.db');
process.env.UPLOAD_DIR = path.join(tmpDir, 'uploads');
process.env.JWT_SECRET = 'vyron-test-jwt-secret';

const { startServer } = await import('../server/index.js');
const { db } = await import('../server/db.js');

const PORT = 4199;
const BASE_URL = `http://localhost:${PORT}`;

let serverHandle: Awaited<ReturnType<typeof startServer>>;

async function req<T = any>(
  p: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE_URL}/api${p}`, {
    method: options.method || 'GET',
    headers,
    body:
      options.body instanceof FormData
        ? options.body
        : options.body
        ? JSON.stringify(options.body)
        : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

function connectClient(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = createSocketClient(BASE_URL, {
      auth: { token },
      transports: ['websocket'],
    });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

test.before(async () => {
  serverHandle = await startServer(PORT);
});

test.after(async () => {
  serverHandle?.httpServer.closeAllConnections?.();
  serverHandle?.io.close();
  serverHandle?.httpServer.close();
  serverHandle?.httpServer.unref();
  try {
    db.close();
  } catch {
    // Ignore
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // Ignore Windows lock
  }
});

test('VYRON End-to-End Platform Verification', async (t) => {
  let aliceToken = '';
  let bobToken = '';
  let charlieToken = '';
  let aliceId = '';
  let bobId = '';
  let charlieId = '';
  let bobVyronId = '';
  let directConvId = '';
  let roomId = '';
  let roomCode = '';

  await t.test('1. Registration, Login, Forgot Password & Protected Routes', async () => {
    // Unauthenticated route must fail
    const unauth = await req('/auth/me');
    assert.equal(unauth.status, 401);

    const r1 = await req('/auth/register', {
      method: 'POST',
      body: {
        email: 'alice@vyron.io',
        password: 'Password123!',
        username: 'alice_v',
        displayName: 'Alice Vance',
      },
    });
    assert.equal(r1.status, 201);
    assert.ok(r1.data.token);
    assert.match(r1.data.user.vyronId, /^VYR-/);
    aliceToken = r1.data.token;
    aliceId = r1.data.user.id;

    // Duplicate username rejected
    const dup = await req('/auth/register', {
      method: 'POST',
      body: {
        email: 'alice2@vyron.io',
        password: 'Password123!',
        username: 'alice_v',
        displayName: 'Alice 2',
      },
    });
    assert.equal(dup.status, 409);

    const r2 = await req('/auth/register', {
      method: 'POST',
      body: {
        email: 'bob@vyron.io',
        password: 'Password123!',
        username: 'bob_m',
        displayName: 'Bob Mercer',
      },
    });
    assert.equal(r2.status, 201);
    bobToken = r2.data.token;
    bobId = r2.data.user.id;
    bobVyronId = r2.data.user.vyronId;

    const r3 = await req('/auth/register', {
      method: 'POST',
      body: {
        email: 'charlie@vyron.io',
        password: 'Password123!',
        username: 'charlie_x',
        displayName: 'Charlie Lin',
      },
    });
    assert.equal(r3.status, 201);
    charlieToken = r3.data.token;
    charlieId = r3.data.user.id;

    // Login & Forgot Password
    const forgot = await req('/auth/forgot-password', {
      method: 'POST',
      body: { email: 'alice@vyron.io' },
    });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.data.devResetCode);

    const reset = await req('/auth/reset-password', {
      method: 'POST',
      body: { code: forgot.data.devResetCode, newPassword: 'NewPassword123!' },
    });
    assert.equal(reset.status, 200);

    const login = await req('/auth/login', {
      method: 'POST',
      body: { email: 'alice@vyron.io', password: 'NewPassword123!' },
    });
    assert.equal(login.status, 200);
    aliceToken = login.data.token;
  });

  await t.test('2. Profile Editing & Theme Persistence', async () => {
    const upd = await req('/profile', {
      method: 'PATCH',
      token: aliceToken,
      body: {
        bio: 'Designing the future of real-time communication.',
        themePreference: 'aurora',
        status: 'dnd',
      },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.user.bio, 'Designing the future of real-time communication.');
    assert.equal(upd.data.user.themePreference, 'aurora');
    assert.equal(upd.data.user.status, 'dnd');
  });

  await t.test('3. User Search & Friend Requests Flow', async () => {
    const searchById = await req(`/users/search?q=${encodeURIComponent(bobVyronId)}`, {
      token: aliceToken,
    });
    assert.equal(searchById.status, 200);
    assert.equal(searchById.data.users.length, 1);
    assert.equal(searchById.data.users[0].id, bobId);

    const sendReq = await req('/friends/request', {
      method: 'POST',
      token: aliceToken,
      body: { targetUserId: bobId },
    });
    assert.equal(sendReq.status, 201);

    const bobFriends = await req('/friends', { token: bobToken });
    assert.equal(bobFriends.data.incoming.length, 1);
    const requestId = bobFriends.data.incoming[0].id;

    const accept = await req('/friends/respond', {
      method: 'POST',
      token: bobToken,
      body: { requestId, action: 'accept' },
    });
    assert.equal(accept.status, 200);

    const aliceFriends = await req('/friends', { token: aliceToken });
    assert.equal(aliceFriends.data.friends.length, 1);
    assert.equal(aliceFriends.data.friends[0].id, bobId);
  });

  await t.test('4. Real-Time Private & Group Messaging via Socket.IO', async () => {
    const convRes = await req('/conversations/direct', {
      method: 'POST',
      token: aliceToken,
      body: { targetUserId: bobId },
    });
    assert.equal(convRes.status, 201);
    directConvId = convRes.data.conversation.id;

    const aliceSock = await connectClient(aliceToken);
    const bobSock = await connectClient(bobToken);

    try {
      aliceSock.emit('channel:join', { conversationId: directConvId });
      bobSock.emit('channel:join', { conversationId: directConvId });

      const receivedByBob = new Promise<any>((resolve) => {
        bobSock.once('message:new', resolve);
      });

      const ack = await new Promise<any>((resolve) => {
        aliceSock.emit(
          'message:send',
          { conversationId: directConvId, content: 'Hello Bob in real time!' },
          resolve
        );
      });
      assert.equal(ack.ok, true);

      const delivered = await receivedByBob;
      assert.equal(delivered.content, 'Hello Bob in real time!');

      // React & delete
      const updatedProm = new Promise<any>((resolve) => {
        bobSock.once('message:updated', resolve);
      });
      bobSock.emit('message:react', { messageId: delivered.id, emoji: '🚀' });
      const reactedMsg = await updatedProm;
      assert.deepEqual(reactedMsg.reactions['🚀'], [bobId]);

      // Group chat
      const grpRes = await req('/conversations/group', {
        method: 'POST',
        token: aliceToken,
        body: { name: 'Core Launch Team', memberIds: [bobId, charlieId] },
      });
      assert.equal(grpRes.status, 201);
      assert.equal(grpRes.data.conversation.members.length, 3);
    } finally {
      aliceSock.disconnect();
      bobSock.disconnect();
    }
  });

  await t.test('5. VYRON Rooms Creation, Validation, Passcode & Management', async () => {
    const created = await req('/rooms', {
      method: 'POST',
      token: aliceToken,
      body: {
        name: 'Quantum Lounge',
        description: 'Private sync space',
        isPrivate: true,
        passcode: '9988',
      },
    });
    assert.equal(created.status, 201);
    roomId = created.data.room.id;
    roomCode = created.data.room.roomCode;
    assert.match(roomCode, /^VYR-RM-/);

    // Lookup valid & invalid codes
    const badLookup = await req('/rooms/lookup/VYR-RM-NOPE00', { token: bobToken });
    assert.equal(badLookup.status, 404);

    const lookup = await req(`/rooms/lookup/${roomCode}`, { token: bobToken });
    assert.equal(lookup.status, 200);
    assert.equal(lookup.data.preview.requiresPasscode, true);

    // Lookup by room UUID and short code also succeeds
    const lookupByUuid = await req(`/rooms/lookup/${roomId}`, { token: bobToken });
    assert.equal(lookupByUuid.status, 200);
    assert.equal(lookupByUuid.data.preview.roomCode, roomCode);

    const shortCode = roomCode.replace(/^VYR-RM-/i, '');
    const lookupByShort = await req(`/rooms/lookup/${shortCode}`, { token: bobToken });
    assert.equal(lookupByShort.status, 200);
    assert.equal(lookupByShort.data.preview.id, roomId);

    // Lookup with URL query param (?join=shortCode) and unicode dash/spaces
    const lookupByQueryUrl = await req(
      `/rooms/lookup/${encodeURIComponent(`https://vyron.app/app/rooms?join=${shortCode}`)}`,
      { token: bobToken }
    );
    assert.equal(lookupByQueryUrl.status, 200);
    assert.equal(lookupByQueryUrl.data.preview.id, roomId);

    const formattedWithSpaces = roomCode.replace(/-/g, ' ');
    const lookupBySpaces = await req(`/rooms/lookup/${encodeURIComponent(formattedWithSpaces)}`, {
      token: bobToken,
    });
    assert.equal(lookupBySpaces.status, 200);
    assert.equal(lookupBySpaces.data.preview.id, roomId);

    // Non-member opening private room directly gets 403
    const deniedBeforeJoin = await req(`/rooms/${roomId}`, { token: bobToken });
    assert.equal(deniedBeforeJoin.status, 403);

    // Wrong passcode rejected
    const badJoin = await req('/rooms/join', {
      method: 'POST',
      token: bobToken,
      body: { roomCode, passcode: '0000' },
    });
    assert.equal(badJoin.status, 403);

    // Valid passcode joins room (even via full invite URL)
    const goodJoin = await req('/rooms/join', {
      method: 'POST',
      token: bobToken,
      body: { roomCode: `https://vyron.app/join/${roomCode}`, passcode: '9988' },
    });
    assert.equal(goodJoin.status, 200);
    assert.equal(goodJoin.data.room.participants.length, 2);

    // Member can load room by UUID or roomCode
    const byCode = await req(`/rooms/${roomCode}`, { token: bobToken });
    assert.equal(byCode.status, 200);
    assert.equal(byCode.data.room.id, roomId);

    // Charlie can join via room UUID too
    const charlieJoinByUuid = await req('/rooms/join', {
      method: 'POST',
      token: charlieToken,
      body: { roomCode: `https://vyron.app/app/rooms/${roomId}`, passcode: '9988' },
    });
    assert.equal(charlieJoinByUuid.status, 200);
    assert.equal(charlieJoinByUuid.data.room.participants.length, 3);

    // Invite Charlie
    const inv = await req(`/rooms/${roomId}/invite`, {
      method: 'POST',
      token: aliceToken,
      body: { targetUserIds: [charlieId] },
    });
    assert.equal(inv.status, 200);
  });

  await t.test('6. WebRTC 1-to-1 & Room Call Signaling + Call History', async () => {
    const aliceSock = await connectClient(aliceToken);
    const bobSock = await connectClient(bobToken);

    try {
      const incomingProm = new Promise<any>((resolve) => {
        bobSock.once('call:incoming', resolve);
      });

      const initAck = await new Promise<any>((resolve) => {
        aliceSock.emit('call:initiate', { calleeId: bobId, callType: 'video' }, resolve);
      });
      assert.equal(initAck.ok, true);
      const callId = initAck.call.id;

      const incoming = await incomingProm;
      assert.equal(incoming.callId, callId);
      assert.equal(incoming.callType, 'video');

      const acceptedProm = new Promise<any>((resolve) => {
        aliceSock.once('call:accepted', resolve);
      });
      bobSock.emit('call:accept', { callId, callerId: aliceId });
      await acceptedProm;

      const offerProm = new Promise<any>((resolve) => {
        bobSock.once('webrtc:offer', resolve);
      });
      aliceSock.emit('webrtc:offer', {
        targetUserId: bobId,
        callId,
        sdp: { type: 'offer', sdp: 'v=0...' },
      });
      const offer = await offerProm;
      assert.equal(offer.fromUserId, aliceId);

      const endProm = new Promise<any>((resolve) => {
        bobSock.once('call:ended', resolve);
      });
      aliceSock.emit('call:end', { callId, peerId: bobId, durationSeconds: 42 });
      await endProm;

      const hist = await req('/calls/history', { token: bobToken });
      assert.equal(hist.status, 200);
      assert.ok(hist.data.calls.some((c: any) => c.id === callId && c.durationSeconds === 42));

      // Group Room Call mesh join
      aliceSock.emit('channel:join', { roomId });
      bobSock.emit('channel:join', { roomId });

      const aliceRoomJoin = await new Promise<any>((resolve) => {
        aliceSock.emit('room:call-join', { roomId, isMuted: false, isCameraOn: true }, resolve);
      });
      assert.equal(aliceRoomJoin.ok, true);

      const bobRoomJoin = await new Promise<any>((resolve) => {
        bobSock.emit('room:call-join', { roomId, isMuted: false, isCameraOn: true }, resolve);
      });
      assert.equal(bobRoomJoin.ok, true);
      assert.equal(bobRoomJoin.peers.length, 1);
      assert.equal(bobRoomJoin.peers[0].userId, aliceId);
    } finally {
      aliceSock.disconnect();
      bobSock.disconnect();
    }
  });

  await t.test('7. Notifications, File Upload Security & Block Enforcement', async () => {
    const notifs = await req('/notifications', { token: charlieToken });
    assert.equal(notifs.status, 200);
    assert.ok(notifs.data.notifications.some((n: any) => n.type === 'room_invite'));

    // Reject disallowed file upload (.exe / application/x-msdownload)
    const badForm = new FormData();
    badForm.append('file', new Blob(['bad'], { type: 'application/x-msdownload' }), 'evil.exe');
    const badUp = await req('/uploads', { method: 'POST', token: aliceToken, body: badForm });
    assert.equal(badUp.status, 400);

    // Accept valid PNG upload
    const okForm = new FormData();
    okForm.append('file', new Blob(['png-bytes'], { type: 'image/png' }), 'avatar.png');
    const okUp = await req('/uploads', { method: 'POST', token: aliceToken, body: okForm });
    assert.equal(okUp.status, 201);
    assert.match(okUp.data.fileUrl, /^\/uploads\//);

    // Block enforcement
    const block = await req(`/profile/block/${charlieId}`, {
      method: 'POST',
      token: aliceToken,
    });
    assert.equal(block.status, 200);

    const blockedConv = await req('/conversations/direct', {
      method: 'POST',
      token: charlieToken,
      body: { targetUserId: aliceId },
    });
    assert.equal(blockedConv.status, 403);
  });
});
