import React from 'react';
import type { PresenceStatus } from '@/types/vyron';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  status?: PresenceStatus;
  showStatus?: boolean;
  className?: string;
}

const sizeMap = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-20 h-20 text-2xl',
};

const statusColorMap: Record<PresenceStatus, string> = {
  online: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
  idle: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]',
  dnd: 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.75)]',
  offline: 'bg-slate-500',
};

const gradients = [
  'from-purple-600 to-blue-500',
  'from-cyan-500 to-blue-600',
  'from-fuchsia-600 to-purple-600',
  'from-indigo-500 to-cyan-400',
  'from-pink-500 to-violet-600',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'VY';
}

function pickGradient(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return gradients[sum % gradients.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  status = 'offline',
  showStatus = false,
  className = '',
}) => {
  const dotSize = size === 'xs' || size === 'sm' ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5';

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeMap[size]} rounded-2xl object-cover ring-1 ring-white/15`}
        />
      ) : (
        <div
          className={`${sizeMap[size]} rounded-2xl bg-gradient-to-br ${pickGradient(
            name
          )} flex items-center justify-center font-display font-bold text-white ring-1 ring-white/20`}
        >
          {getInitials(name)}
        </div>
      )}
      {showStatus && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 ${dotSize} rounded-full border-2 border-[var(--vyron-bg)] ${statusColorMap[status]}`}
          title={status.toUpperCase()}
        />
      )}
    </div>
  );
};
