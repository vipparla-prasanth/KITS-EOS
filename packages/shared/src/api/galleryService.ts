import { supabase } from './client';

export type GalleryStatus = 'draft' | 'published' | 'deleting';

export interface Gallery {
  id: string;
  title: string;
  description: string;
  cover_image_id: string | null;
  status: GalleryStatus;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  image_count?: number;
  cover_storage_path?: string | null;
  failed_cleanup_count?: number;
  cleanup_last_error?: string | null;
}

export interface GalleryImage {
  id: string;
  gallery_id: string;
  storage_path: string;
  original_filename: string | null;
  mime_type?: string | null;
  file_size?: number;
  display_order: number;
  created_at: string;
  is_cover?: boolean;
}

export interface GalleryWithImages extends Gallery {
  images: GalleryImage[];
}

export interface PublicGalleriesResponse {
  total: number;
  limit: number;
  offset: number;
  galleries: Gallery[];
}

export interface AdminGalleriesResponse {
  total: number;
  limit: number;
  offset: number;
  galleries: Gallery[];
}

export interface UploadProgressInfo {
  completed: number;
  total: number;
  currentFilename: string;
  percent: number;
}

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

/**
 * Resolves a gallery storage path or external URL to a public HTTPS image URL.
 */
export function resolveGalleryImageUrl(storagePath?: string | null): string | null {
  if (!storagePath || typeof storagePath !== 'string') {
    return null;
  }

  const trimmed = storagePath.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }

  const cleanPath = trimmed.replace(/^\/+/, '');
  try {
    const { data } = supabase.storage.from('galleries').getPublicUrl(cleanPath);
    return data?.publicUrl || null;
  } catch (err) {
    console.warn('[galleryService] Failed to resolve public URL for path:', cleanPath, err);
    return null;
  }
}

/**
 * Validates an image file before upload.
 */
