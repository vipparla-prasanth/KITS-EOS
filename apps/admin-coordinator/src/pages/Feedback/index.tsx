import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/LoadingState';
import { formatDateTime12h } from '@kits-eos/shared/src/utils/date';
import { 
  MessageSquare, 
  Star, 
  Search, 
  ThumbsUp,
  Filter,
  RotateCcw,
  Calendar,
  CheckSquare,
  Square,
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import type { FeedbackResponse } from '@kits-eos/shared/src/types/models';

type RatingFilterType = 'ALL' | '5' | '4_PLUS' | '3_PLUS' | 'BELOW_3';

interface ExtendedFeedbackItem extends FeedbackResponse {
  eventName: string;
  eventId: string;
  subEventName: string;
  studentName: string;
  rollNumber: string;
  college: string;
  department: string;
  avgScore: number;
}

export function FeedbackList() {
  const [feedbackList, setFeedbackList] = useState<ExtendedFeedbackItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters State
  const [selectedEventId, setSelectedEventId] = useState<string>('ALL');
  const [selectedSubEventId, setSelectedSubEventId] = useState<string>('ALL');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
  const [ratingFilter, setRatingFilter] = useState<RatingFilterType>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Deletion & Selection State
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [singleDeleteTarget, setSingleDeleteTarget] = useState<ExtendedFeedbackItem | null>(null);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // =========================================================================
  // DATA FETCHING
  // =========================================================================
  const fetchFeedback = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const { data, error: fetchErr } = await supabase
        .from('feedback_responses')
        .select(`
          id,
          sub_event_id,
          registration_id,
          rating_1,
          rating_2,
          rating_3,
          rating_4,
          rating_5,
          comments,
          created_at,
          sub_events (
            id,
            name,
            event_id,
            category_id,
            events (
              id,
              name
            ),
            categories (
              id,
              name,
              events (
                id,
                name
              )
            )
          ),
          registrations (
            id,
            teams (
              id,
              team_name,
              team_members (
                id,
                snapshot_name,
                snapshot_roll_number,
                snapshot_college,
                snapshot_department,
                is_leader
              )
            )
          )
        `)
        .order('created_at', { ascending: false });

      if (fetchErr) throw fetchErr;

      const rawList = (data as any[]) || [];
      const mapped: ExtendedFeedbackItem[] = rawList.map((fb) => {
        const sub = fb.sub_events;
        const eventObj = sub?.events || sub?.categories?.events;
        const evName = eventObj?.name || 'Main Event';
        const evId = eventObj?.id || sub?.event_id || '';
        const subName = sub?.name || 'Sub-Event';

        const teamsList = Array.isArray(fb.registrations?.teams)
          ? fb.registrations.teams
          : fb.registrations?.teams
          ? [fb.registrations.teams]
          : [];
        const team = teamsList[0];
        const rawMembers = Array.isArray(team?.team_members)
          ? team.team_members
          : team?.team_members
          ? [team.team_members]
          : [];
        const leader = rawMembers.find((m: any) => m.is_leader) || rawMembers[0];

        const avg = (fb.rating_1 + fb.rating_2 + fb.rating_3 + fb.rating_4 + fb.rating_5) / 5;

        return {
          ...fb,
          eventName: evName,
          eventId: evId,
          subEventName: subName,
          studentName: leader?.snapshot_name || 'Participant',
          rollNumber: leader?.snapshot_roll_number || 'N/A',
          college: leader?.snapshot_college || 'KITS',
          department: leader?.snapshot_department || 'General',
          avgScore: avg,
        };
      });

      setFeedbackList(mapped);
      // Prune any selectedIds that no longer exist
      const newIdSet = new Set(mapped.map((m) => m.id));
      setSelectedIds((prev) => {
        const next = new Set<string>();
        prev.forEach((id) => {
          if (newIdSet.has(id)) next.add(id);
        });
        return next;
      });
    } catch (err: any) {
      console.error('Failed to load feedback:', err);
      setError(err.message || 'Failed to load feedback submissions.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchFeedback();
  }, []);

  // =========================================================================
  // DYNAMIC FILTER OPTIONS
  // =========================================================================
  const filterOptions = useMemo(() => {
    const eventMap = new Map<string, string>();
    const subEventMap = new Map<string, { id: string; name: string; eventId: string }>();
    const deptSet = new Set<string>();

    feedbackList.forEach((fb) => {
      if (fb.eventId && fb.eventName) {
        eventMap.set(fb.eventId, fb.eventName);
      }
      if (fb.sub_event_id && fb.subEventName) {
        subEventMap.set(fb.sub_event_id, {
          id: fb.sub_event_id,
          name: fb.subEventName,
          eventId: fb.eventId,
        });
      }
      if (fb.department && fb.department.trim()) {
        deptSet.add(fb.department.trim());
      }
    });

    const events = Array.from(eventMap.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const allSubEvents = Array.from(subEventMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const availableSubEvents =
      selectedEventId === 'ALL'
        ? allSubEvents
        : allSubEvents.filter((s) => s.eventId === selectedEventId);

    const departments = Array.from(deptSet).sort((a, b) => a.localeCompare(b));

    return {
      events,
      subEvents: availableSubEvents,
      departments,
    };
  }, [feedbackList, selectedEventId]);

  // When selected event changes, reset sub-event if no longer valid
  useEffect(() => {
    if (selectedEventId !== 'ALL' && selectedSubEventId !== 'ALL') {
      const isValid = filterOptions.subEvents.some((s) => s.id === selectedSubEventId);
      if (!isValid) {
        setSelectedSubEventId('ALL');
      }
    }
  }, [selectedEventId, filterOptions.subEvents, selectedSubEventId]);

  // =========================================================================
  // FILTERED DATA CALCULATION
  // =========================================================================
  const filteredFeedback = useMemo(() => {
    return feedbackList.filter((fb) => {
      // 1. Event filter
      if (selectedEventId !== 'ALL' && fb.eventId !== selectedEventId) {
        return false;
      }

      // 2. Sub-Event filter
      if (selectedSubEventId !== 'ALL' && fb.sub_event_id !== selectedSubEventId) {
        return false;
      }

      // 3. Department filter
      if (selectedDepartment !== 'ALL' && fb.department !== selectedDepartment) {
        return false;
      }

      // 4. Rating filter
      if (ratingFilter === '5') {
        if (fb.avgScore < 4.99) return false;
      } else if (ratingFilter === '4_PLUS') {
        if (fb.avgScore < 4.0) return false;
      } else if (ratingFilter === '3_PLUS') {
        if (fb.avgScore < 3.0) return false;
      } else if (ratingFilter === 'BELOW_3') {
        if (fb.avgScore >= 3.0) return false;
      }

      // 5. Date Range filter
      if (dateFrom) {
        const itemDate = fb.created_at ? new Date(fb.created_at).getTime() : 0;
        const fromDate = new Date(`${dateFrom}T00:00:00`).getTime();
        if (itemDate < fromDate) return false;
      }
      if (dateTo) {
        const itemDate = fb.created_at ? new Date(fb.created_at).getTime() : 0;
        const toDate = new Date(`${dateTo}T23:59:59`).getTime();
        if (itemDate > toDate) return false;
      }

      // 6. Search query
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchSub = fb.subEventName.toLowerCase().includes(q);
        const matchEvent = fb.eventName.toLowerCase().includes(q);
        const matchName = fb.studentName.toLowerCase().includes(q);
        const matchRoll = fb.rollNumber.toLowerCase().includes(q);
        const matchCollege = fb.college.toLowerCase().includes(q);
        const matchDept = fb.department.toLowerCase().includes(q);
        const matchComment = fb.comments?.toLowerCase().includes(q);

        if (!matchSub && !matchEvent && !matchName && !matchRoll && !matchCollege && !matchDept && !matchComment) {
          return false;
        }
      }

      return true;
    });
  }, [
    feedbackList,
    selectedEventId,
    selectedSubEventId,
    selectedDepartment,
    ratingFilter,
    dateFrom,
    dateTo,
    searchTerm,
  ]);

  // Reset pagination to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    selectedEventId,
    selectedSubEventId,
    selectedDepartment,
    ratingFilter,
    dateFrom,
    dateTo,
    searchTerm,
    pageSize,
  ]);

  // =========================================================================
  // DYNAMIC RECALCULATED SUMMARY METRICS
  // =========================================================================
  const dynamicMetrics = useMemo(() => {
    const total = filteredFeedback.length;
    if (total === 0) {
      return {
        totalReviews: 0,
        avgOverall: '0.0',
        avgR1: '0.0',
        avgR2: '0.0',
        avgR3: '0.0',
        avgR4: '0.0',
        avgR5: '0.0',
      };
    }

    const sumTotal = filteredFeedback.reduce((acc, curr) => acc + curr.avgScore, 0);
    const sumR1 = filteredFeedback.reduce((acc, curr) => acc + curr.rating_1, 0);
    const sumR2 = filteredFeedback.reduce((acc, curr) => acc + curr.rating_2, 0);
    const sumR3 = filteredFeedback.reduce((acc, curr) => acc + curr.rating_3, 0);
    const sumR4 = filteredFeedback.reduce((acc, curr) => acc + curr.rating_4, 0);
    const sumR5 = filteredFeedback.reduce((acc, curr) => acc + curr.rating_5, 0);

    return {
      totalReviews: total,
      avgOverall: (sumTotal / total).toFixed(1),
      avgR1: (sumR1 / total).toFixed(1),
      avgR2: (sumR2 / total).toFixed(1),
      avgR3: (sumR3 / total).toFixed(1),
      avgR4: (sumR4 / total).toFixed(1),
      avgR5: (sumR5 / total).toFixed(1),
    };
  }, [filteredFeedback]);

  // =========================================================================
  // PAGINATION CALCULATION
  // =========================================================================
  const totalPages = Math.max(1, Math.ceil(filteredFeedback.length / pageSize));
  const pageStart = filteredFeedback.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const pageEnd = Math.min(currentPage * pageSize, filteredFeedback.length);
  const paginatedFeedback = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredFeedback.slice(start, start + pageSize);
  }, [filteredFeedback, currentPage, pageSize]);

  // =========================================================================
  // RESET ALL FILTERS
  // =========================================================================
  const handleResetFilters = () => {
    setSelectedEventId('ALL');
    setSelectedSubEventId('ALL');
    setSelectedDepartment('ALL');
    setRatingFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSearchTerm('');
    setCurrentPage(1);
  };

  const hasActiveFilters =
    selectedEventId !== 'ALL' ||
    selectedSubEventId !== 'ALL' ||
    selectedDepartment !== 'ALL' ||
    ratingFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(searchTerm.trim());

  // =========================================================================
  // SELECTION HANDLERS
  // =========================================================================
  const isAllPageSelected =
    paginatedFeedback.length > 0 &&
    paginatedFeedback.every((fb) => selectedIds.has(fb.id));

  const handleToggleSelectAllPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllPageSelected) {
        paginatedFeedback.forEach((fb) => next.delete(fb.id));
      } else {
        paginatedFeedback.forEach((fb) => next.add(fb.id));
      }
      return next;
    });
  };

  const handleToggleSelectReview = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  // =========================================================================
  // DELETION HANDLERS (RPC: admin_delete_feedback_responses)
  // =========================================================================
  const handleConfirmSingleDelete = async () => {
    if (!singleDeleteTarget) return;

    try {
      setIsDeleting(true);
      setError(null);

      const { data, error: rpcErr } = await supabase.rpc('admin_delete_feedback_responses', {
        p_feedback_ids: [singleDeleteTarget.id],
      });

      if (rpcErr || (data && !data.success)) {
        throw new Error(rpcErr?.message || data?.message || 'Failed to delete feedback entry.');
      }

      setSuccessMessage(`Feedback response by ${singleDeleteTarget.studentName} deleted successfully.`);
      setSingleDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(singleDeleteTarget.id);
        return next;
      });
      await fetchFeedback();
    } catch (err: any) {
      console.error('Delete error:', err);
      setError(err.message || 'Failed to delete feedback.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.size === 0) return;

    try {
      setIsDeleting(true);
      setError(null);

      const idsToDelete = Array.from(selectedIds);
      const { data, error: rpcErr } = await supabase.rpc('admin_delete_feedback_responses', {
        p_feedback_ids: idsToDelete,
      });

      if (rpcErr || (data && !data.success)) {
        throw new Error(rpcErr?.message || data?.message || 'Failed to delete selected feedback entries.');
      }

      const count = data?.deleted_count || idsToDelete.length;
      setSuccessMessage(`Successfully deleted ${count} feedback review${count > 1 ? 's' : ''}.`);
      setSelectedIds(new Set());
      setIsBulkDeleteModalOpen(false);
      await fetchFeedback();
    } catch (err: any) {
      console.error('Bulk delete error:', err);
      setError(err.message || 'Failed to execute bulk feedback deletion.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return <LoadingState message="Loading Student Feedback..." />;
  }

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Student Feedback & Experience Reviews"
        description="Comprehensive participant evaluations, ratings across 5 institutional criteria, and suggestions."
      />

      {/* Notifications */}
      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-bold flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 font-bold flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => setError(null)}
            className="text-red-700 hover:text-red-900 p-1 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* =========================================================================
          SECTION 1: DEDICATED FEEDBACK FILTERS PANEL (BEFORE SUMMARY CARDS)
          ========================================================================= */}
      <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-50 text-kits-blue rounded-xl">
              <Filter className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-gray-900 uppercase tracking-tight">
                Feedback Filters
              </h3>
              <p className="text-[11px] text-gray-500 font-medium">
                Filter by Event, Sub-Event, Department, Star Rating, and Date range. Summary metrics recalculate automatically.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
            <span className="text-xs font-mono font-bold text-gray-500 bg-gray-50 px-2.5 py-1 rounded-lg border border-gray-200">
              {filteredFeedback.length} of {feedbackList.length} items
            </span>
          </div>
        </div>

        {/* Filter Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Event Dropdown */}
          <div className="space-y-1">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-500">
              Event
            </label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer truncate"
            >
              <option value="ALL">All Events ({filterOptions.events.length})</option>
              {filterOptions.events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>
          </div>

          {/* Sub-Event Dropdown */}
          <div className="space-y-1">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-500">
              Sub-Event
            </label>
            <select
              value={selectedSubEventId}
              onChange={(e) => setSelectedSubEventId(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer truncate"
            >
              <option value="ALL">All Sub-Events ({filterOptions.subEvents.length})</option>
              {filterOptions.subEvents.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          {/* Department Dropdown */}
          <div className="space-y-1">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-500">
              Department
            </label>
            <select
              value={selectedDepartment}
              onChange={(e) => setSelectedDepartment(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer truncate"
            >
              <option value="ALL">All Departments ({filterOptions.departments.length})</option>
              {filterOptions.departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          {/* Rating Dropdown */}
          <div className="space-y-1">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-500">
              Rating
            </label>
            <select
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value as RatingFilterType)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer"
            >
              <option value="ALL">All Ratings</option>
              <option value="5">5.0 Stars (Perfect)</option>
              <option value="4_PLUS">4.0 Stars & Above</option>
              <option value="3_PLUS">3.0 Stars & Above</option>
              <option value="BELOW_3">Below 3.0 Stars</option>
            </select>
          </div>

          {/* Date Range (From & To) */}
          <div className="space-y-1">
            <label className="block text-[10px] font-black uppercase tracking-wider text-gray-500">
              Date Range
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                title="From Date"
                className="w-full px-2 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-[11px] font-mono focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                title="To Date"
                className="w-full px-2 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-[11px] font-mono focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="pt-2 flex items-center gap-2 flex-wrap border-t border-gray-100">
            <span className="text-[10px] font-black uppercase text-gray-400">Active:</span>

            {selectedEventId !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-kits-blue border border-blue-200">
                <span>Event: {filterOptions.events.find((e) => e.id === selectedEventId)?.name || 'Selected'}</span>
                <button
                  onClick={() => setSelectedEventId('ALL')}
                  className="hover:text-blue-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {selectedSubEventId !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-kits-blue border border-blue-200">
                <span>Sub-Event: {filterOptions.subEvents.find((s) => s.id === selectedSubEventId)?.name || 'Selected'}</span>
                <button
                  onClick={() => setSelectedSubEventId('ALL')}
                  className="hover:text-blue-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {selectedDepartment !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                <span>Dept: {selectedDepartment}</span>
                <button
                  onClick={() => setSelectedDepartment('ALL')}
                  className="hover:text-purple-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {ratingFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                <span>
                  Rating: {ratingFilter === '5' ? '5.0 ★' : ratingFilter === '4_PLUS' ? '4.0+ ★' : ratingFilter === '3_PLUS' ? '3.0+ ★' : '< 3.0 ★'}
                </span>
                <button
                  onClick={() => setRatingFilter('ALL')}
                  className="hover:text-amber-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {(dateFrom || dateTo) && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                <Calendar className="h-3 w-3 text-emerald-600" />
                <span>
                  {dateFrom || 'Any'} → {dateTo || 'Today'}
                </span>
                <button
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="hover:text-emerald-950 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {searchTerm.trim() && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-800 border border-gray-200">
                <Search className="h-3 w-3 text-gray-500" />
                <span>"{searchTerm.trim()}"</span>
                <button
                  onClick={() => setSearchTerm('')}
                  className="hover:text-gray-900 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          SECTION 2: DYNAMICALLY RECALCULATED SUMMARY KPI CARDS
          ========================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Average Rating */}
        <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-2xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-gray-400">
              Average Rating
            </span>
            <div className="flex items-center gap-2">
              <h3 className="text-4xl font-black text-gray-900">{dynamicMetrics.avgOverall}</h3>
              <div className="flex text-amber-400">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`h-4 w-4 ${
                      parseFloat(dynamicMetrics.avgOverall) >= s
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-gray-200'
                    }`}
                  />
                ))}
              </div>
            </div>
            <p className="text-[11px] text-gray-500 font-medium">
              Calculated across {dynamicMetrics.totalReviews} filtered review{dynamicMetrics.totalReviews !== 1 ? 's' : ''}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-50 text-amber-600 shrink-0">
            <ThumbsUp className="h-6 w-6" />
          </div>
        </div>

        {/* Card 2: Total Reviews */}
        <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-2xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-gray-400">
              Total Reviews
            </span>
            <div className="flex items-baseline gap-2">
              <h3 className="text-4xl font-black text-gray-900">{dynamicMetrics.totalReviews}</h3>
              <span className="text-xs font-bold text-gray-400">
                / {feedbackList.length} total
              </span>
            </div>
            <p className="text-[11px] text-emerald-600 font-bold">
              Verified participant responses
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-blue-50 text-kits-blue shrink-0">
            <MessageSquare className="h-6 w-6" />
          </div>
        </div>

        {/* Card 3: Evaluation Criteria Breakdown */}
        <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-gray-400">
              Evaluation Criteria (Filtered Averages)
            </span>
            <span className="text-[10px] font-mono font-bold text-kits-blue bg-blue-50 px-2 py-0.5 rounded">
              1 to 5 Stars
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1 pt-3 text-center">
            <div className="p-1.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[9px] font-bold text-gray-400 uppercase block truncate">Overall</span>
              <span className="text-xs font-black text-gray-900 mt-0.5 block">{dynamicMetrics.avgR1}★</span>
            </div>
            <div className="p-1.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[9px] font-bold text-gray-400 uppercase block truncate">Org</span>
              <span className="text-xs font-black text-gray-900 mt-0.5 block">{dynamicMetrics.avgR2}★</span>
            </div>
            <div className="p-1.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[9px] font-bold text-gray-400 uppercase block truncate">Venue</span>
              <span className="text-xs font-black text-gray-900 mt-0.5 block">{dynamicMetrics.avgR3}★</span>
            </div>
            <div className="p-1.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[9px] font-bold text-gray-400 uppercase block truncate">Content</span>
              <span className="text-xs font-black text-gray-900 mt-0.5 block">{dynamicMetrics.avgR4}★</span>
            </div>
            <div className="p-1.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[9px] font-bold text-gray-400 uppercase block truncate">Coords</span>
              <span className="text-xs font-black text-gray-900 mt-0.5 block">{dynamicMetrics.avgR5}★</span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 3: STICKY BULK ACTION BAR (WHEN ITEMS SELECTED)
          ========================================================================= */}
      {selectedIds.size > 0 && (
        <div className="sticky top-4 z-40 bg-slate-900 text-white rounded-2xl p-4 shadow-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-800 rounded-xl text-kits-blue">
              <CheckSquare className="h-5 w-5 text-blue-400" />
            </div>
            <div>
              <div className="text-sm font-black">
                {selectedIds.size} feedback review{selectedIds.size > 1 ? 's' : ''} selected
              </div>
              <p className="text-[11px] text-slate-400">
                You can delete the selected reviews permanently from production.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClearSelection}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
            >
              <X className="h-3.5 w-3.5" />
              <span>Deselect All</span>
            </button>

            <button
              type="button"
              onClick={() => setIsBulkDeleteModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-kits-red hover:bg-red-700 text-white text-xs font-black uppercase tracking-wider transition shadow-md cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Selected ({selectedIds.size})</span>
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          SECTION 4: FEEDBACK LIST & REVIEW CARDS
          ========================================================================= */}
      <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs overflow-hidden">
        {/* Table / List Header Toolbar */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            {/* Master Select All Checkbox */}
            <button
              type="button"
              onClick={handleToggleSelectAllPage}
              disabled={paginatedFeedback.length === 0}
              className="p-1 rounded-lg text-gray-500 hover:text-gray-900 transition cursor-pointer disabled:opacity-40"
              title={isAllPageSelected ? 'Deselect page' : 'Select page'}
            >
              {isAllPageSelected ? (
                <CheckSquare className="h-5 w-5 text-kits-blue" />
              ) : (
                <Square className="h-5 w-5 text-gray-400" />
              )}
            </button>

            {/* Search Input */}
            <div className="relative flex-1 sm:w-80">
              <Search className="h-4 w-4 absolute left-3 top-2.5 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by student, roll no, comments..."
                className="w-full pl-9 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue"
              />
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-gray-500 font-medium w-full sm:w-auto justify-between sm:justify-end">
            <span>
              Showing {pageStart}-{pageEnd} of {filteredFeedback.length}
            </span>

            {/* Page Size Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-gray-400">Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-700 cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {filteredFeedback.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-3">
            <div className="p-3 bg-gray-50 rounded-2xl w-fit mx-auto text-gray-400">
              <MessageSquare className="h-8 w-8" />
            </div>
            <h4 className="text-sm font-black text-gray-800 uppercase tracking-tight">
              No Feedback Entries Match Filters
            </h4>
            <p className="text-xs text-gray-500 max-w-sm mx-auto">
              No participant reviews matched your active filter selections. Try clearing or expanding your filters.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset All Filters</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {paginatedFeedback.map((fb) => {
              const isSelected = selectedIds.has(fb.id);
              const avgScore = fb.avgScore.toFixed(1);

              return (
                <div
                  key={fb.id}
                  className={`p-5 transition space-y-3.5 ${
                    isSelected ? 'bg-blue-50/40' : 'hover:bg-gray-50/70'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {/* Checkbox */}
                      <button
                        type="button"
                        onClick={() => handleToggleSelectReview(fb.id)}
                        className="mt-1 text-gray-400 hover:text-kits-blue transition cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-kits-blue" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      {/* Student & Event Info */}
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm text-gray-900">
                            {fb.studentName}
                          </span>
                          <span className="font-mono text-xs text-gray-500">
                            ({fb.rollNumber})
                          </span>
                          <span className="text-[10px] font-black uppercase bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full">
                            {fb.department}
                          </span>
                          <span className="text-[10px] font-bold text-gray-400">
                            • {fb.college}
                          </span>
                        </div>

                        <div className="text-xs text-gray-500 flex items-center gap-2 flex-wrap">
                          <span>
                            Sub-event: <strong className="text-gray-800">{fb.subEventName}</strong>
                          </span>
                          <span className="text-gray-300">•</span>
                          <span>Event: {fb.eventName}</span>
                          {fb.created_at && (
                            <>
                              <span className="text-gray-300">•</span>
                              <span className="font-mono text-gray-400">
                                {formatDateTime12h(fb.created_at)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right side: Star Score & Individual Delete */}
                    <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                      <div className="flex items-center gap-1.5 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200">
                        <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                        <span className="font-black text-xs sm:text-sm text-amber-900">
                          {avgScore} / 5.0
                        </span>
                      </div>

                      {/* Individual Delete Button */}
                      <button
                        type="button"
                        onClick={() => setSingleDeleteTarget(fb)}
                        className="p-2 rounded-xl text-gray-400 hover:text-kits-red hover:bg-red-50 border border-transparent hover:border-red-100 transition cursor-pointer"
                        title="Delete Review"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Individual Scores Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                    <div>
                      <span className="text-gray-400 block text-[9px] font-black uppercase">
                        1. Overall
                      </span>
                      <span className="font-black text-gray-800 flex items-center gap-1 mt-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {fb.rating_1} / 5
                      </span>
                    </div>

                    <div>
                      <span className="text-gray-400 block text-[9px] font-black uppercase">
                        2. Organization
                      </span>
                      <span className="font-black text-gray-800 flex items-center gap-1 mt-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {fb.rating_2} / 5
                      </span>
                    </div>

                    <div>
                      <span className="text-gray-400 block text-[9px] font-black uppercase">
                        3. Venue
                      </span>
                      <span className="font-black text-gray-800 flex items-center gap-1 mt-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {fb.rating_3} / 5
                      </span>
                    </div>

                    <div>
                      <span className="text-gray-400 block text-[9px] font-black uppercase">
                        4. Content
                      </span>
                      <span className="font-black text-gray-800 flex items-center gap-1 mt-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {fb.rating_4} / 5
                      </span>
                    </div>

                    <div>
                      <span className="text-gray-400 block text-[9px] font-black uppercase">
                        5. Coordinators
                      </span>
                      <span className="font-black text-gray-800 flex items-center gap-1 mt-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {fb.rating_5} / 5
                      </span>
                    </div>
                  </div>

                  {/* Comments Callout */}
                  {fb.comments && fb.comments.trim().length > 0 ? (
                    <div className="p-3 bg-white rounded-xl border border-gray-200 text-xs text-gray-700 italic shadow-2xs">
                      "{fb.comments}"
                    </div>
                  ) : (
                    <div className="text-[11px] text-gray-400 italic">
                      No written remarks provided.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Toolbar */}
        {filteredFeedback.length > 0 && (
          <div className="p-4 sm:p-5 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs text-gray-500 font-medium">
              Page {currentPage} of {totalPages}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 transition cursor-pointer flex items-center gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 transition cursor-pointer flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* =========================================================================
          MODAL 1: SINGLE REVIEW DELETION CONFIRMATION
          ========================================================================= */}
      {singleDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-red-100 text-kits-red rounded-xl">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase text-gray-900">
                    Delete Feedback Review
                  </h3>
                  <p className="text-[10px] text-gray-500">Permanent Administrative Action</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSingleDeleteTarget(null)}
                className="p-1 hover:bg-gray-100 rounded-xl text-gray-400 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <p className="text-gray-600">
                Are you sure you want to permanently delete this participant feedback review?
              </p>

              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
                <div className="font-bold text-gray-900">
                  {singleDeleteTarget.studentName} ({singleDeleteTarget.rollNumber})
                </div>
                <div className="text-[11px] text-gray-500">
                  {singleDeleteTarget.subEventName} • Rating: {singleDeleteTarget.avgScore.toFixed(1)} ★
                </div>
                {singleDeleteTarget.comments && (
                  <div className="text-[11px] text-gray-700 italic pt-1 border-t border-gray-200">
                    "{singleDeleteTarget.comments}"
                  </div>
                )}
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  This action is permanent and recorded in the audit log. Unlocked certificates for this participant remain valid.
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setSingleDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmSingleDelete}
                disabled={isDeleting}
                className="px-5 py-2.5 rounded-xl bg-kits-red text-white text-xs font-black uppercase tracking-wider hover:bg-red-700 disabled:opacity-50 transition shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isDeleting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: BULK REVIEW DELETION CONFIRMATION
          ========================================================================= */}
      {isBulkDeleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-red-100 text-kits-red rounded-xl">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase text-gray-900">
                    Bulk Delete Feedback ({selectedIds.size})
                  </h3>
                  <p className="text-[10px] text-gray-500">Irreversible Action</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(false)}
                className="p-1 hover:bg-gray-100 rounded-xl text-gray-400 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-gray-700 leading-relaxed">
                You are about to delete <strong>{selectedIds.size}</strong> participant feedback response{selectedIds.size > 1 ? 's' : ''} from production.
              </p>

              <div className="p-3 bg-red-50 rounded-xl border border-red-200 text-red-900 text-[11px] space-y-1">
                <span className="font-black block uppercase">Warning:</span>
                <p>
                  This operation deletes {selectedIds.size} reviews atomically. An administrative audit log entry will be saved with the deletion timestamp and response IDs.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsBulkDeleteModalOpen(false)}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isDeleting}
                className="px-5 py-2.5 rounded-xl bg-kits-red text-white text-xs font-black uppercase tracking-wider hover:bg-red-700 disabled:opacity-50 transition shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isDeleting ? 'Deleting...' : `Delete ${selectedIds.size} Reviews`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
