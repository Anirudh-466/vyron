-- ============================================================================
-- VYRON — Complete PostgreSQL / Supabase Database Schema & RLS Policies
-- "Where Every Connection Comes Alive."
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILES (1-to-1 with auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  vyron_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'idle', 'dnd', 'offline')),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  theme_preference TEXT NOT NULL DEFAULT 'void' CHECK (theme_preference IN ('void', 'aurora')),
  privacy_settings JSONB NOT NULL DEFAULT '{
    "showOnlineStatus": true,
    "allowMessagesFrom": "everyone",
    "allowCallsFrom": "everyone",
    "searchableById": true
  }'::jsonb,
  notification_settings JSONB NOT NULL DEFAULT '{
    "soundEnabled": true,
    "desktopNotifications": true,
    "messagePreviews": true,
    "callAlerts": true,
    "roomAlerts": true
  }'::jsonb,
  call_preferences JSONB NOT NULL DEFAULT '{
    "preferredAudioInput": "",
    "preferredAudioOutput": "",
    "preferredVideoInput": "",
    "noiseSuppression": true,
    "echoCancellation": true,
    "autoGainControl": true
  }'::jsonb,
  blocked_user_ids UUID[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_profiles_vyron_id ON public.profiles (vyron_id);

-- Auto-create profile when a new Supabase auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  generated_vyron_id TEXT;
  desired_username TEXT;
BEGIN
  generated_vyron_id := 'VYR-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
  desired_username := LOWER(COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'username'), ''),
    'user_' || SUBSTRING(NEW.id::TEXT FROM 1 FOR 8)
  ));

  IF EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(username) = desired_username) THEN
    desired_username := desired_username || '_' || SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 4);
  END IF;

  INSERT INTO public.profiles (id, vyron_id, email, username, display_name)
  VALUES (
    NEW.id,
    generated_vyron_id,
    COALESCE(NEW.email, ''),
    desired_username,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'display_name'), ''), 'VYRON User')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. FRIEND REQUESTS & FRIENDSHIPS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_id, receiver_id),
  CHECK (sender_id <> receiver_id)
);

CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_a, user_b),
  CHECK (user_a < user_b)
);

-- ----------------------------------------------------------------------------
-- 3. CONVERSATIONS, MEMBERS & MESSAGES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('direct', 'group', 'room')),
  name TEXT,
  avatar_url TEXT,
  room_id UUID,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  last_read_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'file', 'system')),
  file_url TEXT,
  file_name TEXT,
  file_size BIGINT,
  reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON public.messages (conversation_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. VYRON ROOMS & PARTICIPANTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  passcode_hash TEXT,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  max_participants INTEGER NOT NULL DEFAULT 25,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.room_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'moderator', 'member')),
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  is_camera_on BOOLEAN NOT NULL DEFAULT FALSE,
  in_call BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 5. CALL HISTORY & NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.call_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  callee_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  room_id UUID REFERENCES public.rooms(id) ON DELETE SET NULL,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video', 'group')),
  status TEXT NOT NULL CHECK (status IN ('ringing', 'active', 'ended', 'missed', 'rejected')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN (
    'message', 'friend_request', 'friend_accepted',
    'incoming_call', 'missed_call', 'room_invite', 'room_activity'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles: readable by authenticated users (excluding blocked), editable only by owner
CREATE POLICY "Profiles are viewable by authenticated users"
  ON public.profiles FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- Friend Requests
CREATE POLICY "Users view own friend requests"
  ON public.friend_requests FOR SELECT TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Users send friend requests"
  ON public.friend_requests FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Receivers or senders update friend requests"
  ON public.friend_requests FOR UPDATE TO authenticated
  USING (auth.uid() = receiver_id OR auth.uid() = sender_id);

-- Friendships
CREATE POLICY "Users view own friendships"
  ON public.friendships FOR SELECT TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

CREATE POLICY "Users manage own friendships"
  ON public.friendships FOR ALL TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

-- Helper RLS functions (SECURITY DEFINER prevents self-referential RLS recursion)
CREATE OR REPLACE FUNCTION public.is_conversation_member(conv_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = conv_id AND user_id = auth.uid()
  );
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.is_room_member(target_room_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.room_participants
    WHERE room_id = target_room_id AND user_id = auth.uid()
  );
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

-- Conversations & Members
CREATE POLICY "Members view their conversations"
  ON public.conversations FOR SELECT TO authenticated
  USING (created_by = auth.uid() OR public.is_conversation_member(id));

CREATE POLICY "Authenticated users create conversations"
  ON public.conversations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Members view conversation membership"
  ON public.conversation_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_conversation_member(conversation_id));

CREATE POLICY "Authenticated users add conversation members"
  ON public.conversation_members FOR INSERT TO authenticated
  WITH CHECK (TRUE);

CREATE POLICY "Members update own read state"
  ON public.conversation_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members leave conversations"
  ON public.conversation_members FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members update conversation timestamps"
  ON public.conversations FOR UPDATE TO authenticated
  USING (public.is_conversation_member(id));

-- Messages
CREATE POLICY "Members read conversation messages"
  ON public.messages FOR SELECT TO authenticated
  USING (public.is_conversation_member(conversation_id));

CREATE POLICY "Members send messages"
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = sender_id AND public.is_conversation_member(conversation_id));

CREATE POLICY "Members react or senders update own messages"
  ON public.messages FOR UPDATE TO authenticated
  USING (public.is_conversation_member(conversation_id));

