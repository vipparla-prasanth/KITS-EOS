import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Images,
  Search,
  Calendar,
  Camera,
  ArrowRight,
  Sparkles,
  RefreshCw,
  Image as ImageIcon,
  FolderOpen
} from 'lucide-react';
import { getPublicGalleries, resolveGalleryImageUrl, type Gallery } from '@kits-eos/shared';

export function StudentGalleryList() {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [failedCoverIds, setFailedCoverIds] = useState<Set<string>>(new Set());

  const fetchGalleries = async (overrideSearch?: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await getPublicGalleries({
        search: overrideSearch !== undefined ? overrideSearch : search,
        sort,
        limit: 60
      });
      setGalleries(res.galleries || []);
    } catch (err: any) {
      console.error('[StudentGalleryList] Error fetching galleries:', err);
      setError(err?.message || 'Failed to load photo galleries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGalleries();
  }, [sort]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchGalleries();
  };

  const totalPhotosCount = galleries.reduce((acc, g) => acc + (g.image_count || 0), 0);

  return (
    <div className="max-w-7xl mx-auto space-y-10 pb-20 font-sans px-2 sm:px-4">
      {/* =========================================================================
          HERO EDITORIAL BANNER
          ========================================================================= */}
      <header className="bg-white rounded-3xl border border-gray-200/90 p-8 sm:p-12 shadow-2xs relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-96 h-96 bg-gradient-to-br from-red-50/70 via-blue-50/50 to-transparent rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black bg-red-50 text-kits-red border border-red-100">
            <Camera className="h-3.5 w-3.5" />
            <span>Campus Photography & Memories</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-gray-900 tracking-tight leading-tight">
            Institutional <span className="text-kits-red">Gallery</span>
          </h1>

          <p className="text-sm sm:text-base text-gray-600 leading-relaxed font-normal pt-0.5">
            Explore curated event photography highlights from national technical symposiums, coding competitions, cultural celebrations, and institutional milestones across KITS Akshar Institute of Technology.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-semibold text-gray-500">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
              <span>Official Event Collections</span>
            </div>
            <span className="text-gray-300">•</span>
            <div className="flex items-center gap-1.5">
              <Images className="h-4 w-4 text-kits-blue shrink-0" />
              <span>{totalPhotosCount > 0 ? `${totalPhotosCount}+ Photographs` : 'High-Resolution Albums'}</span>
            </div>
            <span className="text-gray-300">•</span>
            <div className="flex items-center gap-1.5">
              <FolderOpen className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{galleries.length} Published Galleries</span>
            </div>
          </div>
        </div>
      </header>

      {/* =========================================================================
          SEARCH & FILTER TOOLBAR
          ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200/90 p-4 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-80">
          <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by event or gallery title..."
            className="w-full pl-9 pr-8 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs placeholder:text-gray-400 focus:outline-hidden focus:border-kits-blue font-medium"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                fetchGalleries('');
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs cursor-pointer"
            >
              ✕
            </button>
          )}
        </form>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs font-semibold text-gray-400">Sort:</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as 'newest' | 'oldest')}
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 focus:outline-hidden focus:border-kits-blue cursor-pointer"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Past Events</option>
          </select>

          <button
            type="button"
            onClick={() => fetchGalleries()}
            disabled={loading}
            className="p-2 rounded-xl border border-gray-200 hover:bg-gray-100 text-gray-600 transition cursor-pointer"
            title="Refresh galleries"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* =========================================================================
          ERROR STATE
          ========================================================================= */}
      {error && (
        <div className="p-5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 flex items-center justify-between gap-3 shadow-2xs">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => fetchGalleries()}
            className="font-bold underline hover:text-red-950 cursor-pointer"
          >
            Retry Loading
          </button>
        </div>
      )}

      {/* =========================================================================
          GALLERY CARDS GRID
          ========================================================================= */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs animate-pulse space-y-4"
            >
              <div className="h-60 bg-gray-200" />
              <div className="p-6 space-y-3">
                <div className="h-4 bg-gray-200 rounded-md w-3/4" />
                <div className="h-3 bg-gray-100 rounded-md w-full" />
                <div className="h-3 bg-gray-100 rounded-md w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : galleries.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-2xs space-y-3 max-w-lg mx-auto">
          <div className="h-16 w-16 mx-auto rounded-3xl bg-blue-50 text-kits-blue flex items-center justify-center border border-blue-100">
            <Camera className="h-8 w-8 text-kits-blue" />
          </div>
          <h3 className="text-lg font-black text-gray-900 tracking-tight">
            No Published Galleries
          </h3>
          <p className="text-xs text-gray-500 leading-relaxed">
            {search
              ? `No published galleries matched "${search}". Clear your search to view all campus collections.`
              : 'Photographs from upcoming campus events, competitions, and symposiums will appear here once published.'}
          </p>
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                fetchGalleries('');
              }}
              className="px-4 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-700 hover:bg-gray-200 transition cursor-pointer"
            >
              Clear Search Filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {galleries.map((gallery) => {
            const coverUrl = resolveGalleryImageUrl(gallery.cover_storage_path);

            return (
              <Link
                key={gallery.id}
                to={`/gallery/${gallery.id}`}
                className="bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs hover:shadow-xl hover:border-kits-red/40 transition-all duration-300 flex flex-col justify-between group cursor-pointer"
              >
                {/* Cover Image Container */}
                <div className="relative h-60 sm:h-64 bg-gray-100 overflow-hidden shrink-0">
                  {coverUrl && !failedCoverIds.has(gallery.id) ? (
                    <img
                      src={coverUrl}
                      alt={gallery.title}
                      loading="lazy"
                      onError={() => {
                        setFailedCoverIds((prev) => new Set(prev).add(gallery.id));
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-gray-400 gap-2">
                      <ImageIcon className="h-10 w-10 stroke-1" />
                      <span className="text-[11px] font-bold uppercase tracking-wider">
                        Event Photo Gallery
                      </span>
                    </div>
                  )}

                  {/* Dark gradient vignette */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent pointer-events-none" />

                  {/* Photograph Count Pill */}
                  <div className="absolute top-3.5 right-3.5 z-10">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-white bg-black/60 backdrop-blur-md px-3 py-1 rounded-xl shadow-xs border border-white/10">
                      <Camera className="h-3.5 w-3.5 text-kits-red" />
                      <span>{gallery.image_count ?? 0} Photos</span>
                    </span>
                  </div>

                  {/* Date Pill at bottom left */}
                  <div className="absolute bottom-3.5 left-4 z-10 flex items-center gap-1.5 text-white/95 text-xs font-semibold">
                    <Calendar className="h-3.5 w-3.5 text-white/80" />
                    <span>
                      {new Date(gallery.created_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                </div>

                {/* Card Text & Action Footer */}
                <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <h2 className="text-lg font-black text-gray-900 tracking-tight leading-snug group-hover:text-kits-red transition line-clamp-1">
                      {gallery.title}
                    </h2>
                    <p className="text-xs text-gray-600 leading-relaxed font-normal line-clamp-2">
                      {gallery.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-kits-blue group-hover:text-kits-red transition mt-auto">
                    <span>View Gallery Photographs</span>
                    <ArrowRight className="h-4 w-4 transform group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
