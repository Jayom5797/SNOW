'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export type OrbState =
  | 'idle'
  | 'analyzing'
  | 'planning'
  | 'voicing'
  | 'rendering'
  | 'muxing'
  | 'done'
  | 'error';

const STATE_PALETTES: Record<OrbState, [string, string, string]> = {
  idle: ['#3ab7c0', '#64748b', '#94a3b8'],
  analyzing: ['#38bdf8', '#22d3ee', '#0ea5e9'],
  planning: ['#2dd4bf', '#3ab7c0', '#6366f1'],
  voicing: ['#f59e0b', '#fb923c', '#3ab7c0'],
  rendering: ['#3ab7c0', '#5bc092', '#87e3e7'],
  muxing: ['#60a5fa', '#3ab7c0', '#a5b4fc'],
  done: ['#5bc092', '#34d399', '#3ab7c0'],
  error: ['#e2746c', '#f97316', '#991b1b'],
};

const STATE_SPEED: Record<OrbState, number> = {
  idle: 0.45,
  analyzing: 1.8,
  planning: 1.4,
  voicing: 1.6,
  rendering: 2.3,
  muxing: 2.0,
  done: 0.5,
  error: 0.3,
};

/**
 * Animated status orb inspired by libraries.dev/orbs.
 * Visually communicates live pipeline state without heavy dependencies.
 */
export function ThinkingOrb({
  state = 'idle',
  size = 32,
  className,
}: {
  state?: OrbState;
  size?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    const start = performance.now();
    const [c1, c2, c3] = STATE_PALETTES[state];
    const speed = STATE_SPEED[state];

    const render = (now: number) => {
      const t = ((now - start) / 1000) * speed;
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const r = size * 0.42;

      // Soft outer halo
      const halo = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.15);
      halo.addColorStop(0, `${c1}55`);
      halo.addColorStop(1, `${c1}00`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Core clipped sphere
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#0c1218';
      ctx.fillRect(0, 0, size, size);

      const blobs = [
        { x: cx + Math.cos(t * 1.1) * r * 0.36, y: cy + Math.sin(t * 0.9) * r * 0.36, c: c1, rad: r * 0.85 },
        { x: cx + Math.cos(t * 0.8 + 2.1) * r * 0.4, y: cy + Math.sin(t * 1.2 + 1.4) * r * 0.35, c: c2, rad: r * 0.78 },
        { x: cx + Math.cos(t * 1.4 + 4.2) * r * 0.28, y: cy + Math.sin(t * 1.0 + 3.8) * r * 0.38, c: c3, rad: r * 0.68 },
      ];

      ctx.globalCompositeOperation = 'screen';
      for (const b of blobs) {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.rad);
        g.addColorStop(0, `${b.c}e6`);
        g.addColorStop(1, `${b.c}00`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Crisp specular ring
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size, state]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className={cn('shrink-0 rounded-full', className)}
    />
  );
}
