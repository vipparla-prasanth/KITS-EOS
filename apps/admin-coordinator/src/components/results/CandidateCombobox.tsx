import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, Check, AlertTriangle, ChevronDown, Trophy, Medal, Award, Loader2 } from 'lucide-react';

export interface ComboboxCandidate {
  teamId?: string;
  team_id?: string;
  teamName?: string;
  team_name?: string;
  registrationId?: string;
  registration_id?: string;
  isTeam?: boolean;
  is_team?: boolean;
  leaderName?: string;
  leader_name?: string;
  leaderRoll?: string | null;
  leader_roll?: string | null;
  leaderCollege?: string | null;
  leader_college?: string | null;
  leaderDept?: string | null;
  leader_dept?: string | null;
  membersCount?: number;
  totalMembers?: number;
  attendedCount?: number;
  attendedMembers?: number;
  attended_members_count?: number;
  members?: Array<{
    name?: string;
    roll_number?: string | null;
    rollNumber?: string | null;
  }>;
}

export interface CandidateComboboxProps {
  candidates: ComboboxCandidate[];
  selectedId: string;
  onSelect: (teamId: string) => void;
  disabledTeamIds?: Set<string>;
  placeholder?: string;
  rankLabel?: string;
  rankNumber?: number;
  disabled?: boolean;
  isLoading?: boolean;
  className?: string;
}

// Normalization helpers
export const getCandidateId = (c: ComboboxCandidate) => c.teamId || c.team_id || '';
export const getCandidateName = (c: ComboboxCandidate) => c.teamName || c.team_name || 'Candidate';
export const getIsTeam = (c: ComboboxCandidate) => Boolean(c.isTeam ?? c.is_team);
export const getLeaderName = (c: ComboboxCandidate) => c.leaderName || c.leader_name || '';
export const getLeaderRoll = (c: ComboboxCandidate) => c.leaderRoll || c.leader_roll || '';
export const getLeaderCollege = (c: ComboboxCandidate) => c.leaderCollege || c.leader_college || '';
export const getLeaderDept = (c: ComboboxCandidate) => c.leaderDept || c.leader_dept || '';
export const getAttended = (c: ComboboxCandidate) => c.attendedMembers ?? c.attendedCount ?? c.attended_members_count ?? 0;
export const getTotal = (c: ComboboxCandidate) => c.totalMembers ?? c.membersCount ?? (c.members ? c.members.length : 0);

export function isCandidateDisabled(
  candId: string,
  selectedId: string,
  disabledTeamIds?: Set<string>
): boolean {
  if (!disabledTeamIds) return false;
  return disabledTeamIds.has(candId) && candId !== selectedId;
}

export function filterComboboxCandidates(
  candidates: ComboboxCandidate[],
  query: string,
  limit = 15
): ComboboxCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return candidates.slice(0, limit);
  }

  return candidates
    .filter((c) => {
      const teamNameMatch = getCandidateName(c).toLowerCase().includes(q);
      const leaderNameMatch = getLeaderName(c).toLowerCase().includes(q);
      const leaderRollMatch = getLeaderRoll(c).toLowerCase().includes(q);
      const collegeMatch = getLeaderCollege(c).toLowerCase().includes(q);
      const deptMatch = getLeaderDept(c).toLowerCase().includes(q);
      const memberMatch = (c.members || []).some((m) => {
        const mName = (m.name || '').toLowerCase();
        const mRoll = (m.rollNumber || m.roll_number || '').toLowerCase();
        return mName.includes(q) || mRoll.includes(q);
      });

      return (
        teamNameMatch ||
        leaderNameMatch ||
        leaderRollMatch ||
        collegeMatch ||
        deptMatch ||
        memberMatch
      );
    })
    .slice(0, limit);
}

