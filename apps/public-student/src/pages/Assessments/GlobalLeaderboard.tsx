import { useEffect, useState, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Trophy,
  Medal,
  Award,
  Search,
  Sparkles,
  ArrowLeft,
  Flame,
  Globe,
  Radio,
  BookOpen,
  User,
} from 'lucide-react';
import {
  assessmentService,
  supabase,
  type LeaderboardEntry,
  type Assessment,
} from '@kits-eos/shared';
import { useAuth } from '../../context/AuthContext';
import { LeaderboardCelebration } from '../../components/assessments/LeaderboardCelebration';

export function GlobalLeaderboard() {
  const { user, profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const podiumRef = useRef<HTMLDivElement>(null);
  const myRowRef = useRef<HTMLDivElement>(null);
  const [highlightActive, setHighlightActive] = useState(false);

  const paramAssessmentId = searchParams.get('assessmentId');
  const paramTab = searchParams.get('tab');

  const [activeTab, setActiveTab] = useState<'GLOBAL' | 'ASSESSMENT'>(() => {
    if (paramTab === 'ASSESSMENT' || paramAssessmentId) return 'ASSESSMENT';
    return 'GLOBAL';
  });
  const [globalEntries, setGlobalEntries] = useState<LeaderboardEntry[]>([]);
  const [assessmentEntries, setAssessmentEntries] = useState<LeaderboardEntry[]>([]);
  const [assessmentsList, setAssessmentsList] = useState<Assessment[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string>(() => paramAssessmentId || '');

  const [loading, setLoading] = useState(true);
  const [loadingPerAssessment, setLoadingPerAssessment] = useState(false);
  const [isAssessmentConfidential, setIsAssessmentConfidential] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  const selectedAssessmentIdRef = useRef(selectedAssessmentId);
  const activeTabRef = useRef(activeTab);

  useEffect(() => {
    selectedAssessmentIdRef.current = selectedAssessmentId;
  }, [selectedAssessmentId]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Sync state if query parameters change externally
  useEffect(() => {
    if (paramAssessmentId) {
      setSelectedAssessmentId(paramAssessmentId);
      setActiveTab('ASSESSMENT');
    }
  }, [paramAssessmentId]);

  // 1. Load Initial Global Leaderboard & Available Assessments
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [globalRes, asmRes] = await Promise.all([
          assessmentService.getGlobalLeaderboard(),
          assessmentService.getAvailableAssessments(),
        ]);

        if (globalRes.data) {
          setGlobalEntries(globalRes.data);
        }
        if (asmRes.data && asmRes.data.length > 0) {
          const validList = asmRes.data.filter(
            (asm: Assessment) =>
              (asm.status === 'PUBLISHED' || asm.status === 'CLOSED') && !asm.is_deleted
          );
          setAssessmentsList(validList);
          if (validList.length > 0) {
            setSelectedAssessmentId((prev) => {
              if (prev && (prev === paramAssessmentId || validList.some((v) => v.id === prev))) {
                return prev;
              }
              if (paramAssessmentId && validList.some((v) => v.id === paramAssessmentId)) {
                return paramAssessmentId;
              }
              return validList[0].id;
            });
          }
        }
      } catch (err) {
        console.error('Failed to fetch leaderboard data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  // 2. Load Per-Assessment Leaderboard when selectedAssessmentId changes
  useEffect(() => {
    if (activeTab === 'ASSESSMENT' && selectedAssessmentId) {
      let isMounted = true;
      setLoadingPerAssessment(true);
      setIsAssessmentConfidential(false);

      async function loadPerAssessment() {
        try {
          const res = await assessmentService.getAssessmentLeaderboard(selectedAssessmentId);
          if (!isMounted) return;
          if (res.isConfidential) {
            setIsAssessmentConfidential(true);
            setAssessmentEntries([]);
          } else if (res.data) {
            setIsAssessmentConfidential(false);
            setAssessmentEntries(res.data);
          }
        } catch (err) {
          console.error('Failed to load per-assessment standings:', err);
        } finally {
          if (isMounted) setLoadingPerAssessment(false);
        }
      }
      loadPerAssessment();

      // Poll every 8 seconds for live ranking telemetry fallback
      const interval = setInterval(loadPerAssessment, 8000);

      return () => {
        isMounted = false;
        clearInterval(interval);
      };
    }
  }, [activeTab, selectedAssessmentId]);

  // 3. Supabase Realtime Subscription for Live Score Broadcasts (Stable lifecycle)
  useEffect(() => {
    let isMounted = true;

    const refreshActiveData = async () => {
      if (!isMounted) return;
      try {
        const { data: updatedGlobal } = await assessmentService.getGlobalLeaderboard();
        if (isMounted && updatedGlobal) setGlobalEntries(updatedGlobal);

        const currentAsmId = selectedAssessmentIdRef.current;
        if (currentAsmId) {
          const res = await assessmentService.getAssessmentLeaderboard(currentAsmId);
          if (isMounted) {
            if (res.isConfidential) {
              setIsAssessmentConfidential(true);
              setAssessmentEntries([]);
            } else if (res.data) {
              setIsAssessmentConfidential(false);
              setAssessmentEntries(res.data);
            }
          }
        }
      } catch (err) {
        console.error('Failed to refresh leaderboard from event:', err);
      }
    };

    const channel = supabase
      .channel('public:assessment_leaderboard_events')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'assessment_leaderboard_events' },
        refreshActiveData
      )
      .subscribe((status) => {
        if (!isMounted) return;
        if (status === 'SUBSCRIBED') {
          setRealtimeConnected(true);
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setRealtimeConnected(false);
        }
      });

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  // Active entries based on tab
  const activeEntries = activeTab === 'GLOBAL' ? globalEntries : assessmentEntries;

  // Filtered by Search
  const filteredEntries = useMemo(() => {
    if (!searchTerm.trim()) return activeEntries;
    const term = searchTerm.toLowerCase();
    return activeEntries.filter((e) => e.student_name.toLowerCase().includes(term));
  }, [activeEntries, searchTerm]);

  // Check if current authenticated student matches an entry
  const isCurrentStudent = (entry: LeaderboardEntry) => {
    if (entry.student_id && user?.id && entry.student_id === user.id) return true;
    const myName = (profile?.full_name || user?.user_metadata?.full_name || '').trim().toLowerCase();
    if (myName && entry.student_name && entry.student_name.trim().toLowerCase() === myName) return true;
    const myRoll = (profile?.roll_number || '').trim().toLowerCase();
    if (myRoll && entry.roll_number && entry.roll_number.trim().toLowerCase() === myRoll) return true;
    return false;
  };

  const myEntry = useMemo(() => {
    return activeEntries.find((e) => isCurrentStudent(e));
  }, [activeEntries, user, profile]);

  const handleJumpToMyRank = () => {
    if (!myEntry) return;
    if (myEntry.rank <= 3 && !searchTerm && podiumRef.current) {
      podiumRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (myRowRef.current) {
      myRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setHighlightActive(true);
    setTimeout(() => setHighlightActive(false), 3000);
  };

  // Top 3 Podium (Visual positions for top 3 candidates)
  const top1 = filteredEntries[0] || null;
  const top2 = filteredEntries[1] || null;
  const top3 = filteredEntries[2] || null;

  // When podium is visible (top candidates exist and no search term), list entries are 4th candidate onward
  const listEntries = useMemo(() => {
    if (!searchTerm && filteredEntries.length > 0) {
      return filteredEntries.slice(3);
    }
    return filteredEntries;
  }, [filteredEntries, searchTerm]);

  return (
    <div className="space-y-8 animate-fadeIn pb-16">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 sm:p-12 shadow-2xl border border-indigo-900/40">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-80 h-80 rounded-full bg-blue-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <Link
              to="/assessments"
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-white transition group mb-2"
            >
              <ArrowLeft className="h-4 w-4 group-hover:-translate-x-1 transition-transform" />
              <span>Back to Assessments</span>
            </Link>

            <div className="flex items-center gap-3">
              <span className="p-3 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
                <Trophy className="h-7 w-7" />
              </span>
              <div>
                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white flex items-center gap-3">
                  Hall of Champions
                  <Sparkles className="h-6 w-6 text-amber-400" />
                </h1>
                <p className="text-sm text-slate-300 font-medium">
                  Authoritative live standings and assessment rankings for verified EOS students.
                </p>
              </div>
            </div>
          </div>

          {/* Realtime Status Indicator & Jump to Rank */}
          <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-black border transition ${
                realtimeConnected
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  realtimeConnected ? 'animate-pulse text-emerald-400' : 'text-amber-400'
                }`}
              />
              <span>{realtimeConnected ? 'Live Broadcast Connected' : 'Syncing Standings...'}</span>
            </div>
            {myEntry && (
              <button
                type="button"
                onClick={handleJumpToMyRank}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition backdrop-blur-xs border border-white/10"
              >
                <User className="w-3.5 h-3.5 text-amber-400" />
                <span>Your Rank: #{myEntry.rank}</span>
              </button>
            )}
            <span className="text-[11px] text-slate-400">
              Only includes authorized, finalized attempts.
            </span>
          </div>
        </div>
      </div>

      {/* Mode Navigation & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        {/* Tab Toggle */}
        <div className="flex items-center p-1.5 bg-gray-100 rounded-2xl border border-gray-200">
          <button
            type="button"
            onClick={() => {
              setActiveTab('GLOBAL');
              setSearchParams({});
            }}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition ${
              activeTab === 'GLOBAL'
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Globe className="h-4 w-4 text-indigo-600" />
            <span>Global Championship</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('ASSESSMENT');
              if (selectedAssessmentId) {
                setSearchParams({ tab: 'ASSESSMENT', assessmentId: selectedAssessmentId });
              } else {
                setSearchParams({ tab: 'ASSESSMENT' });
              }
            }}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition ${
              activeTab === 'ASSESSMENT'
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <BookOpen className="h-4 w-4 text-emerald-600" />
            <span>Per-Assessment</span>
          </button>
        </div>

        {/* Assessment Dropdown if Per-Assessment is selected */}
        {activeTab === 'ASSESSMENT' && (
          <div className="flex-1 max-w-xs">
            {assessmentsList.length > 0 ? (
              <select
                value={selectedAssessmentId}
                onChange={(e) => {
                  const newId = e.target.value;
                  setSelectedAssessmentId(newId);
                  setSearchParams({ tab: 'ASSESSMENT', assessmentId: newId });
                }}
                className="w-full px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-kits-red"
              >
                {assessmentsList.map((asm) => (
                  <option key={asm.id} value={asm.id}>
                    {asm.title} {asm.status === 'PUBLISHED' ? '● [LIVE]' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-500 italic">
                No concluded assessments yet
              </div>
            )}
          </div>
        )}

        {/* Search Filter */}
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search candidate name..."
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-kits-red"
          />
        </div>
      </div>

      {loading || (activeTab === 'ASSESSMENT' && loadingPerAssessment && assessmentEntries.length === 0) ? (
        <div className="space-y-6 motion-safe:animate-pulse" role="status" aria-busy="true">
          {/* Podium Skeleton */}
          <div className="grid grid-cols-3 gap-3 sm:gap-6 max-w-lg mx-auto pt-6 items-end">
            {/* Rank 2 */}
            <div className="bg-white rounded-2xl border border-gray-200/90 p-4 flex flex-col items-center space-y-2 h-44 justify-end">
              <div className="h-12 w-12 rounded-full bg-gray-200" />
              <div className="h-3 w-16 bg-gray-200 rounded" />
              <div className="h-5 w-10 bg-gray-100 rounded" />
              <div className="h-6 w-full bg-slate-100 rounded-lg" />
            </div>
            {/* Rank 1 */}
            <div className="bg-white rounded-2xl border-2 border-amber-200 p-4 flex flex-col items-center space-y-2 h-52 justify-end shadow-md">
              <div className="h-14 w-14 rounded-full bg-amber-100" />
              <div className="h-3.5 w-20 bg-gray-200 rounded" />
              <div className="h-5 w-12 bg-amber-50 rounded" />
              <div className="h-8 w-full bg-amber-100/70 rounded-lg" />
            </div>
            {/* Rank 3 */}
            <div className="bg-white rounded-2xl border border-gray-200/90 p-4 flex flex-col items-center space-y-2 h-40 justify-end">
              <div className="h-10 w-10 rounded-full bg-gray-200" />
              <div className="h-3 w-14 bg-gray-200 rounded" />
              <div className="h-5 w-10 bg-gray-100 rounded" />
              <div className="h-5 w-full bg-slate-100 rounded-lg" />
            </div>
          </div>

          {/* Leaderboard Table / Rows Skeleton */}
          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-2xs overflow-hidden divide-y divide-gray-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="h-7 w-7 rounded-lg bg-gray-100" />
                  <div className="h-9 w-9 rounded-full bg-gray-200" />
                  <div className="space-y-1">
                    <div className="h-3.5 w-32 bg-gray-200 rounded" />
                    <div className="h-2.5 w-20 bg-gray-100 rounded" />
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="h-4 w-16 bg-gray-200 rounded" />
                  <div className="h-4 w-12 bg-gray-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="p-16 text-center bg-white rounded-3xl border border-gray-200">
          <Trophy className="h-12 w-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-black text-gray-700">
            {isAssessmentConfidential ? 'Examination In Progress' : 'No Standings Available Yet'}
          </h3>
          <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
            {isAssessmentConfidential
              ? 'Standings for this assessment will be released once the official examination has concluded.'
              : searchTerm
              ? `No candidates match "${searchTerm}".`
              : 'Standings will appear here as soon as candidates submit and finalize their assessment attempts.'}
          </p>
        </div>
      ) : (
        <div className="space-y-8 relative">
          <LeaderboardCelebration
            assessmentId={activeTab === 'GLOBAL' ? 'global' : (selectedAssessmentId || 'assessment')}
            isRevealed={activeEntries.length > 0}
          />
          {/* Top 3 Podium (Shown if top 1 exists and no active search term) */}
          {!searchTerm && top1 && (
            <div ref={podiumRef} className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-8 pb-4 items-end">
              {/* 2nd Place */}
              {top2 ? (
                <div
                  className={`podium-reveal-2 bg-gradient-to-b from-slate-50 to-slate-100 rounded-3xl p-6 border-2 border-slate-300 shadow-lg text-center flex flex-col items-center relative order-2 md:order-1 transition ${
                    isCurrentStudent(top2) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                  }`}
                >
                  <div className="w-16 h-16 rounded-full bg-slate-200 text-slate-700 font-black text-xl flex items-center justify-center border-4 border-slate-300 shadow-md mb-3">
                    <Medal className="h-8 w-8 text-slate-500" />
                  </div>
                  <span className="px-3 py-1 bg-slate-200 text-slate-800 rounded-full text-xs font-black uppercase tracking-wider mb-2">
                    Rank #{top2.rank} • {top2.rank === 1 ? 'Gold (Tied)' : 'Silver'}
                  </span>
                  <h3 className="text-lg font-black text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                    <span>{top2.student_name}</span>
                    {isCurrentStudent(top2) && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                        You
                      </span>
                    )}
                  </h3>
                  {top2.roll_number && (
                    <span className="text-[11px] font-mono font-bold text-slate-600 block mt-0.5">
                      {top2.roll_number}
                    </span>
                  )}
                  <p className="text-2xl font-black text-slate-700 mt-2">
                    {top2.score ?? top2.question_score ?? top2.total_score ?? 0}{' '}
                    <span className="text-xs font-bold text-gray-500">MARKS</span>
                  </p>
                  <span className="text-[11px] font-mono text-gray-500 mt-1">
                    {top2.strike_count != null ? (top2.strike_count === 0 ? '0 strikes' : `${top2.strike_count} strike${top2.strike_count > 1 ? 's' : ''}`) : ''}
                  </span>
                </div>
              ) : (
                <div className="order-2 md:order-1" />
              )}

              {/* 1st Place - Champion */}
              <div
                className={`podium-reveal-1 bg-gradient-to-b from-amber-50 via-yellow-50 to-amber-100 rounded-3xl p-8 border-2 border-amber-400 shadow-2xl text-center flex flex-col items-center relative order-1 md:order-2 transform md:-translate-y-4 transition ${
                  isCurrentStudent(top1) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                }`}
              >
                <div className="absolute -top-5 left-1/2 -translate-x-1/2 p-2 bg-amber-400 text-amber-950 rounded-full shadow-lg">
                  <Flame className="h-6 w-6" />
                </div>
                <div className="w-20 h-20 rounded-full bg-amber-400/20 text-amber-600 font-black text-2xl flex items-center justify-center border-4 border-amber-400 shadow-md mb-3 mt-2">
                  <Trophy className="h-10 w-10 text-amber-600" />
                </div>
                <span className="px-4 py-1.5 bg-amber-400 text-amber-950 rounded-full text-xs font-black uppercase tracking-wider mb-2 shadow-sm">
                  {top1.rank === 1 ? 'Champion • Rank #1' : `Rank #${top1.rank}`}
                </span>
                <h3 className="text-xl font-black text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                  <span>{top1.student_name}</span>
                  {isCurrentStudent(top1) && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                      You
                    </span>
                  )}
                </h3>
                {top1.roll_number && (
                  <span className="text-xs font-mono font-bold text-amber-900/80 block mt-0.5">
                    {top1.roll_number}
                  </span>
                )}
                <p className="text-3xl font-black text-amber-700 mt-2">
                  {top1.score ?? top1.question_score ?? top1.total_score ?? 0}{' '}
                  <span className="text-sm font-bold text-amber-900/70">MARKS</span>
                </p>
                <span className="text-[11px] font-mono text-gray-600 mt-1">
                  {top1.strike_count != null ? (top1.strike_count === 0 ? '0 strikes' : `${top1.strike_count} strike${top1.strike_count > 1 ? 's' : ''}`) : ''}
                </span>
              </div>

              {/* 3rd Place */}
              {top3 ? (
                <div
                  className={`podium-reveal-3 bg-gradient-to-b from-orange-50 to-amber-50 rounded-3xl p-6 border-2 border-amber-300 shadow-lg text-center flex flex-col items-center relative order-3 transition ${
                    isCurrentStudent(top3) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                  }`}
                >
                  <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-800 font-black text-xl flex items-center justify-center border-4 border-amber-300 shadow-md mb-3">
                    <Award className="h-8 w-8 text-amber-700" />
                  </div>
                  <span className="px-3 py-1 bg-amber-200 text-amber-900 rounded-full text-xs font-black uppercase tracking-wider mb-2">
                    Rank #{top3.rank} • {top3.rank === 1 ? 'Gold (Tied)' : top3.rank === 2 ? 'Silver (Tied)' : 'Bronze'}
                  </span>
                  <h3 className="text-lg font-black text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                    <span>{top3.student_name}</span>
                    {isCurrentStudent(top3) && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                        You
                      </span>
                    )}
                  </h3>
                  {top3.roll_number && (
                    <span className="text-[11px] font-mono font-bold text-amber-900/80 block mt-0.5">
                      {top3.roll_number}
                    </span>
                  )}
                  <p className="text-2xl font-black text-amber-800 mt-2">
                    {top3.score ?? top3.question_score ?? top3.total_score ?? 0}{' '}
                    <span className="text-xs font-bold text-gray-500">MARKS</span>
                  </p>
                  <span className="text-[11px] font-mono text-gray-500 mt-1">
                    {top3.strike_count != null ? (top3.strike_count === 0 ? '0 strikes' : `${top3.strike_count} strike${top3.strike_count > 1 ? 's' : ''}`) : ''}
                  </span>
                </div>
              ) : (
                <div className="order-3" />
              )}
            </div>
          )}

          {/* Complete Rankings Table (4th place onward when podium is displayed) */}
          <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 bg-gray-50/80 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-black text-gray-700 uppercase tracking-wider">
                  {!searchTerm && top1
                    ? `Remaining Standings (${listEntries.length})`
                    : `Official Leaderboard Standings (${listEntries.length})`}
                </span>
                {myEntry && (
                  <button
                    type="button"
                    onClick={handleJumpToMyRank}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-kits-blue hover:bg-blue-900 text-white rounded-full text-[11px] font-bold shadow-2xs transition"
                  >
                    <User className="w-3 h-3" />
                    Jump to My Rank (#{myEntry.rank})
                  </button>
                )}
              </div>
              <span className="text-[11px] font-bold text-gray-500">
                Ranked by Marks (High to Low) & Valid Strikes (Fewest)
              </span>
            </div>

            {listEntries.length === 0 ? (
              <div className="p-8 text-center text-xs font-bold text-gray-400">
                {!searchTerm && top1 ? 'All ranked candidates are in the Top 3 Podium above.' : 'No candidates match your filter.'}
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {listEntries.map((entry) => {
                  const isCurrent = isCurrentStudent(entry);

                  return (
                    <div
                      key={`${entry.rank}-${entry.student_name}`}
                      ref={isCurrent ? myRowRef : undefined}
                      className={`flex items-center justify-between px-6 py-4 transition-all duration-300 ${
                        isCurrent
                          ? highlightActive
                            ? 'bg-blue-100/90 ring-2 ring-kits-blue shadow-md'
                            : 'bg-blue-50/70 border-l-4 border-kits-blue shadow-2xs'
                          : 'hover:bg-gray-50/50'
                      }`}
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center text-xs font-black shrink-0 ${
                            isCurrent
                              ? 'bg-kits-blue text-white shadow-2xs'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          #{entry.rank}
                        </div>

                        <div className="min-w-0">
                          <div className="text-sm font-black text-gray-900 truncate flex items-center gap-2">
                            <span>{entry.student_name}</span>
                            {isCurrent && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-kits-blue text-white shadow-2xs">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-gray-500 font-mono">
                            {entry.roll_number ? `${entry.roll_number} • Verified Candidate` : 'Verified Candidate'}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-base font-black text-gray-900 font-mono">
                          {entry.score ?? entry.question_score ?? entry.total_score ?? 0}{' '}
                          <span className="text-xs font-bold text-gray-500">MARKS</span>
                        </div>
                        <div className="text-[10px] font-mono text-gray-500">
                          {entry.strike_count != null ? (
                            entry.strike_count === 0 ? '0 strikes (clean)' : `${entry.strike_count} strike${entry.strike_count > 1 ? 's' : ''}`
                          ) : (
                            '0 strikes'
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

