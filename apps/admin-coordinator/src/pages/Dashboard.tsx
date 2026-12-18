import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import { ErrorState } from '../components/ui/ErrorState';
import { DashboardSkeleton } from '../components/dashboard/DashboardSkeleton';
import { Link } from 'react-router-dom';
import { 
  ClipboardList, 
  CreditCard, 
  CheckSquare, 
  Trophy, 
  Award, 
  MessageSquare, 
  AlertTriangle, 
  ArrowRight,
  TrendingUp,
  Plus,
  BarChart3,
  Filter,
  Layers
} from 'lucide-react';
import type { DashboardMetrics, AuditLog } from '@kits-eos/shared/src/types/models';
import { RevealOnScroll } from '../components/motion/RevealOnScroll';
import { AdminOperationsHero } from '../components/dashboard/AdminOperationsHero';
import { useAuth } from '../context/AuthContext';

interface EventItem {
  id: string;
  name: string;
}

interface CategoryItem {
  id: string;
  name: string;
  event_id: string;
}

interface SubEventItem {
  id: string;
  name: string;
  category_id?: string | null;
  event_id?: string | null;
  is_free?: boolean;
}

interface DashboardRegRecord {
  id: string;
  sub_event_id: string;
  status: string;
  payment_status?: string | null;
  payment_amount?: number | null;
  has_attended?: boolean;
  event_id?: string | null;
  category_id?: string | null;
}

