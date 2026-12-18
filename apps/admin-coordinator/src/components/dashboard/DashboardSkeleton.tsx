export function DashboardSkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8 pb-12 font-sans animate-pulse" aria-label="Loading dashboard">
      {/* 1. Welcome Card Skeleton */}
      <div className="rounded-3xl bg-gradient-to-r from-gray-200 via-gray-100 to-gray-200 p-6 sm:p-8 lg:p-9 border border-gray-200 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="h-5 w-48 bg-gray-300 rounded-full" />
            <div className="h-8 w-72 bg-gray-300 rounded-lg" />
            <div className="h-4 w-96 bg-gray-300 rounded-md" />
          </div>
          <div className="flex items-center gap-3">
            <div className="h-11 w-32 bg-gray-300 rounded-xl" />
            <div className="h-11 w-36 bg-gray-300 rounded-xl" />
          </div>
        </div>
      </div>

      {/* 2. Operations Hero Skeleton */}
      <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-7 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex-1 space-y-3">
            <div className="h-5 w-40 bg-gray-200 rounded-full" />
            <div className="h-7 w-64 bg-gray-200 rounded-lg" />
            <div className="h-4 w-full max-w-md bg-gray-200 rounded-md" />
            <div className="flex gap-2.5 pt-2">
              <div className="h-11 w-28 bg-gray-200 rounded-xl" />
              <div className="h-11 w-32 bg-gray-200 rounded-xl" />
              <div className="h-11 w-28 bg-gray-200 rounded-xl" />
            </div>
          </div>
          <div className="hidden lg:block w-72 h-36 bg-gray-100 rounded-2xl" />
        </div>
      </div>

      {/* 3. Filter Panel & 4 Scoped Cards Skeleton */}
      <div className="space-y-4">
        {/* Filter bar */}
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200">
          <div className="h-4 w-48 bg-gray-200 rounded-md mb-3" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="h-9 bg-gray-100 rounded-xl" />
            <div className="h-9 bg-gray-100 rounded-xl" />
            <div className="h-9 bg-gray-100 rounded-xl" />
            <div className="h-9 bg-gray-100 rounded-xl" />
            <div className="h-9 bg-gray-100 rounded-xl" />
          </div>
        </div>

        {/* 4 Scoped Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4">
              <div className="flex items-center justify-between">
                <div className="h-3 w-28 bg-gray-200 rounded" />
                <div className="h-8 w-8 bg-gray-100 rounded-xl" />
              </div>
              <div className="h-8 w-20 bg-gray-300 rounded" />
              <div className="h-3 w-36 bg-gray-200 rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* 4. Secondary Metrics Grid Skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="bg-white p-4 rounded-2xl border border-gray-200 space-y-2">
            <div className="h-3 w-16 bg-gray-200 rounded" />
            <div className="h-6 w-12 bg-gray-300 rounded" />
            <div className="h-2.5 w-20 bg-gray-100 rounded" />
          </div>
        ))}
      </div>

      {/* 5. Shortcuts & Activity Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-gray-200 space-y-3">
          <div className="h-4 w-36 bg-gray-200 rounded mb-4" />
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 bg-gray-100 rounded-xl" />
          ))}
        </div>
        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-gray-200 space-y-3">
          <div className="h-4 w-44 bg-gray-200 rounded mb-4" />
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="py-3 flex justify-between gap-4 border-b border-gray-100 last:border-0">
              <div className="space-y-1">
                <div className="h-4 w-48 bg-gray-200 rounded" />
                <div className="h-3 w-32 bg-gray-100 rounded" />
              </div>
              <div className="h-3 w-20 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
