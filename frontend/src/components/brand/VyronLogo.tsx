import React from 'react';
import { motion } from 'framer-motion';

interface VyronLogoProps {
  size?: number;
  showWordmark?: boolean;
  showTagline?: boolean;
  animated?: boolean;
  className?: string;
}

export const VyronLogo: React.FC<VyronLogoProps> = ({
  size = 38,
  showWordmark = true,
  showTagline = false,
  animated = true,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <motion.div
        className="relative flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
        whileHover={animated ? { scale: 1.06, rotate: 2 } : undefined}
        transition={{ type: 'spring', stiffness: 360, damping: 22 }}
      >
        {/* Ambient radial halo */}
        <div
          className="absolute inset-0 rounded-2xl blur-md opacity-60 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(124,58,237,0.65) 0%, rgba(6,182,212,0.35) 65%, transparent 100%)',
          }}
        />
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="relative z-10 drop-shadow-[0_0_12px_rgba(124,58,237,0.5)]"
          aria-label="VYRON Emblem"
        >
          <defs>
            <linearGradient id="vyron-core-grad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A855F7" />
              <stop offset="50%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#22D3EE" />
            </linearGradient>
            <linearGradient id="vyron-accent-grad" x1="56" y1="10" x2="12" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#EC4899" />
              <stop offset="50%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#06B6D4" />
            </linearGradient>
          </defs>

          {/* Outer hexagonal quantum ring */}
          <motion.path
            d="M32 4L55.5 17.5V46.5L32 60L8.5 46.5V17.5L32 4Z"
            stroke="url(#vyron-core-grad)"
            strokeWidth="2.4"
            strokeLinejoin="round"
            fill="rgba(15, 20, 44, 0.35)"
            initial={animated ? { pathLength: 0.2, opacity: 0.7 } : false}
            animate={animated ? { pathLength: 1, opacity: 1 } : undefined}
            transition={{ duration: 1.2, ease: 'easeOut' }}
          />

          {/* Orbital communication arc */}
          <motion.path
            d="M15 24C21 15 43 15 49 24"
            stroke="url(#vyron-accent-grad)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeDasharray="3 4"
            animate={animated ? { opacity: [0.45, 1, 0.45] } : undefined}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          />

          {/* Interwoven V-Nexus Signal Arms */}
          <motion.path
            d="M19 20L32 45L45 20"
            stroke="url(#vyron-core-grad)"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={animated ? { pathLength: 0 } : false}
            animate={animated ? { pathLength: 1 } : undefined}
            transition={{ duration: 0.9, ease: 'easeOut' }}
          />

          {/* Inner resonance spark */}
          <path
            d="M25.5 24L32 36.5L38.5 24"
            stroke="#22D3EE"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.9"
          />

          {/* Three connectivity nodes */}
          <circle cx="19" cy="20" r="3" fill="#A855F7" />
          <circle cx="45" cy="20" r="3" fill="#22D3EE" />
          <motion.circle
            cx="32"
            cy="45"
            r="3.4"
            fill="#EC4899"
            animate={animated ? { r: [3.2, 4.1, 3.2] } : undefined}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        </svg>
      </motion.div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="font-display font-bold tracking-[0.18em] text-lg sm:text-xl vyron-gradient-text">
            VYRON
          </span>
          {showTagline && (
            <span className="text-[10px] tracking-wider uppercase text-vyron-textMuted mt-1">
              Where Every Connection Comes Alive
            </span>
          )}
        </div>
      )}
    </div>
  );
};
