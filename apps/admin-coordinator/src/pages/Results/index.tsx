import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';
import { 
  Trophy, 
  Medal, 
  Award, 
  CheckCircle2, 
  Search, 
  Layers, 
  X, 
  AlertCircle, 
  AlertTriangle,
  Users, 
  User, 
  Send, 
  ShieldCheck, 
  Check, 
  Copy,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Edit3,
  Plus,
  Trash2,
  Save,
} from 'lucide-react';
import type { Event, Category, SubEvent } from '@kits-eos/shared/src/types/models';
import { formatDateTime12h } from '@kits-eos/shared/src/utils/date';
import { getRankLabel } from '@kits-eos/shared/src/utils/ordinal';
import { PendingResultSubmissions } from '../../components/results/PendingResultSubmissions';
import { CorrectPublishedResultModal } from '../../components/results/CorrectPublishedResultModal';
import { CandidateCombobox } from '../../components/results/CandidateCombobox';
import {
  resolveEventHierarchy,
  getHierarchyConfig,
  getSubEventSelectPlaceholder,
  isSubEventSelectDisabled,
} from './resultHierarchy';
import {
  resolveStudentName,
  resolveCandidateTitle,
  formatRollNumber,
} from './candidateFormat';

export interface MemberInfo {
  memberId: string;
  name: string;
  rollNumber: string;
  college: string;
  department: string;
  year: number | string;
  isLeader: boolean;
  manualToken?: string;
  isAttended: boolean;
  certificateCode?: string;
  certificateType?: string;
}

export interface PodiumCandidate {
  teamId: string;
  registrationId: string;
  teamName: string;
  isTeam: boolean;
  leaderName: string;
  leaderRoll: string;
  leaderDept: string;
  leaderCollege: string;
  leaderYear: number | string;
  members: MemberInfo[];
  totalMembers: number;
  attendedMembers: number;
  isFullyAttended: boolean;
  isEligible: boolean;
  registrationStatus: string;
  paymentStatus: string;
  podiumStatus?: 'WINNER' | 'RUNNER' | 'THIRD_PLACE' | 'PARTICIPANT' | null;
  certificateCode?: string;
}

export interface EditorRankGroup {
  rank: number;
  rankLabel: string;
  recipients: Array<{ teamId: string }>;
}

