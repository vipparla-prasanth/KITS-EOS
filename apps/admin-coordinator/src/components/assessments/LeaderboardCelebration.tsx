import { useEffect, useRef, useState, useCallback } from 'react';

export interface LeaderboardCelebrationProps {
  /** Assessment or leaderboard identifier used to scope session persistence */
  assessmentId: string;
  /** Whether the leaderboard is officially revealed / finalized with active participants */
  isRevealed: boolean;
  /** Optional manual trigger count to replay celebration on demand */
  replayTrigger?: number;
  /** CSS class to apply to container */
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  angle: number;
  rotationSpeed: number;
  wobble: number;
  wobbleSpeed: number;
  type: 'confetti' | 'ribbon';
  ribbonLength?: number;
}

const CELEBRATION_COLORS = [
  '#FFD700', // Gold
  '#C8102E', // KITS Red
  '#10B981', // Emerald
  '#003366', // KITS Navy
  '#F59E0B', // Amber
  '#8B5CF6', // Purple
  '#06B6D4', // Cyan
  '#EC4899', // Pink
];

export function LeaderboardCelebration({
  assessmentId,
  isRevealed,
  replayTrigger = 0,
  className = '',
}: LeaderboardCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isActive, setIsActive] = useState(false);
  const prevReplayRef = useRef<number>(replayTrigger);

  // Check if system prefers reduced motion
  const prefersReducedMotion = useCallback(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  // Determine whether this celebration should fire
  useEffect(() => {
    if (!isRevealed || !assessmentId) return;
    if (prefersReducedMotion()) return;

    const storageKey = `kits_leaderboard_celebrated_${assessmentId}`;
    const alreadyCelebrated = sessionStorage.getItem(storageKey) === 'true';

    const isManualReplay = replayTrigger > 0 && replayTrigger !== prevReplayRef.current;
    prevReplayRef.current = replayTrigger;

    // Trigger celebration strictly on first genuine reveal or manual replay
    if (!alreadyCelebrated || isManualReplay) {
      if (!alreadyCelebrated) {
        try {
          sessionStorage.setItem(storageKey, 'true');
        } catch {
          // Ignore private browsing storage quota exceptions
        }
      }
      setIsActive(true);
    }
  }, [isRevealed, assessmentId, replayTrigger, prefersReducedMotion]);

  // Canvas Confetti & Ribbon Physics Simulation
  useEffect(() => {
    if (!isActive) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Scale canvas to device pixel ratio for sharp rendering
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || canvas.parentElement?.clientWidth || window.innerWidth;
    const height = rect.height || canvas.parentElement?.clientHeight || 400;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Create 55 celebratory confetti and streamer ribbon particles
    const particles: Particle[] = [];
    const count = 55;

    for (let i = 0; i < count; i++) {
      const isRibbon = i % 4 === 0;
      particles.push({
        x: Math.random() * width,
        y: -20 - Math.random() * 80,
        vx: (Math.random() - 0.5) * 4,
        vy: 2 + Math.random() * 3.5,
        size: isRibbon ? 6 + Math.random() * 4 : 5 + Math.random() * 5,
        color: CELEBRATION_COLORS[i % CELEBRATION_COLORS.length],
        angle: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.12,
        wobble: Math.random() * 10,
        wobbleSpeed: 0.05 + Math.random() * 0.05,
        type: isRibbon ? 'ribbon' : 'confetti',
        ribbonLength: isRibbon ? 16 + Math.random() * 12 : undefined,
      });
    }

    let animationFrameId: number;
    const startTime = performance.now();
    const DURATION_MS = 3800; // 3.8s celebration duration

    const render = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed > DURATION_MS) {
        setIsActive(false);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      // Fade out over the final 800ms
      const fadeProgress = elapsed > DURATION_MS - 800 ? (DURATION_MS - elapsed) / 800 : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, fadeProgress));

      for (const p of particles) {
        // Physics update
        p.x += p.vx + Math.sin(p.wobble) * 0.8;
        p.y += p.vy;
        p.angle += p.rotationSpeed;
        p.wobble += p.wobbleSpeed;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;

        if (p.type === 'confetti') {
          // Scaled rectangle confetti flake
          const scaleX = Math.abs(Math.cos(p.wobble));
          const radiusY = Math.max(0.1, p.size * 0.6 * scaleX);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, radiusY, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Curlicue celebratory ribbon streamer
          const length = p.ribbonLength || 20;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(
            Math.sin(p.wobble) * 8,
            length * 0.33,
            -Math.sin(p.wobble) * 8,
            length * 0.66,
            0,
            length
          );
          ctx.stroke();
        }

        ctx.restore();

        // Recycle particles if they fall out of view before celebration ends
        if (p.y > height + 30 && elapsed < DURATION_MS - 1000) {
          p.y = -20;
          p.x = Math.random() * width;
        }
      }

      ctx.globalAlpha = 1.0;
      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [isActive]);

  if (!isActive) return null;

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 z-30 w-full h-full overflow-hidden ${className}`}
      aria-hidden="true"
    />
  );
}

export default LeaderboardCelebration;
