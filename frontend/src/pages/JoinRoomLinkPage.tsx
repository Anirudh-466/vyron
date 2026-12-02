import React from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { extractRoomIdentifier } from '@/utils/roomCode';

export const JoinRoomLinkPage: React.FC = () => {
  const { roomCode } = useParams<{ roomCode: string }>();
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--vyron-bg)]">
        <div className="w-10 h-10 rounded-full border-2 border-purple-500 border-t-cyan-400 animate-spin" />
      </div>
    );
  }

  const decoded = roomCode ? decodeURIComponent(roomCode) : '';
  const normalized = extractRoomIdentifier(decoded) || decoded.trim();
  const target = `/app/rooms?join=${encodeURIComponent(normalized)}`;
  if (!user) {
    return <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent(target)}`} replace />;
  }
  return <Navigate to={target} replace />;
};
