import { describe, it, expect } from 'vitest';
import { getPublicGalleryUrl } from '@kits-eos/shared';

describe('StudentGalleryView Route & Navigation', () => {
  const validUuid = '5f542fd8-af2c-49f4-b540-fd53ff04d4ef';
  const invalidUuid = 'not-a-valid-uuid-123';
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  describe('UUID Format Validation', () => {
    it('correctly validates a genuine RFC 4122 UUID', () => {
      expect(uuidRegex.test(validUuid)).toBe(true);
    });

    it('rejects malformed identifiers, preventing SQL/RPC errors', () => {
      expect(uuidRegex.test(invalidUuid)).toBe(false);
      expect(uuidRegex.test('')).toBe(false);
      expect(uuidRegex.test('12345')).toBe(false);
      expect(uuidRegex.test('../admin')).toBe(false);
    });
  });

  describe('Public View URL Resolution from Admin Context', () => {
    it('constructs correct localhost:5174 URL for local development', () => {
      const url = getPublicGalleryUrl(validUuid, { rawBaseUrl: 'http://localhost:5174' });
      expect(url).toBe('http://localhost:5174/gallery/5f542fd8-af2c-49f4-b540-fd53ff04d4ef');
    });

    it('constructs correct production URL pointing strictly to public student domain', () => {
      const url = getPublicGalleryUrl(validUuid, { rawBaseUrl: 'https://kits-akshar-eos.web.app' });
      expect(url).toBe('https://kits-akshar-eos.web.app/gallery/5f542fd8-af2c-49f4-b540-fd53ff04d4ef');
      expect(url).not.toContain('kitsakshar-eos-central');
      expect(url).not.toContain(':5173');
    });

    it('preserves the exact gallery UUID in the route parameter', () => {
      const url = getPublicGalleryUrl(validUuid, { rawBaseUrl: 'https://kits-akshar-eos.web.app' });
      const parts = url.split('/gallery/');
      expect(parts[1]).toBe(validUuid);
    });
  });
});
