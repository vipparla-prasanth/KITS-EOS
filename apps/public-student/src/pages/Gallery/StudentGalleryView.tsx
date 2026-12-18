import { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Maximize2,
  AlertCircle,
  AlertTriangle,
  Image as ImageIcon,
  ImageOff,
  Sparkles,
  ChevronDown,
  ChevronUp,
  RefreshCw
} from 'lucide-react';
import {
  getPublicGalleryDetails,
  resolveGalleryImageUrl,
  type GalleryWithImages
} from '@kits-eos/shared';
import { GallerySlideshowModal } from '../../components/gallery/GallerySlideshowModal';

function GalleryDetailSkeleton() {
  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-20 font-sans px-2 sm:px-4 animate-pulse">
      {/* Back button skeleton */}
      <div className="h-9 w-40 bg-gray-200/90 rounded-xl" />

      {/* Header Banner Skeleton */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-10 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-6 w-28 bg-gray-200/90 rounded-full" />
          <div className="h-6 w-32 bg-gray-200/90 rounded-full" />
          <div className="h-6 w-36 bg-gray-200/90 rounded-full" />
        </div>

        <div className="h-9 w-3/4 max-w-lg bg-gray-200/90 rounded-xl" />

        <div className="space-y-2 max-w-2xl pt-1">
          <div className="h-4 w-full bg-gray-200/90 rounded-md" />
          <div className="h-4 w-4/5 bg-gray-200/90 rounded-md" />
        </div>

        <div className="pt-2">
          <div className="h-10 w-52 bg-gray-200/90 rounded-xl" />
        </div>
      </div>

      {/* Photo Grid Skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-5">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="bg-white rounded-2xl sm:rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs"
          >
            <div className="aspect-4/3 bg-gray-200/90" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function StudentGalleryView() {
  const { galleryId } = useParams<{ galleryId: string }>();

  const [gallery, setGallery] = useState<GalleryWithImages | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<'unavailable' | 'invalid_id' | 'error' | null>(null);

  // Lightbox Slideshow State
  const [isSlideshowOpen, setIsSlideshowOpen] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [failedPhotoIds, setFailedPhotoIds] = useState<Set<string>>(new Set());

  // Description Expand/Collapse State & Refs
  const [isExpanded, setIsExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const measureRef = useRef<HTMLParagraphElement>(null);

  // Reset expanded state whenever the gallery ID changes
  useEffect(() => {
    setIsExpanded(false);
  }, [galleryId]);

  // Determine whether the description exceeds 2 lines
  useEffect(() => {
    if (!gallery?.description) {
      setCanExpand(false);
      return;
    }

    const checkOverflow = () => {
      if (measureRef.current) {
        // In modern browsers, measureRef has line-clamp-2 and overflow: hidden.
        // clientHeight is the clamped 2-line box height.
        // scrollHeight is the total unconstrained content height.
        // If content occupies more than 2 lines, scrollHeight > clientHeight + 1.
        const overflows = measureRef.current.scrollHeight > measureRef.current.clientHeight + 1;
        setCanExpand(overflows);
      }
    };

    checkOverflow();
    const rafId = requestAnimationFrame(checkOverflow);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && measureRef.current) {
      resizeObserver = new ResizeObserver(() => {
        checkOverflow();
      });
      resizeObserver.observe(measureRef.current);
    }

    window.addEventListener('resize', checkOverflow);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', checkOverflow);
    };
  }, [gallery?.description]);

  const isInvalidUuid = Boolean(
    galleryId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(galleryId)
  );

  const fetchDetails = async () => {
    if (!galleryId || isInvalidUuid) {
      setLoading(false);
      setErrorType('invalid_id');
      setError('The gallery link contains an invalid or malformed identifier format.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setErrorType(null);
      const data = await getPublicGalleryDetails(galleryId);
      if (!data) {
        setErrorType('unavailable');
        setError('This photo gallery is currently unpublished, private, or has been removed.');
        return;
      }
      setGallery(data);
    } catch (err: any) {
      console.error('[StudentGalleryView] Error:', err);
      setErrorType('error');
      setError(err?.message || 'Failed to load gallery photographs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [galleryId]);

  const openSlideshow = (index: number) => {
    setActivePhotoIndex(index);
    setIsSlideshowOpen(true);
  };

  if (loading) {
    return <GalleryDetailSkeleton />;
  }

  if (error || !gallery) {
    const isInvalid = errorType === 'invalid_id';
    const isUnavailable = errorType === 'unavailable';

    return (
      <div className="max-w-md mx-auto my-16 p-8 sm:p-10 bg-white rounded-3xl border border-gray-200/90 text-center space-y-5 shadow-2xs">
        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border ${
            isInvalid
              ? 'bg-amber-50 text-amber-600 border-amber-100'
              : 'bg-red-50 text-red-600 border-red-100'
          }`}
        >
          {isInvalid ? (
            <AlertCircle className="h-7 w-7" />
          ) : isUnavailable ? (
            <ImageOff className="h-7 w-7" />
          ) : (
            <AlertCircle className="h-7 w-7" />
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="text-lg font-black text-gray-900">
            {isInvalid
              ? 'Invalid Gallery Identifier'
              : isUnavailable
              ? 'Gallery Unavailable'
              : 'Unable to Load Gallery'}
          </h3>
          <p className="text-xs text-gray-600 font-medium leading-relaxed">
            {error || 'Unable to display this gallery.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          {!isInvalid && (
            <button
              type="button"
              onClick={fetchDetails}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-kits-red hover:bg-red-700 text-xs font-bold text-white transition shadow-sm cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Loading</span>
            </button>
          )}
          <Link
            to="/gallery"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-800 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to All Galleries</span>
          </Link>
        </div>
      </div>
    );
  }

  const galleryImages = Array.isArray(gallery.images) ? gallery.images : [];

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-20 font-sans px-2 sm:px-4">
      {/* Top Navigation & Breadcrumbs */}
      <div className="space-y-4">
        <Link
          to="/gallery"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-gray-200/90 text-xs font-bold text-gray-700 hover:text-kits-red hover:border-kits-red/30 transition shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to All Galleries</span>
        </Link>

        {/* Administrator Preview Notice if viewing a draft gallery */}
        {gallery.status === 'draft' && (
          <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-4 flex items-center gap-3 text-xs text-amber-800 font-semibold shadow-2xs">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>Administrator Preview Mode:</strong> This album is currently in <strong>DRAFT</strong> status and is not yet publicly visible to students. Publish it from the Admin Portal to make it accessible to everyone.
            </span>
          </div>
        )}

        {/* Gallery Overview Banner */}
        <header className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-10 shadow-2xs space-y-4 relative overflow-hidden">
          <div className="absolute top-0 right-0 -mt-10 -mr-10 w-80 h-80 bg-red-50/40 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-gray-500">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-50 text-kits-red border border-red-100">
                <Camera className="h-3.5 w-3.5" />
                <span>{galleryImages.length} Photographs</span>
              </span>
              <span className="text-gray-300">•</span>
              <span className="inline-flex items-center gap-1.5 text-gray-600 font-semibold">
                <Calendar className="h-3.5 w-3.5 text-gray-400" />
                <span>
                  {new Date(gallery.created_at).toLocaleDateString('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric'
                  })}
                </span>
              </span>
              <span className="text-gray-300">•</span>
              <span className="inline-flex items-center gap-1.5 text-kits-blue font-semibold">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Official Campus Album</span>
              </span>
            </div>

            {/* Gallery Title - Complete, natural wrapping without truncation */}
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-gray-900 tracking-tight leading-tight break-words">
              {gallery.title}
            </h1>

            {/* Gallery Description - 2 lines initial preview with See more / See less controls */}
            {gallery.description && (
              <div className="space-y-2 max-w-4xl">
                <div className="relative">
                  {/* Visible description element */}
                  <p
                    className={`text-xs sm:text-sm text-gray-600 leading-relaxed font-normal whitespace-pre-line break-words ${
                      !isExpanded ? 'line-clamp-2' : ''
                    }`}
                  >
                    {gallery.description}
                  </p>

                  {/* Hidden measurement element to accurately detect if description exceeds 2 lines */}
                  <p
                    ref={measureRef}
                    aria-hidden="true"
                    className="invisible absolute inset-x-0 top-0 pointer-events-none line-clamp-2 text-xs sm:text-sm leading-relaxed font-normal whitespace-pre-line break-words"
                  >
                    {gallery.description}
                  </p>
                </div>

                {canExpand && (
                  <button
                    type="button"
                    onClick={() => setIsExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-kits-red hover:text-red-700 hover:underline transition-colors focus:outline-hidden cursor-pointer"
                    aria-expanded={isExpanded}
                  >
                    <span>{isExpanded ? 'See less' : 'See more'}</span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 stroke-[2.5]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 stroke-[2.5]" />
                    )}
                  </button>
                )}
              </div>
            )}

            {galleryImages.length > 0 && (
              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => openSlideshow(0)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-kits-red hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-500/20 active:scale-95 transition cursor-pointer"
                >
                  <Maximize2 className="h-4 w-4" />
                  <span>Start Fullscreen Slideshow</span>
                </button>
                <span className="text-xs text-gray-400 font-medium hidden sm:inline">
                  Click any photograph to view in high resolution
                </span>
              </div>
            )}
          </div>
        </header>
      </div>

      {/* Photographs Grid */}
      {galleryImages.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center text-gray-500 space-y-2 shadow-2xs">
          <ImageIcon className="h-10 w-10 mx-auto stroke-1 text-gray-400" />
          <p className="text-xs font-medium">No photographs uploaded for this event gallery yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-5">
          {galleryImages.map((photo, index) => {
            const photoUrl = resolveGalleryImageUrl(photo.storage_path);

            return (
              <div
                key={photo.id}
                onClick={() => openSlideshow(index)}
                className="bg-white rounded-2xl sm:rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs hover:shadow-xl hover:border-kits-red/50 transition-all duration-300 group cursor-pointer"
              >
                <div className="relative aspect-4/3 bg-gray-100 overflow-hidden">
                  {photoUrl && !failedPhotoIds.has(photo.id) ? (
                    <img
                      src={photoUrl}
                      alt={photo.original_filename || `Photograph ${index + 1}`}
                      loading="lazy"
                      onError={() => {
                        setFailedPhotoIds((prev) => new Set(prev).add(photo.id));
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 gap-1.5 bg-gray-100">
                      <ImageIcon className="h-8 w-8 stroke-1" />
                      <span className="text-[10px] font-semibold text-gray-400">Preview unavailable</span>
                    </div>
                  )}

                  {/* Dark hover scrim with View icon */}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                    <div className="p-3 rounded-2xl bg-white/20 backdrop-blur-md text-white border border-white/30 transform scale-90 group-hover:scale-100 transition-transform duration-200">
                      <Maximize2 className="h-5 w-5" />
                    </div>
                  </div>

                  {/* Photograph sequence Pill */}
                  <div className="absolute bottom-2.5 right-2.5 font-mono text-[10px] font-bold text-white bg-black/60 backdrop-blur-xs px-2 py-0.5 rounded-md shadow-2xs">
                    #{index + 1}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fullscreen Slideshow / Lightbox */}
      <GallerySlideshowModal
        images={gallery.images}
        initialIndex={activePhotoIndex}
        isOpen={isSlideshowOpen}
        galleryTitle={gallery.title}
        onClose={() => setIsSlideshowOpen(false)}
      />
    </div>
  );
}
