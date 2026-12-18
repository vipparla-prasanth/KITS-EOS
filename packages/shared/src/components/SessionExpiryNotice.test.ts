import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('SessionExpiryNotice Component Invariants & Visibility', () => {
  const componentPath = path.resolve(__dirname, './SessionExpiryNotice.tsx');
  const sourceCode = fs.readFileSync(componentPath, 'utf8');

  describe('Container & Glassmorphism Properties', () => {
    it('uses a strong frosted-glass background with high opacity (rgba(255, 255, 255, 0.94))', () => {
      expect(sourceCode).toContain("backgroundColor: 'rgba(255, 255, 255, 0.94)'");
    });

    it('applies backdrop-filter blur(16px) for premium glass effect', () => {
      expect(sourceCode).toContain("backdropFilter: 'blur(16px)'");
      expect(sourceCode).toContain("WebkitBackdropFilter: 'blur(16px)'");
    });

    it('has a subtle, clearly visible warning-tinted border', () => {
      expect(sourceCode).toContain("border: '1px solid rgba(245, 158, 11, 0.35)'");
    });

    it('establishes depth with a soft layered shadow', () => {
      expect(sourceCode).toContain("boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04), 0 0 0 1px rgba(245, 158, 11, 0.15)'");
    });

    it('preserves rounded-2xl corners and high z-index', () => {
      expect(sourceCode).toContain('rounded-2xl');
      expect(sourceCode).toContain('z-50');
      expect(sourceCode).toContain('fixed top-4 right-4');
    });

    it('prevents horizontal overflow on mobile viewports with width constraints', () => {
      expect(sourceCode).toContain('w-[calc(100vw-2rem)]');
      expect(sourceCode).toContain('sm:w-full');
    });
  });

  describe('Heading & Typography Contrast', () => {
    it('renders SESSION EXPIRING SOON in strong amber warning color with font-black weight', () => {
      expect(sourceCode).toContain('SESSION EXPIRING SOON');
      expect(sourceCode).toContain("color: '#B45309'");
      expect(sourceCode).toContain('font-black uppercase tracking-wider');
    });

    it('renders description in dark, readable charcoal/slate text', () => {
      expect(sourceCode).toContain("color: '#0F172A'");
      expect(sourceCode).toContain('Your institutional session will expire in');
      expect(sourceCode).toContain('For institutional security, please complete and save any pending actions.');
    });

    it('does not use low-opacity or washed-out white text for body copy', () => {
      expect(sourceCode).not.toContain('text-amber-100/90');
      expect(sourceCode).not.toContain('text-white tabular-nums');
    });
  });

  describe('Countdown Badge & Warning Icon', () => {
    it('prominently highlights the countdown in a dedicated warning pill badge', () => {
      expect(sourceCode).toContain("backgroundColor: '#FEF3C7'");
      expect(sourceCode).toContain("color: '#92400E'");
      expect(sourceCode).toContain('{secondsRemaining}s');
      expect(sourceCode).toContain('tabular-nums');
    });

    it('renders the warning triangle icon inside an amber background box', () => {
      expect(sourceCode).toContain('d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"');
      expect(sourceCode).toContain("color: '#B45309'");
    });
  });

  describe('Restrained Entrance Animation', () => {
    it('uses a smooth fade-in with slight upward movement without bouncing', () => {
      expect(sourceCode).toContain('@keyframes sessionNoticeSlideUpFade');
      expect(sourceCode).toContain('transform: translateY(8px);');
      expect(sourceCode).toContain('transform: translateY(0);');
      expect(sourceCode).toContain("animation: 'sessionNoticeSlideUpFade 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards'");
    });
  });

  describe('Functional & Lifecycle Invariants', () => {
    it('subscribes to onSessionWarning and cleanly disposes on unmount', () => {
      expect(sourceCode).toContain('onSessionWarning');
      expect(sourceCode).toContain('unsubscribe()');
      expect(sourceCode).toContain('clearInterval(countdownInterval)');
    });

    it('contains no extend button or session extension controls', () => {
      expect(sourceCode).not.toContain('Extend Session');
      expect(sourceCode).not.toContain('Stay Logged In');
    });
  });
});
