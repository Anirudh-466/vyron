import React, { useEffect, useState } from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video,
} from 'lucide-react';
import type { CallRecord } from '@/types/vyron';
import { GlassCard } from '@/components/ui/GlassCard';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { api, resolveMediaUrl } from '@/services/api';

export const CallsPage: React.FC = () => {
  const { user } = useAuth();
  const { startDirectCall } = useCall();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [filter, setFilter] = useState<'all' | 'missed' | 'video' | 'audio'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getCallHistory()
      .then((res) => setCalls(res.calls))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = calls.filter((c) => {
    if (filter === 'missed') return c.status === 'missed' || c.status === 'rejected';
    if (filter === 'video') return c.callType === 'video';
    if (filter === 'audio') return c.callType === 'audio';
    return true;
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-vyron-text">Calls</h1>
          <p className="text-sm text-vyron-textMuted mt-1">
            Audio &amp; WebRTC video call logs with instant redial
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 bg-vyron-surface border border-vyron-border p-1 rounded-xl">
          {(['all', 'missed', 'audio', 'video'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer ${
                filter === tab ? 'vyron-gradient-bg text-white' : 'text-vyron-textMuted'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <GlassCard className="p-4">
        {loading ? (
          <p className="text-center text-sm text-vyron-textMuted py-10">Loading call history...</p>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Phone className="w-6 h-6" />}
            title="No calls to display"
            description="Start an audio or video call from Friends, Messages, or Overview."
          />
        ) : (
          <div className="space-y-2.5">
            {filtered.map((c) => {
              const isOutgoing = c.callerId === user?.id;
              const other = isOutgoing ? c.callee : c.caller;
              const isMissed = c.status === 'missed' || c.status === 'rejected';

              return (
                <div
                  key={c.id}
                  className="rounded-2xl p-4 bg-[var(--vyron-bg-secondary)]/70 border border-vyron-border flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar
                      src={resolveMediaUrl(other?.avatarUrl)}
                      name={other?.displayName || c.roomName || 'Call'}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-display font-bold text-vyron-text truncate">
                          {other?.displayName || c.roomName || 'Unknown'}
                        </p>
                        <Badge variant={isMissed ? 'rose' : 'emerald'}>{c.status}</Badge>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-vyron-textMuted mt-0.5">
                        {isMissed ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-rose-400" />
                        ) : isOutgoing ? (
                          <PhoneOutgoing className="w-3.5 h-3.5 text-cyan-400" />
                        ) : (
                          <PhoneIncoming className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span className="capitalize">{c.callType}</span>
                        <span>•</span>
                        <span>{new Date(c.startedAt).toLocaleString()}</span>
                        {c.durationSeconds > 0 && <span>• {c.durationSeconds}s</span>}
                      </div>
                    </div>
                  </div>

                  {other && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => startDirectCall(other, 'audio')}
                        title="Audio callback"
                      >
                        <Phone className="w-4 h-4 text-emerald-400" />
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => startDirectCall(other, 'video')}
                        title="Video callback"
                      >
                        <Video className="w-4 h-4 text-purple-400" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
