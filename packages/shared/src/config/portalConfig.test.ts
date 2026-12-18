import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  isValidUrl,
  resolvePublicPortalUrl,
  getPublicGalleryUrl,
  DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL,
  DEFAULT_DEV_PUBLIC_PORTAL_URL
} from './portalConfig';

describe('portalConfig', () => {
  const originalEnv = process.env.VITE_PUBLIC_PORTAL_URL;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAppEnv = process.env.VITE_APP_ENV;

  beforeEach(() => {
    delete process.env.VITE_PUBLIC_PORTAL_URL;
    delete process.env.VITE_APP_ENV;
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.VITE_PUBLIC_PORTAL_URL = originalEnv;
    } else {
      delete process.env.VITE_PUBLIC_PORTAL_URL;
    }
    if (originalNodeEnv !== undefined) {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalAppEnv !== undefined) {
      process.env.VITE_APP_ENV = originalAppEnv;
    } else {
      delete process.env.VITE_APP_ENV;
    }
  });

  describe('isValidUrl', () => {
    it('validates http and https URLs correctly', () => {
      expect(isValidUrl('http://localhost:5174')).toBe(true);
      expect(isValidUrl('https://kits-akshar-eos.web.app')).toBe(true);
      expect(isValidUrl('https://kits-akshar-eos.firebaseapp.com')).toBe(true);
    });

    it('rejects invalid or relative URLs', () => {
      expect(isValidUrl('')).toBe(false);
      expect(isValidUrl('/gallery/123')).toBe(false);
      expect(isValidUrl('javascript:alert(1)')).toBe(false);
      expect(isValidUrl('ftp://example.com')).toBe(false);
      expect(isValidUrl('invalid-url')).toBe(false);
    });
  });

  describe('resolvePublicPortalUrl', () => {
    it('uses rawUrl when provided', () => {
      const url = resolvePublicPortalUrl({ rawUrl: 'http://localhost:5174/' });
      expect(url).toBe('http://localhost:5174');
    });

    it('uses process.env.VITE_PUBLIC_PORTAL_URL when set', () => {
      process.env.VITE_PUBLIC_PORTAL_URL = 'https://custom-portal.web.app/';
      expect(resolvePublicPortalUrl()).toBe('https://custom-portal.web.app');
    });

    it('throws when VITE_PUBLIC_PORTAL_URL is an invalid URL', () => {
      expect(() => {
        resolvePublicPortalUrl({ rawUrl: 'not_a_valid_url' });
      }).toThrow(/FATAL: Invalid VITE_PUBLIC_PORTAL_URL format/);
    });

    it('defaults to dev URL in development mode when unconfigured', () => {
      expect(resolvePublicPortalUrl({ mode: 'development' })).toBe(DEFAULT_DEV_PUBLIC_PORTAL_URL);
    });

    it('defaults to prod URL in production mode when unconfigured', () => {
      expect(resolvePublicPortalUrl({ mode: 'production' })).toBe(DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL);
      expect(resolvePublicPortalUrl({ appEnv: 'production' })).toBe(DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL);
    });

    it('throws in strict mode when unconfigured', () => {
      expect(() => {
        resolvePublicPortalUrl({ strict: true });
      }).toThrow(/FATAL: VITE_PUBLIC_PORTAL_URL is missing/);
    });
  });

  describe('getPublicGalleryUrl', () => {
    it('constructs correct public gallery URL with UUID', () => {
      const uuid = '5f542fd8-af2c-49f4-b540-fd53ff04d4ef';
      const result = getPublicGalleryUrl(uuid, { rawBaseUrl: 'http://localhost:5174' });
      expect(result).toBe('http://localhost:5174/gallery/5f542fd8-af2c-49f4-b540-fd53ff04d4ef');
    });

    it('constructs correct production gallery URL', () => {
      const uuid = '5f542fd8-af2c-49f4-b540-fd53ff04d4ef';
      const result = getPublicGalleryUrl(uuid, { rawBaseUrl: 'https://kits-akshar-eos.web.app' });
      expect(result).toBe('https://kits-akshar-eos.web.app/gallery/5f542fd8-af2c-49f4-b540-fd53ff04d4ef');
    });

    it('throws error if galleryId is missing or empty', () => {
      expect(() => getPublicGalleryUrl('')).toThrow(/requires a valid galleryId string/);
    });
  });
});
