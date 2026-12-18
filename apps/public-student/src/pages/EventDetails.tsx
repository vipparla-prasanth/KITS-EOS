import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '@kits-eos/shared/src/api/client';
import { formatDateTime12h } from '@kits-eos/shared/src/utils/date';
import type { Event, Category, SubEvent } from '@kits-eos/shared/src/types/models';
import {
  resolveEffectiveEventStatus,
  resolveEffectiveSubEventStatus,
  isSubEventRegistrationAvailable,
  getLifecycleBadgeTheme
} from '@kits-eos/shared/src/utils/eventLifecycle';
import { ErrorState } from '../components/ui/ErrorState';
import { NotFound } from './NotFound';
import { 
  Calendar, 
  Clock, 
  Folder, 
  ArrowRight, 
  ArrowLeft, 
  Layers,
  Store
} from 'lucide-react';
import { EventBannerImage } from '../components/ui/EventBannerImage';

export function EventDetails() {
  const { eventId } = useParams<{ eventId: string }>();

  const [event, setEvent] = useState<Event | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [directSubEvents, setDirectSubEvents] = useState<SubEvent[]>([]);
  const [hasApprovedStalls, setHasApprovedStalls] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);
  const [now, setNow] = useState<number>(Date.now());

  // Periodic automatic lifecycle refresh
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadEventData = async () => {
    if (!eventId) return;

    try {
      setIsLoading(true);
      setError(null);
      setIsNotFound(false);

      // Phase 3: Composite PostgREST query to eliminate 4-round-trip waterfall
      const compRes = await supabase
        .from('events')
        .select('*, categories(*), sub_events(*), stalls(id)')
        .eq('id', eventId)
        .eq('categories.status', 'ACTIVE')
        .eq('sub_events.status', 'ACTIVE')
        .is('sub_events.category_id', null)
        .eq('stalls.status', 'APPROVED')
        .is('stalls.archived_at', null)
        .order('name', { referencedTable: 'categories' })
        .order('name', { referencedTable: 'sub_events' })
        .maybeSingle();

      if (!compRes.error && compRes.data) {
        setEvent(compRes.data as Event);
        setCategories((compRes.data.categories as Category[]) || []);
        setDirectSubEvents((compRes.data.sub_events as SubEvent[]) || []);
        setHasApprovedStalls(Boolean(compRes.data.stalls && compRes.data.stalls.length > 0));
        return;
      }

      if (compRes.error) {
        // 22P02 = malformed/non-existent UUID parameter in route
        if (compRes.error.code === '22P02' || compRes.error.code === 'PGRST116') {
          setIsNotFound(true);
          return;
        }
        console.warn('Composite event query notice, falling back to parallel individual queries:', compRes.error);
      } else if (!compRes.data) {
        setIsNotFound(true);
        return;
      }

      // Robust fallback to individual parallel queries if composite query returned error
      const [eventRes, catRes, subRes, stallsRes] = await Promise.all([
        supabase.from('events').select('*').eq('id', eventId).maybeSingle(),
        supabase.from('categories').select('*').eq('event_id', eventId).eq('status', 'ACTIVE').order('name'),
        supabase.from('sub_events').select('*').eq('event_id', eventId).is('category_id', null).eq('status', 'ACTIVE').order('name'),
        supabase
          .from('stalls')
          .select('id', { count: 'exact', head: true })
          .eq('event_id', eventId)
          .eq('status', 'APPROVED')
          .is('archived_at', null),
      ]);

      if (eventRes.error) {
        // 22P02 = malformed/non-existent UUID parameter in route
        if (eventRes.error.code === '22P02' || eventRes.error.code === 'PGRST116') {
          setIsNotFound(true);
          return;
        }
        throw eventRes.error;
      }

      if (stallsRes.error) {
        console.error('Live Supabase query error fetching event stalls count:', stallsRes.error);
      }

      if (!eventRes.data) {
        setIsNotFound(true);
        return;
      }

      setEvent(eventRes.data as Event);
      setCategories((catRes.data as Category[]) || []);
      setDirectSubEvents((subRes.data as SubEvent[]) || []);
      setHasApprovedStalls(Boolean(stallsRes.count && stallsRes.count > 0));
    } catch (err: any) {
      console.error('Failed to load event:', err);
      setError(err.message || 'Event unavailable due to network or server error.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadEventData();
  }, [eventId]);

  if (isLoading) {
    return (
      <div key="event-loading" className="space-y-8 animate-pulse" aria-busy="true" aria-label="Loading event details">
        {/* Navigation Breadcrumb Skeleton */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="h-4 w-36 bg-gray-200 rounded-md"></div>
        </div>

        {/* Main Event Hero Card Skeleton (mirrors exact container geometry to prevent CLS) */}
        <div className="bg-white rounded-3xl border border-gray-200 overflow-hidden shadow-2xs">
          <div className="w-full bg-slate-900/90 border-b border-gray-200">
            <div className="w-full h-64 sm:h-80 md:h-96 lg:h-[440px] flex items-center justify-center p-4 sm:p-6">
              <div className="w-full h-full rounded-2xl bg-slate-800/80" />
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="border-b border-gray-100 pb-5 space-y-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="h-5 w-24 bg-gray-200 rounded-full"></div>
                <div className="h-5 w-24 bg-gray-200 rounded-full"></div>
                <div className="h-5 w-20 bg-gray-100 rounded-full"></div>
              </div>
              <div className="h-9 sm:h-10 w-2/3 max-w-lg bg-gray-200 rounded-lg"></div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2 space-y-3">
                <div className="h-4 w-28 bg-gray-200 rounded"></div>
                <div className="space-y-2.5">
                  <div className="h-4 w-full bg-gray-100 rounded"></div>
                  <div className="h-4 w-11/12 bg-gray-100 rounded"></div>
                  <div className="h-4 w-3/4 bg-gray-100 rounded"></div>
                </div>
              </div>

              <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200/80 space-y-4 min-h-[205px]">
                <div className="h-4 w-44 bg-gray-200 rounded border-b border-gray-200 pb-2"></div>
                <div className="space-y-1.5">
                  <div className="h-3 w-20 bg-gray-200 rounded"></div>
                  <div className="h-4 w-40 bg-gray-100 rounded"></div>
                </div>
                <div className="space-y-1.5">
                  <div className="h-3 w-16 bg-gray-200 rounded"></div>
                  <div className="h-4 w-40 bg-gray-100 rounded"></div>
                </div>
                <div className="space-y-1.5">
                  <div className="h-3 w-32 bg-gray-200 rounded"></div>
                  <div className="h-4 w-40 bg-gray-100 rounded"></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Categories / Tracks Skeleton Placeholder */}
        <div className="space-y-4 pt-2">
          <div className="h-6 w-48 bg-gray-200 rounded-md"></div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="bg-white rounded-2xl border border-gray-200/90 p-5 h-36 space-y-3">
                <div className="h-5 w-2/3 bg-gray-200 rounded"></div>
                <div className="h-4 w-1/2 bg-gray-100 rounded"></div>
                <div className="h-8 w-28 bg-gray-100 rounded-xl mt-2"></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (isNotFound) return <NotFound />;
  if (error || !event) return <ErrorState message={error || 'Event unavailable.'} onRetry={loadEventData} />;

  const effectiveEventStatus = resolveEffectiveEventStatus(event, now);
  const eventBadgeTheme = getLifecycleBadgeTheme(effectiveEventStatus);
  const isEventOngoing = effectiveEventStatus === 'ONGOING';
  const isEventCompleted = effectiveEventStatus === 'COMPLETED';

  return (
    <div key="event-loaded" className="space-y-8">
      {/* Navigation Breadcrumb */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-kits-red transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to All Events</span>
        </Link>

        {hasApprovedStalls && (
          <Link
            to={`/stalls?eventId=${event.id}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-kits-blue bg-blue-50 hover:bg-blue-100 border border-blue-200/80 shadow-2xs transition group"
          >
            <Store className="h-3.5 w-3.5 text-kits-blue" />
            <span>View Event Stalls</span>
            <ArrowRight className="h-3 w-3 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        )}
      </div>

      {/* Main Event Hero Banner */}
      <div className="bg-white rounded-3xl border border-gray-200 overflow-hidden shadow-2xs">
        {event.banner_path ? (
          <div className="w-full relative overflow-hidden bg-slate-950 flex items-center justify-center border-b border-gray-200">
            {/* Full-image container with responsive height preserving full original aspect ratio without any cropping */}
            <div className="w-full h-64 sm:h-80 md:h-96 lg:h-[440px] relative flex items-center justify-center p-2 sm:p-4">
              <EventBannerImage
                bannerPath={event.banner_path}
                eventName={event.name}
                priority={true}
                className={`w-full h-full flex items-center justify-center ${isEventCompleted ? 'grayscale contrast-90' : ''}`}
                imageClassName="w-full h-full object-contain object-center"
              />
            </div>
          </div>
        ) : (
          <div className="bg-gradient-to-r from-gray-900 via-slate-900 to-kits-blue p-6 sm:p-8 text-white space-y-3 border-b border-gray-200">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-kits-red text-white shadow">
                Flagship Event
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border shadow-2xs ${eventBadgeTheme.bg} ${eventBadgeTheme.text} ${eventBadgeTheme.border}`}
              >
                {eventBadgeTheme.indicatorDot && (
                  <span className={`h-1.5 w-1.5 rounded-full ${eventBadgeTheme.indicatorDot}`} />
                )}
                {eventBadgeTheme.label}
              </span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight">{event.name}</h1>
          </div>
        )}

        <div className="p-6 sm:p-8 space-y-6">
          {/* Header with Title and Badges - completely separate from the banner so NO banner content is covered */}
          {event.banner_path && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-5">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap mb-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-kits-red text-white shadow-2xs">
                    Flagship Event
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border shadow-2xs ${eventBadgeTheme.bg} ${eventBadgeTheme.text} ${eventBadgeTheme.border}`}
                  >
                    {eventBadgeTheme.indicatorDot && (
                      <span className={`h-1.5 w-1.5 rounded-full ${eventBadgeTheme.indicatorDot}`} />
                    )}
                    {eventBadgeTheme.label}
                  </span>
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${isEventOngoing ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : (isEventCompleted ? 'bg-gray-100 text-gray-600 border-gray-200' : 'bg-blue-50 text-kits-blue border-blue-200')}`}>
                    {isEventOngoing ? 'LIVE NOW' : (isEventCompleted ? 'CONCLUDED' : 'UPCOMING')}
                  </span>
                </div>
                <h1 className="text-2xl sm:text-4xl font-black text-gray-900 tracking-tight">
                  {event.name}
                </h1>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 space-y-4">
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-400">About Event</h3>
                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                  {event.description || 'No description provided.'}
                </p>
              </div>

              {hasApprovedStalls && (
                <div className="pt-1">
                  <Link
                    to={`/stalls?eventId=${event.id}`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-kits-blue border border-blue-200 text-xs font-bold shadow-2xs transition group"
                  >
                    <Store className="h-4 w-4 text-kits-blue" />
                    <span>View Event Stalls</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                  </Link>
                </div>
              )}
            </div>

            <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200/80 space-y-4 text-xs">
              <h4 className="font-extrabold text-gray-900 uppercase tracking-wider text-[11px] border-b border-gray-200 pb-2">
                Event Schedule & Registration
              </h4>
              <div>
                <span className="text-gray-400 font-bold uppercase block text-[10px] mb-0.5">Start Time</span>
                <p className="font-bold text-gray-900 font-mono flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-kits-red" />
                  {formatDateTime12h(event.start_date)}
                </p>
              </div>
              <div>
                <span className="text-gray-400 font-bold uppercase block text-[10px] mb-0.5">End Time</span>
                <p className="font-bold text-gray-900 font-mono flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-kits-blue" />
                  {formatDateTime12h(event.end_date)}
                </p>
              </div>
              {event.registration_end_date && (
                <div>
                  <span className="text-gray-400 font-bold uppercase block text-[10px] mb-0.5">Registration Deadline</span>
                  <p className="font-bold text-gray-800 font-mono flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    {formatDateTime12h(event.registration_end_date)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Categories Section (if any) */}
      {categories.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Folder className="h-5 w-5 text-kits-red" />
            <h2 className="text-lg font-black tracking-tight text-gray-900">Competition Categories</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {categories.map((category) => (
              <Link
                key={category.id}
                to={`/events/${eventId}/categories/${category.id}`}
                className="bg-white rounded-2xl border border-gray-200 p-6 shadow-2xs hover:shadow-md transition flex flex-col justify-between group"
              >
                <div className="space-y-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-kits-blue bg-blue-50 px-2 py-0.5 rounded">
                    Category
                  </span>
                  <h3 className="text-base font-extrabold text-gray-900 group-hover:text-kits-red transition">
                    {category.name}
                  </h3>
                  {category.description && (
                    <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                      {category.description}
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-kits-blue">
                  <span>View Sub-Events</span>
                  <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Direct Sub-events Section (if any) */}
      {directSubEvents.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-kits-blue" />
            <h2 className="text-lg font-black tracking-tight text-gray-900">Direct Competitions & Sub-events</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {directSubEvents.map((sub) => {
              const subStatus = resolveEffectiveSubEventStatus(sub, event, now);
              const isRegAvailable = isSubEventRegistrationAvailable(sub, event, now);
              const subBadge = getLifecycleBadgeTheme(subStatus);
              const isSubCompleted = subStatus === 'COMPLETED';
              const isSubOngoing = subStatus === 'ONGOING';

              return (
                <Link
                  key={sub.id}
                  to={`/events/${eventId}/sub-events/${sub.id}`}
                  className={`bg-white rounded-2xl border border-gray-200 p-6 shadow-2xs hover:shadow-md transition flex flex-col justify-between group ${
                    isSubCompleted ? 'opacity-85' : ''
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-gray-100 text-gray-800">
                          {sub.participation_type} {sub.participation_type !== 'SOLO' && (() => {
                            const minSz = Math.max(2, Number(sub.min_team_size || 2));
                            const maxSz = Math.max(minSz, Number(sub.max_team_size || 4));
                            return minSz === maxSz ? `(${maxSz} Members)` : `(${minSz}–${maxSz} Members)`;
                          })()}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${subBadge.bg} ${subBadge.text} ${subBadge.border}`}
                        >
                          {subBadge.indicatorDot && (
                            <span className={`h-1.5 w-1.5 rounded-full ${subBadge.indicatorDot}`} />
                          )}
                          {subBadge.label}
                        </span>
                      </div>
                      {sub.is_free || (!sub.fee_amount_solo && !sub.fee_amount_team) ? (
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded border bg-slate-100 text-slate-700 border-slate-300">
                          FREE EVENT
                        </span>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded border bg-blue-50 text-kits-blue border-blue-200 font-mono">
                          ₹{sub.fee_amount_solo || sub.fee_amount_team}
                        </span>
                      )}
                    </div>

                    <h3 className={`text-base font-extrabold transition ${
                      isSubCompleted ? 'text-gray-700' : 'text-gray-900 group-hover:text-kits-red'
                    }`}>
                      {sub.name}
                    </h3>

                    {sub.description && (
                      <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                        {sub.description}
                      </p>
                    )}
                  </div>

                  <div className={`mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs font-bold ${
                    isSubCompleted ? 'text-gray-400' : isSubOngoing ? 'text-kits-red font-black' : 'text-kits-blue'
                  }`}>
                    <span>
                      {isSubCompleted && 'Concluded • View Details'}
                      {isSubOngoing && (isRegAvailable ? '● Happening Now • Register Now' : '● Happening Now • Details')}
                      {!isSubCompleted && !isSubOngoing && isRegAvailable && 'Register & Full Details'}
                      {!isSubCompleted && !isSubOngoing && !isRegAvailable && subStatus === 'UPCOMING' && 'Registration Opens Soon • Details'}
                      {!isSubCompleted && !isSubOngoing && !isRegAvailable && subStatus !== 'UPCOMING' && 'Registrations Closed • Details'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
