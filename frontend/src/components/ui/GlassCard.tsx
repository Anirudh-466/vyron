import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';

interface GlassCardProps extends HTMLMotionProps<'div'> {
  hoverable?: boolean;
  glow?: boolean;
  children: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  hoverable = false,
  glow = false,
  className = '',
  children,
  ...props
}) => {
  return (
    <motion.div
      className={`vyron-glass rounded-2xl ${
        hoverable ? 'vyron-glass-hover transition-all duration-200' : ''
      } ${glow ? 'vyron-gradient-border shadow-glow' : ''} ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
};
