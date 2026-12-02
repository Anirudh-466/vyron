import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { useCall } from '@/contexts/CallContext';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { resolveMediaUrl } from '@/services/api';

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

const VideoTile: React.FC<{
  stream: MediaStream | null;
  name: string;
  avatarUrl?: string | null;
  isLocal?: boolean;
  isMicMuted?: boolean;
  isCameraOn?: boolean;
  large?: boolean;
}> = ({
  stream,
  name,
  avatarUrl,
  isLocal = false,
  isMicMuted = false,
  isCameraOn = true,
  large = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
  }, [stream]);

  const hasLiveVideo = Boolean(stream && stream.getVideoTracks().length > 0 && isCameraOn);

  return (
    <div
      className={`relative rounded-3xl overflow-hidden bg-gradient-to-br from-[#0e132b] via-[#131937] to-[#0a0f24] border border-vyron-border flex items-center justify-center ${
        large ? 'w-full h-full min-h-[260px]' : 'aspect-video'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={true}
        className={`w-full h-full object-cover ${isLocal ? 'scale-x-[-1]' : ''} ${
          hasLiveVideo ? 'block' : 'hidden'
        }`}
      />

      {!hasLiveVideo && (
        <div className="flex flex-col items-center gap-3 p-4">
          <Avatar src={resolveMediaUrl(avatarUrl)} name={name} size={large ? 'xl' : 'lg'} />
          <p className="text-sm font-semibold text-white/90">{name}</p>
        </div>
      )}

      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
        <span className="px-2.5 py-1 rounded-xl bg-black/55 backdrop-blur-md text-xs font-semibold text-white truncate">
          {name} {isLocal ? '(You)' : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className={`p-1.5 rounded-xl backdrop-blur-md ${
              isMicMuted ? 'bg-rose-500/80 text-white' : 'bg-black/50 text-emerald-400'
            }`}
          >
            {isMicMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </span>
        </div>
      </div>
    </div>
  );
};

const AudioFrequencyVisualizer: React.FC<{ stream: MediaStream | null; muted: boolean }> = ({
  stream,
  muted,
}) => {
  const [levels, setLevels] = useState<number[]>(new Array(16).fill(18));

  useEffect(() => {
    if (!stream || muted || stream.getAudioTracks().length === 0) {
      setLevels(new Array(16).fill(14));
      return;
    }

    let rafId = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const bars = Array.from({ length: 16 }, (_, i) => {
          const val = data[i % data.length] || 0;
          return Math.max(16, Math.min(100, Math.round((val / 255) * 100)));
        });
        setLevels(bars);
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // AudioContext blocked or unsupported
    }

    return () => {
      cancelAnimationFrame(rafId);
      ctx?.close().catch(() => {});
    };
  }, [stream, muted]);

  return (
    <div className="flex items-end justify-center gap-1.5 h-14">
      {levels.map((height, i) => (
        <motion.span
          key={i}
          animate={{ height: `${height}%` }}
          transition={{ duration: 0.1 }}
          className="w-1.5 rounded-full bg-gradient-to-t from-purple-500 via-blue-400 to-cyan-300"
        />
      ))}
    </div>
  );
};

const RemoteAudioSink: React.FC<{ stream: MediaStream | null }> = ({ stream }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (audioRef.current) audioRef.current.srcObject = stream;
  }, [stream]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
};

export const CallOverlay: React.FC = () => {
  const { user } = useAuth();
  const {
    activeCall,
    incomingCall,
    localStream,
    remotePeers,
    isMuted,
    isCameraOn,
    isScreenSharing,
    elapsedSeconds,
    acceptIncomingCall,
    rejectIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
  } = useCall();

  const [minimized, setMinimized] = useState(false);
  const [showParticipants, setShowParticipants] = useState(false);

  const isVideoInterface =
    activeCall?.callType === 'video' ||
    activeCall?.callType === 'group' ||
    isCameraOn ||
    isScreenSharing ||
    remotePeers.some((p) => p.isCameraOn || p.isScreenSharing);

  return (
    <>
      {/* Always render dedicated audio sinks for remote peers so audio plays even if camera is off */}
      {remotePeers.map((p) => (
        <RemoteAudioSink key={p.userId} stream={p.stream} />
      ))}

      {/* Incoming Call Modal */}
      <AnimatePresence>
        {incomingCall && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.95 }}
            className="fixed top-5 right-5 z-[90] w-[calc(100vw-2.5rem)] max-w-sm vyron-glass vyron-gradient-border rounded-3xl p-5 shadow-glow-lg"
          >
            <div className="flex items-center gap-4">
              <div className="relative">
                <span className="absolute -inset-2 rounded-2xl vyron-gradient-bg opacity-40 animate-ping" />
                <Avatar
                  src={resolveMediaUrl(incomingCall.caller.avatarUrl)}
                  name={incomingCall.caller.displayName}
                  size="lg"
                />
              </div>
              <div className="min-w-0 flex-1">
                <Badge variant="cyan" className="mb-1">
                  Incoming {incomingCall.callType === 'video' ? 'Video' : 'Audio'} Call
                </Badge>
                <p className="font-display font-bold text-lg text-vyron-text truncate">
                  {incomingCall.caller.displayName}
                </p>
                <p className="text-xs text-vyron-textMuted">@{incomingCall.caller.username}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 mt-5">
              <Button
                variant="danger"
                className="flex-1"
                leftIcon={<PhoneOff className="w-4 h-4" />}
                onClick={rejectIncomingCall}
              >
                Decline
              </Button>
              <Button
                className="flex-1 !bg-emerald-500"
                leftIcon={
                  incomingCall.callType === 'video' ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <Phone className="w-4 h-4" />
                  )
                }
                onClick={acceptIncomingCall}
              >
                Accept
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Call Window */}
      <AnimatePresence>
        {activeCall && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className={
              minimized
                ? 'fixed bottom-20 lg:bottom-6 right-5 z-[85] w-80 vyron-glass vyron-gradient-border rounded-3xl p-4 shadow-glow-lg'
                : 'fixed inset-0 z-[85] bg-[#040610]/90 backdrop-blur-2xl flex flex-col p-4 sm:p-6'
            }
          >
            {minimized ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-vyron-text truncate">
                    {activeCall.roomName || activeCall.peerProfile?.displayName || 'Active Call'}
                  </p>
                  <p className="text-xs text-cyan-400 font-mono">
                    {activeCall.status === 'connected'
                      ? formatDuration(elapsedSeconds)
                      : activeCall.status}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={toggleMute}
                    className={`p-2 rounded-xl cursor-pointer ${
                      isMuted ? 'bg-rose-500 text-white' : 'bg-vyron-surface text-vyron-text'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => setMinimized(false)}
                    className="p-2 rounded-xl bg-vyron-surface text-vyron-text cursor-pointer"
                    title="Expand call"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={endCall}
                    className="p-2 rounded-xl bg-rose-500 text-white cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Top Call Header */}
                <div className="flex items-center justify-between gap-4 pb-4">
                  <div className="flex items-center gap-3">
                    <Badge variant="emerald">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      {activeCall.status === 'connected'
                        ? `Connected • ${formatDuration(elapsedSeconds)}`
                        : activeCall.status === 'ringing'
                        ? 'Ringing...'
                        : 'Connecting WebRTC...'}
                    </Badge>
                    <h3 className="font-display font-bold text-white text-base sm:text-lg truncate">
                      {activeCall.roomName || activeCall.peerProfile?.displayName || 'VYRON Call'}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowParticipants((s) => !s)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer"
                    >
                      <Users className="w-4 h-4" />
                      {remotePeers.length + 1}
                    </button>
                    <button
                      onClick={() => setMinimized(true)}
                      className="p-2 rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                      title="Minimize"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Main Stage */}
                <div className="flex-1 min-h-0 flex gap-4">
                  {isVideoInterface ? (
                    <div className="flex-1 min-h-0 flex flex-col gap-4">
                      {/* Primary Video Area */}
                      <div className="flex-1 min-h-0 grid gap-4 grid-cols-1 lg:grid-cols-12">
                        <div
                          className={`${
                            remotePeers.length > 1 ? 'lg:col-span-8' : 'lg:col-span-12'
                          } relative min-h-[260px]`}
                        >
                          {remotePeers.length > 0 ? (
                            <VideoTile
                              stream={remotePeers[0].stream}
                              name={
                                remotePeers[0].profile?.displayName ||
                                activeCall.peerProfile?.displayName ||
                                'Participant'
                              }
                              avatarUrl={remotePeers[0].profile?.avatarUrl}
                              isMicMuted={remotePeers[0].isMuted}
                              isCameraOn={remotePeers[0].isCameraOn}
                              large
                            />
                          ) : (
                            <VideoTile
                              stream={localStream}
                              name={user?.displayName || 'You'}
                              avatarUrl={user?.avatarUrl}
                              isLocal
                              isMicMuted={isMuted}
                              isCameraOn={isCameraOn || isScreenSharing}
                              large
                            />
                          )}

                          {/* Local PIP when remote peer is on main screen */}
                          {remotePeers.length > 0 && (
                            <div className="absolute bottom-4 right-4 w-36 sm:w-48 shadow-glow-lg rounded-3xl overflow-hidden">
                              <VideoTile
                                stream={localStream}
                                name={user?.displayName || 'You'}
                                avatarUrl={user?.avatarUrl}
                                isLocal
                                isMicMuted={isMuted}
                                isCameraOn={isCameraOn || isScreenSharing}
                              />
                            </div>
                          )}
                        </div>

                        {/* Additional Remote Participants */}
                        {remotePeers.length > 1 && (
                          <div className="lg:col-span-4 grid grid-cols-2 lg:grid-cols-1 gap-3 overflow-y-auto">
                            {remotePeers.slice(1).map((peer) => (
                              <VideoTile
                                key={peer.userId}
                                stream={peer.stream}
                                name={peer.profile?.displayName || 'Participant'}
                                avatarUrl={peer.profile?.avatarUrl}
                                isMicMuted={peer.isMuted}
                                isCameraOn={peer.isCameraOn}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Futuristic Audio Call Stage */
                    <div className="flex-1 flex flex-col items-center justify-center text-center space-y-8">
                      <div className="relative">
                        <motion.div
                          animate={{ scale: [1, 1.28, 1], opacity: [0.45, 0.12, 0.45] }}
                          transition={{ duration: 2.2, repeat: Infinity }}
                          className="absolute -inset-6 rounded-full vyron-gradient-bg blur-xl"
                        />
                        <Avatar
                          src={resolveMediaUrl(activeCall.peerProfile?.avatarUrl)}
                          name={
                            activeCall.peerProfile?.displayName ||
                            activeCall.roomName ||
                            'Audio Call'
                          }
                          size="xl"
                          className="!w-28 !h-28 !text-3xl relative z-10"
                        />
                      </div>

                      <div>
                        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                          {activeCall.peerProfile?.displayName || activeCall.roomName}
                        </h2>
                        <p className="text-sm text-cyan-300 font-mono mt-1">
                          {activeCall.status === 'connected'
                            ? `HD Voice • ${formatDuration(elapsedSeconds)}`
                            : activeCall.status === 'ringing'
                            ? 'Calling...'
                            : 'Establishing WebRTC channel...'}
                        </p>
                      </div>

                      <AudioFrequencyVisualizer stream={localStream} muted={isMuted} />
                    </div>
                  )}

                  {/* Participant Drawer */}
                  {showParticipants && (
                    <div className="hidden sm:flex w-72 vyron-glass rounded-3xl p-4 flex-col gap-3">
                      <h4 className="font-display font-bold text-white text-sm">
                        Participants ({remotePeers.length + 1})
                      </h4>
                      <div className="space-y-2 overflow-y-auto">
                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
                          <span className="text-xs font-semibold text-white truncate">
                            {user?.displayName} (You)
                          </span>
                          {isMuted ? (
                            <MicOff className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <Mic className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </div>
                        {remotePeers.map((p) => (
                          <div
                            key={p.userId}
                            className="flex items-center justify-between p-2.5 rounded-xl bg-white/5"
                          >
                            <span className="text-xs font-semibold text-white truncate">
                              {p.profile?.displayName || 'Participant'}
                            </span>
                            {p.isMuted ? (
                              <MicOff className="w-3.5 h-3.5 text-rose-400" />
                            ) : (
                              <Mic className="w-3.5 h-3.5 text-emerald-400" />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Floating Control Panel */}
                <div className="pt-5 flex justify-center">
                  <div className="vyron-glass vyron-gradient-border rounded-full px-5 py-3 flex items-center gap-3 shadow-glow-lg">
                    <button
                      onClick={toggleMute}
                      className={`p-3.5 rounded-full transition-all cursor-pointer ${
                        isMuted
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                      title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    >
                      {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    <button
                      onClick={toggleCamera}
                      className={`p-3.5 rounded-full transition-all cursor-pointer ${
                        isCameraOn
                          ? 'bg-white/10 text-white hover:bg-white/20'
                          : 'bg-rose-500/80 text-white'
                      }`}
                      title={isCameraOn ? 'Turn camera off' : 'Turn camera on'}
                    >
                      {isCameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                    </button>

                    <button
                      onClick={toggleScreenShare}
                      className={`p-3.5 rounded-full transition-all cursor-pointer ${
                        isScreenSharing
                          ? 'bg-cyan-500 text-white shadow-glow'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                      title="Share screen"
                    >
                      <MonitorUp className="w-5 h-5" />
                    </button>

                    <button
                      onClick={endCall}
                      className="px-6 py-3.5 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-semibold inline-flex items-center gap-2 shadow-[0_0_25px_rgba(244,63,94,0.6)] cursor-pointer"
                    >
                      <PhoneOff className="w-5 h-5" />
                      <span className="hidden sm:inline">End Call</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
