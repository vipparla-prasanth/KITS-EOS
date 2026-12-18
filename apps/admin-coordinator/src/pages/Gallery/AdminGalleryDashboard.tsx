import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Images,
  Plus,
  Search,
  Filter,
  Calendar,
  Image as ImageIcon,
  Trash2,
  AlertCircle,
  RefreshCw,
  Camera,
  Eye
} from 'lucide-react';
import {
  adminGetGalleries,
  adminRetryGalleryCleanup,
  resolveGalleryImageUrl,
  type Gallery
} from '@kits-eos/shared';
import { GalleryDeleteModal } from '../../components/gallery/GalleryDeleteModal';

export function AdminGalleryDashboard() {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [galleryToDelete, setGalleryToDelete] = useState<Gallery | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadGalleries = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await adminGetGalleries({
        search,
        sort,
        limit: 100
      });
      setGalleries(res.galleries || []);
    } catch (err: any) {
      console.error('[AdminGalleryDashboard] Error loading galleries:', err);
      setError(err?.message || 'Failed to load event galleries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGalleries();
  }, [sort]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadGalleries();
  };

  const handleRetryCleanup = async (galleryId: string) => {
    try {
      setRetryingId(galleryId);
      await adminRetryGalleryCleanup(galleryId);
      await loadGalleries();
    } catch (err: any) {
      alert(`Cleanup retry failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setRetryingId(null);
    }
  };

  // Summary statistics
  const stats = useMemo(() => {
    const totalGalleries = galleries.length;
    const totalPhotos = galleries.reduce((acc, g) => acc + (g.image_count ?? 0), 0);
    const publishedCount = galleries.filter(g => g.status === 'published').length;
    const pendingCleanupCount = galleries.filter(g => g.status === 'deleting' || (g.failed_cleanup_count ?? 0) > 0).length;
    return { totalGalleries, totalPhotos, publishedCount, pendingCleanupCount };
  }, [galleries]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 sm:p-8 rounded-3xl border border-gray-200/90 shadow-2xs">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black bg-blue-50 text-kits-blue border border-blue-100">
            <Images className="h-3.5 w-3.5" />
            <span>Event Photo Management</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
            Institutional <span className="text-kits-red">Galleries</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 font-medium max-w-2xl">
            Create, curate, and publish high-resolution photograph galleries for campus symposiums, flagship events, and ceremonies.
          </p>
        </div>

        <Link
          to="/admin/gallery/new"
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-kits-red hover:bg-red-700 text-white text-xs sm:text-sm font-bold shadow-md shadow-red-500/20 transition cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Create New Gallery</span>
        </Link>
      </div>

      {/* Pending Cleanup Warning Banner (if any) */}
      {stats.pendingCleanupCount > 0 && (
        <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-100 text-amber-900 rounded-xl shrink-0 mt-0.5">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-black text-amber-950">
                Incomplete Storage Cleanup Detected ({stats.pendingCleanupCount})
              </h4>
              <p className="text-xs text-amber-800 mt-0.5">
                One or more galleries were marked for deletion, but cloud storage removal encountered a transient failure. These galleries remain hidden from public access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadGalleries}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-200 text-amber-950 text-xs font-bold hover:bg-amber-300 transition cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh Status</span>
          </button>
        </div>
      )}

      {/* Summary Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 block">
            Total Galleries
          </span>
          <span className="text-2xl font-black text-gray-900 mt-1 block">
            {stats.totalGalleries}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-kits-blue block">
            Published Publicly
          </span>
          <span className="text-2xl font-black text-kits-blue mt-1 block">
            {stats.publishedCount}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 block">
            Total Photographs
          </span>
          <span className="text-2xl font-black text-purple-700 mt-1 block">
            {stats.totalPhotos}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 block">
            Storage Bucket
          </span>
          <span className="text-sm font-black text-emerald-800 mt-2 block font-mono">
            /galleries (Active)
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-80">
          <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by gallery name..."
            className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs placeholder:text-gray-400 focus:outline-hidden focus:border-kits-blue font-medium"
          />
        </form>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <div className="flex items-center gap-1 text-xs font-semibold text-gray-500">
            <Filter className="h-3.5 w-3.5 text-gray-400" />
            <span>Sort:</span>
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as 'newest' | 'oldest')}
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 focus:outline-hidden focus:border-kits-blue cursor-pointer"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>

          <button
            type="button"
            onClick={loadGalleries}
            disabled={loading}
            className="p-2 rounded-xl border border-gray-200 hover:bg-gray-100 text-gray-600 transition cursor-pointer"
            title="Refresh list"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadGalleries}
            className="font-bold underline hover:text-red-950 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Galleries Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs animate-pulse space-y-4"
            >
              <div className="h-48 bg-gray-200" />
              <div className="p-5 space-y-3">
                <div className="h-4 bg-gray-200 rounded-md w-3/4" />
                <div className="h-3 bg-gray-100 rounded-md w-full" />
                <div className="h-3 bg-gray-100 rounded-md w-2/3" />
                <div className="pt-4 border-t border-gray-100 flex justify-between items-center">
                  <div className="h-3 bg-gray-200 rounded-md w-24" />
                  <div className="h-8 bg-gray-200 rounded-xl w-24" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : galleries.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-2xs space-y-4 max-w-xl mx-auto">
          <div className="h-16 w-16 mx-auto rounded-3xl bg-red-50 text-kits-red flex items-center justify-center border border-red-100 shadow-2xs">
            <Camera className="h-8 w-8 text-kits-red" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-black text-gray-900 tracking-tight">
              No Event Galleries Found
            </h3>
            <p className="text-xs text-gray-500 leading-relaxed font-normal">
              {search
                ? `No galleries match the query "${search}". Try searching for another event or clear filters.`
                : 'Get started by creating your first institutional photograph gallery. You can upload multiple photographs with controlled concurrency.'}
            </p>
          </div>
          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                loadGalleries();
              }}
              className="px-4 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-700 hover:bg-gray-200 transition cursor-pointer"
            >
              Clear Search
            </button>
          ) : (
            <Link
              to="/admin/gallery/new"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-kits-red text-white text-xs font-bold shadow-md shadow-red-500/20 hover:bg-red-700 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Create First Gallery</span>
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {galleries.map((gallery) => {
            const coverUrl = resolveGalleryImageUrl(gallery.cover_storage_path);
            const isDeletingFailed = gallery.status === 'deleting' || (gallery.failed_cleanup_count ?? 0) > 0;
            const isRetrying = retryingId === gallery.id;

            return (
              <div
                key={gallery.id}
                className="bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-2xs hover:shadow-md transition-all duration-200 flex flex-col justify-between group"
              >
                {/* Image Cover Container */}
                <div className="relative h-48 bg-gray-100 overflow-hidden shrink-0">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={gallery.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-gray-400 gap-2">
                      <ImageIcon className="h-10 w-10 stroke-1 text-gray-400" />
                      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                        No Cover Photograph
                      </span>
                    </div>
                  )}

                  {/* Gradient Overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />

                  {/* Badges on Top */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-[10px] font-black tracking-wider uppercase px-2.5 py-1 rounded-lg shadow-2xs backdrop-blur-md ${
                        (gallery.status || 'draft').toLowerCase() === 'published'
                          ? 'bg-emerald-500/90 text-white'
                          : (gallery.status || 'draft').toLowerCase() === 'deleting'
                          ? 'bg-red-600/95 text-white'
                          : 'bg-amber-500/90 text-white'
                      }`}
                    >
                      {(gallery.status || 'draft').toLowerCase() === 'published'
                        ? 'PUBLISHED'
                        : (gallery.status || 'draft').toLowerCase() === 'deleting'
                        ? 'CLEANUP PENDING'
                        : 'DRAFT'}
                    </span>

                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-white bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-lg">
                      <Camera className="h-3 w-3" />
                      <span>{gallery.image_count ?? 0}</span>
                    </span>
                  </div>

                  {/* Date Badge at Bottom-Left of Cover */}
                  <div className="absolute bottom-3 left-3 flex items-center gap-1.5 text-white/90 text-xs font-semibold">
                    <Calendar className="h-3.5 w-3.5 text-white/80" />
                    <span className="text-[11px]">
                      {new Date(gallery.created_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                </div>

                {/* Body Content */}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-black text-gray-900 tracking-tight leading-snug group-hover:text-kits-red transition line-clamp-1">
                      {gallery.title}
                    </h3>
                    <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed font-normal">
                      {gallery.description}
                    </p>
                  </div>

                  {/* Cleanup Warning within Card if Applicable */}
                  {isDeletingFailed && (
                    <div className="p-2.5 bg-red-50 border border-red-200/80 rounded-xl text-[11px] text-red-900 space-y-1.5">
                      <span className="font-bold block">Storage Cleanup Failed:</span>
                      <p className="text-red-700 leading-tight">
                        {gallery.cleanup_last_error || 'Cloud storage object removal incomplete.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleRetryCleanup(gallery.id)}
                        disabled={isRetrying}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-red-800 underline hover:text-red-950 cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${isRetrying ? 'animate-spin' : ''}`} />
                        <span>{isRetrying ? 'Retrying Cleanup...' : 'Retry Cleanup Now'}</span>
                      </button>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-2 mt-auto">
                    <Link
                      to={`/admin/gallery/${gallery.id}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold transition cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Manage & Edit</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => setGalleryToDelete(gallery)}
                      className="p-2 rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                      title="Delete Gallery"
                      aria-label={`Delete gallery ${gallery.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Gallery Confirmation Modal */}
      <GalleryDeleteModal
        gallery={galleryToDelete}
        isOpen={Boolean(galleryToDelete)}
        onClose={() => setGalleryToDelete(null)}
        onDeleted={loadGalleries}
      />
    </div>
  );
}