export function Dashboard() {
  const { user } = useAuth();

  const [metrics, setMetrics] = useState<DashboardMetrics>({
    totalEvents: 0,
    totalCategories: 0,
    totalSubEvents: 0,
    totalCoordinators: 0,
    totalRegistrations: 0,
    confirmedRegistrations: 0,
    totalRevenue: 0,
    totalAttendance: 0,
    totalCertificates: 0,
    totalFeedback: 0,
    openComplaints: 0,
  });

  const [recentLogs, setRecentLogs] = useState<AuditLog[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [subEvents, setSubEvents] = useState<SubEventItem[]>([]);
  const [registrations, setRegistrations] = useState<DashboardRegRecord[]>([]);

  // Filter States (Part C3)
  const [selectedEventId, setSelectedEventId] = useState<string>('ALL');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [selectedSubEventId, setSelectedSubEventId] = useState<string>('ALL');
  const [selectedPayStatus, setSelectedPayStatus] = useState<string>('ALL');
  const [selectedAttendStatus, setSelectedAttendStatus] = useState<string>('ALL');

  // Progressive Loading State Architecture
  const [isLoading, setIsLoading] = useState(true);
  const [isFilterDataLoading, setIsFilterDataLoading] = useState(false);
  const [hasStartedScopedLoad, setHasStartedScopedLoad] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Authoritative Admin Display Name (Google metadata / profile / fallback ADMIN)
  const adminDisplayName = useMemo(() => {
    const rawName = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.user_metadata?.given_name;
    if (rawName && typeof rawName === 'string' && rawName.trim().length > 0) {
      return rawName.trim().toUpperCase();
    }
    return 'ADMIN';
  }, [user]);

  // STAGE 1: Critical Path (Canonical RPC metrics & Events list)
  // Blocks only the initial skeleton -> UI transition (< 150-200ms)
  useEffect(() => {
    let isMounted = true;

    async function loadCriticalDashboard() {
      try {
        setIsLoading(true);
        setError(null);

        const [rpcRes, evRes] = await Promise.all([
          supabase.rpc('admin_get_dashboard_metrics'),
          supabase.from('events').select('id, name').neq('status', 'PERMANENTLY_DELETED').order('name')
        ]);

        if (rpcRes.error) throw rpcRes.error;

        if (isMounted) {
          if (rpcRes.data) {
            setMetrics({
              totalEvents: rpcRes.data.totalEvents || 0,
              totalCategories: rpcRes.data.totalCategories || 0,
              totalSubEvents: rpcRes.data.totalSubEvents || 0,
              totalCoordinators: rpcRes.data.totalCoordinators ?? 0,
              totalRegistrations: rpcRes.data.totalRegistrations || 0,
              confirmedRegistrations: rpcRes.data.confirmedRegistrations || 0,
              individualRegistrations: rpcRes.data.individualRegistrations ?? 0,
              teamRegistrations: rpcRes.data.teamRegistrations ?? 0,
              individualParticipants: rpcRes.data.individualParticipants ?? 0,
              teamParticipants: rpcRes.data.teamParticipants ?? 0,
              totalParticipants: rpcRes.data.totalParticipants ?? 0,
              totalRevenue: Number(rpcRes.data.totalRevenue) || 0,
              totalAttendance: rpcRes.data.totalAttendance || 0,
              totalCertificates: rpcRes.data.totalCertificates || 0,
              totalFeedback: rpcRes.data.totalFeedback || 0,
              openComplaints: rpcRes.data.openComplaints || 0,
            });

            if (rpcRes.data.recentLogs) {
              setRecentLogs(rpcRes.data.recentLogs as AuditLog[]);
            }
          }

          if (evRes.data) {
            setEvents(evRes.data as EventItem[]);
          }

          // Unblock primary dashboard render immediately!
          setIsLoading(false);
        }
      } catch (err: any) {
        console.error('Failed to load admin dashboard:', err);
        if (isMounted) {
          setError(err.message || 'Failed to load metrics.');
          setIsLoading(false);
        }
      }
    }

    loadCriticalDashboard();

    return () => {
      isMounted = false;
    };
  }, []);

  // STAGE 2: Filter Hierarchy (Categories & Sub-Events) in background
  useEffect(() => {
    let isMounted = true;

    async function loadFilterHierarchy() {
      try {
        const [catRes, subRes] = await Promise.all([
          supabase.from('categories').select('id, name, event_id').neq('status', 'PERMANENTLY_DELETED').order('name'),
          supabase.from('sub_events').select('id, name, category_id, event_id, is_free').neq('status', 'PERMANENTLY_DELETED').order('name')
        ]);

        if (isMounted) {
          if (catRes.data) setCategories(catRes.data as CategoryItem[]);
          if (subRes.data) setSubEvents(subRes.data as SubEventItem[]);
        }
      } catch (err) {
        console.warn('Background load of filter categories/sub-events notice:', err);
      }
    }

    loadFilterHierarchy();

    return () => {
      isMounted = false;
    };
  }, []);

  // STAGE 3: Scoped Registration & Attendance Data (Deferred in background)
  useEffect(() => {
    if (!isLoading && !hasStartedScopedLoad) {
      setHasStartedScopedLoad(true);
      let isMounted = true;

      async function loadScopedData() {
        try {
          setIsFilterDataLoading(true);

          // Highly optimized query:
          // 1. Registrations: select only required fields (avoiding deep join on sub_events and categories)
          // 2. Attendance records: select only team_id & sub_event_id (avoiding team_members join)
          const [regsRes, attendRes] = await Promise.all([
            supabase.from('registrations').select(`
              id,
              sub_event_id,
              status,
              payments (
                amount,
                status
              ),
              teams (
                id
              )
            `),
            supabase.from('attendance_records').select('team_id, sub_event_id')
          ]);

          if (isMounted && regsRes.data) {
            // Build attendance set by team_id
            const attendSet = new Set<string>();
            (attendRes.data || []).forEach((a: any) => {
              if (a.team_id) {
                attendSet.add(a.team_id);
              }
            });

            // Fast Map lookup for sub_event -> event_id & category_id
            const subMap = new Map<string, { event_id: string | null; category_id: string | null }>();
            subEvents.forEach((s) => {
              subMap.set(s.id, {
                event_id: s.event_id || null,
                category_id: s.category_id || null,
              });
            });

            const catMap = new Map<string, string>();
            categories.forEach((c) => {
              catMap.set(c.id, c.event_id);
            });

            const normalizedRegs: DashboardRegRecord[] = (regsRes.data || []).map((r: any) => {
              const subInfo = subMap.get(r.sub_event_id);
              const catId = subInfo?.category_id || null;
              const evId = subInfo?.event_id || (catId ? catMap.get(catId) || null : null);

              const payList = Array.isArray(r.payments) ? r.payments : (r.payments ? [r.payments] : []);
              const successPay = payList.find((p: any) => p.status === 'SUCCESS');
              const pendingPay = payList.find((p: any) => p.status === 'PENDING');
              const primaryPay = successPay || pendingPay || payList[0];

              const team = Array.isArray(r.teams) ? r.teams[0] : r.teams;
              const hasAttended = team?.id ? attendSet.has(team.id) : false;

              return {
                id: r.id,
                sub_event_id: r.sub_event_id,
                status: r.status,
                payment_status: primaryPay?.status || null,
                payment_amount: primaryPay?.amount ? Number(primaryPay.amount) : null,
                has_attended: hasAttended,
                event_id: evId,
                category_id: catId
              };
            });

            setRegistrations(normalizedRegs);
          }
        } catch (err) {
          console.warn('Background load of scoped registration data notice:', err);
        } finally {
          if (isMounted) {
            setIsFilterDataLoading(false);
          }
        }
      }

      // Schedule asynchronously so critical dashboard render remains silky smooth
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        const handle = (window as any).requestIdleCallback(() => {
          loadScopedData();
        }, { timeout: 1500 });
        return () => {
          if ('cancelIdleCallback' in window) {
            (window as any).cancelIdleCallback(handle);
          }
        };
      } else {
        const timer = setTimeout(loadScopedData, 150);
        return () => clearTimeout(timer);
      }
    }
  }, [isLoading, hasStartedScopedLoad, subEvents, categories]);

  // Cascading Categories based on selected Event
  const availableCategories = useMemo(() => {
    if (selectedEventId === 'ALL') return categories;
    return categories.filter((c) => c.event_id === selectedEventId);
  }, [categories, selectedEventId]);

  // Cascading Sub-Events based on selected Event & Category
  const availableSubEvents = useMemo(() => {
    let list = subEvents;
    if (selectedEventId !== 'ALL') {
      const catIds = new Set(categories.filter((c) => c.event_id === selectedEventId).map((c) => c.id));
      list = list.filter((s) => (s.event_id === selectedEventId) || (s.category_id && catIds.has(s.category_id)));
    }
    if (selectedCategoryId !== 'ALL') {
      list = list.filter((s) => s.category_id === selectedCategoryId);
    }
    return list;
  }, [subEvents, categories, selectedEventId, selectedCategoryId]);

  const hasActiveFilters = 
    selectedEventId !== 'ALL' ||
    selectedCategoryId !== 'ALL' ||
    selectedSubEventId !== 'ALL' ||
    selectedPayStatus !== 'ALL' ||
    selectedAttendStatus !== 'ALL';

  const resetFilters = () => {
    setSelectedEventId('ALL');
    setSelectedCategoryId('ALL');
    setSelectedSubEventId('ALL');
    setSelectedPayStatus('ALL');
    setSelectedAttendStatus('ALL');
  };

  // Scoped Metrics Calculation (Part C3)
  const scopedMetrics = useMemo(() => {
    // If default Overall view, always return authoritative canonical RPC metrics instantly
    if (!hasActiveFilters) {
      return {
        totalRegistrations: metrics.totalRegistrations,
        confirmedRegistrations: metrics.confirmedRegistrations,
        totalRevenue: metrics.totalRevenue,
        pendingRevenue: 0,
        totalAttendance: metrics.totalAttendance,
        scopedSubEventsCount: metrics.totalEvents,
      };
    }

    // Filter registrations according to scope
    const filtered = registrations.filter((reg) => {
      if (selectedEventId !== 'ALL' && reg.event_id !== selectedEventId) return false;
      if (selectedCategoryId !== 'ALL' && reg.category_id !== selectedCategoryId) return false;
      if (selectedSubEventId !== 'ALL' && reg.sub_event_id !== selectedSubEventId) return false;

      if (selectedPayStatus !== 'ALL') {
        if (selectedPayStatus === 'SUCCESS' && reg.payment_status !== 'SUCCESS') return false;
        if (selectedPayStatus === 'PENDING' && reg.payment_status !== 'PENDING') return false;
      }

      if (selectedAttendStatus !== 'ALL') {
        if (selectedAttendStatus === 'ATTENDED' && !reg.has_attended) return false;
        if (selectedAttendStatus === 'NOT_ATTENDED' && reg.has_attended) return false;
      }

      return true;
    });

    let verifiedRevenue = 0;
    let pendingRev = 0;
    let attendanceCount = 0;
    let confirmedCount = 0;

    filtered.forEach((r) => {
      if (r.status === 'CONFIRMED') confirmedCount++;
      if (r.payment_status === 'SUCCESS' && r.payment_amount) {
        verifiedRevenue += r.payment_amount;
      }
      if (r.payment_status === 'PENDING' && r.payment_amount) {
        pendingRev += r.payment_amount;
      }
      if (r.has_attended) attendanceCount++;
    });

    return {
      totalRegistrations: filtered.length,
      confirmedRegistrations: confirmedCount,
      totalRevenue: verifiedRevenue,
      pendingRevenue: pendingRev,
      totalAttendance: attendanceCount,
      scopedSubEventsCount: availableSubEvents.length,
    };
  }, [hasActiveFilters, registrations, selectedEventId, selectedCategoryId, selectedSubEventId, selectedPayStatus, selectedAttendStatus, metrics, availableSubEvents]);

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  if (error) {
    return <ErrorState message={error} />;
  }

  return (
    <div className="space-y-6 sm:space-y-8 pb-12 font-sans">
      {/* =========================================================================
          PART C1: POLISHED KITS-RED WELCOME CARD
          ========================================================================= */}
      <div className="stagger-1">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-kits-red via-[#B20E28] to-[#870A1E] text-white p-6 sm:p-8 lg:p-9 shadow-lg border border-red-900/30">
          {/* Subtle Ambient Background Lighting */}
          <div className="absolute top-0 right-0 -mt-12 -mr-12 w-80 h-80 bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-1/3 -mb-12 w-64 h-64 bg-black/20 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-white text-[10px] sm:text-[11px] font-black uppercase tracking-wider shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>KITS-AKSHAR-EOS CENTRAL OPERATIONS</span>
              </div>

              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight uppercase">
                  WELCOME, {adminDisplayName}
                </h1>
                <p className="text-xs sm:text-sm text-red-100/90 font-medium max-w-xl leading-relaxed">
                  Your central workspace for KITS-AKSHAR-EOS operations.
                </p>
              </div>
            </div>

            {/* Quick Actions (Touch Target >= 44px) */}
            <div className="flex items-center gap-3 shrink-0 flex-wrap">
              <Link
                to="/admin/analytics"
                className="inline-flex items-center justify-center px-4.5 py-2.5 rounded-xl bg-white text-kits-blue text-xs font-black uppercase tracking-wider hover:bg-red-50 hover:text-kits-blue transition shadow-md min-h-[44px] cursor-pointer active:scale-95"
              >
                <BarChart3 className="mr-1.5 h-4 w-4 text-kits-blue" />
                <span>View Analytics</span>
              </Link>
              <Link
                to="/admin/events/new"
                className="inline-flex items-center justify-center px-4.5 py-2.5 rounded-xl bg-kits-blue text-white text-xs font-black uppercase tracking-wider hover:bg-blue-900 transition shadow-md min-h-[44px] cursor-pointer active:scale-95"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                <span>Create New Event</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Operations Overview Hero */}
      <div className="stagger-2">
        <AdminOperationsHero />
      </div>

      {/* =========================================================================
          PART C3: COMPACT DASHBOARD FILTER PANEL & SCOPED METRICS
          ========================================================================= */}
      <div className="stagger-3 space-y-4">
        {/* Compact Filter Controls */}
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-kits-red" />
              <span className="text-xs font-black uppercase tracking-wider text-gray-900">
                Dashboard Operational Filters
              </span>
              <span className="text-[10px] font-bold text-gray-400">
                ({hasActiveFilters ? 'Scoped View' : 'Overall View'})
              </span>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-bold text-kits-red hover:underline cursor-pointer"
              >
                Reset to Overall
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Filter: Main Event */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Scope / Event
              </label>
              <select
                value={selectedEventId}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  setSelectedCategoryId('ALL');
                  setSelectedSubEventId('ALL');
                }}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:bg-white focus:ring-1 focus:ring-kits-blue"
              >
                <option value="ALL">Overall / All Events ({events.length})</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.name}</option>
                ))}
              </select>
            </div>

            {/* Filter: Category (where available) */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Category
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => {
                  setSelectedCategoryId(e.target.value);
                  setSelectedSubEventId('ALL');
                }}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:bg-white focus:ring-1 focus:ring-kits-blue"
              >
                <option value="ALL">All Categories ({availableCategories.length})</option>
                {availableCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            {/* Filter: Sub-Event */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Sub-Event
              </label>
              <select
                value={selectedSubEventId}
                onChange={(e) => setSelectedSubEventId(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:bg-white focus:ring-1 focus:ring-kits-blue"
              >
                <option value="ALL">All Sub-Events ({availableSubEvents.length})</option>
                {availableSubEvents.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            {/* Filter: Payment Status */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Payment Status
              </label>
              <select
                value={selectedPayStatus}
                onChange={(e) => setSelectedPayStatus(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:bg-white focus:ring-1 focus:ring-kits-blue"
              >
                <option value="ALL">All Payments</option>
                <option value="SUCCESS">SUCCESS (Verified Paid)</option>
                <option value="PENDING">PENDING Payments</option>
              </select>
            </div>

            {/* Filter: Attendance Status */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Attendance Status
              </label>
              <select
                value={selectedAttendStatus}
                onChange={(e) => setSelectedAttendStatus(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:bg-white focus:ring-1 focus:ring-kits-blue"
              >
                <option value="ALL">All Attendance</option>
                <option value="ATTENDED">Attended / Checked-in</option>
                <option value="NOT_ATTENDED">Not Attended</option>
              </select>
            </div>
          </div>
        </div>

        {/* Scoped Metric Summary Cards (Replaces the 4 crossed-out cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* Registrations Scoped Card */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-2xs card-hover-interactive flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                {hasActiveFilters ? 'Scoped Registrations' : 'Total Registrations'}
              </span>
              <div className="p-2 rounded-xl bg-blue-50 text-kits-blue">
                <ClipboardList className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-3xl font-black text-gray-900">
                {hasActiveFilters && isFilterDataLoading ? (
                  <span className="inline-block w-16 h-8 bg-gray-200 animate-pulse rounded" />
                ) : (
                  scopedMetrics.totalRegistrations
                )}
              </h3>
              <p className="text-[11px] text-emerald-600 font-bold mt-1">
                {scopedMetrics.confirmedRegistrations} Confirmed Participations
              </p>
              {!hasActiveFilters && (metrics.totalParticipants ?? 0) > 0 && (
                <p className="text-[11px] text-kits-blue font-extrabold mt-0.5">
                  {metrics.totalParticipants} Total Participants ({metrics.individualRegistrations ?? 0} Solo • {metrics.teamRegistrations ?? 0} Team Regs)
                </p>
              )}
            </div>
            <Link to="/admin/registrations" className="mt-4 inline-flex items-center text-xs font-bold text-kits-blue hover:underline group">
              <span>View Registrations</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition" />
            </Link>
          </div>

          {/* Revenue Scoped Card (Verified Only) */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-2xs card-hover-interactive flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                {hasActiveFilters ? 'Scoped Revenue' : 'Verified Revenue'}
              </span>
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                <CreditCard className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-3xl font-black text-gray-900">
                {hasActiveFilters && isFilterDataLoading ? (
                  <span className="inline-block w-24 h-8 bg-gray-200 animate-pulse rounded" />
                ) : (
                  `₹${scopedMetrics.totalRevenue.toLocaleString('en-IN')}`
                )}
              </h3>
              <p className="text-[11px] text-gray-500 mt-1 font-medium flex items-center gap-1">
                <TrendingUp className="h-3 w-3 text-emerald-600" />
                {scopedMetrics.pendingRevenue > 0 ? (
                  <span>Pending: ₹{scopedMetrics.pendingRevenue.toLocaleString('en-IN')}</span>
                ) : (
                  <span>Verified payment collections</span>
                )}
              </p>
            </div>
            <Link to="/admin/payments" className="mt-4 inline-flex items-center text-xs font-bold text-emerald-700 hover:underline group">
              <span>View Payments</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition" />
            </Link>
          </div>

          {/* Attendance Scoped Card */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-2xs card-hover-interactive flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                {hasActiveFilters ? 'Scoped Attendance' : 'Total Attendance'}
              </span>
              <div className="p-2 rounded-xl bg-red-50 text-kits-red">
                <CheckSquare className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-3xl font-black text-gray-900">
                {hasActiveFilters && isFilterDataLoading ? (
                  <span className="inline-block w-16 h-8 bg-gray-200 animate-pulse rounded" />
                ) : (
                  scopedMetrics.totalAttendance
                )}
              </h3>
              <p className="text-[11px] text-gray-500 mt-1 font-medium">
                Verified Check-ins
              </p>
            </div>
            <Link to="/admin/attendance" className="mt-4 inline-flex items-center text-xs font-bold text-kits-red hover:underline group">
              <span>Record Attendance</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition" />
            </Link>
          </div>

          {/* Sub-Events Scope Card */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-2xs card-hover-interactive flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                {hasActiveFilters ? 'Active In Scope' : 'Active Events'}
              </span>
              <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
                <Layers className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-3xl font-black text-gray-900">
                {hasActiveFilters && isFilterDataLoading ? (
                  <span className="inline-block w-12 h-8 bg-gray-200 animate-pulse rounded" />
                ) : (
                  hasActiveFilters ? scopedMetrics.scopedSubEventsCount : metrics.totalEvents
                )}
              </h3>
              <p className="text-[11px] text-gray-500 mt-1 font-medium">
                {hasActiveFilters ? `${scopedMetrics.scopedSubEventsCount} Sub-events available` : `${metrics.totalCategories} Categories • ${metrics.totalSubEvents} Sub-events`}
              </p>
            </div>
            <Link to="/admin/events" className="mt-4 inline-flex items-center text-xs font-bold text-purple-700 hover:underline group">
              <span>Manage Events</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition" />
            </Link>
          </div>
        </div>
      </div>

      {/* Secondary Operational Metrics Grid */}
      <RevealOnScroll delay={60}>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Link to="/admin/attendance" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-red card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <CheckSquare className="h-4 w-4 text-kits-red" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Attendance</span>
            </div>
            <p className="text-xl font-bold text-gray-900">{metrics.totalAttendance}</p>
            <span className="text-[10px] text-gray-500 font-medium">Check-ins</span>
          </Link>

          <Link to="/admin/results" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-red card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Results</span>
            </div>
            <p className="text-xl font-bold text-gray-900">Manage</p>
            <span className="text-[10px] text-gray-500 font-medium">Winners & Standings</span>
          </Link>

          <Link to="/admin/certificates" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-red card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <Award className="h-4 w-4 text-kits-blue" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Certificates</span>
            </div>
            <p className="text-xl font-bold text-gray-900">{metrics.totalCertificates}</p>
            <span className="text-[10px] text-gray-500 font-medium">Issued Credentials</span>
          </Link>

          <Link to="/admin/feedback" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-red card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <MessageSquare className="h-4 w-4 text-teal-600" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Feedback</span>
            </div>
            <p className="text-xl font-bold text-gray-900">{metrics.totalFeedback}</p>
            <span className="text-[10px] text-gray-500 font-medium">Submissions</span>
          </Link>

          <Link to="/admin/complaints" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-red card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Grievances</span>
            </div>
            <p className="text-xl font-bold text-gray-900">{metrics.openComplaints}</p>
            <span className="text-[10px] text-amber-600 font-bold">Open Tickets</span>
          </Link>

          <Link to="/admin/notifications" className="bg-white p-4 rounded-2xl border border-gray-200 hover:border-kits-blue card-hover-interactive group">
            <div className="flex items-center justify-between mb-2">
              <MessageSquare className="h-4 w-4 text-kits-blue" />
              <span className="text-[10px] font-extrabold uppercase text-gray-400">Broadcasts</span>
            </div>
            <p className="text-xl font-bold text-gray-900">Active</p>
            <span className="text-[10px] text-gray-500 font-medium">Notifications</span>
          </Link>
        </div>
      </RevealOnScroll>

      {/* Operational Fast Hubs & Recent Activity Feed */}
      <RevealOnScroll delay={80}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Fast Action Shortcuts */}
          <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-2xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-kits-blue border-b border-gray-100 pb-2">
              Fast Action Shortcuts
            </h3>
            <div className="space-y-2.5">
              <Link 
                to="/admin/analytics" 
                className="flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-blue-50 hover:text-kits-blue transition text-xs font-bold text-gray-800 border border-gray-200/80 group"
              >
                <span>View Operational Analytics & Insights</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:translate-x-0.5 transition" />
              </Link>
              <Link 
                to="/admin/events/new" 
                className="flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-red-50 hover:text-kits-red transition text-xs font-bold text-gray-800 border border-gray-200/80 group"
              >
                <span>+ Configure New Main Event</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:translate-x-0.5 transition" />
              </Link>
              <Link 
                to="/admin/attendance" 
                className="flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-blue-50 hover:text-kits-blue transition text-xs font-bold text-gray-800 border border-gray-200/80 group"
              >
                <span>Scan / Record Attendance Check-in</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:translate-x-0.5 transition" />
              </Link>
              <Link 
                to="/admin/results" 
                className="flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-amber-50 hover:text-amber-800 transition text-xs font-bold text-gray-800 border border-gray-200/80 group"
              >
                <span>Declare & Lock Sub-event Winners</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:translate-x-0.5 transition" />
              </Link>
              <Link 
                to="/admin/students" 
                className="flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-emerald-50 hover:text-emerald-800 transition text-xs font-bold text-gray-800 border border-gray-200/80 group"
              >
                <span>Search Student Directory & Profiles</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:translate-x-0.5 transition" />
              </Link>
            </div>
          </div>

          {/* Live Recent Activity Log */}
          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-gray-200 shadow-2xs">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-kits-blue">
                Recent System Activity
              </h3>
              <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live Sync
              </span>
            </div>

            {recentLogs.length === 0 ? (
              <div className="text-center py-8 text-xs text-gray-400">
                No recent administrative actions recorded.
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {recentLogs.map((log) => (
                  <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-1 sm:gap-4">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-gray-900">{log.action}</span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                          {log.entity_type}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 font-mono truncate">
                        Ref: {log.entity_id.substring(0, 18)}...
                      </p>
                    </div>
                    <span className="text-[11px] text-gray-400 shrink-0 self-start sm:self-auto">
                      {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {new Date(log.created_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </RevealOnScroll>
    </div>
  );
}
