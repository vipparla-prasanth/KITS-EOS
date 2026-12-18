import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Trophy,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Medal,
  AlertCircle,
  WifiOff,
} from 'lucide-react';
import { assessmentService, type LeaderboardEntry } from '@kits-eos/shared';

interface LiveLeaderboardCardProps {
  assessmentId: string;
  currentAttemptId?: string | null;
  currentRollNumber?: string | null;
  currentStudentId?: string | null;
  currentCandidateName?: string | null;
  isAssessmentClosed?: boolean;
  totalQuestions?: number;
  maxPoints?: number;
}

export function LiveLeaderboardCard({
  assessmentId,
  currentAttemptId,
  currentRollNumber,
  currentStudentId,
  currentCandidateName,
  isAssessmentClosed = false,
  totalQuestions = 25,
  maxPoints = 25,
}: LiveLeaderboardCardProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCardCollapsed, setIsCardCollapsed] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isOnline, setIsOnline] = useState(true);

  const pollIntervalRef = useRef<any>(null);
  const isMountedRef = useRef(true);

  // Helper to test if an entry belongs to the current student
  const isSelf = (entry: LeaderboardEntry): boolean => {
    if (currentAttemptId && entry.attempt_id && entry.attempt_id === currentAttemptId) return true;
    if (currentStudentId && entry.student_id && entry.student_id === currentStudentId) return true;
    if (
      currentRollNumber &&
      entry.roll_number &&
      entry.roll_number.trim().toUpperCase() === currentRollNumber.trim().toUpperCase()
    )
      return true;
    if (
      currentCandidateName &&
      entry.student_name &&
      entry.student_name.trim().toLowerCase() === currentCandidateName.trim().toLowerCase()
    )
      return true;
    return false;
  };

  const fetchLeaderboard = async (silent = false) => {
    if (!assessmentId) return;
    if (!silent) setIsRefreshing(true);

    try {
      const { data, error: err } = await assessmentService.getAssessmentLeaderboard(assessmentId);
      if (!isMountedRef.current) return;

      if (err) {
        throw new Error(err.message || 'Failed to load live leaderboard.');
      }

      if (Array.isArray(data)) {
        setEntries(data);
        setLastUpdated(new Date());
        setError(null);
        setIsOnline(true);
      }
    } catch (e: any) {
      if (!isMountedRef.current) return;
      console.warn('[LiveLeaderboard] Fetch error:', e.message);
      setIsOnline(false);
      if (entries.length === 0) {
        setError(e.message || 'Leaderboard temporarily unavailable.');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    setLoading(true);
    fetchLeaderboard(false);

    // Controlled background polling every 4 seconds
    pollIntervalRef.current = setInterval(() => {
      fetchLeaderboard(true);
    }, 4000);

    return () => {
      isMountedRef.current = false;
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [assessmentId]);

  // Current participant's entry
  const myEntry = useMemo(() => {
    return entries.find(isSelf);
  }, [entries, currentAttemptId, currentRollNumber, currentStudentId, currentCandidateName]);

  // Determine top entries and whether self is outside top 10
  const displayedEntries = useMemo(() => {
    if (isExpanded) {
      return entries;
    }
    return entries.slice(0, 10);
  }, [entries, isExpanded]);

  const isSelfOutsideTop10 = useMemo(() => {
    if (!myEntry) return false;
    return myEntry.rank > 10;
  }, [myEntry]);

  const isLive = !isAssessmentClosed && (entries.length === 0 || entries[0]?.is_provisional !== false);

  return (
    <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm overflow-hidden transition-all duration-200">
      {/* Header */}
      <div className="p-4 bg-gradient-to-r from-slate-900 to-gray-900 text-white flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="p-1.5 bg-white/10 rounded-xl">
            <Trophy className="w-4 h-4 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                {isLive ? 'Live Leaderboard' : 'Final Standings'}
              </h3>
              {isLive ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-red-600 text-white shadow-xs animate-pulse">
                  <span className="w-1.5 h-1.5 mr-1 bg-white rounded-full"></span>
                  LIVE
                </span>
              ) : (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  FINAL
                </span>
              )}
            </div>
            <p className="text-[10px] text-gray-400 font-medium">
              {entries.length > 0 ? `${entries.length} participants ranked` : 'Connecting rankings...'}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-1.5">
          <button
            type="button"
            onClick={() => fetchLeaderboard(false)}
            disabled={isRefreshing}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
            title="Refresh Leaderboard"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setIsCardCollapsed(!isCardCollapsed)}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
            title={isCardCollapsed ? 'Expand Leaderboard' : 'Collapse Leaderboard'}
          >
            {isCardCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {!isCardCollapsed && (
        <div className="p-4 space-y-3.5">
          {/* Your Standing Banner */}
          <div className="bg-gradient-to-r from-red-50 to-amber-50/50 border border-red-100 rounded-2xl p-3 flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-xl bg-kits-red text-white flex items-center justify-center font-black text-xs shadow-xs">
                {myEntry ? `#${myEntry.rank}` : '-'}
              </div>
              <div>
                <div className="flex items-center space-x-1.5">
                  <span className="text-xs font-black text-gray-900">Your Standing</span>
                  <span className="px-1.5 py-0.2 rounded-md text-[9px] font-bold bg-kits-red/10 text-kits-red">
                    You
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 font-mono">
                  {currentRollNumber || currentCandidateName || 'Active Session'}
                </p>
              </div>
            </div>

            <div className="text-right">
              <div className="text-sm font-black text-gray-900 font-mono">
                {myEntry ? `${Number(myEntry.score || 0).toFixed(0)}` : '0'}
                <span className="text-[10px] text-gray-500 font-sans font-semibold"> / {maxPoints} pts ({totalQuestions} Qs)</span>
              </div>
              <span className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">
                {myEntry?.is_tied ? 'Tied' : myEntry?.status === 'SUBMITTED' ? 'Submitted' : 'In Progress'}
              </span>
            </div>
          </div>

          {/* Connection / Reconnecting Banner */}
          {!isOnline && (
            <div className="flex items-center space-x-2 text-[11px] text-amber-700 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200">
              <WifiOff className="w-3.5 h-3.5 flex-shrink-0 animate-pulse" />
              <span>Reconnecting to live telemetry...</span>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="flex items-center space-x-2 text-[11px] text-red-700 bg-red-50 px-3 py-2 rounded-xl border border-red-200">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Table Container */}
          <div className="space-y-1">
            <div className="grid grid-cols-12 text-[10px] font-black uppercase tracking-wider text-gray-400 px-2 py-1">
              <span className="col-span-2 text-center">Rank</span>
              <span className="col-span-7">Candidate</span>
              <span className="col-span-3 text-right">Points</span>
            </div>

            {loading && entries.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-kits-red border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-gray-500 font-medium">Calculating live rankings...</p>
              </div>
            ) : entries.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-500">
                <Trophy className="w-6 h-6 text-gray-300 mx-auto mb-1.5" />
                No scores registered yet. Answer questions to climb the leaderboard!
              </div>
            ) : (
              <div className="space-y-1 max-h-72 overflow-y-auto pr-0.5">
                {displayedEntries.map((e) => {
                  const isCurrent = isSelf(e);
                  const isGold = e.rank === 1;
                  const isSilver = e.rank === 2;
                  const isBronze = e.rank === 3;

                  return (
                    <div
                      key={e.attempt_id || `${e.roll_number}-${e.rank}`}
                      className={`grid grid-cols-12 items-center px-2.5 py-1.5 rounded-xl text-xs transition ${
                        isCurrent
                          ? 'bg-red-50 border-2 border-kits-red/50 text-red-950 font-bold shadow-xs'
                          : 'bg-gray-50 hover:bg-gray-100/80 text-gray-700 border border-transparent'
                      }`}
                    >
                      {/* Rank Column */}
                      <div className="col-span-2 flex items-center justify-center space-x-1">
                        {isGold ? (
                          <Medal className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                        ) : isSilver ? (
                          <Medal className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                        ) : isBronze ? (
                          <Medal className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
                        ) : null}
                        <span
                          className={`font-mono text-xs ${
                            isGold
                              ? 'font-black text-amber-600'
                              : isSilver
                              ? 'font-black text-slate-600'
                              : isBronze
                              ? 'font-black text-amber-800'
                              : 'font-bold text-gray-600'
                          }`}
                        >
                          #{e.rank}
                        </span>
                      </div>

                      {/* Candidate Column */}
                      <div className="col-span-7 flex items-center space-x-1.5 truncate pr-1">
                        <span className="truncate font-semibold">{e.student_name}</span>
                        {isCurrent && (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase bg-kits-red text-white flex-shrink-0">
                            You
                          </span>
                        )}
                        {e.is_tied && (
                          <span
                            className="text-[9px] font-bold text-gray-400 uppercase"
                            title="Tied score"
                          >
                            =
                          </span>
                        )}
                      </div>

                      {/* Score Column */}
                      <div className="col-span-3 text-right font-mono font-black text-xs text-gray-900">
                        {Number(e.score || 0).toFixed(0)}
                        <span className="text-[10px] text-gray-400 font-sans font-normal ml-0.5">pts</span>
                      </div>
                    </div>
                  );
                })}

                {/* Pinned Current Participant Row (if outside top 10) */}
                {isSelfOutsideTop10 && !isExpanded && myEntry && (
                  <div className="pt-2 border-t border-dashed border-gray-300">
                    <div className="text-[10px] text-gray-400 font-bold uppercase text-center py-0.5">
                      •••
                    </div>
                    <div className="grid grid-cols-12 items-center px-2.5 py-2 rounded-xl text-xs bg-red-50 border-2 border-kits-red text-red-950 font-black shadow-sm">
                      <div className="col-span-2 text-center font-mono text-xs text-kits-red">
                        #{myEntry.rank}
                      </div>
                      <div className="col-span-7 flex items-center space-x-1.5 truncate pr-1">
                        <span className="truncate">{myEntry.student_name}</span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase bg-kits-red text-white flex-shrink-0">
                          You
                        </span>
                      </div>
                      <div className="col-span-3 text-right font-mono font-black text-xs text-kits-red">
                        {Number(myEntry.score || 0).toFixed(0)}
                        <span className="text-[10px] opacity-75 font-sans font-normal ml-0.5">pts</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Toggle Expand / View More */}
          {entries.length > 10 && (
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="w-full py-1.5 text-center text-xs font-bold text-kits-red hover:text-red-800 hover:bg-red-50/50 rounded-xl transition cursor-pointer flex items-center justify-center space-x-1"
            >
              <span>{isExpanded ? 'Show Top 10 Only' : `View All (${entries.length})`}</span>
              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Footer Metadata */}
          <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-[10px] text-gray-400">
            <span>Auto-updates live</span>
            <span>Last synced {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
        </div>
      )}
    </div>
  );
}
