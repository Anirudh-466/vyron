import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Check,
  Copy,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Radio,
  Settings,
  User,
  Users,
  X,
} from 'lucide-react';
import { VyronLogo } from '@/components/brand/VyronLogo';
import { ParticleBackground } from '@/components/ui/ParticleBackground';
import { Avatar } from '@/components/ui/Avatar';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { api, resolveMediaUrl } from '@/services/api';
import { getSocket } from '@/services/socket';

export const DashboardLayout: React.FC = () => {
  const { user, logout, unreadNotificationCount } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [pendingFriendsCount, setPendingFriendsCount] = useState(0);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    const loadCounts = async () => {
      try {
        const [convRes, friendRes] = await Promise.all([
          api.getConversations(),
          api.getFriends(),
        ]);
        if (!active) return;
        const msgUnread = convRes.conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
        setUnreadMessagesCount(msgUnread);
        setPendingFriendsCount(friendRes.incoming.length);
      } catch {
        // Ignore transient badge load error
      }
    };
    loadCounts();

    const socket = getSocket();
    if (socket) {
      socket.on('conversation:bump', loadCounts);
      socket.on('friend:update', loadCounts);
    }
    return () => {
      active = false;
      socket?.off('conversation:bump', loadCounts);
      socket?.off('friend:update', loadCounts);
    };
  }, [location.pathname]);

  const copyVyronId = () => {
    if (!user) return;
    navigator.clipboard?.writeText(user.vyronId).catch(() => {});
    setCopiedId(true);
    showToast('VYRON ID copied', { description: user.vyronId, type: 'success' });
    setTimeout(() => setCopiedId(false), 1800);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const navItems = [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
    {
      to: '/app/messages',
      label: 'Messages',
      icon: MessageSquare,
      badge: unreadMessagesCount,
    },
    {
      to: '/app/friends',
      label: 'Friends',
      icon: Users,
      badge: pendingFriendsCount,
    },
    { to: '/app/calls', label: 'Calls', icon: Phone },
    { to: '/app/rooms', label: 'Rooms', icon: Radio },
    {
      to: '/app/notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadNotificationCount,
    },
    { to: '/app/profile', label: 'My Profile', icon: User },
    { to: '/app/settings', label: 'Settings', icon: Settings },
  ];

  const SidebarContent = (
    <div className="flex flex-col h-full p-4">
      <div className="flex items-center justify-between px-2 py-2 mb-6">
        <VyronLogo size={34} showWordmark />
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-xl text-vyron-textMuted hover:text-vyron-text"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* User Card */}
      {user && (
        <div className="vyron-glass rounded-2xl p-3 mb-5 flex items-center gap-3">
          <Avatar
            src={resolveMediaUrl(user.avatarUrl)}
            name={user.displayName}
            size="md"
            status={user.status}
            showStatus
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-vyron-text truncate">{user.displayName}</p>
            <p className="text-xs text-vyron-textMuted truncate">@{user.username}</p>
            <button
              onClick={copyVyronId}
              className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-cyan-400 hover:underline cursor-pointer"
            >
              {user.vyronId}
              {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  isActive
                    ? 'vyron-gradient-bg text-white shadow-glow'
                    : 'text-vyron-textMuted hover:text-vyron-text hover:bg-vyron-surfaceHover'
                }`
              }
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-pink-500 text-white">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Footer Actions */}
      <div className="pt-4 mt-4 border-t border-vyron-border flex items-center justify-between gap-2">
        <ThemeToggle />
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex">
      <ParticleBackground density={22} />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 relative z-20 p-3 pr-0">
        <div className="vyron-glass rounded-3xl h-[calc(100vh-1.5rem)] sticky top-3">
          {SidebarContent}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: -290 }}
              animate={{ x: 0 }}
              exit={{ x: -290 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="relative z-10 w-72 max-w-[85vw] h-full vyron-glass rounded-r-3xl"
            >
              {SidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 relative z-10 flex flex-col min-h-screen pb-16 lg:pb-0">
        {/* Mobile Header */}
        <header className="lg:hidden sticky top-0 z-30 backdrop-blur-xl bg-[var(--vyron-bg)]/80 border-b border-vyron-border px-4 h-14 flex items-center justify-between">
          <button
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-text"
          >
            <Menu className="w-5 h-5" />
          </button>
          <VyronLogo size={28} showWordmark />
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              onClick={() => navigate('/app/notifications')}
              className="relative p-2 rounded-xl hover:bg-vyron-surfaceHover text-vyron-text"
            >
              <Bell className="w-5 h-5" />
              {unreadNotificationCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-pink-500" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Mobile Bottom Quick Nav */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 backdrop-blur-xl bg-[var(--vyron-bg)]/90 border-t border-vyron-border flex items-center justify-around h-14 px-2">
          {[
            { to: '/app', label: 'Home', icon: LayoutDashboard, end: true },
            { to: '/app/messages', label: 'Chat', icon: MessageSquare },
            { to: '/app/rooms', label: 'Rooms', icon: Radio },
            { to: '/app/friends', label: 'Friends', icon: Users },
            { to: '/app/calls', label: 'Calls', icon: Phone },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-semibold ${
                    isActive ? 'text-cyan-400' : 'text-vyron-textMuted'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
