import React from 'react';

// ============================================================================
// 1. BASE SKELETON
// ============================================================================
export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | 'full';
  shimmer?: boolean;
}

export function Skeleton({
  className = '',
  rounded = 'xl',
  shimmer = false,
  ...props
}: SkeletonProps) {
  const roundedClass = {
    none: 'rounded-none',
    sm: 'rounded-sm',
    md: 'rounded-md',
    lg: 'rounded-lg',
    xl: 'rounded-xl',
    '2xl': 'rounded-2xl',
    '3xl': 'rounded-3xl',
    full: 'rounded-full'
  }[rounded];

  return (
    <div
      role="status"
      aria-label="Loading..."
      className={`bg-gray-200/90 motion-safe:animate-pulse ${roundedClass} ${className}`}
      {...props}
    >
      <span className="sr-only">Loading...</span>
    </div>
  );
}

// ============================================================================
// 2. SKELETON TEXT
// ============================================================================
export interface SkeletonTextProps {
  lines?: number;
  gap?: string;
  className?: string;
  lineHeight?: string;
}

export function SkeletonText({
  lines = 3,
  gap = 'gap-2.5',
  className = '',
  lineHeight = 'h-3.5'
}: SkeletonTextProps) {
  return (
    <div className={`flex flex-col ${gap} ${className}`} role="status">
      {Array.from({ length: lines }).map((_, i) => {
        // Last line is shorter for realism
        const isLast = i === lines - 1 && lines > 1;
        const widthClass = isLast ? 'w-3/5' : i % 2 === 0 ? 'w-full' : 'w-5/6';
        return (
          <Skeleton
            key={i}
            className={`${lineHeight} ${widthClass}`}
            rounded="md"
          />
        );
      })}
    </div>
  );
}

// ============================================================================
// 3. SKELETON AVATAR
// ============================================================================
export interface SkeletonAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  shape?: 'circle' | 'rounded';
  className?: string;
}

export function SkeletonAvatar({
  size = 'md',
  shape = 'rounded',
  className = ''
}: SkeletonAvatarProps) {
  const sizeClass = {
    xs: 'h-6 w-6',
    sm: 'h-8 w-8',
    md: 'h-10 w-10',
    lg: 'h-14 w-14',
    xl: 'h-20 w-20',
    '2xl': 'h-28 w-28'
  }[size];

  const rounded = shape === 'circle' ? 'full' : '2xl';

  return <Skeleton className={`${sizeClass} shrink-0 ${className}`} rounded={rounded} />;
}

// ============================================================================
// 4. SKELETON BUTTON
// ============================================================================
export interface SkeletonButtonProps {
  size?: 'sm' | 'md' | 'lg';
  width?: string;
  className?: string;
}

export function SkeletonButton({
  size = 'md',
  width = 'w-28',
  className = ''
}: SkeletonButtonProps) {
  const heightClass = {
    sm: 'h-8',
    md: 'h-10',
    lg: 'h-12'
  }[size];

  return <Skeleton className={`${heightClass} ${width} ${className}`} rounded="xl" />;
}

// ============================================================================
// 5. SKELETON CARD
// ============================================================================
export interface SkeletonCardProps {
  hasImage?: boolean;
  imageHeight?: string;
  lines?: number;
  hasFooter?: boolean;
  className?: string;
}