export function ResultsList() {
  // 1. Hierarchy Selection State
  const [events, setEvents] = useState<Event[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subEvents, setSubEvents] = useState<SubEvent[]>([]);

  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedSubEventId, setSelectedSubEventId] = useState<string>('');
  const [currentSubEvent, setCurrentSubEvent] = useState<any | null>(null);

  // Dynamic Hierarchy Mode: Case 1 (Categorized: Event → Category → Sub-Event) vs Case 2 (Direct: Event → Sub-Event)
  const [hasCategories, setHasCategories] = useState<boolean>(true);
  const [isLoadingEvents, setIsLoadingEvents] = useState<boolean>(false);
  const [isLoadingCategories, setIsLoadingCategories] = useState<boolean>(false);
  const [isLoadingSubEvents, setIsLoadingSubEvents] = useState<boolean>(false);

  // 2. Candidate Data State (Grouped at Registration / Team Level)
  const [candidates, setCandidates] = useState<PodiumCandidate[]>([]);

  // 3. Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [collegeFilter, setCollegeFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [expandedTeams, setExpandedTeams] = useState<Record<string, boolean>>({});

  // 4. Multi-Rank Revision State
  const [publishedData, setPublishedData] = useState<any | null>(null);
  const [draftData, setDraftData] = useState<any | null>(null);
  const [isEditingRevision, setIsEditingRevision] = useState<boolean>(false);
  const [editorRanks, setEditorRanks] = useState<EditorRankGroup[]>([
    { rank: 1, rankLabel: '1st Place (Winner)', recipients: [{ teamId: '' }] },
    { rank: 2, rankLabel: '2nd Place (Runner-Up)', recipients: [{ teamId: '' }] },
    { rank: 3, rankLabel: '3rd Place', recipients: [{ teamId: '' }] },
  ]);
  const [publishReasonInput, setPublishReasonInput] = useState<string>('');

  // 5. Modal Dialog State
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [isDirectPublishModalOpen, setIsDirectPublishModalOpen] = useState(false);
  const [isCorrectPublishedModalOpen, setIsCorrectPublishedModalOpen] = useState(false);

  // 6. Loading, Error, and Feedback States
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [isActionInProgress, setIsActionInProgress] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Dynamic layout & control configurations
  const hierarchyConfig = useMemo(() => getHierarchyConfig(hasCategories), [hasCategories]);

  const subEventPlaceholder = useMemo(() => {
    return getSubEventSelectPlaceholder({
      isLoadingSubEvents,
      hasCategories,
      selectedCategoryId,
      selectedEventId,
      subEventsCount: subEvents.length,
    });
  }, [isLoadingSubEvents, hasCategories, selectedCategoryId, selectedEventId, subEvents.length]);

  const isSubEventDisabled = useMemo(() => {
    return isSubEventSelectDisabled({
      selectedEventId,
      isLoadingCategories,
      isLoadingSubEvents,
      hasCategories,
      selectedCategoryId,
      subEventsCount: subEvents.length,
    });
  }, [selectedEventId, isLoadingCategories, isLoadingSubEvents, hasCategories, selectedCategoryId, subEvents.length]);

  // =========================================================================
  // STEP 1: INITIAL LOAD - FETCH EVENTS
  // =========================================================================
  useEffect(() => {
    let isMounted = true;
    async function loadEvents() {
      try {
        setIsLoadingEvents(true);
        setError(null);

        const { data, error: err } = await supabase
          .from('events')
          .select('id, name, status')
          .neq('status', 'PERMANENTLY_DELETED')
          .order('name');

        if (!isMounted) return;
        if (err) throw err;
        setEvents((data as Event[]) || []);
      } catch (err: any) {
        if (!isMounted) return;
        console.error('Failed to load events:', err);
        setError(err.message || 'Failed to load events from database.');
      } finally {
        if (isMounted) {
          setIsLoadingEvents(false);
        }
      }
    }

    loadEvents();

    return () => {
      isMounted = false;
    };
  }, []);

  // =========================================================================
  // STEP 2: WHEN EVENT CHANGES - DYNAMICALLY RESOLVE HIERARCHY & DATA
  // =========================================================================
  useEffect(() => {
    if (!selectedEventId) {
      setHasCategories(true);
      setCategories([]);
      setSelectedCategoryId('');
      setSubEvents([]);
      setSelectedSubEventId('');
      setCurrentSubEvent(null);
      setCandidates([]);
      setPublishedData(null);
      setDraftData(null);
      setIsLoadingCategories(false);
      setIsLoadingSubEvents(false);
      return;
    }

    let isMounted = true;

    async function loadEventHierarchy() {
      try {
        setIsLoadingCategories(true);
        setIsLoadingSubEvents(false);
        setError(null);

        setSelectedCategoryId('');
        setSelectedSubEventId('');
        setCurrentSubEvent(null);
        setCandidates([]);
        setSubEvents([]);
        setPublishedData(null);
        setDraftData(null);

        const { data: catData, error: catErr } = await supabase
          .from('categories')
          .select('id, name, event_id, status')
          .eq('event_id', selectedEventId)
          .neq('status', 'PERMANENTLY_DELETED')
          .order('name');

        if (!isMounted) return;
        if (catErr) throw catErr;

        const eventCategories = (catData as Category[]) || [];
        const resolution = resolveEventHierarchy(eventCategories);

        if (resolution.hasCategories) {
          setHasCategories(true);
          setCategories(eventCategories);
          setIsLoadingCategories(false);
        } else {
          setHasCategories(false);
          setCategories([]);
          setIsLoadingCategories(false);
          setIsLoadingSubEvents(true);

          const { data: subData, error: subErr } = await supabase
            .from('sub_events')
            .select('id, name, category_id, event_id, status, participation_type, max_team_size, results_locked, results_published, winner_team_id, runner_team_id, third_team_id')
            .eq('event_id', selectedEventId)
            .neq('status', 'PERMANENTLY_DELETED')
            .order('name');

          if (!isMounted) return;
          if (subErr) throw subErr;

          setSubEvents((subData as unknown as SubEvent[]) || []);
          setIsLoadingSubEvents(false);
        }
      } catch (err: any) {
        if (!isMounted) return;
        console.error('Failed to load event hierarchy:', err);
        setError(err.message || 'Failed to load event categories or sub-events.');
        setCategories([]);
        setSubEvents([]);
        setIsLoadingCategories(false);
        setIsLoadingSubEvents(false);
      }
    }

    loadEventHierarchy();

    return () => {
      isMounted = false;
    };
  }, [selectedEventId]);

  // =========================================================================
  // STEP 3: WHEN CATEGORY CHANGES - FETCH CATEGORY-LINKED SUB-EVENTS (CASE 1)
  // =========================================================================
  useEffect(() => {
    if (!hasCategories) return;

    if (!selectedCategoryId) {
      setSubEvents([]);
      setSelectedSubEventId('');
      setCurrentSubEvent(null);
      setCandidates([]);
      setPublishedData(null);
      setDraftData(null);
      setIsLoadingSubEvents(false);
      return;
    }

    let isMounted = true;

    async function loadCategorySubEvents() {
      try {
        setIsLoadingSubEvents(true);
        setError(null);
        setSelectedSubEventId('');
        setCurrentSubEvent(null);
        setCandidates([]);
        setPublishedData(null);
        setDraftData(null);

        const { data, error: err } = await supabase
          .from('sub_events')
          .select('id, name, category_id, event_id, status, participation_type, max_team_size, results_locked, results_published, winner_team_id, runner_team_id, third_team_id')
          .eq('category_id', selectedCategoryId)
          .neq('status', 'PERMANENTLY_DELETED')
          .order('name');

        if (!isMounted) return;
        if (err) throw err;

        setSubEvents((data as unknown as SubEvent[]) || []);
      } catch (err: any) {
        if (!isMounted) return;
        console.error('Failed to load category sub-events:', err);
        setError(err.message || 'Failed to load sub-events for the selected category.');
        setSubEvents([]);
      } finally {
        if (isMounted) {
          setIsLoadingSubEvents(false);
        }
      }
    }

    loadCategorySubEvents();

    return () => {
      isMounted = false;
    };
  }, [selectedCategoryId, hasCategories]);

  // =========================================================================
  // STEP 4: LOAD SUB-EVENT WORKFLOW, CANDIDATES, PUBLISHED RESULTS & DRAFTS
  // =========================================================================
  const loadSubEventWorkflowData = async (subEventId: string) => {
    if (!subEventId) {
      setCurrentSubEvent(null);
      setCandidates([]);
      setPublishedData(null);
      setDraftData(null);
      return;
    }

    try {
      setIsLoadingCandidates(true);
      setError(null);

      const [subRes, regRes, attendRes, certsRes, publishedRes, draftRes] = await Promise.all([
        supabase.from('sub_events').select('*').eq('id', subEventId).single(),
        supabase
          .from('registrations')
          .select(`
            id,
            sub_event_id,
            leader_id,
            status,
            payments (
              id,
              status
            ),
            teams (
              id,
              team_name,
              team_members (
                id,
                user_id,
                snapshot_name,
                snapshot_roll_number,
                snapshot_college,
                snapshot_department,
                snapshot_year,
                is_leader,
                manual_token
              )
            )
          `)
          .eq('sub_event_id', subEventId)
          .neq('status', 'CANCELLED'),
        supabase
          .from('attendance_records')
          .select('team_id, scanned_member_id')
          .eq('sub_event_id', subEventId),
        supabase
          .from('certificates')
          .select('id, team_member_id, type, status, certificate_code')
          .eq('sub_event_id', subEventId),
        supabase.rpc('get_sub_event_published_results_v2', { p_sub_event_id: subEventId }),
        supabase.rpc('get_sub_event_result_draft_v2', { p_sub_event_id: subEventId }),
      ]);

      if (subRes.error) throw subRes.error;
      if (regRes.error) throw regRes.error;
      if (attendRes.error) throw attendRes.error;

      const subData = subRes.data;
      setCurrentSubEvent(subData);

      // Student Profile Enrichment
      const candidateUserIds = new Set<string>();
      const candidateRollNumbers = new Set<string>();

      (regRes.data || []).forEach((reg: any) => {
        if (reg.leader_id) candidateUserIds.add(reg.leader_id);
        const teamsList = Array.isArray(reg.teams) ? reg.teams : reg.teams ? [reg.teams] : [];
        teamsList.forEach((team: any) => {
          const rawMembers = Array.isArray(team?.team_members) ? team.team_members : team?.team_members ? [team.team_members] : [];
          rawMembers.forEach((m: any) => {
            if (m.user_id) candidateUserIds.add(m.user_id);
            if (m.snapshot_roll_number) candidateRollNumbers.add(m.snapshot_roll_number.trim());
          });
        });
      });

      const profileByUserIdMap = new Map<string, any>();
      const profileByRollMap = new Map<string, any>();
      const userIdsList = Array.from(candidateUserIds).filter(Boolean);
      const rollNumbersList = Array.from(candidateRollNumbers).filter(Boolean);

      if (userIdsList.length > 0 || rollNumbersList.length > 0) {
        try {
          const profilePromises: PromiseLike<any>[] = [];
          if (userIdsList.length > 0) {
            profilePromises.push(
              supabase
                .from('student_profiles')
                .select('user_id, roll_number, full_name, college, department, year_of_study')
                .in('user_id', userIdsList)
            );
          }
          if (rollNumbersList.length > 0) {
            profilePromises.push(
              supabase
                .from('student_profiles')
                .select('user_id, roll_number, full_name, college, department, year_of_study')
                .in('roll_number', rollNumbersList)
            );
          }

          const profileResponses = await Promise.all(profilePromises);
          profileResponses.forEach((res: any) => {
            (res.data || []).forEach((p: any) => {
              if (p.user_id) profileByUserIdMap.set(p.user_id, p);
              if (p.roll_number) profileByRollMap.set(p.roll_number.trim().toUpperCase(), p);
            });
          });
        } catch (profileErr) {
          console.warn('Non-fatal: could not enrich student profiles:', profileErr);
        }
      }

      // Attended members and certificates lookup
      const attendedMemberIdSet = new Set<string>();
      (attendRes.data || []).forEach((a: any) => {
        if (a.scanned_member_id) attendedMemberIdSet.add(a.scanned_member_id);
      });

      const certMap = new Map<string, any>();
      (certsRes.data || []).forEach((c: any) => {
        certMap.set(c.team_member_id, c);
      });

      // Extract published ranks map to accurately assign podiumStatus to ALL winners & runners-up
      const initialPubData = publishedRes.data?.published ? publishedRes.data : null;
      const teamRankMap = new Map<string, number>();
      if (initialPubData?.ranks) {
        initialPubData.ranks.forEach((rg: any) => {
          (rg.recipients || []).forEach((rec: any) => {
            const tid = rec.team_id || rec.id;
            if (tid) teamRankMap.set(tid, rg.rank);
          });
        });
      }

      // Group into canonical candidates
      const candidateList: PodiumCandidate[] = [];

      (regRes.data || []).forEach((reg: any) => {
        const payList = Array.isArray(reg.payments) ? reg.payments : reg.payments ? [reg.payments] : [];
        const payStatus = payList[0]?.status || 'PAID';
        const teamsList = Array.isArray(reg.teams) ? reg.teams : reg.teams ? [reg.teams] : [];

        teamsList.forEach((team: any) => {
          if (!team || !team.id) return;
          const rawMembers = Array.isArray(team.team_members) ? team.team_members : team.team_members ? [team.team_members] : [];

          const memberList: MemberInfo[] = rawMembers.map((m: any) => {
            const isAttended = attendedMemberIdSet.has(m.id);
            const cert = certMap.get(m.id);

            const prof = (m.user_id && profileByUserIdMap.get(m.user_id)) ||
                         (m.snapshot_roll_number && profileByRollMap.get(m.snapshot_roll_number.trim().toUpperCase())) ||
                         (reg.leader_id && profileByUserIdMap.get(reg.leader_id));

            const resolvedName = resolveStudentName(m.snapshot_name, prof?.full_name);
            const resolvedRoll = formatRollNumber(m.snapshot_roll_number || prof?.roll_number);
            const resolvedCollege = m.snapshot_college?.trim() || prof?.college?.trim() || 'KITS Akshar Institute of Technology';
            const resolvedDept = m.snapshot_department?.trim() || prof?.department?.trim() || 'Engineering';
            const resolvedYear = m.snapshot_year || prof?.year_of_study || 3;

            return {
              memberId: m.id,
              name: resolvedName,
              rollNumber: resolvedRoll,
              college: resolvedCollege,
              department: resolvedDept,
              year: resolvedYear,
              isLeader: Boolean(m.is_leader),
              manualToken: m.manual_token,
              isAttended,
              certificateCode: cert?.certificate_code,
              certificateType: cert?.type,
            };
          });

          const leader = memberList.find(m => m.isLeader) || memberList[0];
          const isTeam = memberList.length > 1 || (team.team_name && team.team_name.trim() !== '' && team.team_name.trim() !== 'Solo Participant');
          const totalMembers = memberList.length;
          const attendedMembers = memberList.filter(m => m.isAttended).length;
          const isFullyAttended = attendedMembers === totalMembers && totalMembers > 0;
          const isEligible = attendedMembers > 0 && reg.status === 'CONFIRMED';

          let podiumStatus: 'WINNER' | 'RUNNER' | 'THIRD_PLACE' | 'PARTICIPANT' | null = null;
          const assignedRank = teamRankMap.get(team.id);
          if (assignedRank === 1) podiumStatus = 'WINNER';
          else if (assignedRank === 2) podiumStatus = 'RUNNER';
          else if (assignedRank === 3) podiumStatus = 'THIRD_PLACE';
          else if (subData.winner_team_id === team.id) podiumStatus = 'WINNER';
          else if (subData.runner_team_id === team.id) podiumStatus = 'RUNNER';
          else if (subData.third_team_id === team.id) podiumStatus = 'THIRD_PLACE';
          else if (subData.results_published) podiumStatus = 'PARTICIPANT';

          const leaderCert = leader ? certMap.get(leader.memberId) : null;
          const candidateTeamName = resolveCandidateTitle({
            isTeam,
            teamName: team.team_name,
            leaderName: leader?.name,
          });

          candidateList.push({
            teamId: team.id,
            registrationId: reg.id,
            teamName: candidateTeamName,
            isTeam,
            leaderName: leader?.name || 'Name unavailable',
            leaderRoll: leader?.rollNumber || 'N/A',
            leaderDept: leader?.department || 'Engineering',
            leaderCollege: leader?.college || 'KITS Akshar Institute of Technology',
            leaderYear: leader?.year || 3,
            members: memberList,
            totalMembers,
            attendedMembers,
            isFullyAttended,
            isEligible,
            registrationStatus: reg.status,
            paymentStatus: payStatus,
            podiumStatus,
            certificateCode: leaderCert?.certificate_code,
          });
        });
      });

      candidateList.sort((a, b) => {
        if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
        return a.teamName.localeCompare(b.teamName);
      });

      setCandidates(candidateList);

      // Handle Published Results v2 & Draft Results v2
      const pubData = publishedRes.data?.published ? publishedRes.data : null;
      setPublishedData(pubData);

      const dftData = draftRes.data?.has_draft ? draftRes.data : null;
      setDraftData(dftData);

      if (dftData && dftData.ranks && dftData.ranks.length > 0) {
        setEditorRanks(
          dftData.ranks.map((rg: any) => ({
            rank: rg.rank,
            rankLabel: rg.rank_label || getRankLabel(rg.rank),
            recipients: rg.recipients.map((rec: any) => ({ teamId: rec.team_id || rec.id })),
          }))
        );
        setIsEditingRevision(true);
      } else if (pubData && pubData.ranks && pubData.ranks.length > 0) {
        setEditorRanks(
          pubData.ranks.map((rg: any) => ({
            rank: rg.rank,
            rankLabel: rg.rank_label || getRankLabel(rg.rank),
            recipients: rg.recipients.map((rec: any) => ({ teamId: rec.team_id || rec.id })),
          }))
        );
        setIsEditingRevision(false);
      } else if (subData.winner_team_id || subData.runner_team_id || subData.third_team_id) {
        // Legacy fallback
        const initialRanks: EditorRankGroup[] = [];
        if (subData.winner_team_id) {
          initialRanks.push({ rank: 1, rankLabel: '1st Place (Winner)', recipients: [{ teamId: subData.winner_team_id }] });
        }
        if (subData.runner_team_id) {
          initialRanks.push({ rank: 2, rankLabel: '2nd Place (Runner-Up)', recipients: [{ teamId: subData.runner_team_id }] });
        }
        if (subData.third_team_id) {
          initialRanks.push({ rank: 3, rankLabel: '3rd Place', recipients: [{ teamId: subData.third_team_id }] });
        }
        setEditorRanks(initialRanks.length > 0 ? initialRanks : [
          { rank: 1, rankLabel: '1st Place (Winner)', recipients: [{ teamId: '' }] },
          { rank: 2, rankLabel: '2nd Place (Runner-Up)', recipients: [{ teamId: '' }] },
        ]);
        setIsEditingRevision(!subData.results_published);
      } else {
        setEditorRanks([
          { rank: 1, rankLabel: '1st Place (Winner)', recipients: [{ teamId: '' }] },
          { rank: 2, rankLabel: '2nd Place (Runner-Up)', recipients: [{ teamId: '' }] },
          { rank: 3, rankLabel: '3rd Place', recipients: [{ teamId: '' }] },
        ]);
        setIsEditingRevision(true);
      }
    } catch (err: any) {
      console.error('Failed to load sub-event workflow data:', err);
      setError(err.message || 'Failed to load eligible candidates.');
    } finally {
      setIsLoadingCandidates(false);
    }
  };

  useEffect(() => {
    if (selectedSubEventId) {
      loadSubEventWorkflowData(selectedSubEventId);
    } else {
      setCurrentSubEvent(null);
      setCandidates([]);
      setPublishedData(null);
      setDraftData(null);
      setIsEditingRevision(false);
    }
  }, [selectedSubEventId]);

  // Eligible attendees
  const eligibleCandidates = useMemo(() => {
    return candidates.filter((c) => c.isEligible);
  }, [candidates]);

  const eligibleCompetitorsCount = eligibleCandidates.length;

  // Filtered Candidates based on search and filters
  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (!c.isEligible) return false;

      if (collegeFilter !== 'ALL' && c.leaderCollege !== collegeFilter) return false;
      if (deptFilter !== 'ALL' && c.leaderDept !== deptFilter) return false;
      if (typeFilter !== 'ALL') {
        if (typeFilter === 'TEAM' && !c.isTeam) return false;
        if (typeFilter === 'SOLO' && c.isTeam) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTeam = c.teamName.toLowerCase().includes(q);
        const matchLeader = c.leaderName.toLowerCase().includes(q);
        const matchRoll = c.leaderRoll.toLowerCase().includes(q);
        const matchReg = c.registrationId.toLowerCase().includes(q);
        const matchMember = c.members.some(
          m => m.name.toLowerCase().includes(q) || m.rollNumber.toLowerCase().includes(q)
        );
        return matchTeam || matchLeader || matchRoll || matchReg || matchMember;
      }

      return true;
    });
  }, [candidates, collegeFilter, deptFilter, typeFilter, searchQuery]);

  const uniqueColleges = useMemo(() => {
    return Array.from(new Set(candidates.filter(c => c.isEligible).map(c => c.leaderCollege))).filter(Boolean);
  }, [candidates]);

  const uniqueDepartments = useMemo(() => {
    return Array.from(new Set(candidates.filter(c => c.isEligible).map(c => c.leaderDept))).filter(Boolean);
  }, [candidates]);

  const totalAttendedIndividuals = useMemo(() => {
    return candidates.reduce((acc, c) => acc + c.attendedMembers, 0);
  }, [candidates]);

  // =========================================================================
  // MULTI-RANK EDITOR ACTIONS & DUPLICATE VALIDATION
  // =========================================================================
  const handleAddRank = () => {
    const nextRank = editorRanks.length + 1;
    setEditorRanks(prev => [
      ...prev,
      { rank: nextRank, rankLabel: getRankLabel(nextRank), recipients: [{ teamId: '' }] }
    ]);
  };

  const handleRemoveRank = (rankNum: number) => {
    if (editorRanks.length <= 1) return;
    setEditorRanks(prev =>
      prev
        .filter(r => r.rank !== rankNum)
        .map((r, idx) => ({
          ...r,
          rank: idx + 1,
          rankLabel: r.rank === idx + 1 ? r.rankLabel : getRankLabel(idx + 1),
        }))
    );
  };

  const handleAddRecipientToRank = (rankNum: number) => {
    setEditorRanks(prev => prev.map(r => {
      if (r.rank !== rankNum) return r;
      return { ...r, recipients: [...r.recipients, { teamId: '' }] };
    }));
  };

  const handleRemoveRecipientFromRank = (rankNum: number, recIdx: number) => {
    setEditorRanks(prev => prev.map(r => {
      if (r.rank !== rankNum) return r;
      const next = r.recipients.filter((_, idx) => idx !== recIdx);
      return { ...r, recipients: next.length > 0 ? next : [{ teamId: '' }] };
    }));
  };

  const handleSelectRecipient = (rankNum: number, recIdx: number, teamId: string) => {
    setEditorRanks(prev => prev.map(r => {
      if (r.rank !== rankNum) return r;
      const next = [...r.recipients];
      next[recIdx] = { teamId };
      return { ...r, recipients: next };
    }));
  };

  // Duplicate detection across all ranks
  const duplicateTeamIds = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    editorRanks.forEach(r => {
      r.recipients.forEach(rec => {
        if (!rec.teamId) return;
        if (seen.has(rec.teamId)) {
          dupes.add(rec.teamId);
        } else {
          seen.add(rec.teamId);
        }
      });
    });
    return dupes;
  }, [editorRanks]);

  const assignedTeamIds = useMemo(() => {
    const ids = new Set<string>();
    editorRanks.forEach(r => r.recipients.forEach(rec => {
      if (rec.teamId) ids.add(rec.teamId);
    }));
    return ids;
  }, [editorRanks]);

  const assignedAttendedMembersCount = useMemo(() => {
    return candidates
      .filter(c => assignedTeamIds.has(c.teamId))
      .reduce((acc, c) => acc + c.attendedMembers, 0);
  }, [assignedTeamIds, candidates]);

  const remainingParticipationCount = useMemo(() => {
    return Math.max(0, totalAttendedIndividuals - assignedAttendedMembersCount);
  }, [totalAttendedIndividuals, assignedAttendedMembersCount]);

  // =========================================================================
  // DRAFT & PUBLISH RPC EXECUTION
  // =========================================================================
  const getPayloadRecipients = () => {
    return editorRanks.flatMap(r =>
      r.recipients
        .filter(rec => Boolean(rec.teamId))
        .map(rec => ({
          rank: r.rank,
          rank_label: r.rankLabel,
          team_id: rec.teamId,
        }))
    );
  };

  const handleSaveDraft = async () => {
    if (!selectedSubEventId) return;

    if (duplicateTeamIds.size > 0) {
      setError('Cannot save draft with duplicate recipients across ranks.');
      return;
    }

    try {
      setIsActionInProgress(true);
      setError(null);

      const recipients = getPayloadRecipients();
      const { error: rpcErr } = await supabase.rpc('admin_save_draft_result_revision', {
        p_sub_event_id: selectedSubEventId,
        p_recipients: recipients,
        p_edit_reason: publishReasonInput.trim() || null,
      });

      if (rpcErr) throw rpcErr;

      setSuccessMessage('Draft revision saved successfully. Currently published results remain live and unchanged.');
      await loadSubEventWorkflowData(selectedSubEventId);
    } catch (err: any) {
      console.error('Failed to save draft revision:', err);
      setError(err.message || 'Failed to save draft revision.');
    } finally {
      setIsActionInProgress(false);
    }
  };

  const handleInitiatePublish = () => {
    setError(null);

    if (duplicateTeamIds.size > 0) {
      setError('Duplicate recipient detected: A candidate/team cannot be assigned to multiple ranks in the same sub-event.');
      return;
    }

    const rank1 = editorRanks.find(r => r.rank === 1);
    const rank1Recips = (rank1?.recipients || []).filter(rec => Boolean(rec.teamId));
    if (rank1Recips.length === 0) {
      setError('Please select at least one 1st Place (Winner) recipient.');
      return;
    }

    if (eligibleCompetitorsCount >= 2) {
      const rank2 = editorRanks.find(r => r.rank === 2);
      const rank2Recips = (rank2?.recipients || []).filter(rec => Boolean(rec.teamId));
      if (rank2Recips.length === 0) {
        setError('Please select at least one 2nd Place (Runner-Up) recipient for competitive events.');
        return;
      }
    }

    setIsPublishModalOpen(true);
  };

  const handleExecutePublish = async () => {
    if (!selectedSubEventId) return;

    try {
      setIsActionInProgress(true);
      setError(null);

      const recipients = getPayloadRecipients();

      // If a draft exists, publish via admin_publish_result_revision, else direct publish
      let res;
      if (draftData?.has_draft && draftData.revision_id) {
        res = await supabase.rpc('admin_publish_result_revision', {
          p_revision_id: draftData.revision_id,
          p_edit_reason: publishReasonInput.trim() || null,
        });
      } else {
        res = await supabase.rpc('admin_direct_publish_sub_event_results_v2', {
          p_sub_event_id: selectedSubEventId,
          p_recipients: recipients,
          p_edit_reason: publishReasonInput.trim() || null,
        });
      }

      if (res.error) throw res.error;

      setSuccessMessage(
        `Results published successfully! ${res.data?.total_certificates || 'All'} official achievement certificates generated.`
      );
      setIsPublishModalOpen(false);
      setPublishReasonInput('');
      setIsEditingRevision(false);
      await loadSubEventWorkflowData(selectedSubEventId);
    } catch (err: any) {
      console.error('Failed to publish results:', err);
      setError(err.message || 'Failed to publish results.');
    } finally {
      setIsActionInProgress(false);
    }
  };

  const handleExecuteDirectPublishSingle = async () => {
    if (!selectedSubEventId) return;

    try {
      setIsActionInProgress(true);
      setError(null);

      // Single competitor: assign rank 1 if competitor exists
      const recipients = eligibleCandidates.length === 1 ? [{
        rank: 1,
        rank_label: '1st Place (Winner)',
        team_id: eligibleCandidates[0].teamId,
      }] : [];

      const { data, error: rpcErr } = await supabase.rpc('admin_direct_publish_sub_event_results_v2', {
        p_sub_event_id: selectedSubEventId,
        p_recipients: recipients,
        p_edit_reason: 'Direct participation certificate release for single/non-competitive entry',
      });

      if (rpcErr) throw rpcErr;

      setSuccessMessage(
        `Certificates published directly! ${data?.total_certificates || 'All'} certificates generated successfully.`
      );
      setIsDirectPublishModalOpen(false);
      await loadSubEventWorkflowData(selectedSubEventId);
    } catch (err: any) {
      console.error('Failed to direct publish certificates:', err);
      setError(err.message || 'Failed to publish certificates.');
    } finally {
      setIsActionInProgress(false);
    }
  };

  const handleDiscardDraft = () => {
    if (publishedData?.ranks && publishedData.ranks.length > 0) {
      setEditorRanks(
        publishedData.ranks.map((rg: any) => ({
          rank: rg.rank,
          rankLabel: rg.rank_label || getRankLabel(rg.rank),
          recipients: rg.recipients.map((rec: any) => ({ teamId: rec.team_id || rec.id })),
        }))
      );
      setIsEditingRevision(false);
    } else {
      setEditorRanks([
        { rank: 1, rankLabel: '1st Place (Winner)', recipients: [{ teamId: '' }] },
        { rank: 2, rankLabel: '2nd Place (Runner-Up)', recipients: [{ teamId: '' }] },
        { rank: 3, rankLabel: '3rd Place', recipients: [{ teamId: '' }] },
      ]);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const toggleTeamExpand = (teamId: string) => {
    setExpandedTeams(prev => ({ ...prev, [teamId]: !prev[teamId] }));
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-24 font-sans page-enter">
      <PageHeader
        title="Results & Certificates Declaration"
        description="Configure unlimited ranked positions, award multiple winners and runners-up, verify attended participants, and safely publish official certificates."
      />

      {/* Notifications */}
      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-bold flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button type="button" onClick={() => setSuccessMessage(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 font-bold flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-kits-red shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-700 hover:text-red-900 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Coordinator Submissions Review Banner */}
      <PendingResultSubmissions
        onSubmissionsUpdated={() => {
          if (selectedSubEventId) {
            loadSubEventWorkflowData(selectedSubEventId);
          }
        }}
      />

      {/* Hierarchy Selector */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-gray-200 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
          <Layers className="h-4 w-4 text-kits-blue" />
          <h2 className="text-xs font-black uppercase tracking-wider text-gray-900">
            1. Select Competition Track Hierarchy
          </h2>
        </div>

        <div className={`grid grid-cols-1 ${hierarchyConfig.gridColsClass} gap-3 text-xs`}>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block mb-1">
              {hierarchyConfig.eventLabel} <span className="text-kits-red">*</span>
            </label>
            <select
              disabled={isLoadingEvents}
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <option value="">{isLoadingEvents ? 'Loading events...' : '— Select Event —'}</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.name}</option>
              ))}
            </select>
          </div>

          {hasCategories && (
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block mb-1">
                {hierarchyConfig.categoryLabel} <span className="text-kits-red">*</span>
              </label>
              <select
                disabled={!selectedEventId || isLoadingCategories || categories.length === 0}
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <option value="">
                  {isLoadingCategories ? 'Loading categories...' : '— Select Category —'}
                </option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-gray-500 block mb-1">
              {hierarchyConfig.subEventLabel} <span className="text-kits-red">*</span>
            </label>
            <select
              disabled={isSubEventDisabled}
              value={selectedSubEventId}
              onChange={(e) => setSelectedSubEventId(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <option value="">{subEventPlaceholder}</option>
              {subEvents.map((sub) => (
                <option key={sub.id} value={sub.id}>{sub.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Operational Container */}
      {!selectedSubEventId ? (
        <EmptyState
          title="Select a Sub-Event"
          description={
            hasCategories
              ? "Choose an Event, Category, and Sub-Event above to load attended candidates and manage results declaration."
              : "Choose an Event and Sub-Event above to load attended candidates and manage results declaration."
          }
          icon={<Layers className="h-10 w-10 text-gray-300" />}
        />
      ) : isLoadingCandidates ? (
        <LoadingState message="Loading attended candidate directory, published standings, and active drafts..." />
      ) : (
        <div className="space-y-6">
          {/* No Candidates Banner */}
          {eligibleCompetitorsCount === 0 ? (
            <div className="p-8 bg-white border border-gray-200 rounded-3xl text-center space-y-3 shadow-2xs">
              <div className="p-3 bg-gray-50 text-gray-400 rounded-2xl inline-block">
                <Users className="h-8 w-8 mx-auto" />
              </div>
              <h4 className="text-base font-black text-gray-900">
                No eligible participants available
              </h4>
              <p className="text-xs text-gray-500 max-w-md mx-auto leading-relaxed">
                No registered and attended participants found for this sub-event. Once participants register and check in on-venue, they will automatically appear here as eligible candidates.
              </p>
            </div>
          ) : eligibleCompetitorsCount === 1 && !publishedData?.published ? (
            /* Single Competitor Direct Workflow */
            <div className="p-5 bg-gradient-to-r from-indigo-700 to-indigo-900 text-white rounded-3xl shadow-lg border border-indigo-600 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-indigo-200 shrink-0" />
                  <span className="font-black uppercase tracking-wide text-sm">
                    Direct Participation Publishing Active (1 Competitor)
                  </span>
                </div>
                <p className="text-indigo-100 text-xs leading-relaxed max-w-2xl">
                  Only 1 competitor attended ({eligibleCandidates[0]?.teamName}). Competitive podium ranking is bypassed. You can publish directly to generate official certificates.
                </p>
              </div>
              <button
                type="button"
                disabled={isActionInProgress}
                onClick={() => setIsDirectPublishModalOpen(true)}
                className="px-6 py-3 bg-white text-indigo-950 text-xs font-black uppercase tracking-wider rounded-xl hover:bg-indigo-50 disabled:opacity-50 transition shadow-md cursor-pointer flex items-center justify-center gap-2 shrink-0"
              >
                <Send className="h-4 w-4 text-indigo-600" />
                <span>Publish Certificates</span>
              </button>
            </div>
          ) : (
            <>
              {/* =========================================================================
                  CURRENTLY PUBLISHED RESULTS (LIVE AUTHORITATIVE VERSION)
                  ========================================================================= */}
              {publishedData?.published && (
                <div className="bg-white rounded-3xl border border-emerald-200 shadow-2xs p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                        <h3 className="text-base font-black text-gray-900 tracking-tight">
                          Currently Published Results (Live Authoritative Version)
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                          LIVE & VERIFIABLE
                        </span>
                        {publishedData.revision_number && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-gray-100 text-gray-700">
                            Revision #{publishedData.revision_number}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 font-medium">
                        These official results are live for students. Any certificate code below can be verified publicly.
                        {publishedData.published_at && (
                          <span className="text-gray-400 ml-1">
                            • Published {formatDateTime12h(publishedData.published_at)}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isEditingRevision ? (
                        <button
                          type="button"
                          onClick={() => setIsEditingRevision(true)}
                          className="px-4 py-2 bg-kits-red hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Revise / Edit Results</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsEditingRevision(false)}
                          className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1"
                        >
                          <span>Hide Editor</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Published Standings Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {publishedData.ranks?.map((rg: any) => (
                      <div key={rg.rank} className="p-4 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${
                            rg.rank === 1
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : rg.rank === 2
                              ? 'bg-blue-100 text-kits-blue border border-blue-300'
                              : rg.rank === 3
                              ? 'bg-purple-100 text-purple-900 border border-purple-300'
                              : 'bg-gray-200 text-gray-800'
                          }`}>
                            {rg.rank === 1 ? '🏆 ' : rg.rank === 2 ? '🥈 ' : rg.rank === 3 ? '🥉 ' : '🏅 '}
                            {rg.rank_label || `${rg.rank}th Place`}
                          </span>
                          <span className="text-[10px] font-bold text-gray-400">
                            {rg.recipients?.length || 0} recipient(s)
                          </span>
                        </div>

                        <div className="space-y-2">
                          {rg.recipients?.map((rec: any, idx: number) => {
                            const candidateObj = candidates.find(c => c.teamId === rec.team_id);
                            return (
                              <div key={rec.team_id || idx} className="p-3 bg-white rounded-xl border border-gray-200 space-y-1.5 shadow-2xs">
                                <div className="flex items-center justify-between">
                                  <div className="font-black text-gray-900 text-xs truncate">
                                    {rec.team_name}
                                  </div>
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${
                                    rec.is_team ? 'bg-blue-100 text-kits-blue' : 'bg-gray-100 text-gray-700'
                                  }`}>
                                    {rec.is_team ? 'TEAM' : 'SOLO'}
                                  </span>
                                </div>

                                <div className="text-[10px] text-gray-500 font-mono truncate">
                                  {rec.leader_college} {rec.leader_name ? `• ${rec.leader_name}` : ''}
                                </div>

                                {candidateObj?.certificateCode && (
                                  <div className="flex items-center justify-between pt-1 border-t border-gray-100 text-[10px] text-kits-blue font-mono font-bold">
                                    <span className="truncate">Cert: {candidateObj.certificateCode}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyCode(candidateObj.certificateCode!)}
                                      className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                                      title="Copy Certificate Code"
                                    >
                                      {copiedCode === candidateObj.certificateCode ? (
                                        <Check className="h-3 w-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* =========================================================================
                  REVISION / DECLARATION EDITOR (UNLIMITED RANKS & CO-WINNERS)
                  ========================================================================= */}
              {(isEditingRevision || !publishedData?.published) && (
                <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs p-5 sm:p-6 space-y-5 animate-fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Sparkles className="h-5 w-5 text-kits-red" />
                        <h3 className="text-base font-black text-gray-900 tracking-tight">
                          {publishedData?.published
                            ? 'Result Revision Editor (Live Standings Preserved)'
                            : 'Sub-Event Results Declaration'}
                        </h3>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          draftData?.has_draft
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-blue-100 text-kits-blue border border-blue-300'
                        }`}>
                          {draftData?.has_draft ? 'DRAFT REVISION IN PROGRESS' : 'UNSAVED REVISION'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 font-medium">
                        {publishedData?.published
                          ? 'Modifications here do NOT alter live student results until you explicitly publish this revision.'
                          : 'Configure multi-rank standings. You can assign multiple recipients to any rank without a hard-coded limit.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleAddRank}
                        className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                      >
                        <Plus className="h-3.5 w-3.5 text-kits-red" />
                        <span>Add Rank / Position</span>
                      </button>

                      <button
                        type="button"
                        disabled={isActionInProgress || duplicateTeamIds.size > 0}
                        onClick={handleSaveDraft}
                        className="px-4 py-2 bg-white hover:bg-gray-50 text-gray-800 border border-gray-200 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                        title="Save draft without publishing live"
                      >
                        <Save className="h-3.5 w-3.5 text-kits-blue" />
                        <span>Save Draft</span>
                      </button>

                      <button
                        type="button"
                        disabled={isActionInProgress || duplicateTeamIds.size > 0}
                        onClick={handleInitiatePublish}
                        className="px-5 py-2 bg-kits-red hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{publishedData?.published ? 'Republish Results' : 'Publish Results'}</span>
                      </button>

                      {publishedData?.published && (
                        <button
                          type="button"
                          onClick={handleDiscardDraft}
                          className="px-3 py-2 text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
                        >
                          Discard
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Duplicate Alert Banner */}
                  {duplicateTeamIds.size > 0 && (
                    <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 font-bold flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-kits-red shrink-0" />
                      <span>
                        Duplicate candidate detected: A candidate/team cannot be assigned to multiple ranks in the same sub-event. Please resolve duplicate selections before saving or publishing.
                      </span>
                    </div>
                  )}

                  {/* Dynamic Multi-Rank Roster Builder */}
                  <div className="space-y-5">
                    {editorRanks.map((rGroup) => {
                      const isWinner = rGroup.rank === 1;
                      const isRunner = rGroup.rank === 2;

                      return (
                        <div key={rGroup.rank} className="p-5 bg-gray-50/80 rounded-2xl border border-gray-200 space-y-4">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                isWinner
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                  : isRunner
                                  ? 'bg-blue-100 text-kits-blue border border-blue-300'
                                  : 'bg-purple-100 text-purple-900 border border-purple-300'
                              }`}>
                                {isWinner ? <Trophy className="h-3 w-3 text-amber-600" /> : isRunner ? <Medal className="h-3 w-3 text-kits-blue" /> : <Award className="h-3 w-3 text-purple-600" />}
                                {rGroup.rankLabel}
                              </span>
                              <span className="text-[10px] text-gray-400 font-bold">
                                {isWinner ? 'Mandatory' : isRunner && eligibleCompetitorsCount >= 2 ? 'Mandatory' : 'Optional'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleAddRecipientToRank(rGroup.rank)}
                                className="px-3 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-xl text-xs font-bold border border-gray-200 transition cursor-pointer flex items-center gap-1"
                                title="Add another recipient sharing this rank position"
                              >
                                <Plus className="h-3.5 w-3.5 text-gray-500" />
                                <span>Add Recipient</span>
                              </button>

                              {editorRanks.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRank(rGroup.rank)}
                                  className="p-1.5 rounded-xl hover:bg-red-50 text-gray-400 hover:text-kits-red transition cursor-pointer"
                                  title="Remove this rank position"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Recipient Cards for this Rank */}
                          <div className="space-y-3">
                            {rGroup.recipients.map((rec, rIdx) => {
                              const isDupe = rec.teamId && duplicateTeamIds.has(rec.teamId);

                              return (
                                <div
                                  key={rIdx}
                                  className={`p-3.5 bg-white rounded-xl border transition space-y-2 ${
                                    isDupe
                                      ? 'border-red-400 ring-1 ring-red-400 bg-red-50/20'
                                      : 'border-gray-200'
                                  }`}
                                >
                                  <div className="flex items-center gap-2">
                                    <CandidateCombobox
                                      candidates={eligibleCandidates}
                                      selectedId={rec.teamId}
                                      onSelect={(newTeamId) => handleSelectRecipient(rGroup.rank, rIdx, newTeamId)}
                                      disabledTeamIds={assignedTeamIds}
                                      rankNumber={rGroup.rank}
                                      rankLabel={rGroup.rankLabel}
                                      placeholder={`Search ${rGroup.rankLabel} candidate / team...`}
                                    />

                                    {rGroup.recipients.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveRecipientFromRank(rGroup.rank, rIdx)}
                                        className="p-2 rounded-xl text-gray-400 hover:text-kits-red hover:bg-red-50 transition cursor-pointer shrink-0"
                                        title="Remove this recipient from rank"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>

                                  {isDupe && (
                                    <div className="text-[10px] text-red-600 font-bold flex items-center gap-1">
                                      <AlertTriangle className="h-3 w-3 shrink-0" />
                                      <span>Duplicate Selection: Candidate is assigned to multiple ranks.</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* =========================================================================
                  ATTENDED CANDIDATES DIRECTORY & ROSTER INSPECTION
                  ========================================================================= */}
              <div className="bg-white rounded-3xl border border-gray-200 shadow-2xs overflow-hidden space-y-4 p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
                  <div>
                    <h3 className="text-base font-black uppercase tracking-tight text-gray-900">
                      Attended Candidates Directory
                    </h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      All registered candidates and teams who checked in on-venue for {currentSubEvent?.name}.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 bg-blue-50 text-kits-blue font-bold text-xs rounded-xl border border-blue-100">
                      {filteredCandidates.length} Eligible Candidates
                    </span>
                    <span className="px-3 py-1 bg-gray-50 text-gray-600 font-bold text-xs rounded-xl border border-gray-200">
                      {totalAttendedIndividuals} Attended Members
                    </span>
                  </div>
                </div>

                {/* Filters */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="relative flex-1 max-w-md">
                    <Search className="h-3.5 w-3.5 text-gray-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      placeholder="Search team name, student, roll number, registration ID..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue"
                    />
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {uniqueDepartments.length > 0 && (
                      <select
                        value={deptFilter}
                        onChange={(e) => setDeptFilter(e.target.value)}
                        className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium cursor-pointer"
                      >
                        <option value="ALL">All Departments</option>
                        {uniqueDepartments.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    )}

                    {uniqueColleges.length > 0 && (
                      <select
                        value={collegeFilter}
                        onChange={(e) => setCollegeFilter(e.target.value)}
                        className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium cursor-pointer max-w-[160px] truncate"
                      >
                        <option value="ALL">All Colleges</option>
                        {uniqueColleges.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    )}

                    <select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value)}
                      className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium cursor-pointer"
                    >
                      <option value="ALL">All Formats</option>
                      <option value="SOLO">Solo Entries</option>
                      <option value="TEAM">Team Entries</option>
                    </select>
                  </div>
                </div>

                {/* Candidate Rows */}
                {filteredCandidates.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400 border border-gray-100 rounded-2xl bg-gray-50">
                    No eligible attended candidates match the filter criteria.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredCandidates.map((candidate, index) => {
                      const isExpanded = Boolean(expandedTeams[candidate.teamId]);

                      return (
                        <div
                          key={candidate.teamId}
                          className="p-4 sm:p-5 rounded-2xl border border-gray-200 bg-white hover:border-gray-300 transition space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] font-mono text-gray-400 font-bold">
                                  #{String(index + 1).padStart(2, '0')}
                                </span>
                                <h4 className="text-sm sm:text-base font-black text-gray-900 tracking-tight">
                                  {candidate.isTeam 
                                    ? candidate.teamName 
                                    : (candidate.leaderName || candidate.teamName || 'Name unavailable')}
                                </h4>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${
                                  candidate.isTeam 
                                    ? 'bg-blue-100 text-kits-blue border border-blue-200' 
                                    : 'bg-gray-100 text-gray-700 border border-gray-200'
                                }`}>
                                  {candidate.isTeam ? <Users className="h-3 w-3" /> : <User className="h-3 w-3" />}
                                  {candidate.isTeam ? 'TEAM' : 'SOLO'}
                                </span>

                                {candidate.podiumStatus && candidate.podiumStatus !== 'PARTICIPANT' && (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${
                                    candidate.podiumStatus === 'WINNER'
                                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                      : candidate.podiumStatus === 'RUNNER'
                                      ? 'bg-blue-100 text-kits-blue border border-blue-300'
                                      : 'bg-purple-100 text-purple-900 border border-purple-300'
                                  }`}>
                                    {candidate.podiumStatus === 'WINNER' ? '🏆 Winner' : candidate.podiumStatus === 'RUNNER' ? '🥈 Runner-Up' : '🥉 3rd Place'}
                                  </span>
                                )}

                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border flex items-center gap-1 ${
                                  candidate.isFullyAttended 
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}>
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  <span>{candidate.attendedMembers} / {candidate.totalMembers} ATTENDED</span>
                                </span>
                              </div>

                              <div className="text-xs text-gray-600 flex items-center gap-2 flex-wrap font-medium">
                                <span>
                                  {candidate.isTeam ? (
                                    <>Leader: <strong className="text-gray-900">{candidate.leaderName}</strong> (Roll: {candidate.leaderRoll})</>
                                  ) : (
                                    <>Roll No: <strong className="font-mono text-gray-900">{candidate.leaderRoll}</strong></>
                                  )}
                                </span>
                                <span className="text-gray-300">•</span>
                                <span>{candidate.leaderDept} (Yr {candidate.leaderYear})</span>
                                <span className="text-gray-300">•</span>
                                <span className="truncate max-w-[200px]">{candidate.leaderCollege}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              {candidate.isTeam && (
                                <button
                                  type="button"
                                  onClick={() => toggleTeamExpand(candidate.teamId)}
                                  className="px-2.5 py-1 rounded-xl bg-gray-50 hover:bg-gray-100 border border-gray-200 text-xs font-bold text-gray-700 transition cursor-pointer flex items-center gap-1"
                                >
                                  <span>{candidate.members.length} Members</span>
                                  {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Member List */}
                          {candidate.isTeam && isExpanded && (
                            <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {candidate.members.map((m) => (
                                <div
                                  key={m.memberId}
                                  className="p-2.5 bg-gray-50/80 rounded-xl border border-gray-200 flex items-center justify-between text-xs"
                                >
                                  <div className="space-y-0.5">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-gray-900">{m.name}</span>
                                      {m.isLeader && (
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.2 bg-amber-100 text-amber-900 border border-amber-200 rounded">
                                          Leader
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-gray-500 font-mono">
                                      Roll: {m.rollNumber} • {m.department} • {m.college}
                                    </div>
                                  </div>

                                  <div>
                                    {m.isAttended ? (
                                      <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        ATTENDED
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-gray-100 text-gray-500 border border-gray-200">
                                        ABSENT
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          PUBLISH REVIEW & CONFIRMATION MODAL
          ========================================================================= */}
      {isPublishModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl border border-gray-200 relative max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black uppercase text-gray-900 tracking-tight">
                    {publishedData?.published ? 'Republish Results Revision' : 'Confirm Results Publication'}
                  </h3>
                  <p className="text-[11px] text-gray-500">Atomic and Idempotent Certificate Generation</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsPublishModalOpen(false)}
                className="p-1 hover:bg-gray-100 rounded-xl text-gray-400 hover:text-gray-700 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Complete Ranking Roster Preview */}
            <div className="space-y-3 text-xs max-h-72 overflow-y-auto pr-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                Ranked Standings Roster to be Published:
              </span>

              {editorRanks.map((rGroup) => {
                const recips = rGroup.recipients
                  .filter(rec => Boolean(rec.teamId))
                  .map(rec => candidates.find(c => c.teamId === rec.teamId))
                  .filter(Boolean) as PodiumCandidate[];

                if (recips.length === 0) return null;

                return (
                  <div key={rGroup.rank} className="p-4 bg-gray-50/80 rounded-2xl border border-gray-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-gray-800 flex items-center gap-1">
                        {rGroup.rank === 1 ? '🏆 ' : rGroup.rank === 2 ? '🥈 ' : rGroup.rank === 3 ? '🥉 ' : '🏅 '}
                        {rGroup.rankLabel}
                      </span>
                      <span className="text-[10px] font-bold text-gray-400">
                        {recips.length} Recipient{recips.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {recips.map((c) => (
                        <div key={c.teamId} className="p-2.5 bg-white rounded-xl border border-gray-100 text-xs">
                          <div className="font-bold text-gray-900">{c.teamName}</div>
                          <div className="text-[10px] text-gray-500 font-mono">
                            {c.leaderCollege} • Leader: {c.leaderName} ({c.attendedMembers} attended)
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Impact Summary */}
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl text-xs text-blue-950 space-y-2">
              <span className="font-bold text-kits-blue block">Certificate Distribution Details:</span>
              <ul className="space-y-1 text-[11px] text-gray-700">
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-600 font-bold">•</span>
                  <span><strong>{assignedAttendedMembersCount}</strong> attended member(s) across all ranked candidates will receive official <strong>ACHIEVEMENT</strong> certificates with unique 10-digit credentials.</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-kits-blue font-bold">•</span>
                  <span><strong>{remainingParticipationCount}</strong> remaining eligible attended participants will receive <strong>PARTICIPATION</strong> certificates.</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-amber-600 font-bold">•</span>
                  <span>Unattended participants never receive achievement or participation certificates.</span>
                </li>
              </ul>
            </div>

            {/* Mandatory Reason if Republishing */}
            {publishedData?.published && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-gray-700 block">
                  Revision Reason (For Administrative Audit Log) <span className="text-kits-red">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Tie-breaker resolution; added co-winners; corrected team rank"
                  value={publishReasonInput}
                  onChange={(e) => setPublishReasonInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-300 rounded-xl focus:bg-white focus:border-kits-blue focus:ring-1 focus:ring-kits-blue font-medium"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsPublishModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isActionInProgress || (Boolean(publishedData?.published) && !publishReasonInput.trim())}
                onClick={handleExecutePublish}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-700 disabled:opacity-50 transition shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isActionInProgress ? 'Publishing...' : publishedData?.published ? 'Republish Standings' : 'Yes, Generate & Publish'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          DIRECT SINGLE PARTICIPANT PUBLISH MODAL
          ========================================================================= */}
      {isDirectPublishModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-indigo-600" />
                <h3 className="text-sm font-black uppercase text-gray-900">Direct Certificate Publishing</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDirectPublishModalOpen(false)}
                className="p-1 hover:bg-gray-100 rounded-xl text-gray-400 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              This sub-event has 1 eligible competitor ({eligibleCandidates[0]?.teamName}). All attended participants will receive official certificates directly.
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsDirectPublishModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isActionInProgress}
                onClick={handleExecuteDirectPublishSingle}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase tracking-wider hover:bg-indigo-700 disabled:opacity-50 transition shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isActionInProgress ? 'Publishing...' : 'Publish Certificates'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Legacy One-Time Correction Modal if triggered */}
      {isCorrectPublishedModalOpen && currentSubEvent && (
        <CorrectPublishedResultModal
          subEventId={currentSubEvent.id}
          subEventName={currentSubEvent.name}
          categoryName={categories.find(c => c.id === (selectedCategoryId || currentSubEvent.category_id))?.name}
          eventName={events.find(e => e.id === selectedEventId)?.name}
          currentWinnerTeamId={currentSubEvent.winner_team_id || null}
          currentRunnerTeamId={currentSubEvent.runner_team_id || null}
          currentThirdTeamId={currentSubEvent.third_team_id || null}
          subEventUpdatedAt={currentSubEvent.updated_at || null}
          isOpen={isCorrectPublishedModalOpen}
          onClose={() => setIsCorrectPublishedModalOpen(false)}
          onSuccess={() => {
            setSuccessMessage(`Published results for "${currentSubEvent.name}" corrected successfully.`);
            loadSubEventWorkflowData(currentSubEvent.id);
          }}
        />
      )}
    </div>
  );
}
