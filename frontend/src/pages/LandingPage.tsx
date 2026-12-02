import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Copy,
  Globe,
  Headphones,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Zap,
} from 'lucide-react';
import { VyronLogo } from '@/components/brand/VyronLogo';
import { ParticleBackground } from '@/components/ui/ParticleBackground';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { Badge } from '@/components/ui/Badge';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';

const features = [
  {
    icon: MessageSquare,
    title: 'Real-Time Messaging',
    desc: 'Instant 1-to-1 and group chats with read receipts, live typing, emoji reactions, replies, and media sharing.',
    color: 'text-purple-400',
  },
  {
    icon: Video,
    title: 'WebRTC HD Video Calls',
    desc: 'Peer-to-peer encrypted media streams with multi-participant grids, screen sharing, and dynamic speaker layouts.',
    color: 'text-cyan-400',
  },
  {
    icon: Headphones,
    title: 'Spatial Audio Calling',
    desc: 'Crystal-clear voice calls featuring real-time frequency visualizers, noise suppression, and instant controls.',
    color: 'text-blue-400',
  },
  {
    icon: Radio,
    title: 'VYRON Rooms',
    desc: 'Spin up public or passcode-protected private rooms with unique Room IDs, invite links, chat, and group calls.',
    color: 'text-pink-400',
  },
  {
    icon: Users,
    title: 'Friends & Presence',
    desc: 'Connect via @username or unique VYR-ID, manage requests, see live presence, and jump into calls in one click.',
    color: 'text-emerald-400',
  },
  {
    icon: ShieldCheck,
    title: 'Privacy & Control',
    desc: 'Granular call/message permissions, user blocking, private room validation, and zero exposed secrets.',
    color: 'text-amber-400',
  },
];

