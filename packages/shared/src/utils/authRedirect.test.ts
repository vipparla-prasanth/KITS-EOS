import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getDynamicOAuthRedirectUrl,
  isAllowedRedirectOrigin,
  sanitizeRedirectPath,
  APPROVED_REDIRECT_ORIGINS,
  DEFAULT_ADMIN_ORIGIN,
  DEFAULT_STUDENT_ORIGIN,
} from './authRedirect';

describe('authRedirect Utility', () => {
  describe('APPROVED_REDIRECT_ORIGINS', () => {
    it('includes localhost:5173 for admin-coordinator local dev', () => {
      expect(APPROVED_REDIRECT_ORIGINS).toContain('http://localhost:5173');
      expect(APPROVED_REDIRECT_ORIGINS).toContain('http://127.0.0.1:5173');
    });

    it('includes localhost:5174 for public-student local dev', () => {
      expect(APPROVED_REDIRECT_ORIGINS).toContain('http://localhost:5174');
      expect(APPROVED_REDIRECT_ORIGINS).toContain('http://127.0.0.1:5174');
    });

    it('includes production Firebase Hosting origins for both portals', () => {
      expect(APPROVED_REDIRECT_ORIGINS).toContain('https://kitsakshar-eos-central.web.app');
      expect(APPROVED_REDIRECT_ORIGINS).toContain('https://kits-akshar-eos.web.app');
    });
  });

  describe('isAllowedRedirectOrigin', () => {
    it('returns true for approved local and production origins', () => {
      expect(isAllowedRedirectOrigin('http://localhost:5173')).toBe(true);
      expect(isAllowedRedirectOrigin('http://localhost:5173/')).toBe(true);
      expect(isAllowedRedirectOrigin('http://localhost:5175')).toBe(true);
      expect(isAllowedRedirectOrigin('http://127.0.0.1:3000')).toBe(true);
      expect(isAllowedRedirectOrigin('https://kitsakshar-eos-central.web.app')).toBe(true);
    });

    it('returns false for unapproved external origins', () => {
      expect(isAllowedRedirectOrigin('http://evil.com')).toBe(false);
      expect(isAllowedRedirectOrigin('https://phishing-kits.web.app')).toBe(false);
      expect(isAllowedRedirectOrigin('')).toBe(false);
      expect(isAllowedRedirectOrigin(null as any)).toBe(false);
    });
  });

  describe('sanitizeRedirectPath', () => {
    it('ensures leading slash on relative path', () => {
      expect(sanitizeRedirectPath('admin')).toBe('/admin');
      expect(sanitizeRedirectPath('/admin')).toBe('/admin');
      expect(sanitizeRedirectPath('/auth/callback')).toBe('/auth/callback');
    });

    it('prevents protocol-relative open redirects by stripping leading double slashes', () => {
      expect(sanitizeRedirectPath('//attacker.com/evil')).toBe('/attacker.com/evil');
      expect(sanitizeRedirectPath('///evil.com')).toBe('/evil.com');
    });

    it('strips javascript: and data: schemes', () => {
      expect(sanitizeRedirectPath('javascript:alert(1)')).toBe('/alert(1)');
      expect(sanitizeRedirectPath('data:text/html,...')).toBe('/text/html,...');
    });

    it('strips absolute http/https URLs passed as targetPath', () => {
      expect(sanitizeRedirectPath('https://evil.com/admin')).toBe('/admin');
    });

    it('defaults to /admin for empty or invalid input', () => {
      expect(sanitizeRedirectPath('')).toBe('/admin');
      expect(sanitizeRedirectPath(null as any)).toBe('/admin');
    });
  });

  describe('getDynamicOAuthRedirectUrl', () => {
    const originalWindow = globalThis.window;

    afterEach(() => {
      globalThis.window = originalWindow;
    });

    it('constructs redirect on localhost:5173 when running on local admin-coordinator', () => {
      globalThis.window = {
        location: {
          origin: 'http://localhost:5173',
          protocol: 'http:',
          host: 'localhost:5173',
        },
      } as any;

      expect(getDynamicOAuthRedirectUrl('/admin')).toBe('http://localhost:5173/admin');
      expect(getDynamicOAuthRedirectUrl('/auth/callback')).toBe('http://localhost:5173/auth/callback');
    });

    it('preserves local development origin on alternate local dev ports', () => {
      globalThis.window = {
        location: {
          origin: 'http://localhost:5175',
          protocol: 'http:',
          host: 'localhost:5175',
        },
      } as any;

      expect(getDynamicOAuthRedirectUrl('/admin')).toBe('http://localhost:5175/admin');
      expect(
        getDynamicOAuthRedirectUrl({
          targetPath: '/auth/callback',
          appType: 'admin-coordinator',
        })
      ).toBe('http://localhost:5175/auth/callback');
    });

    it('constructs redirect on production admin origin when running on kitsakshar-eos-central.web.app', () => {
      globalThis.window = {
        location: {
          origin: 'https://kitsakshar-eos-central.web.app',
          protocol: 'https:',
          host: 'kitsakshar-eos-central.web.app',
        },
      } as any;

      expect(getDynamicOAuthRedirectUrl('/admin')).toBe('https://kitsakshar-eos-central.web.app/admin');
    });

    it('falls back to default admin origin if running on unapproved external origin', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      globalThis.window = {
        location: {
          origin: 'https://unauthorized-domain.com',
          protocol: 'https:',
          host: 'unauthorized-domain.com',
        },
      } as any;

      expect(getDynamicOAuthRedirectUrl('/admin')).toBe(`${DEFAULT_ADMIN_ORIGIN}/admin`);
      expect(warnSpy).toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('supports DynamicRedirectOptions object with custom targetPath', () => {
      globalThis.window = {
        location: {
          origin: 'http://localhost:5173',
          protocol: 'http:',
          host: 'localhost:5173',
        },
      } as any;

      expect(
        getDynamicOAuthRedirectUrl({
          targetPath: '/auth/callback',
          appType: 'admin-coordinator',
        })
      ).toBe('http://localhost:5173/auth/callback');
    });

    it('handles SSR / non-browser environment gracefully', () => {
      delete (globalThis as any).window;

      expect(getDynamicOAuthRedirectUrl('/admin')).toBe(`${DEFAULT_ADMIN_ORIGIN}/admin`);
      expect(
        getDynamicOAuthRedirectUrl({
          targetPath: '/dashboard',
          appType: 'public-student',
        })
      ).toBe(`${DEFAULT_STUDENT_ORIGIN}/dashboard`);
    });
  });
});