export function SkeletonCard({
  hasImage = false,
  imageHeight = 'h-48',
  lines = 3,
  hasFooter = true,
  className = ''
}: SkeletonCardProps) {
  return (
    <div
      className={`bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs p-5 sm:p-6 space-y-4 ${className}`}
      role="status"
    >
      {hasImage && (
        <Skeleton className={`w-full ${imageHeight} -mx-5 -mt-5 sm:-mx-6 sm:-mt-6 mb-2`} rounded="none" />
      )}
      <div className="flex items-center gap-3">
        <SkeletonAvatar size="md" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/2" rounded="md" />
          <Skeleton className="h-3 w-1/3" rounded="md" />
        </div>
      </div>
      <SkeletonText lines={lines} />
      {hasFooter && (
        <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
          <Skeleton className="h-3 w-20" rounded="md" />
          <SkeletonButton size="sm" width="w-20" />
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 6. SKELETON STAT CARD
// ============================================================================
export interface SkeletonStatCardProps {
  className?: string;
}

export function SkeletonStatCard({ className = '' }: SkeletonStatCardProps) {
  return (
    <div
      className={`bg-white p-4 sm:p-5 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col justify-between space-y-3 ${className}`}
      role="status"
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-9 w-9 rounded-xl" />
        <Skeleton className="h-4 w-12 rounded-md" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-3 w-20 rounded" />
        <Skeleton className="h-7 w-16 rounded-lg" />
      </div>
    </div>
  );
}

// ============================================================================
// 7. SKELETON TABLE ROW
// ============================================================================
export interface SkeletonTableRowProps {
  columns?: number;
  className?: string;
}

export function SkeletonTableRow({ columns = 5, className = '' }: SkeletonTableRowProps) {
  return (
    <tr className={`border-b border-gray-100 ${className}`}>
      {Array.from({ length: columns }).map((_, colIdx) => (
        <td key={colIdx} className="p-4">
          {colIdx === 0 ? (
            <div className="flex items-center gap-3">
              <SkeletonAvatar size="sm" />
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-3.5 w-28 rounded-md" />
                <Skeleton className="h-2.5 w-16 rounded" />
              </div>
            </div>
          ) : colIdx === columns - 1 ? (
            <div className="flex justify-end gap-2">
              <Skeleton className="h-8 w-16 rounded-lg" />
            </div>
          ) : (
            <Skeleton className="h-3.5 w-20 rounded-md" />
          )}
        </td>
      ))}
    </tr>
  );
}

// ============================================================================
// 8. SKELETON TABLE
// ============================================================================
export interface SkeletonTableProps {
  columns?: number;
  rows?: number;
  hasSearch?: boolean;
  className?: string;
}

export function SkeletonTable({
  columns = 5,
  rows = 5,
  hasSearch = true,
  className = ''
}: SkeletonTableProps) {
  return (
    <div className={`bg-white rounded-3xl border border-gray-200/90 shadow-2xs overflow-hidden space-y-4 ${className}`} role="status">
      {hasSearch && (
        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <Skeleton className="h-10 w-full sm:w-72 rounded-xl" />
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <SkeletonButton size="sm" width="w-24" />
            <SkeletonButton size="sm" width="w-24" />
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50/70">
              {Array.from({ length: columns }).map((_, i) => (
                <th key={i} className="p-4">
                  <Skeleton className="h-3 w-16 rounded" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, rowIdx) => (
              <SkeletonTableRow key={rowIdx} columns={columns} />
            ))}
          </tbody>
        </table>
      </div>

      <div className="p-4 border-t border-gray-100 flex items-center justify-between">
        <Skeleton className="h-3 w-32 rounded" />
        <div className="flex gap-1.5">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <Skeleton className="h-8 w-8 rounded-lg" />
          <Skeleton className="h-8 w-8 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 9. SKELETON LIST
// ============================================================================
export interface SkeletonListProps {
  items?: number;
  className?: string;
}

export function SkeletonList({ items = 4, className = '' }: SkeletonListProps) {
  return (
    <div className={`space-y-3 ${className}`} role="status">
      {Array.from({ length: items }).map((_, i) => (
        <div
          key={i}
          className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <SkeletonAvatar size="md" />
            <div className="space-y-1.5 flex-1 min-w-0">
              <Skeleton className="h-3.5 w-1/3 rounded-md" />
              <Skeleton className="h-2.5 w-1/2 rounded" />
            </div>
          </div>
          <SkeletonButton size="sm" width="w-20" />
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// 10. SKELETON CHART
// ============================================================================
export interface SkeletonChartProps {
  height?: string;
  className?: string;
}

export function SkeletonChart({ height = 'h-64', className = '' }: SkeletonChartProps) {
  return (
    <div
      className={`bg-white p-6 rounded-3xl border border-gray-200/90 shadow-2xs space-y-5 ${className}`}
      role="status"
    >
      <div className="flex items-center justify-between border-b border-gray-100 pb-4">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-36 rounded-md" />
          <Skeleton className="h-3 w-48 rounded" />
        </div>
        <Skeleton className="h-8 w-24 rounded-xl" />
      </div>

      <div className={`flex items-end justify-between gap-2 pt-4 px-2 ${height}`}>
        {[40, 65, 30, 85, 55, 90, 70, 45, 80, 60].map((h, i) => (
          <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
            <Skeleton
              className="w-full"
              style={{ height: `${h}%` }}
              rounded="md"
            />
            <Skeleton className="h-2.5 w-6 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 11. SKELETON PROFILE
// ============================================================================
export interface SkeletonProfileProps {
  className?: string;
}

export function SkeletonProfile({ className = '' }: SkeletonProfileProps) {
  return (
    <div className={`space-y-6 ${className}`} role="status">
      {/* Profile Header Banner */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs flex flex-col sm:flex-row items-center gap-6">
        <SkeletonAvatar size="2xl" shape="rounded" />
        <div className="space-y-3 flex-1 text-center sm:text-left">
          <Skeleton className="h-6 w-48 rounded-lg mx-auto sm:mx-0" />
          <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-4 w-20 rounded-md" />
          </div>
          <Skeleton className="h-3.5 w-64 rounded mx-auto sm:mx-0" />
        </div>
        <SkeletonButton size="md" width="w-32" />
      </div>

      {/* Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4">
          <Skeleton className="h-4 w-32 rounded-md border-b border-gray-100 pb-3" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex justify-between py-1.5 border-b border-gray-50">
                <Skeleton className="h-3 w-24 rounded" />
                <Skeleton className="h-3 w-36 rounded" />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4">
          <Skeleton className="h-4 w-32 rounded-md border-b border-gray-100 pb-3" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex justify-between py-1.5 border-b border-gray-50">
                <Skeleton className="h-3 w-24 rounded" />
                <Skeleton className="h-3 w-36 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 12. SKELETON FORM
// ============================================================================
export interface SkeletonFormProps {
  fields?: number;
  className?: string;
}

export function SkeletonForm({ fields = 4, className = '' }: SkeletonFormProps) {
  return (
    <div
      className={`bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6 ${className}`}
      role="status"
    >
      <div className="space-y-2 border-b border-gray-100 pb-4">
        <Skeleton className="h-5 w-48 rounded-lg" />
        <Skeleton className="h-3.5 w-72 rounded" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-24 rounded" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ))}
      </div>

      <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
        <SkeletonButton size="md" width="w-24" />
        <SkeletonButton size="md" width="w-32" />
      </div>
    </div>
  );
}

// ============================================================================
// 13. SKELETON PAGE (FULL PAGE LAYOUT)
// ============================================================================
export interface SkeletonPageProps {
  type?: 'table' | 'cards' | 'chart' | 'form' | 'dashboard';
  cardCount?: number;
  className?: string;
}

export function SkeletonPage({
  type = 'table',
  cardCount = 6,
  className = ''
}: SkeletonPageProps) {
  return (
    <div className={`space-y-8 max-w-7xl mx-auto pb-16 font-sans ${className}`} role="status">
      {/* Top Banner / Header Skeleton */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-32 rounded-full" />
          <Skeleton className="h-7 w-64 rounded-lg" />
          <Skeleton className="h-3.5 w-80 rounded" />
        </div>
        <div className="flex gap-2.5">
          <SkeletonButton size="md" width="w-28" />
          <SkeletonButton size="md" width="w-32" />
        </div>
      </div>

      {/* Metric Tiles Skeleton (Dashboard & Table pages) */}
      {(type === 'dashboard' || type === 'table') && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonStatCard key={i} />
          ))}
        </div>
      )}

      {/* Main Content Area Skeleton */}
      {type === 'table' && <SkeletonTable columns={5} rows={6} />}

      {type === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: cardCount }).map((_, i) => (
            <SkeletonCard key={i} hasImage />
          ))}
        </div>
      )}

      {type === 'chart' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonChart height="h-72" />
          <SkeletonChart height="h-72" />
        </div>
      )}

      {type === 'form' && <SkeletonForm fields={6} />}

      {type === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <SkeletonChart height="h-64" />
            </div>
            <div>
              <SkeletonCard lines={4} />
            </div>
          </div>
          <SkeletonTable columns={4} rows={4} hasSearch={false} />
        </div>
      )}
    </div>
  );
}
