import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserProfile, VyronNotification } from '@/types/vyron';
import { api, getStoredToken, setStoredToken } from '@/services/api';
import { ensureBackendMode } from '@/services/backendMode';
import { isSupabaseConfigured, supabase } from '@/services/supabase';
import { connectSocket, disconnectSocket, getSocket } from '@/services/socket';
import { useTheme } from './ThemeContext';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  notifications: VyronNotification[];
  unreadNotificationCount: number;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
  }) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<UserProfile>;
  refreshNotifications: () => Promise<void>;
  markNotificationsRead: (id?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<VyronNotification[]>([]);
  const { setTheme } = useTheme();
  const { showToast } = useToast();

  const refreshNotifications = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const res = await api.getNotifications();
      setNotifications(res.notifications);
    } catch {
      // Ignore background fetch error
    }
  }, []);

  const bindSocketForUser = useCallback(
    (token: string) => {
      const socket = connectSocket(token);

      socket.off('notification:new');
      socket.on('notification:new', (notif: VyronNotification) => {
        setNotifications((prev) => [notif, ...prev]);
        showToast(notif.title, { description: notif.body, type: 'info' });
      });

      return socket;
    },
    [showToast]
  );

  const refreshUser = useCallback(async () => {
    const mode = await ensureBackendMode();
    let token = getStoredToken();
    if (token && token.startsWith('local:') && mode === 'rest') {
      setStoredToken(null);
      token = null;
    }
    if (!token && isSupabaseConfigured && supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        token = data.session.access_token;
        setStoredToken(token);
      }
    }
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.me();
      setUser(res.user);
      setTheme(res.user.themePreference);
      bindSocketForUser(token);
      await refreshNotifications();
    } catch {
      setStoredToken(null);
      disconnectSocket();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [bindSocketForUser, refreshNotifications, setTheme]);

  useEffect(() => {
    refreshUser();
    return () => {
      const s = getSocket();
      if (s) s.off('notification:new');
    };
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    await ensureBackendMode();
    const res = await api.login({ email, password });
    setStoredToken(res.token);
    setUser(res.user);
    setTheme(res.user.themePreference);
    bindSocketForUser(res.token);
    await refreshNotifications();
  };

  const register = async (payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
  }) => {
    await ensureBackendMode();
    const res = await api.register(payload);
    setStoredToken(res.token);
    setUser(res.user);
    setTheme(res.user.themePreference);
    bindSocketForUser(res.token);
    await refreshNotifications();
  };

  const logout = () => {
    setStoredToken(null);
    if (isSupabaseConfigured && supabase) {
      supabase.auth.signOut().catch(() => {});
    }
    disconnectSocket();
    setUser(null);
    setNotifications([]);
  };

  const updateProfile = async (updates: Partial<UserProfile>) => {
    const res = await api.updateProfile(updates);
    setUser(res.user);
    if (updates.themePreference) {
      setTheme(res.user.themePreference);
    }
    return res.user;
  };

  const markNotificationsRead = async (id?: string) => {
    await api.markNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (!id || n.id === id ? { ...n, isRead: true } : n))
    );
  };

  const unreadNotificationCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        notifications,
        unreadNotificationCount,
        login,
        register,
        logout,
        refreshUser,
        updateProfile,
        refreshNotifications,
        markNotificationsRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
