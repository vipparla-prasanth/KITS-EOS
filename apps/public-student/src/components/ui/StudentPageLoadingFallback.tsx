import { Skeleton, SkeletonStatCard, SkeletonCard } from '@kits-eos/shared';

export function StudentPageLoadingFallback({
  message = 'Loading KITS Student Portal...'
}: {
  message?: string;
}) {
  return (
    <div
      className="min-h-[80vh] max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8 font-sans animate-fade-in"
      role="status"
      aria-busy="true"
      aria-label={message}
    >
      {/* Top Banner Skeleton */}
      <div className="rounded-3xl bg-slate-800 p-6 sm:p-8 min-h-[160px] flex flex-col justify-between motion-safe:animate-pulse">
        <div className="space-y-3">
          <Skeleton className="h-4 w-36 bg-slate-700" rounded="full" />
          <Skeleton className="h-7 w-64 bg-slate-700" rounded="lg" />
          <Skeleton className="h-3.5 w-48 bg-slate-700" rounded="md" />
        </div>
        <div className="pt-4 flex items-center justify-between text-xs text-slate-400 font-medium border-t border-slate-700/60">
          <span>{message}</span>
          <span className="font-mono text-[10px]">KITS-EOS</span>
        </div>
      </div>

      {/* Metric Tiles Skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonStatCard key={i} />
        ))}
      </div>

      {/* Main Content Area Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <SkeletonCard key={i} hasImage lines={3} />
        ))}
      </div>
    </div>
  );
}
