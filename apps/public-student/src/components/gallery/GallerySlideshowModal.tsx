import { useEffect, useState, useRef, useCallback } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Loader2,
  Camera,
  Image as ImageIcon
} from 'lucide-react';
import { resolveGalleryImageUrl, type GalleryImage } from '@kits-eos/shared';

interface GallerySlideshowModalProps {
  images: GalleryImage[];
  initialIndex?: number;
  isOpen: boolean;
  galleryTitle?: string;
  onClose: () => void;
}

export function GallerySlideshowModal({
  images,
  initialIndex = 0,
  isOpen,
  galleryTitle = 'Event Gallery',
  onClose
}: GallerySlideshowModalProps) {
  const imageList = Array.isArray(images) ? images : [];
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync initial index
  useEffect(() => {
    if (isOpen && imageList.length > 0) {
      setCurrentIndex(Math.max(0, Math.min(initialIndex, imageList.length - 1)));
      setImageLoaded(false);
      setImageError(false);
    }
  }, [isOpen, initialIndex, imageList.length]);

  const handlePrev = useCallback(() => {
    if (imageList.length <= 1) return;
    setImageLoaded(false);
    setImageError(false);
    setCurrentIndex((prev) => (prev === 0 ? imageList.length - 1 : prev - 1));
  }, [imageList.length]);

  const handleNext = useCallback(() => {
    if (imageList.length <= 1) return;
    setImageLoaded(false);
    setImageError(false);
    setCurrentIndex((prev) => (prev === imageList.length - 1 ? 0 : prev + 1));
  }, [imageList.length]);

  // Keyboard navigation: Left/Right arrows, Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handlePrev, handleNext, onClose]);

  // Touch / Swipe Navigation for mobile
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diff = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 45; // Minimum px for swipe trigger

    if (diff > minSwipeDistance) {
      // Swiped Left -> Next
      handleNext();
    } else if (diff < -minSwipeDistance) {
      // Swiped Right -> Prev
      handlePrev();
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  if (!isOpen || imageList.length === 0) return null;

  const currentImage = imageList[currentIndex] || imageList[0];
  const imageUrl = resolveGalleryImageUrl(currentImage?.storage_path);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-md select-none animate-in fade-in duration-200"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top Controls Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-4 text-white z-20 shrink-0 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-white/10 text-white shrink-0">
            <Camera className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-black truncate max-w-xs sm:max-w-md text-white/95">
              {galleryTitle}
            </h3>
            <span className="text-[11px] font-mono text-gray-400 font-bold">
              Photograph {currentIndex + 1} of {imageList.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer hidden sm:inline-flex"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Close viewer (Esc)"
            aria-label="Close viewer"
          >
            <X className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* Main Image Stage */}
      <div className="relative flex-1 flex items-center justify-center p-2 sm:p-6 overflow-hidden">
        {/* Loading Spinner */}
        {!imageLoaded && !imageError && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Loader2 className="h-10 w-10 text-white/50 animate-spin" />
          </div>
        )}

        {/* Previous Button (Left Arrow) */}
        {imageList.length > 1 && (
          <button
            type="button"
            onClick={handlePrev}
            className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 z-20 p-2 sm:p-3 rounded-2xl bg-black/50 hover:bg-black/80 text-white/90 hover:text-white border border-white/10 transition cursor-pointer backdrop-blur-xs"
            title="Previous (Left Arrow)"
            aria-label="Previous photograph"
          >
            <ChevronLeft className="h-6 w-6 sm:h-8 sm:w-8" />
          </button>
        )}

        {/* Central Photograph with Fade In */}
        <div className="relative max-w-full max-h-full flex items-center justify-center">
          {imageUrl && !imageError ? (
            <img
              key={currentImage?.id || currentIndex}
              src={imageUrl}
              alt={currentImage?.original_filename || `Photograph ${currentIndex + 1}`}
              onLoad={() => setImageLoaded(true)}
              onError={() => {
                setImageError(true);
                setImageLoaded(true);
              }}
              className={`max-w-full max-h-[75vh] sm:max-h-[80vh] object-contain rounded-lg shadow-2xl transition-opacity duration-300 ${
                imageLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ) : (
            <div className="p-12 text-center text-gray-400 space-y-2">
              <ImageIcon className="h-12 w-12 mx-auto stroke-1" />
              <p className="text-xs">Image unavailable</p>
            </div>
          )}
        </div>

        {/* Next Button (Right Arrow) */}
        {imageList.length > 1 && (
          <button
            type="button"
            onClick={handleNext}
            className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 z-20 p-2 sm:p-3 rounded-2xl bg-black/50 hover:bg-black/80 text-white/90 hover:text-white border border-white/10 transition cursor-pointer backdrop-blur-xs"
            title="Next (Right Arrow)"
            aria-label="Next photograph"
          >
            <ChevronRight className="h-6 w-6 sm:h-8 sm:w-8" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      <div className="shrink-0 px-4 py-3 bg-black/60 border-t border-white/10 overflow-x-auto scrollbar-none z-20">
        <div className="flex items-center justify-center gap-2 min-w-max mx-auto max-w-4xl">
          {imageList.map((img, idx) => {
            const thumbUrl = resolveGalleryImageUrl(img.storage_path);
            const isSelected = idx === currentIndex;

            return (
              <button
                key={img.id || idx}
                type="button"
                onClick={() => {
                  if (idx !== currentIndex) {
                    setImageLoaded(false);
                    setImageError(false);
                    setCurrentIndex(idx);
                  }
                }}
                className={`relative h-12 w-16 sm:h-14 sm:w-20 rounded-lg overflow-hidden shrink-0 border-2 transition cursor-pointer ${
                  isSelected
                    ? 'border-kits-red scale-105 shadow-md shadow-red-500/30'
                    : 'border-transparent opacity-60 hover:opacity-100'
                }`}
                title={`Jump to photo ${idx + 1}`}
              >
                {thumbUrl && (
                  <img
                    src={thumbUrl}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
