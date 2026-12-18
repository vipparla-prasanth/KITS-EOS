import { useState, useMemo } from 'react';
import {
  Trophy,
  Medal,
  Sparkles,
  Target,
  RotateCcw,
  Award,
  Crown,
} from 'lucide-react';
import { calculateCompetitionRanking } from '@kits-eos/shared';

import { LeaderboardCelebration } from './LeaderboardCelebration';

export interface PodiumEntry {
  rank: number;
  student_name: string;
  score: number;
  question_score?: number;
  eos_points?: number;
  speed_bonus_score?: number;
  status?: string;
  submitted_at?: string | null;
}

interface KahootPodiumProps {
  entries: PodiumEntry[];
  isFinalized?: boolean;
  onReplayAnimation?: () => void;
  assessmentId?: string;
}

export function KahootPodium({
  entries,
  isFinalized = false,
  assessmentId,
}: KahootPodiumProps) {
  const [animationKey, setAnimationKey] = useState<number>(0);

  const handleReplay = () => {
    setAnimationKey((prev) => prev + 1);
  };

  // Standard competition ranking and tie checking based on Total Score
  const rankedEntries = useMemo(() => {
    if (!entries || entries.length === 0) return [];
    return calculateCompetitionRanking(entries);
  }, [entries]);

  // Medal podium candidates: all candidates whose competition rank <= 3 (DEF-02)
  // When ties exist (e.g. 2 candidates tied for 1st), all tied candidates share equal pedestal presentation.
  const podiumEntries = useMemo(() => {
    const medals = rankedEntries.filter((e) => e.rank <= 3);
    return medals.length > 0 ? medals : rankedEntries.slice(0, 3);
  }, [rankedEntries]);

  // Remaining participants for ranks > 3 (or not on podium)
  const runnersUp = useMemo(() => {
    return rankedEntries.filter((e) => !podiumEntries.includes(e));
  }, [rankedEntries, podiumEntries]);

  // Visual layout ordering for podium stage
  const podiumDisplayList = useMemo(() => {
    if (podiumEntries.length <= 1) return podiumEntries;
    if (podiumEntries.length === 2) {
      // Classic 2-person layout: if ranks 1 and 2, Silver (2) left, Gold (1) right
      if (podiumEntries[0].rank === 1 && podiumEntries[1].rank === 2) {
        return [podiumEntries[1], podiumEntries[0]];
      }
      return podiumEntries;
    }
    if (podiumEntries.length === 3) {
      // Standard Kahoot 1, 2, 3: Silver (2) Left, Gold (1) Center, Bronze (3) Right
      if (podiumEntries[0].rank === 1 && podiumEntries[1].rank === 2 && podiumEntries[2].rank === 3) {
        return [podiumEntries[1], podiumEntries[0], podiumEntries[2]];
      }
      // Tied 2nd: Silver (2) Left, Gold (1) Center, Silver (2) Right
      if (podiumEntries[0].rank === 1 && podiumEntries[1].rank === 2 && podiumEntries[2].rank === 2) {
        return [podiumEntries[1], podiumEntries[0], podiumEntries[2]];
      }
      // Tied 1st: Gold (1) Left, Gold (1) Center, Bronze (3) Right
      if (podiumEntries[0].rank === 1 && podiumEntries[1].rank === 1 && podiumEntries[2].rank === 3) {
        return [podiumEntries[0], podiumEntries[1], podiumEntries[2]];
      }
    }
    return podiumEntries;
  }, [podiumEntries]);

  if (!entries || entries.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-gray-200 p-12 text-center shadow-sm">
        <div className="w-16 h-16 bg-amber-50 rounded-2xl flex items-center justify-center mx-auto text-amber-500 mb-4 border border-amber-200">
          <Trophy className="w-8 h-8" />
        </div>
        <h4 className="text-base font-bold text-gray-900">Final Podium Awaiting Results</h4>
        <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1">
          Once candidate examinations are completed and finalized, the top three performers will be revealed on this podium.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 relative" key={animationKey}>
      <LeaderboardCelebration
        assessmentId={assessmentId || 'live-host'}
        isRevealed={isFinalized || entries.length > 0}
        replayTrigger={animationKey}
      />
      {/* Header with status badge & animation replay trigger */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-gradient-to-r from-gray-900 via-[#003366] to-gray-900 text-white p-5 rounded-3xl shadow-lg border border-gray-800">
        <div>
          <div className="flex items-center space-x-2">
            <span className="p-1.5 bg-amber-400/20 text-amber-300 rounded-lg border border-amber-400/30">
              <Crown className="w-4 h-4 text-amber-400" />
            </span>
            <h3 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
              <span>{isFinalized ? 'Official Final Podium' : 'Live Podium Projection'}</span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                {isFinalized ? 'Finalized' : 'Live Host'}
              </span>
            </h3>
          </div>
          <p className="text-xs text-gray-300 mt-1">
            Visual hierarchy honoring top performers based on Total Score.
          </p>
        </div>

        <button
          onClick={handleReplay}
          className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition border border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          title="Replay reveal animation"
        >
          <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
          <span>Replay Reveal</span>
        </button>
      </div>

      {/* Podium Stage Container */}
      <div className="relative pt-8 pb-4 px-2 sm:px-6 bg-gradient-to-b from-gray-50/80 to-white rounded-3xl border border-gray-200/80 shadow-sm overflow-hidden">
        {/* Subtle decorative background glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-48 bg-amber-400/10 blur-3xl pointer-events-none rounded-full" />

        {/* Dynamic Podium Layout: Tied candidates share equal pedestal heights */}
        {podiumDisplayList.length === 1 && (
          <div className="max-w-xs mx-auto flex flex-col items-center">
            {(() => {
              const item = podiumDisplayList[0];
              const cfg = getPedestalConfig(item.rank);
              return (
                <PodiumPedestal
                  entry={item}
                  place={cfg.place}
                  heightClass="h-64 sm:h-72"
                  delayClass={cfg.delayClass}
                  isTied={item.is_tied}
                />
              );
            })()}
          </div>
        )}

        {podiumDisplayList.length === 2 && (
          <div className="max-w-md mx-auto flex items-end justify-center gap-4 sm:gap-6">
            {podiumDisplayList.map((item, idx) => {
              const cfg = getPedestalConfig(item.rank);
              const hClass = item.rank === 1 ? 'h-64 sm:h-72' : 'h-52 sm:h-60';
              return (
                <div key={`${item.student_name}_${idx}`} className="flex-1 max-w-[200px]">
                  <PodiumPedestal
                    entry={item}
                    place={cfg.place}
                    heightClass={hClass}
                    delayClass={cfg.delayClass}
                    isTied={item.is_tied}
                  />
                </div>
              );
            })}
          </div>
        )}

        {podiumDisplayList.length >= 3 && (
          <div className="max-w-3xl mx-auto flex items-end justify-center gap-2.5 sm:gap-6 pt-4">
            {podiumDisplayList.map((item, idx) => {
              const cfg = getPedestalConfig(item.rank);
              return (
                <div key={`${item.student_name}_${idx}`} className="flex-1 max-w-[220px]">
                  <PodiumPedestal
                    entry={item}
                    place={cfg.place}
                    heightClass={cfg.heightClass}
                    delayClass={cfg.delayClass}
                    isTied={item.is_tied}
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Podium Base Line */}
        <div className="w-full h-3 bg-gradient-to-r from-gray-200 via-gray-300 to-gray-200 rounded-full mt-1" />
      </div>

      {/* Ranks 4+ Leaderboard Table */}
      {runnersUp.length > 0 && (
        <div className="bg-white rounded-3xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="p-4 sm:px-6 bg-gray-50/80 border-b border-gray-200 flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-2">
              <Award className="w-4 h-4 text-gray-500" />
              <span>Remaining Leaderboard Standings</span>
            </h4>
            <span className="text-[11px] font-mono text-gray-500">
              Ranks 4 to {entries.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/50 text-gray-500 uppercase text-[10px] tracking-wider border-b border-gray-100 font-bold">
                <tr>
                  <th className="py-3 px-4 w-16 text-center">Rank</th>
                  <th className="py-3 px-4">Candidate</th>
                  <th className="py-3 px-4 text-right">Question Pts</th>
                  <th className="py-3 px-4 text-right font-black">Total Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {runnersUp.map((entry, rIdx) => {
                  const qPts = entry.question_score ?? entry.score;
                  const isTied = (entry as any).is_tied;
                  return (
                    <tr key={`${entry.rank}_${entry.student_name}_${rIdx}`} className="hover:bg-gray-50/80 transition">
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center space-x-1.5">
                          <span className="w-6 h-6 rounded-lg bg-gray-100 text-gray-700 font-bold font-mono text-xs inline-flex items-center justify-center">
                            {entry.rank}
                          </span>
                          {isTied && (
                            <span className="text-[9px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-1 py-0.2 rounded uppercase tracking-wider">
                              Tied
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-gray-900">
                        {entry.student_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">
                        {qPts} pts
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-gray-900 text-sm">
                        {entry.score} pts
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Pedestal Configuration Helper (DEF-02)
// ============================================================================

export function getPedestalConfig(rank: number): {
  place: 'GOLD' | 'SILVER' | 'BRONZE';
  heightClass: string;
  delayClass: string;
} {
  if (rank === 1) {
    return {
      place: 'GOLD',
      heightClass: 'h-64 sm:h-76',
      delayClass: 'animate-podium-first',
    };
  }
  if (rank === 2) {
    return {
      place: 'SILVER',
      heightClass: 'h-48 sm:h-56',
      delayClass: 'animate-podium-second',
    };
  }
  return {
    place: 'BRONZE',
    heightClass: 'h-36 sm:h-44',
    delayClass: 'animate-podium-third',
  };
}

// ============================================================================
// Single Pedestal Child Component
// ============================================================================

interface PodiumPedestalProps {
  entry: PodiumEntry;
  place: 'GOLD' | 'SILVER' | 'BRONZE';
  heightClass: string;
  delayClass: string;
  isTied?: boolean;
}

function PodiumPedestal({
  entry,
  place,
  heightClass,
  delayClass,
  isTied = false,
}: PodiumPedestalProps) {
  const isGold = place === 'GOLD';
  const isSilver = place === 'SILVER';

  const qScore = entry.question_score ?? entry.score;

  // Theming & Accents
  const theme = isGold
    ? {
        border: 'border-amber-400',
        gradient: 'from-amber-400 via-yellow-500 to-amber-600',
        textGradient: 'from-amber-600 to-yellow-700',
        bgPedestal: 'bg-gradient-to-b from-amber-400 via-amber-500 to-yellow-600',
        shadow: 'shadow-[0_12px_30px_rgba(245,158,11,0.3)]',
        badgeBg: 'bg-amber-100 text-amber-900 border-amber-300',
        avatarBg: 'bg-gradient-to-br from-amber-400 to-yellow-500 text-white ring-4 ring-amber-300/60 shadow-lg',
        icon: Crown,
        rankNumber: '1',
      }
    : isSilver
    ? {
        border: 'border-slate-300',
        gradient: 'from-slate-200 via-gray-300 to-slate-400',
        textGradient: 'from-slate-600 to-gray-700',
        bgPedestal: 'bg-gradient-to-b from-slate-200 via-gray-300 to-slate-400',
        shadow: 'shadow-[0_10px_25px_rgba(148,163,184,0.25)]',
        badgeBg: 'bg-slate-100 text-slate-800 border-slate-300',
        avatarBg: 'bg-gradient-to-br from-slate-300 to-gray-400 text-white ring-4 ring-slate-200/80 shadow-md',
        icon: Medal,
        rankNumber: '2',
      }
    : {
        border: 'border-amber-700/60',
        gradient: 'from-amber-700 via-amber-800 to-amber-900',
        textGradient: 'from-amber-800 to-amber-950',
        bgPedestal: 'bg-gradient-to-b from-amber-700 via-amber-800 to-amber-900',
        shadow: 'shadow-[0_8px_20px_rgba(180,83,9,0.2)]',
        badgeBg: 'bg-amber-50 text-amber-950 border-amber-600/40',
        avatarBg: 'bg-gradient-to-br from-amber-700 to-amber-900 text-white ring-4 ring-amber-600/50 shadow-md',
        icon: Medal,
        rankNumber: '3',
      };

  const IconComponent = theme.icon;

  return (
    <div className={`flex flex-col items-center w-full transition-all duration-700 ${delayClass}`}>
      {/* Participant Info Floating Above Pedestal */}
      <div className="flex flex-col items-center text-center mb-3 w-full px-1">
        {/* Avatar with Place Badge */}
        <div className="relative mb-2">
          <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center font-black text-lg ${theme.avatarBg}`}>
            {entry.student_name ? entry.student_name.charAt(0).toUpperCase() : '?'}
          </div>
          <div className="absolute -top-2.5 -right-2 p-1 bg-white rounded-full shadow border border-gray-200">
            <IconComponent className={`w-4 h-4 ${isGold ? 'text-amber-500 fill-amber-400' : isSilver ? 'text-slate-500 fill-slate-300' : 'text-amber-700 fill-amber-600'}`} />
          </div>
        </div>

        {/* Student Name */}
        <p className="font-bold text-gray-900 text-xs sm:text-sm line-clamp-1 max-w-[130px] sm:max-w-[180px]" title={entry.student_name}>
          {entry.student_name}
        </p>

        {/* Total Score */}
        <div className="flex items-center gap-1 mt-0.5">
          <span className="text-sm sm:text-base font-black text-gray-950 font-mono">
            {entry.score}
          </span>
          <span className="text-[10px] uppercase font-bold text-gray-500">pts</span>
        </div>

        {/* Breakdown Tag (Question Points) */}
        <div className="flex flex-col items-center gap-0.5 mt-1">
          <div className="flex flex-wrap items-center justify-center gap-1 text-[9px] sm:text-[10px] font-mono">
            <span className="inline-flex items-center text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded-md border border-gray-200" title="Question points">
              <Target className="w-2.5 h-2.5 mr-0.5 text-gray-500" />
              {qScore}
            </span>
          </div>
          {isTied && (
            <span className="text-[9px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.2 rounded-full uppercase tracking-wider">
              Tied
            </span>
          )}
        </div>
      </div>

      {/* The Stepped Podium Pedestal */}
      <div
        className={`w-full ${heightClass} ${theme.bgPedestal} ${theme.shadow} rounded-t-3xl border-t-2 border-x border-white/40 flex flex-col items-center justify-start pt-4 relative group`}
      >
        {/* Subtle sheen highlight across top */}
        <div className="absolute inset-x-0 top-0 h-1 bg-white/60 rounded-t-3xl" />

        {/* Giant Rank Number on Pedestal Face */}
        <span className="text-4xl sm:text-6xl font-black text-white/90 drop-shadow-sm font-mono tracking-tighter">
          {entry.rank ?? theme.rankNumber}
        </span>

        {/* Place Pill */}
        <span className="mt-1 px-2.5 py-0.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-white/90 bg-black/20 rounded-full backdrop-blur-xs flex items-center gap-1">
          <span>{place}</span>
          {isTied && <span className="text-amber-300 font-extrabold">• TIED</span>}
        </span>

        {/* Decorative subtle star sparkles for 1st place */}
        {isGold && (
          <div className="mt-auto mb-4 flex items-center justify-center text-white/70">
            <Sparkles className="w-4 h-4 animate-pulse" />
          </div>
        )}
      </div>
    </div>
  );
}

export default KahootPodium;
