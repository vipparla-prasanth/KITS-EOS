import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  UploadCloud,
  Star,
  Trash2,
  Edit2,
  Loader2,
  Image as ImageIcon,
  Save,
  Plus,
  AlertCircle,
  MoveLeft,
  MoveRight,
  ExternalLink,
  RefreshCw
} from 'lucide-react';
import {
  adminGetGalleryDetails,
  adminUpdateGalleryDetails,
  adminUploadGalleryImages,
  adminDeleteGalleryImage,
  adminReorderGalleryImages,
  resolveGalleryImageUrl,
  getPublicGalleryUrl,
  type GalleryWithImages,
  type GalleryImage,
  type UploadProgressInfo
} from '@kits-eos/shared';
import { GalleryDeleteModal } from '../../components/gallery/GalleryDeleteModal';

export function AdminGalleryDetails() {
  const { galleryId } = useParams<{ galleryId: string }>();
  const navigate = useNavigate();

  const [gallery, setGallery] = useState<GalleryWithImages | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit mode for title, description, and publication status
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<'draft' | 'published'>('draft');
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  // Add more photographs
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [isUploadingMore, setIsUploadingMore] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);

  // Reorder mode
  const [orderedImages, setOrderedImages] = useState<GalleryImage[]>([]);
  const [hasReorderChanges, setHasReorderChanges] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);

  // Deletion modal
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadGalleryData = async () => {
    if (!galleryId) return;
    try {
      setLoading(true);
      setError(null);

      // Authoritative admin fetch of gallery details and all photographs
      const details = await adminGetGalleryDetails(galleryId);
      if (!details) {
        setError('Gallery not found or has been deleted.');
        setGallery(null);
        return;
      }

      setGallery(details);
      setOrderedImages(Array.isArray(details.images) ? details.images : []);
      setEditTitle(details.title || '');
      setEditDesc(details.description || '');
      setEditStatus(details.status === 'published' ? 'published' : 'draft');
    } catch (err: any) {
      console.error('[AdminGalleryDetails] Error loading gallery:', err);
      setError(err?.message || 'Failed to load gallery details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGalleryData();
  }, [galleryId]);

  const handleSaveInfo = async () => {
    if (!gallery) return;
    const trimmedTitle = (editTitle || '').trim();
    const trimmedDesc = (editDesc || '').trim();

    if (!trimmedTitle || trimmedTitle.length < 2) {
      alert('Gallery title must be at least 2 characters.');
      return;
    }
    if (!trimmedDesc || trimmedDesc.length < 5) {
      alert('Gallery description must be at least 5 characters.');
      return;
    }

    try {
      setIsSavingInfo(true);
      const updated = await adminUpdateGalleryDetails(gallery.id, {
        title: trimmedTitle,
        description: trimmedDesc,
        coverImageId: gallery.cover_image_id,
        status: editStatus
      });
      setGallery((prev) =>
        prev
          ? {
              ...prev,
              ...updated,
              status: (updated.status || editStatus) as 'draft' | 'published' | 'deleting'
            }
          : null
      );
      setIsEditingInfo(false);
    } catch (err: any) {
      alert(`Failed to save details: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleSetCover = async (imageId: string) => {
    if (!gallery) return;
    try {
      await adminUpdateGalleryDetails(gallery.id, {
        title: gallery.title,
        description: gallery.description,
        coverImageId: imageId
      });
      setGallery((prev) =>
        prev
          ? {
              ...prev,
              cover_image_id: imageId,
              images: prev.images.map((img) => ({
                ...img,
                is_cover: img.id === imageId
              }))
            }
          : null
      );
      setOrderedImages((prev) =>
        prev.map((img) => ({
          ...img,
          is_cover: img.id === imageId
        }))
      );
    } catch (err: any) {
      alert(`Failed to update cover image: ${err?.message || 'Unknown error'}`);
    }
  };

  const handleDeleteImage = async (image: GalleryImage) => {
    if (!window.confirm(`Are you sure you want to remove this photograph (${image.original_filename || 'image'})? This will permanently delete it from cloud storage.`)) {
      return;
    }

    try {
      setDeletingImageId(image.id);
      const result = await adminDeleteGalleryImage(image.id);

      setOrderedImages((prev) => prev.filter((img) => img.id !== image.id));
      setGallery((prev) =>
        prev
          ? {
              ...prev,
              cover_image_id: result.newCoverImageId ?? (prev.cover_image_id === image.id ? null : prev.cover_image_id),
              image_count: Math.max((prev.image_count ?? 1) - 1, 0),
              images: prev.images.filter((img) => img.id !== image.id)
            }
          : null
      );
    } catch (err: any) {
      alert(`Failed to delete image: ${err?.message || 'Unknown error'}`);
    } finally {
      setDeletingImageId(null);
    }
  };

  const handleUploadMore = async () => {
    if (!gallery || newFiles.length === 0) return;

    try {
      setIsUploadingMore(true);
      await adminUploadGalleryImages(gallery.id, newFiles, {
        publish: true,
        concurrency: 3,
        onProgress: (info) => setUploadProgress(info)
      });

      setNewFiles([]);
      setIsAddOpen(false);
      setUploadProgress(null);
      await loadGalleryData();
    } catch (err: any) {
      alert(`Failed to upload additional photographs: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsUploadingMore(false);
    }
  };

  const handleMoveImage = (index: number, direction: 'left' | 'right') => {
    const targetIndex = direction === 'left' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= orderedImages.length) return;

    const updated = [...orderedImages];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);

    // Update display orders
    const reindexed = updated.map((img, idx) => ({
      ...img,
      display_order: idx + 1
    }));

    setOrderedImages(reindexed);
    setHasReorderChanges(true);
  };

  const handleSaveOrder = async () => {
    if (!gallery) return;
    try {
      setIsSavingOrder(true);
      const payload = orderedImages.map((img) => ({
        id: img.id,
        display_order: img.display_order
      }));
      await adminReorderGalleryImages(gallery.id, payload);
      setHasReorderChanges(false);
    } catch (err: any) {
      alert(`Failed to save photograph order: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsSavingOrder(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto space-y-6 pb-20 font-sans motion-safe:animate-pulse" role="status" aria-busy="true">
        {/* Top Navigation Skeleton */}
        <div className="flex items-center justify-between">
          <div className="h-9 w-36 bg-gray-200 rounded-xl" />
          <div className="flex gap-2">
            <div className="h-9 w-28 bg-gray-200 rounded-xl" />
            <div className="h-9 w-24 bg-gray-100 rounded-xl" />
          </div>
        </div>

        {/* Gallery Overview Banner Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="h-6 w-28 bg-red-100 rounded-full" />
            <div className="h-6 w-32 bg-gray-100 rounded-full" />
          </div>
          <div className="h-8 w-72 bg-gray-200 rounded-lg" />
          <div className="h-4 w-96 bg-gray-100 rounded" />
        </div>

        {/* Photos Grid Skeleton */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="aspect-4/3 bg-gray-200 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !gallery) {
    return (
      <div className="max-w-xl mx-auto p-8 bg-white rounded-3xl border border-gray-200 text-center space-y-4 my-8 shadow-2xs">
        <AlertCircle className="h-10 w-10 text-red-500 mx-auto" />
        <h3 className="text-lg font-black text-gray-900">Gallery Unavailable</h3>
        <p className="text-xs text-gray-600 font-medium leading-relaxed">{error || 'Unable to locate gallery.'}</p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={loadGalleryData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-kits-blue text-white text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Loading</span>
          </button>
          <Link
            to="/admin/gallery"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-700 hover:bg-gray-200 transition"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  const currentStatus = (gallery.status || 'draft').toLowerCase();

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16 font-sans">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-gray-200/90 shadow-2xs">
        <div className="flex items-center gap-3">
          <Link
            to="/admin/gallery"
            className="p-2 text-gray-500 hover:text-gray-900 rounded-xl hover:bg-gray-100 transition cursor-pointer"
            title="Back to Galleries"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`font-mono text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${
                  currentStatus === 'published'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : currentStatus === 'deleting'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {currentStatus.toUpperCase()}
              </span>
              <span className="text-xs text-gray-400 font-mono">
                {(orderedImages || []).length} Photographs
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight mt-0.5">
              {gallery.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          {(() => {
            let publicGalleryUrl: string | null = null;
            try {
              if (gallery?.id) {
                publicGalleryUrl = getPublicGalleryUrl(gallery.id);
              }
            } catch (err) {
              console.warn('[AdminGalleryDetails] Failed to resolve public gallery URL:', err);
            }

            if (!publicGalleryUrl) return null;

            return (
              <a
                href={publicGalleryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-kits-red hover:border-kits-red/30 transition shadow-2xs cursor-pointer"
                title={
                  currentStatus === 'published'
                    ? 'Open public gallery in Student Portal (new tab)'
                    : 'Draft gallery — will display as unavailable on Student Portal until published'
                }
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Public View</span>
              </a>
            );
          })()}

          <button
            type="button"
            onClick={() => setIsDeleteModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 text-xs font-bold text-red-600 hover:bg-red-50 transition cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Gallery Metadata & Edit Card */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-6 lg:p-8 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-4">
          <span className="text-xs font-black uppercase tracking-wider text-gray-500">
            Gallery Information
          </span>
          {!isEditingInfo ? (
            <button
              type="button"
              onClick={() => {
                setEditTitle(gallery.title || '');
                setEditDesc(gallery.description || '');
                setEditStatus(gallery.status === 'published' ? 'published' : 'draft');
                setIsEditingInfo(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-kits-blue hover:underline cursor-pointer"
            >
              <Edit2 className="h-3.5 w-3.5" />
              <span>Edit Details</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditTitle(gallery.title || '');
                  setEditDesc(gallery.description || '');
                  setEditStatus(gallery.status === 'published' ? 'published' : 'draft');
                  setIsEditingInfo(false);
                }}
                disabled={isSavingInfo}
                className="px-3 py-1 rounded-lg border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveInfo}
                disabled={isSavingInfo}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-kits-blue text-white text-xs font-bold shadow-xs hover:bg-blue-700 cursor-pointer disabled:opacity-50"
              >
                {isSavingInfo ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                <span>Save</span>
              </button>
            </div>
          )}
        </div>

        {!isEditingInfo ? (
          <div className="space-y-2">
            <h2 className="text-lg font-black text-gray-900">{gallery.title}</h2>
            <p className="text-xs sm:text-sm text-gray-600 leading-relaxed font-normal whitespace-pre-line">
              {gallery.description}
            </p>
            <div className="flex items-center gap-4 text-[11px] text-gray-400 font-medium pt-2">
              <span>
                Created:{' '}
                {new Date(gallery.created_at).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric'
                })}
              </span>
              <span>•</span>
              <span>Total Photographs: {(orderedImages || []).length}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Gallery Title</label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={150}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-hidden focus:border-kits-blue"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Description</label>
              <textarea
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                maxLength={1500}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-hidden focus:border-kits-blue"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Publication Status</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as 'draft' | 'published')}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 focus:outline-hidden focus:border-kits-blue cursor-pointer"
              >
                <option value="draft">Draft (Hidden from students)</option>
                <option value="published">Published (Visible in student gallery)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Photographs Section Header & Action Controls */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-6 lg:p-8 shadow-2xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-4">
          <div>
            <h3 className="text-base font-black text-gray-900">
              Photographs Collection ({orderedImages.length})
            </h3>
            <p className="text-xs text-gray-500 font-medium">
              Click "Set as Cover" on any photo to choose the hero banner, or reorder items.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {hasReorderChanges && (
              <button
                type="button"
                onClick={handleSaveOrder}
                disabled={isSavingOrder}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isSavingOrder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>Save New Order</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAddOpen(!isAddOpen)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-kits-red hover:bg-red-700 text-white text-xs font-bold shadow-sm shadow-red-500/20 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add More Photos</span>
            </button>
          </div>
        </div>

        {/* Add More Photos Dropzone (Expandable) */}
        {isAddOpen && (
          <div className="p-5 bg-gray-50 border border-gray-200 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-gray-800">
                Upload Additional Photographs
              </h4>
              <button
                type="button"
                onClick={() => {
                  setIsAddOpen(false);
                  setNewFiles([]);
                }}
                className="text-gray-400 hover:text-gray-600 text-xs font-bold"
              >
                ✕ Cancel
              </button>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-gray-300 hover:border-kits-blue rounded-2xl p-6 text-center cursor-pointer bg-white transition"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  if (e.target.files) {
                    setNewFiles(Array.from(e.target.files));
                  }
                }}
                className="hidden"
              />
              <UploadCloud className="h-8 w-8 text-kits-blue mx-auto mb-2" />
              <p className="text-xs font-bold text-gray-800">
                {newFiles.length > 0
                  ? `${newFiles.length} new photograph(s) selected.`
                  : 'Click to select additional photographs (JPEG, PNG, WebP up to 10MB)'}
              </p>
            </div>

            {uploadProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold text-kits-blue">
                  <span>Uploading ({uploadProgress.completed}/{uploadProgress.total})...</span>
                  <span>{uploadProgress.percent}%</span>
                </div>
                <div className="w-full bg-blue-200 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-kits-blue h-full"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {newFiles.length > 0 && (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleUploadMore}
                  disabled={isUploadingMore}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-kits-blue text-white text-xs font-bold hover:bg-blue-700 transition cursor-pointer disabled:opacity-50"
                >
                  {isUploadingMore ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="h-3.5 w-3.5" />
                      <span>Start Upload ({newFiles.length})</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Photographs Grid */}
        {(orderedImages || []).length === 0 ? (
          <div className="text-center py-10 text-gray-400 space-y-2">
            <ImageIcon className="h-10 w-10 mx-auto stroke-1" />
            <p className="text-xs font-medium">No photographs uploaded to this gallery yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {(orderedImages || []).map((image, idx) => {
              const url = resolveGalleryImageUrl(image?.storage_path);
              const isCover = gallery?.cover_image_id === image?.id || image?.is_cover;
              const isDeleting = deletingImageId === image?.id;

              return (
                <div
                  key={image.id}
                  className={`bg-white rounded-2xl border-2 overflow-hidden shadow-2xs transition group flex flex-col justify-between ${
                    isCover ? 'border-amber-400 ring-2 ring-amber-200' : 'border-gray-200'
                  }`}
                >
                  {/* Image View */}
                  <div className="relative aspect-4/3 bg-gray-100 overflow-hidden">
                    {url ? (
                      <img
                        src={url}
                        alt={image.original_filename || 'Photograph'}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-400">
                        <ImageIcon className="h-6 w-6 stroke-1" />
                      </div>
                    )}

                    {/* Cover Badge */}
                    {isCover && (
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-amber-500 text-white font-mono text-[10px] font-black uppercase flex items-center gap-1 shadow-xs">
                        <Star className="h-3 w-3 fill-white" />
                        <span>Cover</span>
                      </div>
                    )}

                    {/* Delete Individual Photo Action */}
                    <button
                      type="button"
                      onClick={() => handleDeleteImage(image)}
                      disabled={isDeleting}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 hover:bg-red-600 text-white transition cursor-pointer disabled:opacity-50"
                      title="Delete photograph"
                    >
                      {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  {/* Metadata and Card Controls */}
                  <div className="p-3 space-y-2">
                    <p className="text-[11px] font-bold text-gray-800 truncate" title={image.original_filename || 'image'}>
                      {image.original_filename || 'photograph'}
                    </p>

                    <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono">
                      <span>Order #{idx + 1}</span>
                      <span>
                        {image.file_size ? `${(image.file_size / 1024).toFixed(0)} KB` : ''}
                      </span>
                    </div>

                    {/* Bottom Actions: Reorder & Make Cover */}
                    <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveImage(idx, 'left')}
                          disabled={idx === 0}
                          className="p-1 text-gray-500 hover:text-gray-900 rounded-md hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                          title="Move left"
                        >
                          <MoveLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveImage(idx, 'right')}
                          disabled={idx === orderedImages.length - 1}
                          className="p-1 text-gray-500 hover:text-gray-900 rounded-md hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                          title="Move right"
                        >
                          <MoveRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {!isCover && (
                        <button
                          type="button"
                          onClick={() => handleSetCover(image.id)}
                          className="text-[10px] font-bold text-amber-600 hover:text-amber-800 hover:underline cursor-pointer"
                        >
                          Set Cover
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Permanent Deletion Confirmation Modal */}
      <GalleryDeleteModal
        gallery={gallery}
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onDeleted={() => navigate('/admin/gallery')}
      />
    </div>
  );
}
