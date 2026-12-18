import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolveGalleryImageUrl,
  validateGalleryImageFile,
  getPublicGalleries,
  getPublicGalleryDetails,
  adminGetGalleryDetails,
  adminCreateGallery,
  adminUpdateGalleryDetails,
  adminDeleteGallery,
  adminDeleteGalleryImage,
  adminReorderGalleryImages,
  adminRetryGalleryCleanup
} from './galleryService';
import { supabase } from './client';

describe('Complete Gallery Management Workflow & Security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. URL Resolution & Validation Boundaries', () => {
    it('safely handles empty, malformed, or relative paths', () => {
      expect(resolveGalleryImageUrl(null)).toBeNull();
      expect(resolveGalleryImageUrl('')).toBeNull();
      expect(resolveGalleryImageUrl('   ')).toBeNull();

      const resolved = resolveGalleryImageUrl('events/2026/img1.webp');
      expect(resolved).toContain('/storage/v1/object/public/galleries/events/2026/img1.webp');
    });

    it('enforces MIME type and 10MB file size ceiling', () => {
      const validWebP = new File(['123'], 'test.webp', { type: 'image/webp' });
      expect(validateGalleryImageFile(validWebP).valid).toBe(true);

      const invalidExe = new File(['bad'], 'exploit.exe', { type: 'application/x-msdownload' });
      expect(validateGalleryImageFile(invalidExe).valid).toBe(false);

      const hugeFile = new File(['huge'], 'giant.jpg', { type: 'image/jpeg' });
      Object.defineProperty(hugeFile, 'size', { value: 12 * 1024 * 1024 });
      expect(validateGalleryImageFile(hugeFile).valid).toBe(false);
    });
  });

  describe('2. Public Student Access & Strict Status Isolation', () => {
    it('invokes get_public_galleries with search and sort params', async () => {
      const mockRpc = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          total: 2,
          limit: 20,
          offset: 0,
          galleries: [
            {
              id: 'gal-1',
              title: 'Symposium 2026',
              description: 'Campus symposium highlights',
              status: 'published',
              image_count: 12,
              cover_storage_path: 'gal-1/cover.jpg',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            }
          ]
        },
        error: null
      } as any);

      const result = await getPublicGalleries({ search: 'Symposium', sort: 'newest' });
      expect(mockRpc).toHaveBeenCalledWith('get_public_galleries', {
        p_limit: 20,
        p_offset: 0,
        p_search: 'Symposium',
        p_sort: 'newest'
      });
      expect(result.galleries.length).toBe(1);
      expect(result.galleries[0].title).toBe('Symposium 2026');
    });

    it('retrieves detailed photographs for published gallery', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          id: 'gal-1',
          title: 'Symposium 2026',
          description: 'Highlights',
          images: [
            {
              id: 'img-1',
              gallery_id: 'gal-1',
              storage_path: 'gal-1/1.jpg',
              display_order: 1,
              is_cover: true
            },
            {
              id: 'img-2',
              gallery_id: 'gal-1',
              storage_path: 'gal-1/2.jpg',
              display_order: 2,
              is_cover: false
            }
          ],
          image_count: 2
        },
        error: null
      } as any);

      const details = await getPublicGalleryDetails('gal-1');
      expect(details).toBeTruthy();
      expect(details?.images.length).toBe(2);
      expect(details?.images[0].is_cover).toBe(true);
    });
  });

  describe('3. Admin Creation & Modification Lifecycle', () => {
    it('creates a new gallery in draft or published status', async () => {
      const mockRpc = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          id: 'gal-new',
          title: 'Sports Day 2026',
          description: 'Athletics meet and medals ceremony',
          status: 'draft',
          cover_image_id: null
        },
        error: null
      } as any);

      const created = await adminCreateGallery('Sports Day 2026', 'Athletics meet and medals ceremony', 'draft');
      expect(mockRpc).toHaveBeenCalledWith('admin_create_gallery', {
        p_title: 'Sports Day 2026',
        p_description: 'Athletics meet and medals ceremony',
        p_status: 'draft'
      });
      expect(created.id).toBe('gal-new');
    });

    it('updates title, description and cover photograph', async () => {
      const mockRpc = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          id: 'gal-1',
          title: 'Sports Day 2026 Updated',
          description: 'Updated description',
          cover_image_id: 'img-2'
        },
        error: null
      } as any);

      const updated = await adminUpdateGalleryDetails('gal-1', {
        title: 'Sports Day 2026 Updated',
        description: 'Updated description',
        coverImageId: 'img-2'
      });

      expect(mockRpc).toHaveBeenCalledWith('admin_update_gallery', {
        p_gallery_id: 'gal-1',
        p_title: 'Sports Day 2026 Updated',
        p_description: 'Updated description',
        p_cover_image_id: 'img-2',
        p_status: null
      });
      expect(updated.cover_image_id).toBe('img-2');
    });

    it('reorders photographs with display_order persistence', async () => {
      const mockRpc = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true, gallery_id: 'gal-1' },
        error: null
      } as any);

      const success = await adminReorderGalleryImages('gal-1', [
        { id: 'img-2', display_order: 1 },
        { id: 'img-1', display_order: 2 }
      ]);

      expect(mockRpc).toHaveBeenCalledWith('admin_reorder_gallery_images', {
        p_gallery_id: 'gal-1',
        p_image_orders: [
          { id: 'img-2', display_order: 1 },
          { id: 'img-1', display_order: 2 }
        ]
      });
      expect(success).toBe(true);
    });
  });

  describe('4. Permanent Deletion & Reliable Cleanup Outbox', () => {
    it('executes 2-phase deletion: marks deleting, cleans storage, removes database records', async () => {
      // 1. Prepare deletion RPC returns associated storage paths
      vi.spyOn(supabase, 'rpc')
        .mockResolvedValueOnce({
          data: {
            success: true,
            gallery_id: 'gal-1',
            title: 'Symposium',
            storage_paths: ['gal-1/photo1.jpg', 'gal-1/photo2.webp']
          },
          error: null
        } as any)
        .mockResolvedValueOnce({
          data: { success: true, deleted_gallery_id: 'gal-1', title: 'Symposium' },
          error: null
        } as any);

      // 2. Mock storage removal
      const mockRemove = vi.fn().mockResolvedValueOnce({ data: [], error: null });
      vi.spyOn(supabase.storage, 'from').mockReturnValue({
        remove: mockRemove
      } as any);

      const result = await adminDeleteGallery('gal-1');
      expect(mockRemove).toHaveBeenCalledWith(['gal-1/photo1.jpg', 'gal-1/photo2.webp']);
      expect(result.success).toBe(true);
    });

    it('does NOT report success if storage cleanup encounters an error, tracking uncleaned paths', async () => {
      // 1. Prepare deletion returns paths
      vi.spyOn(supabase, 'rpc')
        .mockResolvedValueOnce({
          data: {
            success: true,
            gallery_id: 'gal-1',
            title: 'Symposium',
            storage_paths: ['gal-1/photo1.jpg']
          },
          error: null
        } as any)
        .mockResolvedValueOnce({
          data: { success: true, tracked_uncleaned_count: 1 },
          error: null
        } as any);

      // 2. Storage removal fails
      const mockRemove = vi.fn().mockResolvedValueOnce({
        data: null,
        error: { message: 'Network timeout while deleting cloud storage assets' }
      });
      vi.spyOn(supabase.storage, 'from').mockReturnValue({
        remove: mockRemove
      } as any);

      await expect(adminDeleteGallery('gal-1')).rejects.toThrow(
        /Cloud storage cleanup failed/
      );
    });

    it('safely deletes single image and delegates cover re-assignment to backend RPC', async () => {
      vi.spyOn(supabase, 'rpc')
        .mockResolvedValueOnce({
          data: {
            image_id: 'img-1',
            gallery_id: 'gal-1',
            storage_path: 'gal-1/img-1.jpg',
            was_cover: true
          },
          error: null
        } as any)
        .mockResolvedValueOnce({
          data: {
            success: true,
            deleted_image_id: 'img-1',
            new_cover_image_id: 'img-2'
          },
          error: null
        } as any);

      const mockRemove = vi.fn().mockResolvedValueOnce({ data: [], error: null });
      vi.spyOn(supabase.storage, 'from').mockReturnValue({
        remove: mockRemove
      } as any);

      const result = await adminDeleteGalleryImage('img-1');
      expect(mockRemove).toHaveBeenCalledWith(['gal-1/img-1.jpg']);
      expect(result.newCoverImageId).toBe('img-2');
    });

    it('adminGetGalleryDetails loads gallery header and ordered images directly', async () => {
      const mockGallerySelect = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: 'gal-draft-1',
              title: 'Draft Fest',
              description: 'Upcoming fest',
              status: 'draft',
              cover_image_id: 'img-1',
              created_at: '2026-11-23T10:00:00Z',
              updated_at: '2026-11-23T10:00:00Z'
            },
            error: null
          })
        })
      });

      const mockImagesSelect = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          order: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'img-1',
                  gallery_id: 'gal-draft-1',
                  storage_path: 'gal-draft-1/1.jpg',
                  original_filename: 'Fest Banner.jpg',
                  mime_type: 'image/jpeg',
                  file_size: 500000,
                  display_order: 1,
                  created_at: '2026-11-23T10:00:00Z'
                }
              ],
              error: null
            })
          })
        })
      });

      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'galleries') {
          return { select: mockGallerySelect } as any;
        }
        if (table === 'gallery_images') {
          return { select: mockImagesSelect } as any;
        }
        return {} as any;
      });

      const details = await adminGetGalleryDetails('gal-draft-1');
      expect(details).toBeTruthy();
      expect(details?.status).toBe('draft');
      expect(details?.images.length).toBe(1);
      expect(details?.images[0].is_cover).toBe(true);
    });
  });
});