export function validateGalleryImageFile(file: File): { valid: boolean; error?: string } {
  const mimeType = (file?.type || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    return {
      valid: false,
      error: `Unsupported file type: "${file?.type || 'unknown'}". Allowed formats: JPEG, PNG, WebP.`
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    const mbSize = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File size exceeds 10MB limit (${mbSize} MB).`
    };
  }

  return { valid: true };
}

/**
 * Fetches published galleries for public student viewing.
 */
export async function getPublicGalleries(params?: {
  limit?: number;
  offset?: number;
  search?: string;
  sort?: 'newest' | 'oldest';
}): Promise<PublicGalleriesResponse> {
  const { data, error } = await supabase.rpc('get_public_galleries', {
    p_limit: params?.limit ?? 20,
    p_offset: params?.offset ?? 0,
    p_search: params?.search ? params.search.trim() : null,
    p_sort: params?.sort ?? 'newest'
  });

  if (error) {
    console.error('[galleryService] get_public_galleries error:', error);
    throw new Error(error.message || 'Failed to fetch galleries.');
  }

  const raw = data || {
    total: 0,
    limit: params?.limit ?? 20,
    offset: params?.offset ?? 0,
    galleries: []
  };

  return {
    ...raw,
    galleries: Array.isArray(raw.galleries)
      ? raw.galleries.map((g: any) => ({
          ...g,
          status: (g?.status || 'published') as GalleryStatus
        }))
      : []
  };
}

/**
 * Fetches public details and all photographs for a single published gallery.
 */
export async function getPublicGalleryDetails(galleryId: string): Promise<GalleryWithImages | null> {
  if (!galleryId || typeof galleryId !== 'string') return null;

  const { data, error } = await supabase.rpc('get_public_gallery_details', {
    p_gallery_id: galleryId
  });

  if (error) {
    console.error('[galleryService] get_public_gallery_details error:', error);
    throw new Error(error.message || 'Failed to load gallery.');
  }

  if (!data) return null;

  return {
    ...data,
    status: (data.status || 'published') as GalleryStatus,
    images: Array.isArray(data.images) ? data.images : []
  };
}

/**
 * Admin: Authoritative fetch of gallery details and all associated photographs
 * regardless of publication status (draft, published, deleting).
 */
export async function adminGetGalleryDetails(galleryId: string): Promise<GalleryWithImages | null> {
  if (!galleryId || typeof galleryId !== 'string') return null;

  // 1. Try atomic admin RPC first
  const { data: rpcData, error: rpcError } = await supabase.rpc('admin_get_gallery_details', {
    p_gallery_id: galleryId
  });

  if (!rpcError && rpcData) {
    const raw = rpcData as any;
    const imageList: GalleryImage[] = (raw.images || []).map((img: any) => ({
      id: img.id,
      gallery_id: img.gallery_id,
      storage_path: img.storage_path,
      original_filename: img.original_filename || 'photograph',
      mime_type: img.mime_type || null,
      file_size: typeof img.file_size === 'number' ? img.file_size : undefined,
      display_order: typeof img.display_order === 'number' ? img.display_order : 1,
      created_at: img.created_at,
      is_cover: Boolean(img.is_cover)
    }));

    return {
      ...raw,
      status: (raw.status || 'draft') as GalleryStatus,
      images: imageList,
      image_count: imageList.length
    };
  }

  // 2. Direct table fallback via public.galleries and public.gallery_images
  const { data: gallery, error: galErr } = await supabase
    .from('galleries')
    .select('*')
    .eq('id', galleryId)
    .maybeSingle();

  if (galErr) {
    console.error('[galleryService] adminGetGalleryDetails gallery fetch error:', galErr);
    throw new Error(galErr.message || 'Failed to load gallery details.');
  }

  if (!gallery) {
    return null;
  }

  // Fetch all photographs for this gallery ordered by display_order ASC, created_at ASC
  const { data: images, error: imgErr } = await supabase
    .from('gallery_images')
    .select('*')
    .eq('gallery_id', galleryId)
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (imgErr) {
    console.error('[galleryService] adminGetGalleryDetails images fetch error:', imgErr);
    throw new Error(imgErr.message || 'Failed to load gallery photographs.');
  }

  const imageList: GalleryImage[] = (images || []).map((img) => ({
    id: img.id,
    gallery_id: img.gallery_id,
    storage_path: img.storage_path,
    original_filename: img.original_filename || 'photograph',
    mime_type: img.mime_type || null,
    file_size: typeof img.file_size === 'number' ? img.file_size : undefined,
    display_order: typeof img.display_order === 'number' ? img.display_order : 1,
    created_at: img.created_at,
    is_cover: img.id === gallery.cover_image_id
  }));

  return {
    ...gallery,
    status: (gallery.status || 'draft') as GalleryStatus,
    images: imageList,
    image_count: imageList.length
  };
}

/**
 * Admin: Fetches all galleries (draft, published, deleting) for dashboard.
 */
export async function adminGetGalleries(params?: {
  limit?: number;
  offset?: number;
  search?: string;
  sort?: 'newest' | 'oldest';
}): Promise<AdminGalleriesResponse> {
  const { data, error } = await supabase.rpc('admin_get_galleries', {
    p_limit: params?.limit ?? 50,
    p_offset: params?.offset ?? 0,
    p_search: params?.search ? params.search.trim() : null,
    p_sort: params?.sort ?? 'newest'
  });

  if (error) {
    console.error('[galleryService] admin_get_galleries error:', error);
    throw new Error(error.message || 'Failed to load admin galleries.');
  }

  return (
    data || {
      total: 0,
      limit: params?.limit ?? 50,
      offset: params?.offset ?? 0,
      galleries: []
    }
  );
}

/**
 * Admin: Creates a new gallery record.
 */
export async function adminCreateGallery(
  title: string,
  description: string,
  status: 'draft' | 'published' = 'draft'
): Promise<Gallery> {
  const { data, error } = await supabase.rpc('admin_create_gallery', {
    p_title: title,
    p_description: description,
    p_status: status
  });

  if (error) {
    console.error('[galleryService] admin_create_gallery error:', error);
    throw new Error(error.message || 'Failed to create gallery.');
  }

  return data as Gallery;
}

/**
 * Admin: Uploads a batch of photographs with controlled concurrency (3 parallel uploads).
 */
export async function adminUploadGalleryImages(
  galleryId: string,
  files: File[],
  options?: {
    coverIndex?: number;
    publish?: boolean;
    concurrency?: number;
    onProgress?: (info: UploadProgressInfo) => void;
  }
): Promise<{ success: boolean; registeredCount: number; coverImageId: string | null }> {
  if (!files || files.length === 0) {
    return { success: true, registeredCount: 0, coverImageId: null };
  }

  const concurrency = options?.concurrency ?? 3;
  const total = files.length;
  let completed = 0;

  const uploadedRecords: Array<{
    storage_path: string;
    original_filename: string;
    mime_type: string;
    file_size: number;
    display_order: number;
  }> = [];

  const coverFile = options?.coverIndex !== undefined && options.coverIndex >= 0 && options.coverIndex < files.length
    ? files[options.coverIndex]
    : files[0];
  let coverStoragePath: string | null = null;

  // Controlled concurrency queue
  let currentIndex = 0;

  async function worker() {
    while (currentIndex < files.length) {
      const idx = currentIndex++;
      const file = files[idx];

      const validation = validateGalleryImageFile(file);
      if (!validation.valid) {
        throw new Error(`File "${file.name}": ${validation.error}`);
      }

      const ext = (file?.name || '').split('.').pop()?.toLowerCase() || 'jpg';
      const cleanExt = ext === 'jpeg' ? 'jpg' : ext;
      const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = `${galleryId}/${idx}_${uniqueSuffix}.${cleanExt}`;

      const { error: uploadError } = await supabase.storage
        .from('galleries')
        .upload(storagePath, file, {
          cacheControl: '31536000',
          upsert: false,
          contentType: file?.type || 'image/jpeg'
        });

      if (uploadError) {
        console.error(`[galleryService] Upload failed for ${file?.name}:`, uploadError);
        throw new Error(`Failed to upload "${file?.name || 'file'}": ${uploadError.message}`);
      }

      uploadedRecords.push({
        storage_path: storagePath,
        original_filename: file?.name || 'photograph',
        mime_type: file?.type || 'image/jpeg',
        file_size: typeof file?.size === 'number' ? file.size : 0,
        display_order: idx + 1
      });

      if (file === coverFile) {
        coverStoragePath = storagePath;
      }

      completed++;
      if (options?.onProgress) {
        options.onProgress({
          completed,
          total,
          currentFilename: file?.name || `photo_${idx + 1}`,
          percent: Math.round((completed / total) * 100)
        });
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, files.length) }, () => worker());
  await Promise.all(workers);

  // Register all successfully uploaded photographs in database via atomic RPC
  const { data: regResult, error: regError } = await supabase.rpc('admin_register_gallery_images', {
    p_gallery_id: galleryId,
    p_images: uploadedRecords,
    p_cover_storage_path: coverStoragePath,
    p_publish: options?.publish ?? true
  });

  if (regError) {
    console.error('[galleryService] admin_register_gallery_images error:', regError);
    throw new Error(regError.message || 'Failed to register images in gallery.');
  }

  return {
    success: true,
    registeredCount: regResult?.registered_count ?? uploadedRecords.length,
    coverImageId: regResult?.cover_image_id ?? null
  };
}

/**
 * Admin: Updates gallery details (title, description, cover image, status).
 */
export async function adminUpdateGalleryDetails(
  galleryId: string,
  updates: {
    title: string;
    description: string;
    coverImageId?: string | null;
    status?: 'draft' | 'published';
  }
): Promise<Gallery> {
  const { data, error } = await supabase.rpc('admin_update_gallery', {
    p_gallery_id: galleryId,
    p_title: updates.title,
    p_description: updates.description,
    p_cover_image_id: updates.coverImageId ?? null,
    p_status: updates.status ?? null
  });

  if (error) {
    console.error('[galleryService] admin_update_gallery error:', error);
    throw new Error(error.message || 'Failed to update gallery.');
  }

  return data as Gallery;
}

/**
 * Admin: Reorders photographs in a gallery.
 */
export async function adminReorderGalleryImages(
  galleryId: string,
  orders: Array<{ id: string; display_order: number }>
): Promise<boolean> {
  const { data, error } = await supabase.rpc('admin_reorder_gallery_images', {
    p_gallery_id: galleryId,
    p_image_orders: orders
  });

  if (error) {
    console.error('[galleryService] admin_reorder_gallery_images error:', error);
    throw new Error(error.message || 'Failed to reorder images.');
  }

  return Boolean(data?.success);
}

/**
 * Admin: Deletes a single photograph (Storage + DB record).
 */
export async function adminDeleteGalleryImage(
  imageId: string
): Promise<{ success: boolean; newCoverImageId?: string | null }> {
  // 1. Prepare: fetch storage path and verify existence
  const { data: prepData, error: prepError } = await supabase.rpc('admin_prepare_delete_gallery_image', {
    p_image_id: imageId
  });

  if (prepError) {
    console.error('[galleryService] admin_prepare_delete_gallery_image error:', prepError);
    throw new Error(prepError.message || 'Failed to prepare image deletion.');
  }

  const storagePath = prepData?.storage_path;
  if (storagePath) {
    // 2. Remove physical object from Supabase Storage
    const { error: storageError } = await supabase.storage.from('galleries').remove([storagePath]);
    if (storageError) {
      console.warn('[galleryService] Storage removal warning for single image:', storageError);
      // Proceed to remove DB record if storage object was already missing
    }
  }

  // 3. Complete database deletion
  const { data: compData, error: compError } = await supabase.rpc('admin_complete_delete_gallery_image', {
    p_image_id: imageId
  });

  if (compError) {
    console.error('[galleryService] admin_complete_delete_gallery_image error:', compError);
    throw new Error(compError.message || 'Failed to delete image record.');
  }

  return {
    success: true,
    newCoverImageId: compData?.new_cover_image_id ?? null
  };
}

/**
 * Admin: Permanently deletes a gallery and all associated Supabase Storage objects.
 * Implements reliable 2-phase cleanup with idempotency and retry capability.
 */
export async function adminDeleteGallery(
  galleryId: string
): Promise<{ success: boolean; title?: string }> {
  // 1. Phase 1: Mark gallery as 'deleting' and retrieve all storage paths
  const { data: prepData, error: prepError } = await supabase.rpc('admin_prepare_delete_gallery', {
    p_gallery_id: galleryId
  });

  if (prepError) {
    console.error('[galleryService] admin_prepare_delete_gallery error:', prepError);
    throw new Error(prepError.message || 'Failed to initiate gallery deletion.');
  }

  if (prepData?.already_deleted) {
    return { success: true };
  }

  const storagePaths: string[] = Array.isArray(prepData?.storage_paths) ? prepData.storage_paths : [];
  const galleryTitle = prepData?.title || 'Gallery';

  // 2. Phase 2: Remove all associated storage objects from bucket 'galleries'
  if (storagePaths.length > 0) {
    const { error: storageError } = await supabase.storage.from('galleries').remove(storagePaths);

    if (storageError) {
      console.error('[galleryService] Supabase storage deletion failed:', storageError);
      // Record failure on gallery record so it can be retried and tracked
      await supabase.rpc('admin_record_gallery_cleanup_failure', {
        p_gallery_id: galleryId,
        p_failed_paths: storagePaths,
        p_error_message: storageError.message || 'Cloud storage object removal failed.'
      });

      throw new Error(
        `Cloud storage cleanup failed: ${storageError.message}. The gallery has been hidden from public access and marked for cleanup retry.`
      );
    }
  }

  // 3. Phase 3: Finalize permanent deletion in PostgreSQL
  const { data: compData, error: compError } = await supabase.rpc('admin_complete_delete_gallery', {
    p_gallery_id: galleryId
  });

  if (compError) {
    console.error('[galleryService] admin_complete_delete_gallery error:', compError);
    throw new Error(compError.message || 'Failed to complete database deletion.');
  }

  return {
    success: true,
    title: compData?.title || galleryTitle
  };
}

/**
 * Admin: Retries cleaning up orphaned storage objects for a gallery stuck in 'deleting'.
 */
export async function adminRetryGalleryCleanup(galleryId: string): Promise<boolean> {
  const result = await adminDeleteGallery(galleryId);
  return result.success;
}
