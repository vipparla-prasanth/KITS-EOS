import { describe, it, expect } from 'vitest';
import { resolveGalleryImageUrl, validateGalleryImageFile } from './galleryService';

describe('Gallery Service Utilities', () => {
  describe('resolveGalleryImageUrl', () => {
    it('returns null for missing, null, or undefined values', () => {
      expect(resolveGalleryImageUrl(null)).toBeNull();
      expect(resolveGalleryImageUrl(undefined)).toBeNull();
      expect(resolveGalleryImageUrl('')).toBeNull();
      expect(resolveGalleryImageUrl('   ')).toBeNull();
    });

    it('returns fully-qualified external or local URLs as is', () => {
      expect(resolveGalleryImageUrl('https://cdn.example.com/photo.jpg')).toBe('https://cdn.example.com/photo.jpg');
      expect(resolveGalleryImageUrl('http://localhost:5173/test.png')).toBe('http://localhost:5173/test.png');
      expect(resolveGalleryImageUrl('blob:http://localhost:5173/uuid')).toBe('blob:http://localhost:5173/uuid');
      expect(resolveGalleryImageUrl('data:image/jpeg;base64,abc')).toBe('data:image/jpeg;base64,abc');
    });

    it('resolves Supabase storage paths using galleries bucket public URL', () => {
      const resolved = resolveGalleryImageUrl('gallery-123/img-1.jpg');
      expect(resolved).toBeTruthy();
      expect(resolved).toContain('/storage/v1/object/public/galleries/gallery-123/img-1.jpg');
    });

    it('cleans leading slashes from storage paths', () => {
      const resolved = resolveGalleryImageUrl('///gallery-123/img-2.webp');
      expect(resolved).toBeTruthy();
      expect(resolved).toContain('/storage/v1/object/public/galleries/gallery-123/img-2.webp');
      expect(resolved).not.toContain('///');
    });
  });

  describe('validateGalleryImageFile', () => {
    it('approves valid JPEG, PNG, and WebP files under 10MB', () => {
      const jpeg = new File(['fake-bytes'], 'photo.jpg', { type: 'image/jpeg' });
      expect(validateGalleryImageFile(jpeg)).toEqual({ valid: true });

      const png = new File(['fake-bytes'], 'diagram.png', { type: 'image/png' });
      expect(validateGalleryImageFile(png)).toEqual({ valid: true });

      const webp = new File(['fake-bytes'], 'banner.webp', { type: 'image/webp' });
      expect(validateGalleryImageFile(webp)).toEqual({ valid: true });
    });

    it('rejects unsupported file types with descriptive error', () => {
      const pdf = new File(['pdf-data'], 'document.pdf', { type: 'application/pdf' });
      const result = validateGalleryImageFile(pdf);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Unsupported file type');

      const text = new File(['text'], 'notes.txt', { type: 'text/plain' });
      expect(validateGalleryImageFile(text).valid).toBe(false);

      const emptyType = new File(['data'], 'unknown', { type: '' });
      const emptyRes = validateGalleryImageFile(emptyType);
      expect(emptyRes.valid).toBe(false);
      expect(emptyRes.error).toContain('Unsupported file type');
    });

    it('rejects files larger than 10MB', () => {
      const oversizedFile = new File([''], 'huge.jpg', { type: 'image/jpeg' });
      Object.defineProperty(oversizedFile, 'size', { value: 11 * 1024 * 1024 });
      const result = validateGalleryImageFile(oversizedFile);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('exceeds 10MB limit');
    });
  });
});