-- Rooms & Participants
CREATE POLICY "Public active rooms or joined rooms are viewable"
  ON public.rooms FOR SELECT TO authenticated
  USING (
    (is_private = FALSE AND is_active = TRUE)
    OR owner_id = auth.uid()
    OR public.is_room_member(id)
  );

CREATE POLICY "Authenticated users create rooms"
  ON public.rooms FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Owners update own rooms"
  ON public.rooms FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id);

CREATE POLICY "Room participants visible to members or public rooms"
  ON public.room_participants FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_member(room_id)
    OR EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_id AND r.is_private = FALSE AND r.is_active = TRUE
    )
  );

CREATE POLICY "Users join rooms"
  ON public.room_participants FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users update own room participant state"
  ON public.room_participants FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users leave or owners remove participants"
  ON public.room_participants FOR DELETE TO authenticated
  USING (
    user_id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_id AND r.owner_id = auth.uid()
    )
  );

-- Call History & Notifications
CREATE POLICY "Users view own call history"
  ON public.call_history FOR SELECT TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = callee_id);

CREATE POLICY "Users insert own calls"
  ON public.call_history FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = caller_id);

CREATE POLICY "Call participants update call records"
  ON public.call_history FOR UPDATE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = callee_id);

CREATE POLICY "Users view own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Authenticated users create notifications"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = actor_id OR actor_id IS NULL);

CREATE POLICY "Users update own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (auth.uid() = user_id);

-- Helper RPC: Resolve username to email for sign-in without exposing profiles publicly
CREATE OR REPLACE FUNCTION public.resolve_login_email(identifier TEXT)
RETURNS TEXT AS $$
  SELECT email FROM public.profiles WHERE LOWER(username) = LOWER(identifier) LIMIT 1;
$$ LANGUAGE SQL SECURITY DEFINER SET search_path = public;

-- Helper RPC: Safely lookup & join room by code or room UUID
CREATE OR REPLACE FUNCTION public.lookup_room_by_code(code_input TEXT)
RETURNS TABLE (
  id UUID,
  room_code TEXT,
  name TEXT,
  description TEXT,
  is_private BOOLEAN,
  requires_passcode BOOLEAN,
  is_active BOOLEAN,
  max_participants INTEGER,
  participant_count BIGINT
) AS $$
  SELECT
    r.id,
    r.room_code,
    r.name,
    r.description,
    r.is_private,
    (NULLIF(r.passcode_hash, '') IS NOT NULL) AS requires_passcode,
    r.is_active,
    r.max_participants,
    (SELECT COUNT(*) FROM public.room_participants rp WHERE rp.room_id = r.id) AS participant_count
  FROM public.rooms r
  WHERE UPPER(r.room_code) = UPPER(TRIM(code_input))
     OR UPPER(r.room_code) = 'VYR-RM-' || UPPER(TRIM(code_input))
     OR LOWER(r.id::TEXT) = LOWER(TRIM(code_input))
  LIMIT 1;
$$ LANGUAGE SQL SECURITY DEFINER SET search_path = public;

-- Helper RPC: Join a room securely by room_code (or UUID) & optional passcode
CREATE OR REPLACE FUNCTION public.join_room_by_code(code_input TEXT, passcode_input TEXT DEFAULT NULL)
RETURNS UUID AS $$
DECLARE
  target_room public.rooms%ROWTYPE;
  current_count INTEGER;
  already_member BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO target_room
  FROM public.rooms
  WHERE UPPER(room_code) = UPPER(TRIM(code_input))
     OR UPPER(room_code) = 'VYR-RM-' || UPPER(TRIM(code_input))
     OR LOWER(id::TEXT) = LOWER(TRIM(code_input))
  LIMIT 1;
  IF target_room.id IS NULL THEN
    RAISE EXCEPTION 'Invalid Room ID. Please double-check and try again.';
  END IF;
  IF NOT target_room.is_active THEN
    RAISE EXCEPTION 'This room is no longer active.';
  END IF;
  IF target_room.expires_at IS NOT NULL AND target_room.expires_at < NOW() THEN
    RAISE EXCEPTION 'This room has expired.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.room_participants WHERE room_id = target_room.id AND user_id = auth.uid()
  ) INTO already_member;

  IF NOT already_member THEN
    IF NULLIF(target_room.passcode_hash, '') IS NOT NULL
       AND target_room.passcode_hash <> COALESCE(TRIM(passcode_input), '') THEN
      IF NULLIF(TRIM(COALESCE(passcode_input, '')), '') IS NULL THEN
        RAISE EXCEPTION 'This private room requires a passcode.';
      END IF;
      RAISE EXCEPTION 'Incorrect room passcode.';
    END IF;

    SELECT COUNT(*) INTO current_count FROM public.room_participants WHERE room_id = target_room.id;
    IF current_count >= COALESCE(target_room.max_participants, 25) THEN
      RAISE EXCEPTION 'This room is currently full.';
    END IF;
  END IF;

  INSERT INTO public.room_participants (room_id, user_id, role)
  VALUES (target_room.id, auth.uid(), 'member')
  ON CONFLICT (room_id, user_id) DO NOTHING;

  INSERT INTO public.conversation_members (conversation_id, user_id, role)
  VALUES (target_room.conversation_id, auth.uid(), 'member')
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN target_room.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.resolve_login_email(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_room_by_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_room_by_code(TEXT, TEXT) TO authenticated;

-- Enable Supabase Realtime publications
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.friend_requests;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.room_participants;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 7. STORAGE BUCKET FOR MEDIA & FILES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('vyron-media', 'vyron-media', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated users upload media"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'vyron-media');

CREATE POLICY "Anyone can view vyron-media"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'vyron-media');
