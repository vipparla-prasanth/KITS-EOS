import { Loader2 as Spinner } from 'lucide-react';
import {
  SkeletonTable,
  SkeletonCard,
  SkeletonChart,
  SkeletonPage,
  SkeletonProfile,
  SkeletonForm,
  SkeletonList
} from '@kits-eos/shared';

export interface LoadingStateProps {
  message?: string;
  variant?: 'page' | 'table' | 'cards' | 'chart' | 'list' | 'profile' | 'form' | 'spinner';
  rows?: number;
  columns?: number;
  className?: string;
}

export function LoadingState({
  message = 'Loading...',
  variant,
  rows = 4,
  columns = 4,
  className = ''
}: LoadingStateProps) {
  const lowerMsg = message.toLowerCase();
  const effectiveVariant: NonNullable<LoadingStateProps['variant']> = variant || (
    lowerMsg.includes('chart') || lowerMsg.includes('analytics')
      ? 'chart'
      : lowerMsg.includes('profile')
      ? 'profile'
      : lowerMsg.includes('form') || lowerMsg.includes('register')
      ? 'form'
      : lowerMsg.includes('passes') || lowerMsg.includes('credentials') || lowerMsg.includes('tickets') || lowerMsg.includes('notification')
      ? 'list'
      : lowerMsg.includes('events') || lowerMsg.includes('gallery') || lowerMsg.includes('stalls') || lowerMsg.includes('competitions')
      ? 'cards'
      : lowerMsg.includes('page')
      ? 'page'
      : 'cards' // Public student portal pages are mostly card-based!
  );

  if (effectiveVariant === 'spinner') {
    return (
      <div className={`flex flex-col items-center justify-center min-h-[30vh] w-full p-8 space-y-3 ${className}`} role="status">
        <Spinner className="w-8 h-8 text-kits-red animate-spin" />
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{message}</p>
        <span className="sr-only">{message}</span>
      </div>
    );
  }

  if (effectiveVariant === 'chart') {
    return (
      <div className={`space-y-3 max-w-7xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-blue shrink-0" />
          <span>{message}</span>
        </div>
        <SkeletonChart height="h-64" />
      </div>
    );
  }

  if (effectiveVariant === 'cards') {
    return (
      <div className={`space-y-4 max-w-7xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-red shrink-0" />
          <span>{message}</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} hasImage />
          ))}
        </div>
      </div>
    );
  }

  if (effectiveVariant === 'list') {
    return (
      <div className={`space-y-3 max-w-5xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-blue shrink-0" />
          <span>{message}</span>
        </div>
        <SkeletonList items={rows} />
      </div>
    );
  }

  if (effectiveVariant === 'profile') {
    return (
      <div className={`space-y-4 max-w-4xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-blue shrink-0" />
          <span>{message}</span>
        </div>
        <SkeletonProfile />
      </div>
    );
  }

  if (effectiveVariant === 'form') {
    return (
      <div className={`space-y-4 max-w-4xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-red shrink-0" />
          <span>{message}</span>
        </div>
        <SkeletonForm fields={6} />
      </div>
    );
  }

  if (effectiveVariant === 'table') {
    return (
      <div className={`space-y-3 max-w-7xl mx-auto ${className}`} role="status" aria-busy="true">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
          <Spinner className="h-3.5 w-3.5 animate-spin text-kits-blue shrink-0" />
          <span>{message}</span>
        </div>
        <SkeletonTable columns={columns} rows={rows} />
      </div>
    );
  }

  return (
    <div className={`space-y-4 max-w-7xl mx-auto ${className}`} role="status" aria-busy="true">
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-1">
        <Spinner className="h-3.5 w-3.5 animate-spin text-kits-red shrink-0" />
        <span>{message}</span>
      </div>
      <SkeletonPage type="dashboard" />
    </div>
  );
}
