/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="void"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        vyron: {
          bg: 'var(--vyron-bg)',
          surface: 'var(--vyron-surface)',
          surfaceHover: 'var(--vyron-surface-hover)',
          card: 'var(--vyron-card)',
          border: 'var(--vyron-border)',
          borderGlow: 'var(--vyron-border-glow)',
          text: 'var(--vyron-text)',
          textMuted: 'var(--vyron-text-muted)',
          purple: '#7c3aed',
          blue: '#3b82f6',
          cyan: '#06b6d4',
          pink: '#ec4899',
        },
      },
      boxShadow: {
        glow: '0 0 28px -6px rgba(124, 58, 237, 0.45), 0 0 14px -4px rgba(6, 182, 212, 0.3)',
        'glow-lg': '0 0 50px -10px rgba(124, 58, 237, 0.55), 0 0 24px -6px rgba(59, 130, 246, 0.35)',
        glass: '0 12px 40px -12px rgba(3, 7, 18, 0.55)',
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        float: 'float 6s ease-in-out infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
      },
    },
  },
  plugins: [],
};
