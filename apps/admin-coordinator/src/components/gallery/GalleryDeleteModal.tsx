import { useState } from 'react';
import { AlertTriangle, Trash2, X, Loader2, RefreshCw } from 'lucide-react';
import { adminDeleteGallery, adminRetryGalleryCleanup, type Gallery } from '@kits-eos/shared';

interface GalleryDeleteModalProps {
  gallery: Gallery | null;
  isOpen: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

export function GalleryDeleteModal({
  gallery,
  isOpen,
  onClose,
  onDeleted
}: GalleryDeleteModalProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canRetryCleanup, setCanRetryCleanup] = useState(false);

  if (!isOpen || !gallery) return null;

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      setError(null);
      setCanRetryCleanup(false);

      await adminDeleteGallery(gallery.id);
      onDeleted();
      onClose();
    } catch (err: any) {
      console.error('[GalleryDeleteModal] Deletion error:', err);
      const msg = err?.message || 'Failed to delete gallery and cloud assets.';
      setError(msg);
      if (msg.includes('storage') || msg.includes('cleanup')) {
        setCanRetryCleanup(true);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRetryCleanup = async () => {
    try {
      setIsDeleting(true);
      setError(null);
      await adminRetryGalleryCleanup(gallery.id);
      onDeleted();
      onClose();
    } catch (err: any) {
      console.error('[GalleryDeleteModal] Retry cleanup error:', err);
      setError(err?.message || 'Retry cleanup failed. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-gallery-title"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="h-12 w-12 rounded-2xl bg-red-50 text-kits-red border border-red-100 flex items-center justify-center shrink-0">
            <AlertTriangle className="h-6 w-6 text-kits-red" />
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition cursor-pointer disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="space-y-2">
          <h3 id="delete-gallery-title" className="text-xl font-black text-gray-900 tracking-tight">
            Permanently Delete Gallery?
          </h3>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
            Are you sure you want to permanently delete{' '}
            <span className="font-bold text-gray-900">"{gallery.title}"</span>?
          </p>
          <div className="bg-red-50/70 border border-red-200/80 rounded-2xl p-4 text-xs text-red-900 space-y-1.5 font-medium">
            <div className="flex items-center justify-between font-bold text-red-950">
              <span>Associated Photographs:</span>
              <span className="font-mono bg-red-100/80 px-2 py-0.5 rounded-md text-red-800">
                {gallery.image_count ?? 0} Images
              </span>
            </div>
            <p className="leading-relaxed pt-1">
              This destructive operation permanently removes the gallery database record, all associated photograph entries, and all image files from cloud storage. This action cannot be undone.
            </p>
          </div>
        </div>

        {/* Error / Cleanup Warning */}
        {error && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-2">
            <p className="font-medium">{error}</p>
            {canRetryCleanup && (
              <button
                type="button"
                onClick={handleRetryCleanup}
                disabled={isDeleting}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 hover:underline cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isDeleting ? 'animate-spin' : ''}`} />
                <span>Retry Cloud Storage Cleanup</span>
              </button>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-kits-red hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-500/20 transition cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Deleting Gallery...</span>
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                <span>Permanently Delete</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
