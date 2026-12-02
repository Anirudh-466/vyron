import React from 'react';
import { Moon, Sparkles } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ compact = false, className = '' }) => {
  const { theme, toggleTheme } = useTheme();
  const isVoid = theme === 'void';

  return (
    <button
      onClick={toggleTheme}
      type="button"
      title={`Switch to ${isVoid ? 'AURORA Light' : 'VOID Dark'} theme`}
      className={`inline-flex items-center gap-2 rounded-xl border border-vyron-border bg-vyron-surface hover:border-cyan-400/50 px-3 py-2 text-xs font-semibold text-vyron-text transition-all cursor-pointer ${className}`}
    >
      {isVoid ? (
        <>
          <Moon className="w-4 h-4 text-purple-400" />
          {!compact && <span>VOID</span>}
        </>
      ) : (
        <>
          <Sparkles className="w-4 h-4 text-cyan-500" />
          {!compact && <span>AURORA</span>}
        </>
      )}
    </button>
  );
};