export const CandidateCombobox: React.FC<CandidateComboboxProps> = ({
  candidates,
  selectedId,
  onSelect,
  disabledTeamIds,
  placeholder = 'Search candidate by name, roll no, college, team...',
  rankLabel,
  rankNumber,
  disabled = false,
  isLoading = false,
  className = '',
}) => {
  // Independent query state per combobox instance
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Find currently selected candidate
  const selectedCandidate = useMemo(() => {
    return candidates.find((c) => getCandidateId(c) === selectedId) || null;
  }, [candidates, selectedId]);

  // Filter candidates based on independent query
  const filteredCandidates = useMemo(() => {
    return filterComboboxCandidates(candidates, query, 15);
  }, [candidates, query]);

  // Outside click to close
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset highlighted index when filtered list changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredCandidates.length, query]);

  const handleSelect = (candidate: ComboboxCandidate) => {
    const cId = getCandidateId(candidate);
    const isAlreadyAssigned = isCandidateDisabled(cId, selectedId, disabledTeamIds);

    if (isAlreadyAssigned) return;

    onSelect(cId);
    setIsOpen(false);
    setQuery('');
  };

  const handleClear = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onSelect('');
    setQuery('');
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || isLoading) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < filteredCandidates.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredCandidates.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredCandidates.length > 0 && highlightedIndex < filteredCandidates.length) {
        handleSelect(filteredCandidates[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  const getRankBadgeIcon = () => {
    if (rankNumber === 1 || (rankLabel && /winner|1st/i.test(rankLabel))) {
      return <Trophy className="h-3.5 w-3.5 text-amber-600 shrink-0" />;
    }
    if (rankNumber === 2 || (rankLabel && /runner|2nd/i.test(rankLabel))) {
      return <Medal className="h-3.5 w-3.5 text-blue-600 shrink-0" />;
    }
    if (rankNumber === 3 || (rankLabel && /third|3rd/i.test(rankLabel))) {
      return <Award className="h-3.5 w-3.5 text-purple-600 shrink-0" />;
    }
    return null;
  };

  return (
    <div ref={containerRef} className={`relative flex-1 w-full ${className}`}>
      {selectedCandidate && !isOpen ? (
        /* Selected State Display */
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-gray-300 rounded-xl shadow-2xs hover:border-gray-400 transition text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {getRankBadgeIcon()}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-gray-900 truncate">
                  {getCandidateName(selectedCandidate)}
                </span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider ${
                    getIsTeam(selectedCandidate)
                      ? 'bg-blue-100 text-kits-blue border border-blue-200'
                      : 'bg-gray-100 text-gray-700 border border-gray-200'
                  }`}
                >
                  {getIsTeam(selectedCandidate) ? 'TEAM' : 'SOLO'}
                </span>
              </div>
              <div className="text-[10px] text-gray-500 truncate font-mono">
                {getLeaderName(selectedCandidate) && `Leader: ${getLeaderName(selectedCandidate)}`}
                {getLeaderRoll(selectedCandidate) && ` (${getLeaderRoll(selectedCandidate)})`}
                {getLeaderCollege(selectedCandidate) && ` • ${getLeaderCollege(selectedCandidate)}`}
                {getIsTeam(selectedCandidate) && getTotal(selectedCandidate) > 0 && (
                  ` • ${getAttended(selectedCandidate)}/${getTotal(selectedCandidate)} attended`
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setIsOpen(true);
                setTimeout(() => inputRef.current?.focus(), 50);
              }}
              className="px-2 py-1 text-[11px] font-bold text-gray-600 hover:text-kits-blue bg-gray-50 hover:bg-gray-100 rounded-lg transition cursor-pointer"
              title="Change selection"
            >
              Change
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleClear}
              className="p-1 text-gray-400 hover:text-kits-red hover:bg-red-50 rounded-lg transition cursor-pointer"
              title="Clear selection"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        /* Search Input */
        <div className="relative">
          {isLoading ? (
            <Loader2 className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400 animate-spin pointer-events-none" />
          ) : (
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
          )}
          <input
            ref={inputRef}
            type="text"
            disabled={disabled || isLoading}
            placeholder={isLoading ? 'Loading eligible candidates...' : placeholder}
            value={query}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            className="w-full pl-9 pr-8 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue transition placeholder:text-gray-400 disabled:opacity-50"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600 transition cursor-pointer"
              title="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={() => setIsOpen(!isOpen)}
              className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 transition cursor-pointer"
              title="Toggle dropdown"
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      )}

      {/* Dropdown Results Menu */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-gray-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-gray-100">
          {filteredCandidates.length === 0 ? (
            <div className="p-4 text-center text-xs text-gray-500">
              <p className="font-semibold text-gray-700">No candidates found</p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {query ? `No matching candidates for "${query}"` : 'No eligible candidates available'}
              </p>
            </div>
          ) : (
            filteredCandidates.map((cand, idx) => {
              const candId = getCandidateId(cand);
              const isSelected = candId === selectedId;
              const isAlreadyAssigned = isCandidateDisabled(candId, selectedId, disabledTeamIds);
              const isHighlighted = idx === highlightedIndex;

              const attended = getAttended(cand);
              const total = getTotal(cand);
              const isTeam = getIsTeam(cand);

              return (
                <div
                  key={candId}
                  onClick={() => !isAlreadyAssigned && handleSelect(cand)}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`p-2.5 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70 text-kits-blue font-bold'
                      : isAlreadyAssigned
                      ? 'opacity-40 bg-gray-50 cursor-not-allowed text-gray-400'
                      : isHighlighted
                      ? 'bg-gray-100 text-gray-900'
                      : 'text-gray-800 hover:bg-gray-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-gray-900 truncate">
                        {getCandidateName(cand)}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${
                          isTeam
                            ? 'bg-blue-100 text-kits-blue'
                            : 'bg-gray-200 text-gray-700'
                        }`}
                      >
                        {isTeam ? 'TEAM' : 'SOLO'}
                      </span>
                      {isAlreadyAssigned && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-0.5">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          <span>Assigned to another rank</span>
                        </span>
                      )}
                    </div>

                    <div className="text-[10px] text-gray-500 font-mono mt-0.5 truncate">
                      {getLeaderName(cand) && `Leader: ${getLeaderName(cand)}`}
                      {getLeaderRoll(cand) && ` (${getLeaderRoll(cand)})`}
                      {getLeaderCollege(cand) && ` • ${getLeaderCollege(cand)}`}
                      {getLeaderDept(cand) && ` • ${getLeaderDept(cand)}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {total > 0 && (
                      <span className="text-[10px] text-gray-500 font-mono">
                        {attended}/{total} attended
                      </span>
                    )}
                    {isSelected && <Check className="h-4 w-4 text-kits-blue shrink-0" />}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