export const LandingPage: React.FC = () => {
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();
  const [previewTab, setPreviewTab] = useState<'chat' | 'audio' | 'video' | 'room'>('chat');
  const [demoMuted, setDemoMuted] = useState(false);
  const [demoVideo, setDemoVideo] = useState(true);
  const [copiedDemo, setCopiedDemo] = useState(false);

  const handleCopyDemo = () => {
    navigator.clipboard?.writeText('VYR-RM-84X2K9').catch(() => {});
    setCopiedDemo(true);
    setTimeout(() => setCopiedDemo(false), 1800);
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden">
      <ParticleBackground density={42} />

      {/* Sticky Glass Navigation */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[var(--vyron-bg)]/75 border-b border-vyron-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <VyronLogo size={36} showWordmark />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-vyron-textMuted">
            <a href="#features" className="hover:text-vyron-text transition-colors">
              Features
            </a>
            <a href="#preview" className="hover:text-vyron-text transition-colors">
              Live Preview
            </a>
            <a href="#themes" className="hover:text-vyron-text transition-colors">
              Themes
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            {user ? (
              <Link to="/app">
                <Button size="sm" rightIcon={<ArrowRight className="w-4 h-4" />}>
                  Open Dashboard
                </Button>
              </Link>
            ) : (
              <>
                <Link to="/auth?mode=login">
                  <Button variant="ghost" size="sm">
                    Login
                  </Button>
                </Link>
                <Link to="/auth?mode=register">
                  <Button size="sm" rightIcon={<ArrowRight className="w-4 h-4" />}>
                    Get Started
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="lg:col-span-6 space-y-7"
            >
              <Badge variant="purple" className="px-3.5 py-1 text-xs">
                <Sparkles className="w-3.5 h-3.5" />
                Where Every Connection Comes Alive
              </Badge>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.06] text-vyron-text">
                Communication, <span className="vyron-gradient-text">Reimagined.</span>
              </h1>

              <p className="text-base sm:text-lg text-vyron-textMuted max-w-xl leading-relaxed">
                One space. Every connection. Experience conversations, calls, and communities
                without boundaries. Built for real-time speed, clarity, and privacy.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Link to={user ? '/app' : '/auth?mode=register'}>
                  <Button size="lg" rightIcon={<ArrowRight className="w-5 h-5" />}>
                    {user ? 'Enter VYRON Space' : 'Get Started Free'}
                  </Button>
                </Link>
                {!user && (
                  <Link to="/auth?mode=login">
                    <Button variant="outline" size="lg">
                      Sign In
                    </Button>
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-vyron-border/70 max-w-md">
                <div>
                  <p className="font-display text-xl font-bold text-vyron-text">WebRTC</p>
                  <p className="text-xs text-vyron-textMuted">P2P Audio & Video</p>
                </div>
                <div>
                  <p className="font-display text-xl font-bold text-vyron-text">&lt;50ms</p>
                  <p className="text-xs text-vyron-textMuted">Realtime Socket Sync</p>
                </div>
                <div>
                  <p className="font-display text-xl font-bold text-vyron-text">2 Themes</p>
                  <p className="text-xs text-vyron-textMuted">VOID & AURORA</p>
                </div>
              </div>
            </motion.div>

            {/* Futuristic Animated Communication Visual */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, delay: 0.12 }}
              className="lg:col-span-6 relative"
            >
              <div className="relative mx-auto max-w-lg">
                {/* Glow backdrop */}
                <div className="absolute -inset-6 rounded-[2.5rem] bg-gradient-to-tr from-purple-600/30 via-blue-500/20 to-cyan-400/30 blur-2xl" />

                <GlassCard glow className="relative p-5 sm:p-6 space-y-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl vyron-gradient-bg flex items-center justify-center text-white shadow-glow">
                        <Radio className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-vyron-text">Nexus Orbit Room</p>
                        <p className="text-xs text-cyan-400 font-mono">VYR-RM-84X2K9 • Live</p>
                      </div>
                    </div>
                    <Badge variant="emerald">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      4 Connected
                    </Badge>
                  </div>

                  {/* Simulated futuristic 2x2 holographic video & audio grid */}
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { name: 'Aria Vance', role: 'Speaking', grad: 'from-purple-600/40 to-blue-600/40', active: true },
                      { name: 'Kael Mercer', role: 'Camera HD', grad: 'from-cyan-500/35 to-indigo-600/35', active: false },
                      { name: 'Nova Lin', role: 'Screen Share', grad: 'from-pink-500/35 to-purple-600/35', active: false },
                      { name: 'Zane Reyes', role: 'Audio Ready', grad: 'from-blue-500/35 to-cyan-500/35', active: false },
                    ].map((node, idx) => (
                      <motion.div
                        key={node.name}
                        animate={{ y: idx % 2 === 0 ? [0, -3, 0] : [0, 3, 0] }}
                        transition={{ duration: 4 + idx, repeat: Infinity, ease: 'easeInOut' }}
                        className={`relative rounded-2xl p-3.5 bg-gradient-to-br ${node.grad} border ${
                          node.active ? 'border-cyan-400/70 shadow-glow' : 'border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-5">
                          <span className="w-7 h-7 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center text-[11px] font-bold text-white">
                            {node.name
                              .split(' ')
                              .map((n) => n[0])
                              .join('')}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        </div>
                        <p className="text-xs font-semibold text-white">{node.name}</p>
                        <p className="text-[10px] text-white/75">{node.role}</p>
                      </motion.div>
                    ))}
                  </div>

                  {/* Floating live wave bar */}
                  <div className="rounded-2xl bg-[var(--vyron-bg-secondary)]/80 border border-vyron-border p-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center">
                        <Zap className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-vyron-text">Low-Latency Mesh</p>
                        <p className="text-[11px] text-vyron-textMuted">STUN/TURN • ICE Connected</p>
                      </div>
                    </div>
                    <div className="flex items-end gap-1 h-6">
                      {[40, 85, 55, 95, 65, 80, 45].map((h, i) => (
                        <motion.span
                          key={i}
                          animate={{ height: [`${h * 0.4}%`, `${h}%`, `${h * 0.5}%`] }}
                          transition={{ duration: 1.1 + i * 0.12, repeat: Infinity, ease: 'easeInOut' }}
                          className="w-1 rounded-full bg-gradient-to-t from-purple-500 to-cyan-400"
                        />
                      ))}
                    </div>
                  </div>
                </GlassCard>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Feature Showcase */}
        <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <Badge variant="cyan" className="mb-3">
              Platform Architecture
            </Badge>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-vyron-text">
              Built for every way humans connect
            </h2>
            <p className="text-vyron-textMuted mt-3">
              Messaging, crystal audio, multi-user WebRTC video, and instant private rooms — unified
              into one coherent interface.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((f, i) => {
              const Icon = f.icon;
              return (
                <GlassCard
                  key={f.title}
                  hoverable
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.45, delay: i * 0.06 }}
                  className="p-6"
                >
                  <div className={`w-11 h-11 rounded-2xl bg-[var(--vyron-pill-bg)] border border-vyron-border flex items-center justify-center ${f.color} mb-4`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-vyron-text">{f.title}</h3>
                  <p className="text-sm text-vyron-textMuted mt-2 leading-relaxed">{f.desc}</p>
                </GlassCard>
              );
            })}
          </div>
        </section>

        {/* Interactive Live Communication Preview */}
        <section id="preview" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <Badge variant="purple" className="mb-3">
              Interactive Experience
            </Badge>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-vyron-text">
              Explore VYRON inside the preview
            </h2>
          </div>

          <div className="flex flex-wrap justify-center gap-2 mb-8">
            {(
              [
                { id: 'chat', label: 'Real-Time Chat', icon: MessageSquare },
                { id: 'audio', label: 'Audio Call', icon: PhoneCall },
                { id: 'video', label: 'WebRTC Video', icon: Video },
                { id: 'room', label: 'VYRON Rooms', icon: Radio },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = previewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setPreviewTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-semibold transition-all cursor-pointer ${
                    active
                      ? 'vyron-gradient-bg text-white shadow-glow'
                      : 'vyron-glass text-vyron-textMuted hover:text-vyron-text'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <GlassCard glow className="max-w-4xl mx-auto p-6 sm:p-8">
            {previewTab === 'chat' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-4 border-b border-vyron-border">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl vyron-gradient-bg flex items-center justify-center font-bold text-white">
                      AV
                    </div>
                    <div>
                      <p className="font-semibold text-vyron-text">Aria Vance</p>
                      <p className="text-xs text-emerald-400">Online • Typing...</p>
                    </div>
                  </div>
                  <Badge variant="cyan">Read Receipts Active</Badge>
                </div>
                <div className="space-y-3">
                  <div className="flex justify-start">
                    <div className="max-w-md rounded-2xl rounded-tl-sm bg-vyron-surface border border-vyron-border px-4 py-3 text-sm text-vyron-text">
                      Just launched our private room for the design sync! Ready when you are.
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-vyron-textMuted">
                        <span>11:42 PM</span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300">
                          🚀 2
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div className="max-w-md rounded-2xl rounded-tr-sm vyron-gradient-bg px-4 py-3 text-sm text-white shadow-glow">
                      Joining right now with screen share! Love how crisp the audio is.
                      <div className="mt-1 text-[11px] text-white/80 text-right">
                        11:43 PM • Seen ✓✓
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'audio' && (
              <div className="flex flex-col items-center py-6 text-center space-y-6">
                <div className="relative">
                  <motion.div
                    animate={{ scale: [1, 1.25, 1], opacity: [0.5, 0.15, 0.5] }}
                    transition={{ duration: 2.2, repeat: Infinity }}
                    className="absolute -inset-4 rounded-full vyron-gradient-bg blur-md"
                  />
                  <div className="relative w-24 h-24 rounded-full vyron-gradient-bg flex items-center justify-center text-2xl font-display font-bold text-white shadow-glow-lg">
                    KM
                  </div>
                </div>
                <div>
                  <h4 className="font-display text-xl font-bold text-vyron-text">Kael Mercer</h4>
                  <p className="text-sm text-cyan-400 font-mono mt-1">04:18 • HD Voice Connected</p>
                </div>
                <div className="flex items-end gap-1.5 h-10">
                  {[30, 65, 90, 50, 80, 100, 70, 45, 85, 60, 40].map((v, i) => (
                    <motion.span
                      key={i}
                      animate={{
                        height: demoMuted ? '15%' : [`${v * 0.35}%`, `${v}%`, `${v * 0.45}%`],
                      }}
                      transition={{ duration: 0.9 + i * 0.08, repeat: Infinity }}
                      className="w-1.5 rounded-full bg-gradient-to-t from-purple-500 via-blue-400 to-cyan-300"
                    />
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <Button
                    variant={demoMuted ? 'danger' : 'secondary'}
                    onClick={() => setDemoMuted((m) => !m)}
                    leftIcon={demoMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  >
                    {demoMuted ? 'Unmute Mic' : 'Mute Mic'}
                  </Button>
                </div>
              </div>
            )}

            {previewTab === 'video' && (
              <div className="space-y-5">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="aspect-video rounded-2xl bg-gradient-to-br from-purple-900/60 via-slate-900 to-blue-900/60 border border-cyan-400/40 p-4 flex flex-col justify-between">
                    <div className="flex justify-between items-center">
                      <Badge variant="cyan">720p HD</Badge>
                      <span className="text-xs text-emerald-400 font-semibold">Mic Live</span>
                    </div>
                    <p className="text-sm font-semibold text-white">Nova Lin (Host)</p>
                  </div>
                  <div className="aspect-video rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950 border border-vyron-border p-4 flex flex-col justify-between">
                    <div className="flex justify-between items-center">
                      <Badge variant="purple">You</Badge>
                      <span className="text-xs text-white/70">
                        {demoVideo ? 'Camera On' : 'Camera Off'}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white">Local Preview</p>
                  </div>
                </div>
                <div className="flex justify-center gap-3">
                  <Button
                    variant={demoMuted ? 'danger' : 'secondary'}
                    size="sm"
                    onClick={() => setDemoMuted((m) => !m)}
                    leftIcon={demoMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  >
                    {demoMuted ? 'Muted' : 'Mic On'}
                  </Button>
                  <Button
                    variant={demoVideo ? 'secondary' : 'danger'}
                    size="sm"
                    onClick={() => setDemoVideo((v) => !v)}
                    leftIcon={demoVideo ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  >
                    {demoVideo ? 'Camera On' : 'Camera Off'}
                  </Button>
                </div>
              </div>
            )}

            {previewTab === 'room' && (
              <div className="grid md:grid-cols-2 gap-6 items-center">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-pink-400">
                    <Lock className="w-3.5 h-3.5" />
                    Private Encrypted-Access Room
                  </div>
                  <h4 className="font-display text-2xl font-bold text-vyron-text">
                    Instant Room Invitations
                  </h4>
                  <p className="text-sm text-vyron-textMuted">
                    Create a room in one click, share your unique Room ID or link, and collaborate
                    with live chat, audio, and video.
                  </p>
                </div>
                <div className="rounded-2xl bg-[var(--vyron-bg-secondary)] border border-vyron-border p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs uppercase tracking-wider text-vyron-textMuted font-semibold">
                      Room ID
                    </span>
                    <Badge variant="emerald">Active</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-[var(--vyron-input-bg)] border border-vyron-border rounded-xl px-3.5 py-2.5">
                    <code className="font-mono text-sm font-bold text-cyan-400">VYR-RM-84X2K9</code>
                    <button
                      onClick={handleCopyDemo}
                      className="text-xs font-semibold text-vyron-textMuted hover:text-vyron-text inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedDemo ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <Link to={user ? '/app/rooms' : '/auth?mode=register'} className="block">
                    <Button className="w-full" leftIcon={<Globe className="w-4 h-4" />}>
                      Create or Join a Real Room
                    </Button>
                  </Link>
                </div>
              </div>
            )}
          </GlassCard>
        </section>

        {/* Dual Theme Showcase */}
        <section id="themes" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <GlassCard className="p-8 sm:p-10 grid md:grid-cols-2 gap-8 items-center">
            <div className="space-y-4">
              <Badge variant="purple">Dual Visual Identity</Badge>
              <h2 className="font-display text-3xl font-bold text-vyron-text">
                VOID Dark &amp; AURORA Light
              </h2>
              <p className="text-sm sm:text-base text-vyron-textMuted leading-relaxed">
                Switch effortlessly between VOID — our signature deep midnight neon cosmos — and
                AURORA — a crystal-clear frosted prism engineered for daytime focus.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <button
                onClick={() => setTheme('void')}
                className={`rounded-2xl p-5 text-left border transition-all cursor-pointer bg-[#070916] text-white ${
                  theme === 'void'
                    ? 'border-purple-500 shadow-glow ring-2 ring-purple-500/30'
                    : 'border-white/10 opacity-80 hover:opacity-100'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-purple-600 to-cyan-500 mb-3" />
                <p className="font-display font-bold">VOID</p>
                <p className="text-xs text-slate-400 mt-1">Midnight Neon</p>
              </button>
              <button
                onClick={() => setTheme('aurora')}
                className={`rounded-2xl p-5 text-left border transition-all cursor-pointer bg-[#f5f8ff] text-slate-900 ${
                  theme === 'aurora'
                    ? 'border-cyan-500 shadow-glow ring-2 ring-cyan-500/30'
                    : 'border-indigo-200 opacity-85 hover:opacity-100'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400 mb-3" />
                <p className="font-display font-bold">AURORA</p>
                <p className="text-xs text-slate-600 mt-1">Crystal Light</p>
              </button>
            </div>
          </GlassCard>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-vyron-border mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col sm:flex-row items-center justify-between gap-6">
          <VyronLogo size={32} showWordmark showTagline />
          <div className="flex items-center gap-6 text-xs text-vyron-textMuted">
            <a href="#features" className="hover:text-vyron-text">
              Features
            </a>
            <a href="#preview" className="hover:text-vyron-text">
              Preview
            </a>
            <Link to="/auth?mode=login" className="hover:text-vyron-text">
              Sign In
            </Link>
            <Link to="/auth?mode=register" className="hover:text-vyron-text">
              Create Account
            </Link>
          </div>
          <p className="text-xs text-vyron-textMuted">
            © {new Date().getFullYear()} VYRON Technologies.
          </p>
        </div>
      </footer>
    </div>
  );
};
