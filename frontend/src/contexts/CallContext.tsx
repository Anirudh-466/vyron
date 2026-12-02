import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { CallType, PublicProfile } from '@/types/vyron';
import { getSocket } from '@/services/socket';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

export interface RemotePeerState {
  userId: string;
  profile: PublicProfile | null;
  stream: MediaStream | null;
  isMuted: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
}

export interface IncomingCallInfo {
  callId: string;
  callType: 'audio' | 'video';
  caller: PublicProfile;
  startedAt: string;
}

export interface ActiveCallSession {
  mode: 'direct' | 'room';
  callId?: string;
  roomId?: string;
  roomName?: string;
  callType: CallType;
  status: 'ringing' | 'connecting' | 'connected';
  peerProfile?: PublicProfile;
  startedAt: number;
}

interface CallContextValue {
  activeCall: ActiveCallSession | null;
  incomingCall: IncomingCallInfo | null;
  localStream: MediaStream | null;
  remotePeers: RemotePeerState[];
  isMuted: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  elapsedSeconds: number;
  startDirectCall: (peer: PublicProfile, callType: 'audio' | 'video') => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => void;
  endCall: () => void;
  joinRoomCall: (roomId: string, roomName: string, withVideo: boolean) => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
}

const CallContext = createContext<CallContextValue | undefined>(undefined);

function getIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Fallback to default STUN servers
    }
  }
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
}

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallInfo | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerState[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const elapsedRef = useRef(0);

  activeCallRef.current = activeCall;
  elapsedRef.current = elapsedSeconds;

  // Duration timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') {
      setElapsedSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeCall?.status, activeCall?.callId, activeCall?.roomId]);

  const stopAllMedia = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setLocalStream(null);

    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setIsScreenSharing(false);

    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();
    pendingIceCandidatesRef.current.clear();
    setRemotePeers([]);
    setIsMuted(false);
    setIsCameraOn(false);
  }, []);

  const acquireLocalMedia = useCallback(
    async (withVideo: boolean): Promise<MediaStream | null> => {
      try {
        const prefs = user?.callPreferences;
        const audioConstraint: MediaTrackConstraints | boolean = prefs?.preferredAudioInput
          ? {
              deviceId: { exact: prefs.preferredAudioInput },
              noiseSuppression: prefs.noiseSuppression,
              echoCancellation: prefs.echoCancellation,
              autoGainControl: prefs.autoGainControl,
            }
          : {
              noiseSuppression: prefs?.noiseSuppression ?? true,
              echoCancellation: prefs?.echoCancellation ?? true,
              autoGainControl: prefs?.autoGainControl ?? true,
            };

        const videoConstraint: MediaTrackConstraints | boolean = withVideo
          ? prefs?.preferredVideoInput
            ? { deviceId: { exact: prefs.preferredVideoInput }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } }
          : false;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: videoConstraint,
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
        setIsMuted(false);
        setIsCameraOn(withVideo && stream.getVideoTracks().length > 0);
        return stream;
      } catch (err) {
        if (withVideo) {
          // Graceful fallback to audio-only if camera fails/absent
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            localStreamRef.current = audioOnly;
            setLocalStream(audioOnly);
            setIsMuted(false);
            setIsCameraOn(false);
            showToast('Camera unavailable — joined with audio only', { type: 'info' });
            return audioOnly;
          } catch {
            // Fall through to permission error
          }
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Microphone/camera permission denied or hardware unavailable.';
        showToast('Media permission required', { description: message, type: 'error' });
        return null;
      }
    },
    [showToast, user?.callPreferences]
  );

  const upsertRemotePeer = useCallback(
    (userId: string, updater: (prev: RemotePeerState) => RemotePeerState) => {
      setRemotePeers((prev) => {
        const idx = prev.findIndex((p) => p.userId === userId);
        if (idx === -1) {
          const initial: RemotePeerState = {
            userId,
            profile: null,
            stream: null,
            isMuted: false,
            isCameraOn: false,
            isScreenSharing: false,
          };
          return [...prev, updater(initial)];
        }
        const copy = [...prev];
        copy[idx] = updater(copy[idx]);
        return copy;
      });
    },
    []
  );

  const createPeerConnection = useCallback(
    (
      targetUserId: string,
      profile: PublicProfile | null,
      context: { callId?: string; roomId?: string }
    ) => {
      const existing = peerConnectionsRef.current.get(targetUserId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection({
        iceServers: getIceServers(),
        iceCandidatePoolSize: 4,
        bundlePolicy: 'max-bundle',
      });
      peerConnectionsRef.current.set(targetUserId, pc);

      upsertRemotePeer(targetUserId, (p) => ({
        ...p,
        profile: profile ?? p.profile,
      }));

      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
      }

      const socket = getSocket();

      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('webrtc:ice-candidate', {
            targetUserId,
            candidate: event.candidate,
            callId: context.callId,
            roomId: context.roomId,
          });
        }
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0] || new MediaStream([event.track]);
        const hasVideo = remoteStream.getVideoTracks().some((t) => t.enabled);
        upsertRemotePeer(targetUserId, (p) => ({
          ...p,
          stream: remoteStream,
          isCameraOn: hasVideo || p.isCameraOn,
        }));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));
        }
      };

      return pc;
    },
    [upsertRemotePeer]
  );

  // Socket signaling listeners
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();
    if (!socket) return;

    const onIncoming = (payload: IncomingCallInfo) => {
      if (activeCallRef.current) {
        socket.emit('call:reject', {
          callId: payload.callId,
          callerId: payload.caller.id,
          reason: 'User is busy on another call',
        });
        return;
      }
      setIncomingCall(payload);
    };

    const onAccepted = async (payload: {
      callId: string;
      calleeId: string;
      callee: PublicProfile;
    }) => {
      const current = activeCallRef.current;
      if (!current || current.callId !== payload.callId) return;

      setActiveCall((prev) =>
        prev ? { ...prev, status: 'connecting', peerProfile: payload.callee } : prev
      );

      const pc = createPeerConnection(payload.calleeId, payload.callee, {
        callId: payload.callId,
      });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('webrtc:offer', {
        targetUserId: payload.calleeId,
        sdp: offer,
        callId: payload.callId,
      });
    };

    const onRejected = (payload: { callId: string; reason?: string }) => {
      const current = activeCallRef.current;
      if (!current || current.callId !== payload.callId) return;
      showToast(payload.reason || 'Call was declined', { type: 'info' });
      stopAllMedia();
      setActiveCall(null);
    };

    const onEnded = (payload: { callId: string }) => {
      const current = activeCallRef.current;
      if (!current || current.callId !== payload.callId) return;
      showToast('Call ended', { type: 'info' });
      stopAllMedia();
      setActiveCall(null);
    };

    const onOffer = async (payload: {
      fromUserId: string;
      sdp: RTCSessionDescriptionInit;
      callId?: string;
      roomId?: string;
    }) => {
      const current = activeCallRef.current;
      if (!current) return;

      let pc = peerConnectionsRef.current.get(payload.fromUserId);
      if (!pc) {
        pc = createPeerConnection(payload.fromUserId, current.peerProfile ?? null, {
          callId: payload.callId,
          roomId: payload.roomId,
        });
      }

      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const queued = pendingIceCandidatesRef.current.get(payload.fromUserId) || [];
      pendingIceCandidatesRef.current.delete(payload.fromUserId);
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale candidate
        }
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('webrtc:answer', {
        targetUserId: payload.fromUserId,
        sdp: answer,
        callId: payload.callId,
        roomId: payload.roomId,
      });
      setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));
    };

    const onAnswer = async (payload: {
      fromUserId: string;
      sdp: RTCSessionDescriptionInit;
    }) => {
      const pc = peerConnectionsRef.current.get(payload.fromUserId);
      if (!pc) return;
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const queued = pendingIceCandidatesRef.current.get(payload.fromUserId) || [];
      pendingIceCandidatesRef.current.delete(payload.fromUserId);
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale candidate
        }
      }
      setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));
    };

    const onIceCandidate = async (payload: {
      fromUserId: string;
      candidate: RTCIceCandidateInit;
    }) => {
      const pc = peerConnectionsRef.current.get(payload.fromUserId);
      if (!pc || !pc.remoteDescription) {
        const queue = pendingIceCandidatesRef.current.get(payload.fromUserId) || [];
        queue.push(payload.candidate);
        pendingIceCandidatesRef.current.set(payload.fromUserId, queue);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        // Ignore stale ICE candidate
      }
    };

    const onMediaState = (payload: {
      userId: string;
      isMuted: boolean;
      isCameraOn: boolean;
      isScreenSharing: boolean;
    }) => {
      upsertRemotePeer(payload.userId, (p) => ({
        ...p,
        isMuted: payload.isMuted,
        isCameraOn: payload.isCameraOn,
        isScreenSharing: payload.isScreenSharing,
      }));
    };

    const onRoomPeerJoined = async (payload: {
      roomId: string;
      userId: string;
      profile: PublicProfile;
      isMuted: boolean;
      isCameraOn: boolean;
    }) => {
      const current = activeCallRef.current;
      if (!current || current.mode !== 'room' || current.roomId !== payload.roomId) return;

      upsertRemotePeer(payload.userId, (p) => ({
        ...p,
        profile: payload.profile,
        isMuted: payload.isMuted,
        isCameraOn: payload.isCameraOn,
      }));
    };

    const onRoomPeerLeft = (payload: { roomId: string; userId: string }) => {
      const pc = peerConnectionsRef.current.get(payload.userId);
      if (pc) {
        pc.close();
        peerConnectionsRef.current.delete(payload.userId);
      }
      setRemotePeers((prev) => prev.filter((p) => p.userId !== payload.userId));
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:rejected', onRejected);
    socket.on('call:ended', onEnded);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIceCandidate);
    socket.on('webrtc:media-state', onMediaState);
    socket.on('room:call-peer-joined', onRoomPeerJoined);
    socket.on('room:call-peer-left', onRoomPeerLeft);

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:rejected', onRejected);
      socket.off('call:ended', onEnded);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIceCandidate);
      socket.off('webrtc:media-state', onMediaState);
      socket.off('room:call-peer-joined', onRoomPeerJoined);
      socket.off('room:call-peer-left', onRoomPeerLeft);
    };
  }, [user, createPeerConnection, showToast, stopAllMedia, upsertRemotePeer]);

  const startDirectCall = async (peer: PublicProfile, callType: 'audio' | 'video') => {
    const socket = getSocket();
    if (!socket) {
      showToast('Real-time connection offline', { type: 'error' });
      return;
    }

    const stream = await acquireLocalMedia(callType === 'video');
    if (!stream) return;

    socket.emit(
      'call:initiate',
      { calleeId: peer.id, callType },
      (res: { ok: boolean; call?: { id: string }; error?: string }) => {
        if (!res.ok || !res.call) {
          stopAllMedia();
          showToast('Unable to start call', { description: res.error, type: 'error' });
          return;
        }
        setActiveCall({
          mode: 'direct',
          callId: res.call.id,
          callType,
          status: 'ringing',
          peerProfile: peer,
          startedAt: Date.now(),
        });
      }
    );
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall) return;
    const socket = getSocket();
    if (!socket) return;

    const stream = await acquireLocalMedia(incomingCall.callType === 'video');
    if (!stream) {
      socket.emit('call:reject', {
        callId: incomingCall.callId,
        callerId: incomingCall.caller.id,
        reason: 'Microphone access unavailable',
      });
      setIncomingCall(null);
      return;
    }

    const callInfo = incomingCall;
    setIncomingCall(null);
    setActiveCall({
      mode: 'direct',
      callId: callInfo.callId,
      callType: callInfo.callType,
      status: 'connecting',
      peerProfile: callInfo.caller,
      startedAt: Date.now(),
    });

    socket.emit('call:accept', {
      callId: callInfo.callId,
      callerId: callInfo.caller.id,
    });
  };

  const rejectIncomingCall = () => {
    if (!incomingCall) return;
    getSocket()?.emit('call:reject', {
      callId: incomingCall.callId,
      callerId: incomingCall.caller.id,
    });
    setIncomingCall(null);
  };

  const endCall = () => {
    const current = activeCallRef.current;
    const socket = getSocket();
    if (current && socket) {
      if (current.mode === 'direct' && current.callId) {
        socket.emit('call:end', {
          callId: current.callId,
          peerId: current.peerProfile?.id,
          durationSeconds: elapsedRef.current,
          missed: current.status === 'ringing',
        });
      } else if (current.mode === 'room' && current.roomId) {
        socket.emit('room:call-leave', { roomId: current.roomId });
      }
    }
    stopAllMedia();
    setActiveCall(null);
  };

  const joinRoomCall = async (roomId: string, roomName: string, withVideo: boolean) => {
    const socket = getSocket();
    if (!socket) return;

    const stream = await acquireLocalMedia(withVideo);
    if (!stream) return;

    const session: ActiveCallSession = {
      mode: 'room',
      roomId,
      roomName,
      callType: 'group',
      status: 'connecting',
      startedAt: Date.now(),
    };
    activeCallRef.current = session;
    setActiveCall(session);

    socket.emit(
      'room:call-join',
      { roomId, isMuted: false, isCameraOn: withVideo },
      async (res: {
        ok: boolean;
        peers?: Array<{ userId: string; profile: PublicProfile }>;
        error?: string;
      }) => {
        if (!res.ok) {
          stopAllMedia();
          setActiveCall(null);
          showToast('Could not join room call', { description: res.error, type: 'error' });
          return;
        }

        setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));

        for (const peer of res.peers ?? []) {
          const pc = createPeerConnection(peer.userId, peer.profile, { roomId });
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', {
            targetUserId: peer.userId,
            sdp: offer,
            roomId,
          });
        }
      }
    );
  };

  const emitMediaState = (muted: boolean, cam: boolean, screen: boolean) => {
    const current = activeCallRef.current;
    const socket = getSocket();
    if (!current || !socket) return;
    socket.emit('webrtc:media-state', {
      roomId: current.roomId,
      targetUserId: current.peerProfile?.id,
      isMuted: muted,
      isCameraOn: cam,
      isScreenSharing: screen,
    });
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    emitMediaState(nextMuted, isCameraOn, isScreenSharing);
  };

  const toggleCamera = async () => {
    const stream = localStreamRef.current;
    if (!stream) return;

    if (stream.getVideoTracks().length > 0) {
      const nextCam = !isCameraOn;
      stream.getVideoTracks().forEach((t) => {
        t.enabled = nextCam;
      });
      setIsCameraOn(nextCam);
      emitMediaState(isMuted, nextCam, isScreenSharing);
      return;
    }

    // Upgrade audio-only stream to include video
    try {
      const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
      const videoTrack = vidStream.getVideoTracks()[0];
      stream.addTrack(videoTrack);
      peerConnectionsRef.current.forEach((pc) => {
        pc.addTrack(videoTrack, stream);
      });
      setLocalStream(new MediaStream(stream.getTracks()));
      setIsCameraOn(true);
      emitMediaState(isMuted, true, isScreenSharing);
    } catch {
      showToast('Camera could not be activated', { type: 'error' });
    }
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      peerConnectionsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && camTrack) {
          sender.replaceTrack(camTrack);
        }
      });
      setIsScreenSharing(false);
      emitMediaState(isMuted, isCameraOn, false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast('Screen sharing is not supported in this browser', { type: 'error' });
      return;
    }

    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = display.getVideoTracks()[0];
      screenStreamRef.current = display;

      peerConnectionsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          sender.replaceTrack(screenTrack);
        } else if (localStreamRef.current) {
          pc.addTrack(screenTrack, display);
        }
      });

      screenTrack.onended = () => {
        setIsScreenSharing(false);
        const camTrack = localStreamRef.current?.getVideoTracks()[0];
        peerConnectionsRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender && camTrack) sender.replaceTrack(camTrack);
        });
        emitMediaState(isMuted, isCameraOn, false);
      };

      setIsScreenSharing(true);
      emitMediaState(isMuted, true, true);
    } catch {
      // User cancelled screen share prompt
    }
  };

  return (
    <CallContext.Provider
      value={{
        activeCall,
        incomingCall,
        localStream,
        remotePeers,
        isMuted,
        isCameraOn,
        isScreenSharing,
        elapsedSeconds,
        startDirectCall,
        acceptIncomingCall,
        rejectIncomingCall,
        endCall,
        joinRoomCall,
        toggleMute,
        toggleCamera,
        toggleScreenShare,
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
