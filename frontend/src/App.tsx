import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { CallProvider } from '@/contexts/CallContext';
import { CallOverlay } from '@/components/calls/CallOverlay';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { LandingPage } from '@/pages/LandingPage';
import { AuthPage } from '@/pages/AuthPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { MessagesPage } from '@/pages/MessagesPage';
import { FriendsPage } from '@/pages/FriendsPage';
import { CallsPage } from '@/pages/CallsPage';
import { RoomsPage } from '@/pages/RoomsPage';
import { RoomDetailPage } from '@/pages/RoomDetailPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { JoinRoomLinkPage } from '@/pages/JoinRoomLinkPage';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--vyron-bg)]">
        <div className="w-10 h-10 rounded-full border-2 border-purple-500 border-t-cyan-400 animate-spin" />
      </div>
    );
  }

  if (!user) {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/auth?mode=login&redirect=${redirect}`} replace />;
  }

  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CallProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/join/:roomCode" element={<JoinRoomLinkPage />} />

                <Route
                  path="/app"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<OverviewPage />} />
                  <Route path="messages" element={<MessagesPage />} />
                  <Route path="friends" element={<FriendsPage />} />
                  <Route path="calls" element={<CallsPage />} />
                  <Route path="rooms" element={<RoomsPage />} />
                  <Route path="rooms/:roomId" element={<RoomDetailPage />} />
                  <Route path="notifications" element={<NotificationsPage />} />
                  <Route path="profile" element={<ProfilePage />} />
                  <Route path="settings" element={<SettingsPage />} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <CallOverlay />
            </BrowserRouter>
          </CallProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
