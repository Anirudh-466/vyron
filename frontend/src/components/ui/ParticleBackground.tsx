import React, { useEffect, useRef } from 'react';
import { useTheme } from '@/contexts/ThemeContext';

interface ParticleBackgroundProps {
  density?: number;
  className?: string;
}

export const ParticleBackground: React.FC<ParticleBackgroundProps> = ({
  density = 36,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const colors =
      theme === 'void'
        ? ['rgba(168,85,247,0.45)', 'rgba(59,130,246,0.45)', 'rgba(34,211,238,0.4)', 'rgba(236,72,153,0.32)']
        : ['rgba(124,58,237,0.22)', 'rgba(14,165,233,0.25)', 'rgba(6,182,212,0.22)', 'rgba(219,39,119,0.18)'];

    const particles = Array.from({ length: density }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.35,
      vy: (Math.random() - 0.5) * 0.35,
      r: Math.random() * 2 + 1,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle =
              theme === 'void'
                ? `rgba(124, 58, 237, ${(1 - dist / 130) * 0.14})`
                : `rgba(59, 130, 246, ${(1 - dist / 130) * 0.1})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }
      animId = requestAnimationFrame(render);
    };

    render();
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
    };
  }, [density, theme]);

  return (
    <div className={`fixed inset-0 pointer-events-none overflow-hidden z-0 ${className}`}>
      {/* Ambient nebula / aurora glows */}
      <div
        className={`absolute -top-40 -left-32 w-[540px] h-[540px] rounded-full blur-[130px] transition-opacity duration-500 ${
          theme === 'void' ? 'bg-purple-600/20' : 'bg-indigo-400/20'
        }`}
      />
      <div
        className={`absolute top-1/3 -right-32 w-[480px] h-[480px] rounded-full blur-[130px] transition-opacity duration-500 ${
          theme === 'void' ? 'bg-cyan-500/15' : 'bg-sky-300/25'
        }`}
      />
      <div
        className={`absolute -bottom-40 left-1/3 w-[500px] h-[500px] rounded-full blur-[130px] transition-opacity duration-500 ${
          theme === 'void' ? 'bg-pink-500/10' : 'bg-pink-300/20'
        }`}
      />
      <canvas ref={canvasRef} className="w-full h-full opacity-80" />
    </div>
  );
};
