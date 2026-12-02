import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  MessageSquare,
  PhoneMissed,
  Radio,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import type { VyronNotification } from '@/types/vyron';

export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationsRead } = useAuth();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const navigate = useNavigate();

  const items = filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;

  const getIcon = (type: VyronNotification['type']) => {
    switch (type) {
      case 'message':
        return <MessageSquare className="w-4 h-4 text-purple-400" />;
      case 'friend_request':
        return <UserPlus className="w-4 h-4 text-cyan-400" />;
      case 'friend_accepted':
        return <UserCheck className="w-4 h-4 text-emerald-400" />;
      case 'missed_call':
      case 'incoming_call':
        return <PhoneMissed className="w-4 h-4 text-rose-400" />;
      case 'room_invite':
      case 'room_activity':
        return <Radio className="w-4 h-4 text-pink-400" />;
      default:
        return <Bell className="w-4 h-4 text-vyron-textMuted" />;
    }
  };

  const handleOpen = async (n: VyronNotification) => {
    if (!n.isRead) {
      await markNotificationsRead(n.id);
    }
    if (n.type === 'message' && n.metadata.conversationId) {
      navigate(`/app/messages?conv=${n.metadata.conversationId}`);
    } else if (n.type === 'friend_request' || n.type === 'friend_accepted') {
      navigate('/app/friends');
    } else if (n.type === 'missed_call') {
      navigate('/app/calls');
    } else if (n.type === 'room_invite' && n.metadata.roomCode) {
      navigate(`/app/rooms?join=${n.metadata.roomCode}`);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">
            Notification Center
          </h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Real-time updates for messages, calls, friend requests, and rooms
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-vyron-surface border border-vyron-border p-1">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                filter === 'all' ? 'vyron-gradient-bg text-white' : 'text-vyron-textMuted'
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                filter === 'unread' ? 'vyron-gradient-bg text-white' : 'text-vyron-textMuted'
              }`}
            >
              Unread
            </button>
          </div>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<CheckCheck className="w-4 h-4" />}
            onClick={() => markNotificationsRead()}
          >
            Mark All Read
          </Button>
        </div>
      </div>

      <GlassCard className="p-3 sm:p-4">
        {items.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-6 h-6" />}
            title="All caught up"
            description={
              filter === 'unread'
                ? 'You have no unread notifications.'
                : 'Notifications for messages, calls, and room invites will appear here.'
            }
          />
        ) : (
          <div className="space-y-2">
            {items.map((n) => (
              <button
                key={n.id}
                onClick={() => handleOpen(n)}
                className={`w-full text-left rounded-2xl p-4 border transition-all flex items-start justify-between gap-4 cursor-pointer ${
                  n.isRead
                    ? 'bg-transparent border-transparent hover:bg-vyron-surfaceHover'
                    : 'bg-purple-500/10 border-purple-500/30 hover:border-cyan-400/50'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl vyron-glass flex items-center justify-center shrink-0">
                    {getIcon(n.type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-vyron-text">{n.title}</p>
                      {!n.isRead && <Badge variant="cyan">New</Badge>}
                    </div>
                    <p className="text-sm text-vyron-textMuted mt-0.5">{n.body}</p>
                    <p className="text-[11px] text-vyron-textMuted/70 mt-1">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
