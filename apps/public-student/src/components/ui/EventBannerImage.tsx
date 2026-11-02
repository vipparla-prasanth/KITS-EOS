import { useState, useMemo } from 'react';
import { Calendar, Sparkles } from 'lucide-react';
import { resolveEventBannerSources } from '../../utils/imageUtils';

interface EventBannerImageProps {
  bannerPath?: string | null;
  eventName: string;
  className?: string;
  imageClassName?: string;
  priority?: boolean;
}

export function EventBannerImage({
  bannerPath,
  eventName,
  className = 'w-full h-48 rounded-xl',
  imageClassName = 'w-full h-full object-contain object-center',
  priority = false,
}: EventBannerImageProps) {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);

  const sources = useMemo(() => {
    return resolveEventBannerSources(bannerPath);
  }, [bannerPath]);

  // If there's genuinely no banner or an unrecoverable loading error
  if (!sources || hasError) {
    return (
      <div 
        className={`relative overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-gray-900 to-kits-blue text-white p-6 text-center select-none border border-gray-200/80 ${className}`}
      >
        {/* Subtle geometric background decoration */}
        <div className="absolute top-0 right-0 -mt-6 -mr-6 w-28 h-28 bg-kits-red/20 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -mb-6 -ml-6 w-28 h-28 bg-kits-blue/40 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center space-y-1.5">
          <div className="p-2 rounded-xl bg-white/10 text-white/90 backdrop-blur-xs border border-white/10 shadow-2xs mb-0.5">
            <Calendar className="h-5 w-5 text-kits-red" />
          </div>
          <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-white line-clamp-1 max-w-[90%]">
            {eventName}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-300 uppercase tracking-widest bg-white/10 px-2 py-0.5 rounded-full backdrop-blur-xs">
            <Sparkles className="h-2.5 w-2.5 text-amber-400" />
            <span>KITS-EOS Flagship Event</span>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div 
      className={`relative overflow-hidden bg-slate-950 flex items-center justify-center select-none ${className}`}
    >
      {/* Ambient backdrop matching banner colors to softly fill any letterbox empty space */}
      <img
        src={sources.fallbackSrc}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-30 pointer-events-none select-none transition-opacity duration-500"
      />
      <div className="absolute inset-0 bg-slate-950/40 pointer-events-none" />

      {/* Loading Skeleton Placeholder */}
      {isLoading && (
        <div 
          className="absolute inset-0 bg-gradient-to-r from-gray-200 via-gray-100 to-gray-200 animate-pulse z-10 pointer-events-none"
          aria-hidden="true"
        />
      )}

      <picture className="relative z-10 w-full h-full flex items-center justify-center">
        {sources.avifSrcSet && (
          <source 
            type="image/avif" 
            srcSet={sources.avifSrcSet} 
            sizes={sources.sizes} 
          />
        )}
        {sources.webpSrcSet && (
          <source 
            type="image/webp" 
            srcSet={sources.webpSrcSet} 
            sizes={sources.sizes} 
          />
        )}
        <img
          src={sources.fallbackSrc}
          alt={`${eventName} Banner`}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          onLoad={() => setIsLoading(false)}
          onError={() => {
            console.warn(`[EventBannerImage] Failed to load banner for "${eventName}" from URL:`, sources.fallbackSrc);
            setHasError(true);
            setIsLoading(false);
          }}
          className={`${imageClassName} transition-opacity duration-300 ${
            isLoading ? 'opacity-0' : 'opacity-100'
          }`}
          style={{ maxWidth: '100%', maxHeight: '100%' }}
        />
      </picture>
    </div>
  );
}
