import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`animate-pulse rounded-xl bg-purple-500/15 ${className}`} />
);

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6">
    <div className="w-14 h-14 rounded-2xl vyron-glass flex items-center justify-center text-cyan-400 mb-4 shadow-glow">
      {icon}
    </div>
    <h4 className="font-display text-lg font-bold text-vyron-text">{title}</h4>
    <p className="text-sm text-vyron-textMuted max-w-sm mt-1.5">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);
