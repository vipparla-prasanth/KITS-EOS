import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useParams, useSearchParams, useOutletContext, Link } from 'react-router-dom';
import {
  GraduationCap,
  LayoutDashboard,
  Radio,
  Users,
  Trophy,
  Calendar,
  Clock,
  Search,
  CheckCircle2,
  Eye,
  Trash2,
  RotateCcw,
  RefreshCw,
  LogOut,
  Menu,
  X,
  FileSpreadsheet,
  AlertTriangle,
  ChevronDown,
  ArrowRight,
  Sparkles,
  Lock,
  Download,
  BarChart2,
  CheckSquare,
  Square,
  Activity,
  Check,
  FileCheck2,
} from 'lucide-react';
import {
  assessmentService,
  supabase,
  formatDateTime12h,
  generateQuestionAnalyticsCsv,
  generateLeaderboardCsv,
  generateOptionDistributionCsv,
  generateCoordinatorAttemptsCsv,
  generateCoordinatorAttemptsExcelBlob,
  triggerFileDownload,
  EvalixLogo,
  ASSESSMENT_DEPARTMENTS,
  ALL_DEPARTMENTS_OPTION,
  ALL_YEARS_OPTION,
  ALL_SECTIONS_OPTION,
  formatMarks,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  type AssessmentStatus,
  type AssessmentLiveEvent,
} from '@kits-eos/shared';
import type { CoordinatorAccessValidation } from '../../components/CoordinatorProtectedRoute';
import {
  getCoordinatorSessionToken,
  signOutCoordinator,
} from '../../utils/coordinatorSession';
import { LogoutConfirmationModal } from '../../components/ui/LogoutConfirmationModal';
import { AttemptDeleteModal } from '../../components/assessments/AttemptDeleteModal';
import { StudentAttemptInspectionModal } from '../../components/assessments/StudentAttemptInspectionModal';
import { KahootPodium } from '../../components/assessments/KahootPodium';
import { AccuracyDonutChart, OptionDistributionChart } from '../../components/assessments/AssessmentCharts';
import { QuestionResponsesModal } from '../../components/assessments/QuestionResponsesModal';
import { getAdminAccessModeLabel } from '../../components/assessments/GuestValidationConfigPanel';
import { AudienceFilterBar, type AudienceFilterValues } from '../../components/assessments/AudienceFilterBar';
import { LiveAssessmentTimeSeriesChart } from '../../components/assessments/LiveAssessmentTimeSeriesChart';
import { SessionStatusDistributionCard } from '../../components/assessments/SessionStatusDistributionCard';
import { AssessmentReopenModal } from '../../components/assessments/AssessmentReopenModal';
import { DescriptiveEvaluationWorkspace } from '../../components/assessments/DescriptiveEvaluationWorkspace';

export type CoordinatorNavTab = 'DASHBOARD' | 'MY_ASSESSMENTS' | 'LIVE_CONSOLE' | 'EVALUATION' | 'PARTICIPANTS' | 'RESULTS';
export type LiveHostSubTab = 'OVERVIEW' | 'PARTICIPANTS' | 'ACTIVITY' | 'QUESTIONS' | 'SCOREBOARD' | 'REPORTS';

interface CoordinatorAssessmentDashboardProps {
  initialTab?: CoordinatorNavTab;
}

export function CoordinatorAssessmentDashboard({ initialTab = 'DASHBOARD' }: CoordinatorAssessmentDashboardProps) {
  const navigate = useNavigate();
  const { assessmentId: routeAssessmentId } = useParams<{ assessmentId?: string }>();
  const [searchParams] = useSearchParams();
  const queryAssessmentId = searchParams.get('assessmentId');
  const targetIdFromRoute = routeAssessmentId || queryAssessmentId;

  const validation = useOutletContext<CoordinatorAccessValidation | null>();
  const coordinatorToken = getCoordinatorSessionToken();

  // Navigation & UI State
  const [activeTab, setActiveTab] = useState<CoordinatorNavTab>(initialTab);
  const [activeHostSubTab, setActiveHostSubTab] = useState<LiveHostSubTab>('OVERVIEW');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  // Search & Filtering State
  const [globalSearch, setGlobalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AssessmentStatus>('ALL');
  const [attemptStatusFilter, setAttemptStatusFilter] = useState<'ALL' | 'IN_PROGRESS' | 'SUBMITTED' | 'TERMINATED' | 'EXPIRED'>('ALL');
  const [assessmentCohortFilter, setAssessmentCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });
  const [attemptCohortFilter, setAttemptCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });

  // Selected Assessment for Deep Views
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(targetIdFromRoute || null);

  // Loading & Action Notices
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionSuccessNotice, setActionSuccessNotice] = useState<string | null>(null);
  const [actionErrorNotice, setActionErrorNotice] = useState<string | null>(null);

  // Telemetry & Attempts Data
  const [attemptsList, setAttemptsList] = useState<any[]>([]);
  const [liveSnapshot, setLiveSnapshot] = useState<any | null>(null);

  // Realtime Connection State
  const [connectionState, setConnectionState] = useState<'CONNECTED' | 'RECONNECTING' | 'OFFLINE'>('CONNECTED');
  const [lastHeartbeat, setLastHeartbeat] = useState<Date>(new Date());
  const channelRef = useRef<any>(null);
  const reconnectTimeoutRef = useRef<any>(null);
  const debounceFetchRef = useRef<any>(null);

  // Bulk Attempt Selection State (Phase 6)
  const [selectedAttemptIds, setSelectedAttemptIds] = useState<string[]>([]);

  // Attempt Delete & Inspection Modal State
  const [isAttemptDeleteModalOpen, setIsAttemptDeleteModalOpen] = useState(false);
  const [selectedAttemptForAction, setSelectedAttemptForAction] = useState<any | null>(null);
  const [inspectAttempt, setInspectAttempt] = useState<any | null>(null);

  // Early Closure Modal State
  const [isEarlyCloseModalOpen, setIsEarlyCloseModalOpen] = useState(false);
  const [earlyCloseReason, setEarlyCloseReason] = useState('Scheduled examination session concluded by host coordinator');
  const [closingLoading, setClosingLoading] = useState(false);

  // Reopen Assessment Modal State (Coordinator Scope)
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);

  // Question Response Investigation Modal State
  const [investigatingQuestion, setInvestigatingQuestion] = useState<{
    id: string;
    num: number;
    prompt: string;
    points: number;
    type: string;
    initialTab?: 'CORRECT' | 'WRONG' | 'SKIPPED';
    filterOptionId?: string;
    filterOptionText?: string;
  } | null>(null);

  // Export dropdown state
  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);

  // Coordinator Profile Information
  const coordinator = validation?.coordinator;
  const coordinatorName = coordinator?.display_name || coordinator?.username || 'Coordinator';
  const coordinatorUsername = coordinator?.username || '';
  const coordinatorRole = 'Assessment Coordinator';

  // Assigned Assessments Resolution
  const assignedAssessments = useMemo(() => {
    if (validation?.assigned_assessments && Array.isArray(validation.assigned_assessments) && validation.assigned_assessments.length > 0) {
      return validation.assigned_assessments;
    }
    if (validation?.assigned_assessment?.id) {
      return [validation.assigned_assessment];
    }
    if ((coordinator as any)?.assigned_assessment?.id) {
      return [(coordinator as any).assigned_assessment];
    }
    return [];
  }, [validation?.assigned_assessments, validation?.assigned_assessment, coordinator]);

  // Sync initial tab when prop changes
  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Sync target assessment from route
  useEffect(() => {
    if (targetIdFromRoute) {
      setSelectedAssessmentId(targetIdFromRoute);
      if (routeAssessmentId) {
        setActiveTab('LIVE_CONSOLE');
      }
    } else if (!selectedAssessmentId && assignedAssessments.length > 0) {
      setSelectedAssessmentId(assignedAssessments[0].id);
    }
  }, [targetIdFromRoute, routeAssessmentId, assignedAssessments, selectedAssessmentId]);

  // Fetch Authoritative Attempts & Telemetry for Selected Assessment
  const loadAssessmentData = useCallback(async (targetAsmId: string, showSpinner = false) => {
    if (!targetAsmId) return;
    if (showSpinner) setLoading(true);
    setActionErrorNotice(null);

    try {
      const [attemptsRes, snapshotRes] = await Promise.all([
        assessmentService.getScopedAttempts(targetAsmId, coordinatorToken || undefined),
        assessmentService.getLiveHostSnapshot(targetAsmId, coordinatorToken || undefined),
      ]);

      if (attemptsRes.error) {
        console.warn('Attempts load notice:', attemptsRes.error);
      } else {
        setAttemptsList(attemptsRes.data || []);
      }

      if (snapshotRes.error) {
        console.warn('Snapshot load notice:', snapshotRes.error);
      } else {
        setLiveSnapshot(snapshotRes.data || null);
        setLastHeartbeat(new Date());
        setConnectionState('CONNECTED');
      }
    } catch (err: any) {
      console.error('Failed to load assessment telemetry:', err);
      setActionErrorNotice(err.message || 'Unable to load live assessment telemetry.');
      setConnectionState('OFFLINE');
    } finally {
      if (showSpinner) setLoading(false);
      setRefreshing(false);
    }
  }, [coordinatorToken]);

  // Initial load when selected assessment changes
  useEffect(() => {
    if (selectedAssessmentId) {
      loadAssessmentData(selectedAssessmentId, true);
    }
  }, [selectedAssessmentId, loadAssessmentData]);

  // Realtime Events Subscription and 15s Heartbeat Polling
  useEffect(() => {
    if (!selectedAssessmentId) return;

    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    const channelName = `coordinator-evalix-${selectedAssessmentId}-${Date.now()}`;
    const channel = supabase.channel(channelName);
    channelRef.current = channel;

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'assessment_live_events',
          filter: `assessment_id=eq.${selectedAssessmentId}`,
        },
        (payload) => {
          const newEvent = payload.new as AssessmentLiveEvent;
          setLiveSnapshot((prev: any) => {
            if (!prev) return prev;
            const currentList = prev.recent_activity || prev.recent_events || [];
            return {
              ...prev,
              recent_activity: [newEvent, ...currentList.slice(0, 49)],
            };
          });

          // Opportunistic refresh on state transitions
          if (
            newEvent.event_type === 'ATTEMPT_STARTED' ||
            newEvent.event_type === 'ATTEMPT_SUBMITTED' ||
            newEvent.event_type === 'ATTEMPT_TERMINATED' ||
            newEvent.event_type === 'STRIKE_RECORDED' ||
            newEvent.event_type === 'ASSESSMENT_CLOSED' ||
            newEvent.event_type === 'ASSESSMENT_REOPENED'
          ) {
            loadAssessmentData(selectedAssessmentId, false);
          } else if (newEvent.event_type === 'ANSWER_SAVED') {
            if (debounceFetchRef.current) clearTimeout(debounceFetchRef.current);
            debounceFetchRef.current = setTimeout(() => {
              loadAssessmentData(selectedAssessmentId, false);
            }, 600);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionState('CONNECTED');
          setLastHeartbeat(new Date());
        } else if (status === 'TIMED_OUT' || status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setConnectionState('RECONNECTING');
          if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = setTimeout(() => {
            loadAssessmentData(selectedAssessmentId, false);
          }, 4000);
        }
      });

    const pollInterval = setInterval(() => {
      loadAssessmentData(selectedAssessmentId, false);
    }, 15000);

    const handleOnline = () => {
      setConnectionState('RECONNECTING');
      loadAssessmentData(selectedAssessmentId, false);
    };

    const handleOffline = () => {
      setConnectionState('OFFLINE');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (debounceFetchRef.current) {
        clearTimeout(debounceFetchRef.current);
      }
    };
  }, [selectedAssessmentId, loadAssessmentData]);

  // Manual Refresh Trigger
  const handleManualRefresh = async () => {
    if (!selectedAssessmentId) return;
    setRefreshing(true);
    await loadAssessmentData(selectedAssessmentId, false);
    setActionSuccessNotice('Metrics and candidate attempt logs synchronized.');
  };

  // Sign out handler
  const handleConfirmSignOut = async () => {
    setIsLogoutModalOpen(false);
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    await signOutCoordinator(navigate);
  };

  // Early Close Exam Handler
  const handleEarlyCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssessmentId) return;

    setClosingLoading(true);
    try {
      const { error: err } = await assessmentService.closeAssessmentEarly(
        selectedAssessmentId,
        coordinatorToken || undefined,
        earlyCloseReason.trim()
      );

      if (err) throw err;
      setIsEarlyCloseModalOpen(false);
      setActionSuccessNotice('Assessment successfully closed early. Active candidate attempts have been finalized.');
      await loadAssessmentData(selectedAssessmentId, true);
    } catch (err: any) {
      console.error('Failed to close assessment early:', err);
      setActionErrorNotice(err.message || 'Failed to close assessment early.');
    } finally {
      setClosingLoading(false);
    }
  };

  // CSV Export Helpers
  const downloadCsvFile = (csvContent: string, fileName: string) => {
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportQuestionAnalytics = () => {
    if (!liveSnapshot) return;
    const reportData: any = {
      assessment: liveSnapshot.assessment || currentAssessment,
      summary: {
        completed_attempts: (liveSnapshot.overview?.submitted_count ?? 0) + (liveSnapshot.overview?.expired_count ?? 0),
      },
      questions: (liveSnapshot.question_progress || []).map((qp: any, idx: number) => ({
        question_number: idx + 1,
        question_text: qp.question_text,
        question_type: qp.question_type,
        points: qp.points,
        total_responses: qp.answered_count,
        correct_count: qp.correct_count ?? 0,
        incorrect_count: qp.wrong_count ?? 0,
        unanswered_count: qp.skipped_count ?? 0,
        options_breakdown: qp.options_distribution ?? [],
      })),
    };
    const csv = generateQuestionAnalyticsCsv(reportData);
    downloadCsvFile(csv, `Question_Analytics_${currentAssessment?.title || 'Assessment'}.csv`);
  };

  const handleExportLeaderboard = () => {
    if (!liveSnapshot) return;
    const entries = (liveSnapshot.scoreboard || []).map((sb: any) => ({
      rank: sb.rank,
      student_name: sb.student_name,
      score: sb.score,
      question_score: sb.question_score,
      strike_count: sb.strike_count ?? 0,
      is_tied: sb.is_tied ?? false,
    }));
    const csv = generateLeaderboardCsv(entries, currentAssessment?.title || 'Assessment');
    downloadCsvFile(csv, `Leaderboard_${currentAssessment?.title || 'Assessment'}.csv`);
  };

  const handleExportOptionDistribution = () => {
    if (!liveSnapshot) return;
    const reportData: any = {
      assessment: liveSnapshot.assessment || currentAssessment,
      questions: (liveSnapshot.question_progress || []).map((qp: any, idx: number) => ({
        question_number: idx + 1,
        question_text: qp.question_text,
        total_responses: qp.answered_count,
        options_breakdown: qp.options_distribution ?? [],
      })),
    };
    const csv = generateOptionDistributionCsv(reportData);
    downloadCsvFile(csv, `Option_Distribution_${currentAssessment?.title || 'Assessment'}.csv`);
  };

  // Selected Assessment Object
  const currentAssessment = useMemo(() => {
    return assignedAssessments.find((a) => a.id === selectedAssessmentId) || assignedAssessments[0] || null;
  }, [assignedAssessments, selectedAssessmentId]);

  // Authoritative Total Questions for current assessment
  const authoritativeTotalQuestions = useMemo(() => {
    if (currentAssessment?.total_questions_count && currentAssessment.total_questions_count > 0) {
      return currentAssessment.total_questions_count;
    }
    if (liveSnapshot?.assessment?.total_questions_count && liveSnapshot.assessment.total_questions_count > 0) {
      return liveSnapshot.assessment.total_questions_count;
    }
    if (liveSnapshot?.question_progress && liveSnapshot.question_progress.length > 0) {
      return liveSnapshot.question_progress.length;
    }
    return 0;
  }, [currentAssessment, liveSnapshot]);

  // KPI Calculations from authentic database state
  const metrics = useMemo(() => {
    const totalAssigned = assignedAssessments.length;
    const publishedCount = assignedAssessments.filter((a) => a.status === 'PUBLISHED').length;
    const closedCount = assignedAssessments.filter((a) => a.status === 'CLOSED').length;
    const draftCount = assignedAssessments.filter((a) => a.status === 'DRAFT').length;

    const totalParticipants = attemptsList.length;
    const activeInProgress = attemptsList.filter((att) => att.status === 'IN_PROGRESS').length;
    const submittedCount = attemptsList.filter((att) => att.status === 'SUBMITTED').length;
    const terminatedCount = attemptsList.filter((att) => att.status === 'TERMINATED').length;
    const expiredCount = attemptsList.filter((att) => att.status === 'EXPIRED').length;
    const terminatedOrExpired = terminatedCount + expiredCount;

    const completionRate = totalParticipants > 0
      ? Math.round((submittedCount / totalParticipants) * 100)
      : 0;

    return {
      totalAssigned,
      publishedCount,
      closedCount,
      draftCount,
      totalParticipants,
      activeInProgress,
      submittedCount,
      terminatedCount,
      expiredCount,
      terminatedOrExpired,
      completionRate,
    };
  }, [assignedAssessments, attemptsList]);

  // Filtered Assessments List
  const filteredAssessments = useMemo(() => {
    return assignedAssessments.filter((asm) => {
      const matchesSearch =
        !globalSearch.trim() ||
        asm.title?.toLowerCase().includes(globalSearch.toLowerCase()) ||
        asm.id?.toLowerCase().includes(globalSearch.toLowerCase());
      const matchesStatus = statusFilter === 'ALL' || asm.status === statusFilter;

      const matchesCohort =
        (assessmentCohortFilter.department === 'ALL' ||
          asm.eligible_department === ALL_DEPARTMENTS_OPTION ||
          !asm.eligible_department ||
          matchesCohortDepartment(asm.eligible_department, assessmentCohortFilter.department)) &&
        (assessmentCohortFilter.year === 'ALL' ||
          asm.eligible_year === ALL_YEARS_OPTION ||
          !asm.eligible_year ||
          matchesCohortYear(asm.eligible_year, assessmentCohortFilter.year)) &&
        (assessmentCohortFilter.section === 'ALL' ||
          asm.eligible_section === ALL_SECTIONS_OPTION ||
          !asm.eligible_section ||
          (Array.isArray(asm.eligible_sections) &&
            asm.eligible_sections.some((s: string) =>
              matchesCohortSection(s, assessmentCohortFilter.section)
            )) ||
          matchesCohortSection(asm.eligible_section, assessmentCohortFilter.section));

      return matchesSearch && matchesStatus && matchesCohort;
    });
  }, [assignedAssessments, globalSearch, statusFilter, assessmentCohortFilter]);

  // Filtered Attempts List
  const filteredAttempts = useMemo(() => {
    return attemptsList.filter((att) => {
      const matchesSearch =
        !globalSearch.trim() ||
        (att.student_name || '').toLowerCase().includes(globalSearch.toLowerCase()) ||
        (att.roll_number || '').toLowerCase().includes(globalSearch.toLowerCase()) ||
        (att.department || '').toLowerCase().includes(globalSearch.toLowerCase()) ||
        (att.section || '').toLowerCase().includes(globalSearch.toLowerCase());
      const matchesStatus = attemptStatusFilter === 'ALL' || att.status === attemptStatusFilter;

      const attDept = att.department || att.guest_department || att.students?.department;
      const attYear = att.academic_year || att.year_of_study || att.students?.year_of_study;
      const attSec = att.section || att.guest_section || att.students?.section;

      const matchesDept = matchesCohortDepartment(attDept, attemptCohortFilter.department);
      const matchesYear = matchesCohortYear(attYear, attemptCohortFilter.year);
      const matchesSec = matchesCohortSection(attSec, attemptCohortFilter.section);

      return matchesSearch && matchesStatus && matchesDept && matchesYear && matchesSec;
    });
  }, [attemptsList, globalSearch, attemptStatusFilter, attemptCohortFilter]);

  // Bulk Selection Handlers (Phase 6)
  const toggleSelectAttempt = (attemptId: string) => {
    setSelectedAttemptIds((prev) =>
      prev.includes(attemptId) ? prev.filter((id) => id !== attemptId) : [...prev, attemptId]
    );
  };

  const toggleSelectAllVisible = () => {
    if (filteredAttempts.length === 0) return;
    const allVisibleSelected = filteredAttempts.every((att) => selectedAttemptIds.includes(att.id));
    if (allVisibleSelected) {
      setSelectedAttemptIds((prev) => prev.filter((id) => !filteredAttempts.some((att) => att.id === id)));
    } else {
      const visibleIds = filteredAttempts.map((att) => att.id);
      setSelectedAttemptIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  // Participant Attempts Export States (Phase 2 & Upgrade)
  const [isExportingFiltered, setIsExportingFiltered] = useState(false);
  const [isExportingOverall, setIsExportingOverall] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleExportAttempts = async (mode: 'FILTERED' | 'OVERALL', format: 'excel' | 'csv') => {
    const isFiltered = mode === 'FILTERED';
    const records = isFiltered ? filteredAttempts : attemptsList;
    const title = currentAssessment?.title || 'Assessment';
    const totalPoints = currentAssessment?.total_points || 100;

    if (records.length === 0) {
      setExportNotice({
        type: 'error',
        message: isFiltered
          ? 'No candidate records match the currently applied filters. Adjust the filters to download results.'
          : 'No candidate attempt records available for this assessment.',
      });
      return;
    }

    if (isFiltered) {
      setIsExportingFiltered(true);
    } else {
      setIsExportingOverall(true);
    }
    setExportNotice(null);

    try {
      const safeTitle = title.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 45);
      const modeSuffix = isFiltered ? 'Filtered' : 'Overall';
      const dateStamp = new Date().toISOString().split('T')[0];

      const filterOpts = {
        isFiltered,
        departmentFilter: attemptCohortFilter.department,
        yearFilter: attemptCohortFilter.year,
        sectionFilter: attemptCohortFilter.section,
        statusFilter: attemptStatusFilter,
        searchQuery: globalSearch,
      };

      if (format === 'excel') {
        const filename = `KITS-EOS_${safeTitle}_${modeSuffix}_Results_${dateStamp}.xlsx`;
        const blob = await generateCoordinatorAttemptsExcelBlob(records, title, totalPoints, filterOpts);
        triggerFileDownload(blob, filename);
        setExportNotice({
          type: 'success',
          message: `Successfully exported ${records.length} ${mode.toLowerCase()} candidate record(s) to ${filename}`,
        });
      } else {
        const filename = `KITS-EOS_${safeTitle}_${modeSuffix}_Results_${dateStamp}.csv`;
        const csvStr = generateCoordinatorAttemptsCsv(records, title, totalPoints, filterOpts);
        const blob = new Blob(['\uFEFF' + csvStr], { type: 'text/csv;charset=utf-8;' });
        triggerFileDownload(blob, filename);
        setExportNotice({
          type: 'success',
          message: `Successfully exported ${records.length} ${mode.toLowerCase()} candidate record(s) to ${filename}`,
        });
      }
    } catch (err: any) {
      console.error('Coordinator attempts export failed:', err);
      setExportNotice({
        type: 'error',
        message: err?.message || 'Failed to generate assessment results file. Please try again.',
      });
    } finally {
      setIsExportingFiltered(false);
      setIsExportingOverall(false);
    }
  };

  // Current formatted date
  const todayFormatted = useMemo(() => {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }, []);

  const isClosed = currentAssessment?.status === 'CLOSED';
  const allFinalized = metrics.totalParticipants > 0 && metrics.activeInProgress === 0 && (metrics.submittedCount + metrics.terminatedOrExpired === metrics.totalParticipants);
  const isFinalized = isClosed || Boolean(allFinalized);

  return (
    <div className="h-screen w-full bg-[#F8FAFC] flex flex-col md:flex-row text-slate-800 antialiased font-sans overflow-hidden">
      {/* Mobile Drawer Overlay Backdrop */}
      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-30 md:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* ========================================================================= */}
      {/* A. SIDEBAR NAVIGATION (KITSA-EVALIX Fixed Application Shell)              */}
      {/* ========================================================================= */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 h-full bg-white border-r border-[#E2E8F0] shadow-sm transform transition-transform duration-300 ease-in-out
        md:translate-x-0 md:static md:h-full md:shrink-0 flex flex-col
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        {/* Brand Header: Fixed / Non-shrinking at top */}
        <div className="shrink-0 p-5 border-b border-[#E2E8F0] flex items-center justify-between bg-white">
          <EvalixLogo
            size="md"
            variant="horizontal"
            shape="rounded"
            bordered
            subtitle="Assessment Platform"
            institutionBadge="KITSA"
          />

          {/* Mobile Close Button */}
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links: flex-1, min-height: 0, internal vertical scroll */}
        <nav className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1 text-xs font-bold custom-scrollbar" aria-label="Coordinator Navigation">
            {/* Tab 1: Dashboard Overview */}
            <button
              onClick={() => {
                setActiveTab('DASHBOARD');
                setIsMobileMenuOpen(false);
                navigate('/coordinator/dashboard');
              }}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl transition cursor-pointer ${
                activeTab === 'DASHBOARD'
                  ? 'bg-blue-50/80 text-[#003366] border-l-4 border-[#003366] font-extrabold shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className={`w-4 h-4 ${activeTab === 'DASHBOARD' ? 'text-[#003366]' : 'text-slate-400'}`} />
              <span>Dashboard</span>
            </button>

            {/* Tab 2: My Assessments */}
            <button
              onClick={() => {
                setActiveTab('MY_ASSESSMENTS');
                setIsMobileMenuOpen(false);
                navigate('/coordinator/assessments');
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition cursor-pointer ${
                activeTab === 'MY_ASSESSMENTS'
                  ? 'bg-blue-50/80 text-[#003366] border-l-4 border-[#003366] font-extrabold shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center space-x-3">
                <GraduationCap className={`w-4 h-4 ${activeTab === 'MY_ASSESSMENTS' ? 'text-[#003366]' : 'text-slate-400'}`} />
                <span>My Assessments</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-mono">
                {assignedAssessments.length}
              </span>
            </button>

            {/* Tab 3: Consolidated Live Host Console */}
            {currentAssessment && (
              <button
                onClick={() => {
                  setActiveTab('LIVE_CONSOLE');
                  setIsMobileMenuOpen(false);
                  navigate(`/coordinator/assessments/${currentAssessment.id}`);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition cursor-pointer group ${
                  activeTab === 'LIVE_CONSOLE'
                    ? 'bg-red-50/90 text-[#C8102E] border-l-4 border-[#C8102E] font-extrabold shadow-2xs'
                    : 'text-slate-600 hover:bg-red-50/60 hover:text-[#C8102E]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <Radio className={`w-4 h-4 ${activeTab === 'LIVE_CONSOLE' ? 'text-[#C8102E]' : 'text-slate-400 group-hover:text-[#C8102E]'} animate-pulse`} />
                  <span>Live Host Console</span>
                </div>
                <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                  currentAssessment.status === 'PUBLISHED'
                    ? 'bg-red-100 text-[#C8102E]'
                    : 'bg-slate-100 text-slate-600'
                }`}>
                  {currentAssessment.status === 'PUBLISHED' ? 'Live' : currentAssessment.status}
                </span>
              </button>
            )}

            {/* Tab: Descriptive Evaluation Workspace */}
            {currentAssessment && (
              <button
                onClick={() => { setActiveTab('EVALUATION'); setIsMobileMenuOpen(false); }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition cursor-pointer ${
                  activeTab === 'EVALUATION'
                    ? 'bg-blue-50/80 text-[#003366] border-l-4 border-[#003366] font-extrabold shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <FileCheck2 className={`w-4 h-4 ${activeTab === 'EVALUATION' ? 'text-[#003366]' : 'text-slate-400'}`} />
                  <span>Descriptive Evaluation</span>
                </div>
              </button>
            )}

            {/* Tab 4: Participants & Attempts Management */}
            <button
              onClick={() => { setActiveTab('PARTICIPANTS'); setIsMobileMenuOpen(false); }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition cursor-pointer ${
                activeTab === 'PARTICIPANTS'
                  ? 'bg-blue-50/80 text-[#003366] border-l-4 border-[#003366] font-extrabold shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center space-x-3">
                <Users className={`w-4 h-4 ${activeTab === 'PARTICIPANTS' ? 'text-[#003366]' : 'text-slate-400'}`} />
                <span>Participants & Attempts</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-mono">
                {attemptsList.length}
              </span>
            </button>

            {/* Tab 5: Results & Analytics */}
            <button
              onClick={() => { setActiveTab('RESULTS'); setIsMobileMenuOpen(false); }}
              className={`w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-xl transition cursor-pointer ${
                activeTab === 'RESULTS'
                  ? 'bg-blue-50/80 text-[#003366] border-l-4 border-[#003366] font-extrabold shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Trophy className={`w-4 h-4 ${activeTab === 'RESULTS' ? 'text-[#003366]' : 'text-slate-400'}`} />
              <span>Results & Analytics</span>
            </button>

            {/* Optional Dual Duty Switcher if Coordinator also has Sub-Events (Phase 5) */}
            {validation?.assignments && validation.assignments.length > 0 && (
              <div className="pt-4 mt-4 border-t border-[#E2E8F0]">
                <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Event Operations
                </p>
                <Link
                  to="/coordinator"
                  className="w-full flex items-center space-x-3 px-3.5 py-2 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition text-xs"
                >
                  <Calendar className="w-4 h-4 text-slate-400" />
                  <span>Sub-Event Coordinator</span>
                </Link>
              </div>
            )}
          </nav>

        {/* Sidebar Footer & Coordinator Account Profile: Fixed / Non-shrinking at bottom */}
        <div className="shrink-0 p-4 border-t border-[#E2E8F0] space-y-3 bg-white">
          <div className="flex items-center space-x-3 px-2 py-1">
            <div className="w-8 h-8 rounded-full bg-[#003366] text-white flex items-center justify-center font-bold text-xs shrink-0">
              {coordinatorName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black text-slate-900 truncate">{coordinatorName}</p>
              <p className="text-[10px] text-slate-500 font-mono truncate">{coordinatorUsername}</p>
            </div>
          </div>

          <button
            onClick={() => setIsLogoutModalOpen(true)}
            className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-red-50 text-slate-600 hover:text-[#C8102E] border border-slate-200 transition text-xs font-bold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* MAIN VIEWPORT WRAPPER                                                     */}
      {/* ========================================================================= */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto">
        {/* ======================================================================= */}
        {/* B. TOP NAVIGATION BAR                                                   */}
        {/* ======================================================================= */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 shadow-2xs">
          {/* Left: Mobile Toggle & Global Search */}
          <div className="flex items-center space-x-3 flex-1 max-w-xl">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              aria-label="Open navigation drawer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="md:hidden shrink-0">
              <EvalixLogo size="sm" variant="emblem" shape="rounded" bordered />
            </div>

            {/* Global Assessment Search Field */}
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search assessments, candidate roll numbers, names..."
                className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366] transition text-slate-800 placeholder-slate-400 font-medium"
              />
              {globalSearch && (
                <button
                  onClick={() => setGlobalSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Right: Quick Controls, Assessment Selector & Profile Dropdown */}
          <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
            {/* Assessment Quick Selector */}
            {assignedAssessments.length > 1 && (
              <div className="hidden sm:block">
                <select
                  value={selectedAssessmentId || ''}
                  onChange={(e) => {
                    setSelectedAssessmentId(e.target.value);
                    setSelectedAttemptIds([]);
                  }}
                  className="px-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-[#003366] focus:outline-none focus:ring-2 focus:ring-[#003366]/20 cursor-pointer"
                >
                  {assignedAssessments.map((asm) => (
                    <option key={asm.id} value={asm.id}>
                      {asm.title} ({asm.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Realtime Telemetry Status Badge */}
            <div className="hidden lg:flex items-center space-x-2 px-3 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
              <span className={`w-2 h-2 rounded-full ${
                connectionState === 'CONNECTED'
                  ? 'bg-emerald-500 animate-pulse'
                  : connectionState === 'RECONNECTING'
                  ? 'bg-amber-500 animate-ping'
                  : 'bg-red-500'
              }`} />
              <span className="text-slate-600">{connectionState}</span>
            </div>

            {/* Manual Sync Button */}
            <button
              onClick={handleManualRefresh}
              disabled={refreshing || loading}
              className="p-2 text-slate-500 hover:text-[#003366] hover:bg-slate-100 rounded-xl transition border border-slate-200 cursor-pointer disabled:opacity-50"
              title="Synchronize metrics and candidate records"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing || loading ? 'animate-spin text-[#003366]' : ''}`} />
            </button>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsProfileDropdownOpen((prev) => !prev)}
                className="flex items-center space-x-2.5 p-1 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition cursor-pointer"
              >
                <div className="w-7 h-7 rounded-lg bg-[#003366] text-white flex items-center justify-center font-bold text-xs shadow-2xs">
                  {coordinatorName.charAt(0).toUpperCase()}
                </div>
                <div className="hidden md:block text-left">
                  <p className="text-xs font-black text-slate-900 leading-tight truncate max-w-[120px]">
                    {coordinatorName}
                  </p>
                  <p className="text-[10px] font-bold text-[#C8102E] leading-tight">
                    {coordinatorRole}
                  </p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden md:block" />
              </button>

              {/* Profile Dropdown Menu */}
              {isProfileDropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white border border-[#E2E8F0] rounded-2xl shadow-xl py-2 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-4 py-2 border-b border-slate-100">
                    <p className="font-black text-slate-900">{coordinatorName}</p>
                    <p className="text-[11px] text-slate-500 font-mono">{coordinatorUsername}</p>
                    <span className="inline-block mt-1 text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-blue-50 text-[#003366] border border-blue-200">
                      Active Coordinator
                    </span>
                  </div>

                  <button
                    onClick={() => {
                      setIsProfileDropdownOpen(false);
                      handleManualRefresh();
                    }}
                    className="w-full text-left px-4 py-2 text-slate-700 hover:bg-slate-50 flex items-center space-x-2 font-medium cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                    <span>Synchronize Telemetry</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsProfileDropdownOpen(false);
                      setIsLogoutModalOpen(true);
                    }}
                    className="w-full text-left px-4 py-2 text-[#C8102E] hover:bg-red-50 flex items-center space-x-2 font-bold border-t border-slate-100 mt-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 text-[#C8102E]" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* ======================================================================= */}
        {/* MAIN BODY CONTENT AREA                                                  */}
        {/* ======================================================================= */}
        <main className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Action Notices */}
          {actionSuccessNotice && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-center justify-between shadow-2xs">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-semibold">{actionSuccessNotice}</span>
              </div>
              <button onClick={() => setActionSuccessNotice(null)} className="font-bold underline text-emerald-700 hover:text-emerald-900 cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {actionErrorNotice && (
            <div className="p-4 bg-red-50 border border-red-200 text-red-900 rounded-2xl text-xs flex items-center justify-between shadow-2xs">
              <div className="flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 text-[#C8102E] shrink-0" />
                <span className="font-semibold">{actionErrorNotice}</span>
              </div>
              <button onClick={() => setActionErrorNotice(null)} className="font-bold underline text-[#C8102E] hover:text-red-950 cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 1: DASHBOARD OVERVIEW                                             */}
          {/* ===================================================================== */}
          {activeTab === 'DASHBOARD' && (
            <div className="space-y-6">
              {/* Hero Banner */}
              <div className="relative rounded-3xl bg-gradient-to-r from-[#003366] via-[#002244] to-[#001733] text-white p-6 sm:p-8 shadow-md overflow-hidden border border-[#003366]/40 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="absolute top-0 right-0 w-64 h-64 bg-[#C8102E]/10 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute -bottom-10 -right-10 w-48 h-48 bg-white/5 rounded-full pointer-events-none" />

                <div className="relative z-10 space-y-3 max-w-3xl">
                  <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-white/10 text-white/90 border border-white/10 text-[11px] font-bold uppercase tracking-wider backdrop-blur-sm">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>Academic Assessment Operations • {todayFormatted}</span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight leading-tight">
                    Welcome back, {coordinatorName}
                  </h1>

                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-normal">
                    Manage assessments, monitor student progress, and evaluate academic performance from one place.
                    Assess. Analyze. Achieve.
                  </p>

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => setActiveTab('MY_ASSESSMENTS')}
                      className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#003366] text-xs font-black transition shadow-sm cursor-pointer"
                    >
                      <GraduationCap className="w-4 h-4 text-[#003366]" />
                      <span>View All Assigned Assessments ({assignedAssessments.length})</span>
                    </button>

                    {currentAssessment && (
                      <button
                        onClick={() => setActiveTab('LIVE_CONSOLE')}
                        className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A00D24] text-white text-xs font-bold transition shadow-sm cursor-pointer"
                      >
                        <Radio className="w-4 h-4 text-white animate-pulse" />
                        <span>Launch Live Host Console</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Official EVALIX Rounded-Square Emblem Badge in Hero */}
                <div className="relative z-10 hidden lg:flex flex-col items-center justify-center shrink-0 p-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
                  <EvalixLogo
                    size={84}
                    variant="emblem"
                    shape="rounded"
                    bordered
                    className="shadow-2xl ring-2 ring-red-500/30"
                  />
                  <span className="mt-2 text-[10px] font-black uppercase tracking-wider text-white/80">
                    Official Platform
                  </span>
                </div>
              </div>

              {/* Quick Action Cards */}
              <div className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Quick Actions
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                  <div
                    onClick={() => setActiveTab('MY_ASSESSMENTS')}
                    className="p-4 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs hover:shadow-md hover:border-slate-300 transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#003366] flex items-center justify-center group-hover:scale-105 transition-transform">
                        <GraduationCap className="w-4 h-4 text-[#003366]" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900 group-hover:text-[#003366] transition-colors">
                        View Assessments
                      </h3>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Inspect all examinations assigned to your roster.
                      </p>
                    </div>
                    <div className="pt-3 flex items-center text-[11px] font-bold text-[#003366]">
                      <span>Open list</span>
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </div>
                  </div>

                  <div
                    onClick={() => setActiveTab('LIVE_CONSOLE')}
                    className="p-4 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs hover:shadow-md hover:border-red-300 transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-xl bg-red-50 text-[#C8102E] flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Radio className="w-4 h-4 text-[#C8102E]" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900 group-hover:text-[#C8102E] transition-colors">
                        Host Live Exam
                      </h3>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Broadcast live proctoring & monitor candidate flow.
                      </p>
                    </div>
                    <div className="pt-3 flex items-center text-[11px] font-bold text-[#C8102E]">
                      <span>Launch console</span>
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </div>
                  </div>

                  <div
                    onClick={() => setActiveTab('PARTICIPANTS')}
                    className="p-4 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs hover:shadow-md hover:border-slate-300 transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Users className="w-4 h-4 text-slate-700" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900 group-hover:text-slate-900 transition-colors">
                        Monitor Participants
                      </h3>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Track live candidate progress, strikes, and timing.
                      </p>
                    </div>
                    <div className="pt-3 flex items-center text-[11px] font-bold text-slate-700">
                      <span>View roster</span>
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </div>
                  </div>

                  <div
                    onClick={() => setActiveTab('PARTICIPANTS')}
                    className="p-4 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs hover:shadow-md hover:border-slate-300 transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                        <RotateCcw className="w-4 h-4 text-amber-700" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
                        Review Attempts
                      </h3>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Inspect student telemetry and audit reset/delete actions.
                      </p>
                    </div>
                    <div className="pt-3 flex items-center text-[11px] font-bold text-amber-700">
                      <span>Manage attempts</span>
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </div>
                  </div>

                  <div
                    onClick={() => setActiveTab('RESULTS')}
                    className="p-4 rounded-2xl bg-white border border-[#E2E8F0] shadow-2xs hover:shadow-md hover:border-slate-300 transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Trophy className="w-4 h-4 text-emerald-700" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                        View Results
                      </h3>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Review academic standings and question metrics.
                      </p>
                    </div>
                    <div className="pt-3 flex items-center text-[11px] font-bold text-emerald-700">
                      <span>View analytics</span>
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Assessment Statistics KPI Row */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Institutional Metrics
                  </h2>
                  <span className="text-[11px] text-slate-400 font-medium">
                    Assessment Scope: {currentAssessment?.title || 'All Assigned'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Assigned</p>
                    <p className="text-2xl font-black text-[#003366] mt-1 font-mono">{metrics.totalAssigned}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Total Exams</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Published</p>
                    <p className="text-2xl font-black text-emerald-600 mt-1 font-mono">{metrics.publishedCount}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Accessible</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Testing</p>
                    <p className="text-2xl font-black text-amber-600 mt-1 font-mono">{metrics.activeInProgress}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Live Sessions</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Submitted</p>
                    <p className="text-2xl font-black text-[#003366] mt-1 font-mono">{metrics.submittedCount}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Finalized</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Attempts</p>
                    <p className="text-2xl font-black text-slate-900 mt-1 font-mono">{metrics.totalParticipants}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Logged</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Completion</p>
                    <p className="text-2xl font-black text-[#C8102E] mt-1 font-mono">{metrics.completionRate}%</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Turnout</p>
                  </div>
                </div>
              </div>

              {/* Time-Series Line Chart & Upcoming Assessments */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-4">
                  <LiveAssessmentTimeSeriesChart
                    assessment={currentAssessment}
                    attempts={attemptsList}
                    isLive={currentAssessment?.status === 'PUBLISHED'}
                  />
                </div>

                <div className="space-y-6">
                  {/* Upcoming Assessments */}
                  <div className="bg-white p-5 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-4">
                    <div className="flex justify-between items-center">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                        Upcoming & Active Exams
                      </h3>
                      <button
                        onClick={() => setActiveTab('MY_ASSESSMENTS')}
                        className="text-[11px] font-bold text-[#003366] hover:underline cursor-pointer"
                      >
                        View All
                      </button>
                    </div>

                    <div className="space-y-3">
                      {assignedAssessments.length === 0 ? (
                        <div className="text-center py-8 text-xs text-slate-400">
                          No assessments currently assigned to your coordinator profile.
                        </div>
                      ) : (
                        assignedAssessments.slice(0, 3).map((asm) => (
                          <div
                            key={asm.id}
                            className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 hover:border-slate-300 transition"
                          >
                            <div className="flex justify-between items-start">
                              <h4 className="text-xs font-bold text-slate-900 line-clamp-1">{asm.title}</h4>
                              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                                asm.status === 'PUBLISHED'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : asm.status === 'CLOSED'
                                  ? 'bg-blue-50 text-[#003366] border border-blue-200'
                                  : 'bg-slate-200 text-slate-700'
                              }`}>
                                {asm.status}
                              </span>
                            </div>

                            <div className="flex items-center space-x-3 text-[10px] text-slate-500 font-medium">
                              <span className="flex items-center">
                                <Clock className="w-3 h-3 mr-1 text-slate-400" />
                                {asm.duration_minutes} mins
                              </span>
                              {asm.start_time && (
                                <span className="flex items-center">
                                  <Calendar className="w-3 h-3 mr-1 text-slate-400" />
                                  {formatDateTime12h(asm.start_time)}
                                </span>
                              )}
                            </div>

                            <div className="pt-1 flex items-center justify-end space-x-2">
                              {asm.status === 'CLOSED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAssessmentId(asm.id);
                                    setIsReopenModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold rounded-lg transition cursor-pointer"
                                  title="Reopen Assessment for Student Attempts"
                                >
                                  Reopen
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setSelectedAssessmentId(asm.id);
                                  setActiveTab('LIVE_CONSOLE');
                                }}
                                className="px-3 py-1 bg-[#003366] hover:bg-[#002244] text-white text-[11px] font-bold rounded-lg transition cursor-pointer"
                              >
                                Host Console
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Recent Activity Timeline */}
                  <div className="bg-white p-5 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Recent Activity
                    </h3>

                    {liveSnapshot?.recent_activity && liveSnapshot.recent_activity.length > 0 ? (
                      <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                        {liveSnapshot.recent_activity.slice(0, 6).map((ev: any, evIdx: number) => (
                          <div key={ev.id || evIdx} className="flex items-start space-x-2.5 text-xs">
                            <span className="w-2 h-2 rounded-full bg-[#003366] shrink-0 mt-1.5" />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-800 text-[11px] truncate">
                                {ev.student_name || 'Candidate'}: <span className="text-slate-500 font-normal">{ev.event_type}</span>
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : 'Live'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-xs text-slate-400">
                        No recent activity recorded for this assessment session.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 2: MY ASSESSMENTS WORKSPACE                                       */}
          {/* ===================================================================== */}
          {activeTab === 'MY_ASSESSMENTS' && (
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-center space-x-3.5">
                    <EvalixLogo size="md" variant="emblem" shape="rounded" bordered />
                    <div>
                      <h2 className="text-lg font-black text-slate-900 tracking-tight">
                        My Assigned Assessments
                      </h2>
                      <p className="text-xs text-slate-500">
                        Browse and manage examinations assigned to your institutional coordinator credentials.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                    {(['ALL', 'PUBLISHED', 'CLOSED', 'DRAFT'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                          statusFilter === st
                            ? 'bg-white text-slate-900 shadow-2xs font-black'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dynamic Cohort Filters (Phase 5) */}
                <AudienceFilterBar
                  values={assessmentCohortFilter}
                  onChange={setAssessmentCohortFilter}
                  data={assignedAssessments}
                  departmentsList={[...ASSESSMENT_DEPARTMENTS]}
                  totalFilteredCount={filteredAssessments.length}
                  totalCount={assignedAssessments.length}
                  compact
                />

                {/* Table of Assessments */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">Assessment Title</th>
                        <th className="py-3 px-4 font-bold">Status</th>
                        <th className="py-3 px-4 font-bold">Schedule</th>
                        <th className="py-3 px-4 font-bold">Duration</th>
                        <th className="py-3 px-4 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAssessments.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-slate-400">
                            No examinations match the current filter or search criteria.
                          </td>
                        </tr>
                      ) : (
                        filteredAssessments.map((asm) => (
                          <tr key={asm.id} className="hover:bg-slate-50/80 transition">
                            <td className="py-3.5 px-4">
                              <span className="font-bold text-slate-900 block">{asm.title}</span>
                              <span className="text-[10px] text-slate-400 font-mono">{asm.id}</span>
                            </td>

                            <td className="py-3.5 px-4">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                asm.status === 'PUBLISHED'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : asm.status === 'CLOSED'
                                  ? 'bg-blue-50 text-[#003366] border border-blue-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}>
                                {asm.status}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-slate-600">
                              <div>{asm.start_time ? formatDateTime12h(asm.start_time) : 'Immediate'}</div>
                              {asm.end_time && (
                                <div className="text-[10px] text-slate-400">Closes: {formatDateTime12h(asm.end_time)}</div>
                              )}
                            </td>

                            <td className="py-3.5 px-4 font-mono font-medium text-slate-700">
                              {asm.duration_minutes} mins
                            </td>

                            <td className="py-3.5 px-4 text-right">
                              <div className="flex items-center justify-end space-x-2">
                                <button
                                  onClick={() => {
                                    setSelectedAssessmentId(asm.id);
                                    setActiveTab('PARTICIPANTS');
                                  }}
                                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold transition cursor-pointer"
                                >
                                  Attempts
                                </button>
                                <button
                                  onClick={() => {
                                    setSelectedAssessmentId(asm.id);
                                    setActiveTab('LIVE_CONSOLE');
                                  }}
                                  className="px-2.5 py-1 bg-[#003366] hover:bg-[#002244] text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                                >
                                  Host Console
                                </button>
                                {asm.status === 'CLOSED' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedAssessmentId(asm.id);
                                      setIsReopenModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                                    title="Reopen Assessment for Student Attempts"
                                  >
                                    Reopen
                                  </button>
                                )}
                                <button
                                  onClick={() => navigate(`/coordinator/assessment-report/${asm.id}`)}
                                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 rounded-lg text-[11px] font-semibold transition cursor-pointer"
                                >
                                  Report
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 3: CONSOLIDATED LIVE HOST CONSOLE (Phase 4 Full Parity)           */}
          {/* ===================================================================== */}
          {activeTab === 'LIVE_CONSOLE' && currentAssessment && (
            <div className="space-y-6">
              {/* Live Host Header */}
              <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center space-x-3.5">
                    <EvalixLogo size="md" variant="emblem" shape="rounded" bordered className="shrink-0 mt-0.5 sm:mt-0" />
                    <div className="space-y-1">
                      <div className="flex items-center space-x-2 flex-wrap">
                        <div className="p-1.5 bg-red-50 text-[#C8102E] rounded-xl border border-red-200">
                          <Radio className="w-4 h-4 animate-pulse" />
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black text-[#003366] tracking-tight">
                          {currentAssessment.title}
                        </h1>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        currentAssessment.status === 'PUBLISHED'
                          ? 'bg-red-50 text-[#C8102E] border border-red-200'
                          : currentAssessment.status === 'CLOSED'
                          ? 'bg-slate-100 text-slate-700 border border-slate-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}>
                        {currentAssessment.status === 'PUBLISHED' ? 'LIVE BROADCAST' : currentAssessment.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#003366] border border-blue-200 uppercase">
                        {getAdminAccessModeLabel(currentAssessment.access_mode)}
                      </span>
                    </div>

                    <div className="flex items-center space-x-4 text-xs text-slate-500 font-medium pt-1">
                      <span className="flex items-center">
                        <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
                        {currentAssessment.duration_minutes} mins
                      </span>
                      {currentAssessment.start_time && (
                        <span className="flex items-center">
                          <Calendar className="w-3.5 h-3.5 mr-1 text-slate-400" />
                          {formatDateTime12h(currentAssessment.start_time)}
                        </span>
                      )}
                      <span className="flex items-center font-mono">
                        <Activity className="w-3.5 h-3.5 mr-1 text-slate-400" />
                        Heartbeat: {lastHeartbeat.toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                </div>

                  {/* Header Actions */}
                  <div className="flex items-center space-x-2.5 flex-wrap">
                    {currentAssessment.status === 'CLOSED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsReopenModalOpen(true);
                        }}
                        className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
                        title="Reopen Assessment for Student Attempts"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen Assessment</span>
                      </button>
                    )}

                    {/* CSV Export Dropdown */}
                    <div className="relative">
                      <button
                        onClick={() => setIsExportDropdownOpen((prev) => !prev)}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition border border-slate-200 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export CSV</span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      </button>

                      {isExportDropdownOpen && (
                        <div className="absolute right-0 mt-2 w-56 bg-white border border-[#E2E8F0] rounded-2xl shadow-xl py-2 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
                          <button
                            onClick={() => {
                              setIsExportDropdownOpen(false);
                              handleExportQuestionAnalytics();
                            }}
                            className="w-full text-left px-4 py-2 hover:bg-slate-50 font-medium text-slate-700 flex items-center space-x-2 cursor-pointer"
                          >
                            <BarChart2 className="w-3.5 h-3.5 text-[#003366]" />
                            <span>Question Analytics CSV</span>
                          </button>
                          <button
                            onClick={() => {
                              setIsExportDropdownOpen(false);
                              handleExportLeaderboard();
                            }}
                            className="w-full text-left px-4 py-2 hover:bg-slate-50 font-medium text-slate-700 flex items-center space-x-2 cursor-pointer"
                          >
                            <Trophy className="w-3.5 h-3.5 text-amber-600" />
                            <span>Leaderboard Standings CSV</span>
                          </button>
                          <button
                            onClick={() => {
                              setIsExportDropdownOpen(false);
                              handleExportOptionDistribution();
                            }}
                            className="w-full text-left px-4 py-2 hover:bg-slate-50 font-medium text-slate-700 flex items-center space-x-2 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Option Distribution CSV</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Early Close Exam Button */}
                    {currentAssessment.status === 'PUBLISHED' && (
                      <button
                        onClick={() => setIsEarlyCloseModalOpen(true)}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Close Exam Early</span>
                      </button>
                    )}

                    {/* Synchronize Button */}
                    <button
                      onClick={handleManualRefresh}
                      disabled={refreshing}
                      className="p-2 text-slate-600 hover:text-[#003366] hover:bg-slate-100 border border-slate-200 rounded-xl transition cursor-pointer"
                      title="Sync Telemetry"
                    >
                      <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#003366]' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Sub-Tabs Navigation for Live Console */}
                <div className="flex items-center space-x-1 border-t border-slate-100 pt-3 overflow-x-auto text-xs font-bold">
                  {[
                    { id: 'OVERVIEW', label: 'Overview & KPIs', icon: LayoutDashboard },
                    { id: 'PARTICIPANTS', label: `Live Participants (${attemptsList.length})`, icon: Users },
                    { id: 'ACTIVITY', label: `Activity Feed (${liveSnapshot?.recent_activity?.length || 0})`, icon: Activity },
                    { id: 'QUESTIONS', label: `Question Accuracy (${liveSnapshot?.question_progress?.length || 0})`, icon: BarChart2 },
                    { id: 'SCOREBOARD', label: 'Scoreboard & Podium', icon: Trophy },
                    { id: 'REPORTS', label: 'Reports & Exports', icon: FileSpreadsheet },
                  ].map((subTab) => {
                    const Icon = subTab.icon;
                    const isActive = activeHostSubTab === subTab.id;
                    return (
                      <button
                        key={subTab.id}
                        onClick={() => setActiveHostSubTab(subTab.id as LiveHostSubTab)}
                        className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl transition whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-[#003366] text-white shadow-2xs font-black'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{subTab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Concluded Exam Notice */}
              {isFinalized && (
                <div className="p-4 bg-blue-50 border border-blue-200 text-[#003366] rounded-2xl text-xs flex items-center justify-between shadow-2xs">
                  <div className="flex items-center space-x-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#003366] shrink-0" />
                    <div>
                      <p className="font-black text-sm">Examination Concluded</p>
                      <p className="text-[11px] text-slate-600">
                        All candidate attempts have been finalized. Complete accuracy breakdowns and scoreboards are preserved below.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => navigate(`/coordinator/assessment-report/${currentAssessment.id}`)}
                    className="px-3 py-1.5 bg-[#003366] text-white font-bold rounded-xl text-xs hover:bg-[#002244] transition cursor-pointer"
                  >
                    Open Full Report
                  </button>
                </div>
              )}

              {/* SUB-TAB 1: LIVE CONSOLE OVERVIEW & KPIS */}
              {activeHostSubTab === 'OVERVIEW' && (
                <div className="space-y-6">
                  {/* 6 KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                    <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Candidates</p>
                      <p className="text-2xl font-black text-slate-900 mt-1 font-mono">{metrics.totalParticipants}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Attempted</p>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-amber-200/70 shadow-2xs">
                      <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">In Progress</p>
                      <p className="text-2xl font-black text-amber-600 mt-1 font-mono">{metrics.activeInProgress}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Active Now</p>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-emerald-200/70 shadow-2xs">
                      <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Submitted</p>
                      <p className="text-2xl font-black text-emerald-600 mt-1 font-mono">{metrics.submittedCount}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Completed</p>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Expired</p>
                      <p className="text-2xl font-black text-slate-700 mt-1 font-mono">{metrics.expiredCount}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Timeout</p>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-red-200/70 shadow-2xs">
                      <p className="text-[10px] font-bold text-[#C8102E] uppercase tracking-wider">Terminated</p>
                      <p className="text-2xl font-black text-[#C8102E] mt-1 font-mono">{metrics.terminatedCount}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Security Strikes</p>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-blue-200/70 shadow-2xs">
                      <p className="text-[10px] font-bold text-[#003366] uppercase tracking-wider">Turnout Rate</p>
                      <p className="text-2xl font-black text-[#003366] mt-1 font-mono">{metrics.completionRate}%</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Completion</p>
                    </div>
                  </div>

                  {/* Two-Panel Analytics Section matching reference image */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                    {/* Left Panel: Candidate Status Timeline (Line Chart) */}
                    <div className="xl:col-span-7">
                      <LiveAssessmentTimeSeriesChart
                        assessment={currentAssessment}
                        attempts={attemptsList}
                        isLive={currentAssessment?.status === 'PUBLISHED'}
                      />
                    </div>

                    {/* Right Panel: Session Status Distribution (Donut Chart) */}
                    <div className="xl:col-span-5">
                      <SessionStatusDistributionCard
                        totalParticipants={metrics.totalParticipants}
                        inProgress={metrics.activeInProgress}
                        submitted={metrics.submittedCount}
                        expired={metrics.expiredCount}
                        terminated={metrics.terminatedCount}
                        onStatusClick={(status) => {
                          if (status === 'IN_PROGRESS' || status === 'SUBMITTED' || status === 'EXPIRED' || status === 'TERMINATED') {
                            setAttemptStatusFilter(status);
                          }
                          setActiveHostSubTab('PARTICIPANTS');
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: PARTICIPANTS WITH BULK DELETE & PROGRESS (Phase 1 & 6) */}
              {activeHostSubTab === 'PARTICIPANTS' && (
                <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-lg font-black text-slate-900 tracking-tight">
                        Live Candidate Attempt Management
                      </h2>
                      <p className="text-xs text-slate-500">
                        Inspect candidate telemetry, track real-time question progress, and perform bulk attempt deletions.
                      </p>
                    </div>

                    <div className="flex items-center space-x-2">
                      <select
                        value={attemptStatusFilter}
                        onChange={(e) => setAttemptStatusFilter(e.target.value as any)}
                        className="px-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none cursor-pointer"
                      >
                        <option value="ALL">All Attempt Statuses</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="SUBMITTED">Submitted</option>
                        <option value="EXPIRED">Expired</option>
                        <option value="TERMINATED">Terminated</option>
                      </select>

                      <button
                        onClick={handleManualRefresh}
                        className="p-1.5 text-slate-500 hover:text-[#003366] hover:bg-slate-100 rounded-xl transition border border-slate-200 cursor-pointer"
                        title="Refresh candidate roster"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Cohort Filters (Department, Year, Section) */}
                  <AudienceFilterBar
                    values={attemptCohortFilter}
                    onChange={setAttemptCohortFilter}
                    data={attemptsList}
                    departmentsList={[...ASSESSMENT_DEPARTMENTS]}
                    totalFilteredCount={filteredAttempts.length}
                    totalCount={attemptsList.length}
                    compact
                  />

                  {/* Bulk Action Ribbon (Phase 6) */}
                  {selectedAttemptIds.length > 0 && (
                    <div className="flex items-center justify-between bg-red-50/90 border border-red-200 p-3.5 rounded-2xl animate-in fade-in duration-100 shadow-2xs">
                      <div className="flex items-center space-x-2 text-xs">
                        <span className="font-black text-[#C8102E]">
                          {selectedAttemptIds.length} candidate attempt(s) selected
                        </span>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setSelectedAttemptIds([])}
                          className="font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                        >
                          Deselect All
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAttemptForAction(null);
                          setIsAttemptDeleteModalOpen(true);
                        }}
                        className="inline-flex items-center space-x-1.5 px-4 py-2 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-2xs cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Selected Attempts</span>
                      </button>
                    </div>
                  )}

                  {/* Attempt Records Table */}
                  <div className="overflow-x-auto">
                    <table className="min-w-[700px] w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          {/* Checkbox Header */}
                          <th className="py-3 px-3 w-10 text-center">
                            <button
                              type="button"
                              onClick={toggleSelectAllVisible}
                              className="p-1 text-slate-400 hover:text-[#003366] transition inline-flex items-center justify-center cursor-pointer"
                              title={
                                filteredAttempts.length > 0 && filteredAttempts.every((a) => selectedAttemptIds.includes(a.id))
                                  ? 'Deselect all visible'
                                  : 'Select all visible'
                              }
                            >
                              {filteredAttempts.length > 0 && filteredAttempts.every((a) => selectedAttemptIds.includes(a.id)) ? (
                                <CheckSquare className="w-4 h-4 text-[#003366]" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-300" />
                              )}
                            </button>
                          </th>
                          <th className="py-3 px-4 font-bold">Candidate Identity</th>
                          <th className="py-3 px-4 font-bold">Status</th>
                          <th className="py-3 px-4 font-bold">Progress</th>
                          <th className="py-3 px-4 font-bold">Session Timing</th>
                          <th className="py-3 px-4 font-bold">Score</th>
                          <th className="py-3 px-4 font-bold text-right">Inspect & Delete</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAttempts.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-12 text-center text-slate-400">
                              No candidate attempts found matching criteria for this assessment.
                            </td>
                          </tr>
                        ) : (
                          filteredAttempts.map((att) => {
                            const isSelected = selectedAttemptIds.includes(att.id);
                            const totalQ =
                              (att.total_questions && att.total_questions > 0 ? att.total_questions : null) ??
                              (att.total_questions_count && att.total_questions_count > 0 ? att.total_questions_count : null) ??
                              (authoritativeTotalQuestions > 0 ? authoritativeTotalQuestions : null) ??
                              (currentAssessment?.total_questions_count && currentAssessment.total_questions_count > 0 ? currentAssessment.total_questions_count : null) ??
                              null;
                            const answeredQ = att.answered_count ?? 0;
                            const pct = totalQ && totalQ > 0 ? Math.min(100, Math.round((answeredQ * 100) / totalQ)) : 0;

                            return (
                              <tr
                                key={att.id}
                                className={`hover:bg-slate-50/80 transition ${isSelected ? 'bg-red-50/40' : ''}`}
                              >
                                {/* Row Checkbox */}
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectAttempt(att.id)}
                                    className="p-1 text-slate-400 hover:text-[#003366] transition inline-flex items-center justify-center cursor-pointer"
                                  >
                                    {isSelected ? (
                                      <CheckSquare className="w-4 h-4 text-[#C8102E]" />
                                    ) : (
                                      <Square className="w-4 h-4 text-slate-300" />
                                    )}
                                  </button>
                                </td>

                                <td className="py-3.5 px-4">
                                  <span className="font-bold text-slate-900 block">{att.student_name}</span>
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    {att.roll_number} {att.department ? `• ${att.department}` : ''} {att.section ? `• Sec ${att.section}` : ''}
                                  </span>
                                </td>

                                <td className="py-3.5 px-4">
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    att.status === 'IN_PROGRESS'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                                      : att.status === 'SUBMITTED'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : att.status === 'TERMINATED'
                                      ? 'bg-red-50 text-[#C8102E] border border-red-200 font-black'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}>
                                    {att.status}
                                  </span>
                                </td>

                                {/* Authoritative Progress Column (Phase 1) */}
                                <td className="py-3.5 px-4">
                                  <div className="flex items-center space-x-2">
                                    <span className="font-mono font-bold text-slate-800">
                                      {answeredQ} / {totalQ !== null ? totalQ : '—'}
                                    </span>
                                    <div className="w-16 bg-slate-100 border border-slate-200 rounded-full h-1.5 overflow-hidden">
                                      <div
                                        className="bg-[#C8102E] h-1.5 rounded-full transition-all duration-300"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>

                                <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                  <div>Started: {att.started_at ? new Date(att.started_at).toLocaleTimeString() : '—'}</div>
                                  {att.submitted_at && (
                                    <div className="text-[10px] text-slate-400">
                                      Submitted: {new Date(att.submitted_at).toLocaleTimeString()}
                                    </div>
                                  )}
                                </td>

                                <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                                  {att.score !== null && att.score !== undefined ? `${formatMarks(att.score)} pts` : '—'}
                                </td>

                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end space-x-1.5">
                                    <button
                                      onClick={() => setInspectAttempt(att)}
                                      className="p-1.5 text-slate-500 hover:text-[#003366] hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                      title="Inspect candidate attempt details"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>

                                    <button
                                      onClick={() => {
                                        setSelectedAttemptForAction(att);
                                        setSelectedAttemptIds([]);
                                        setIsAttemptDeleteModalOpen(true);
                                      }}
                                      className="p-1.5 text-slate-400 hover:text-[#C8102E] hover:bg-red-50 rounded-lg transition cursor-pointer"
                                      title="Reset or delete student attempt"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: ACTIVITY FEED */}
              {activeHostSubTab === 'ACTIVITY' && (
                <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-4">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 tracking-tight">
                        Live Examination Event Stream
                      </h3>
                      <p className="text-xs text-slate-500">
                        Chronological proctoring and attempt submission events
                      </p>
                    </div>
                    <span className="text-xs font-mono bg-slate-100 px-2.5 py-1 rounded-xl text-slate-600 font-bold">
                      {liveSnapshot?.recent_activity?.length || 0} Events
                    </span>
                  </div>

                  {liveSnapshot?.recent_activity && liveSnapshot.recent_activity.length > 0 ? (
                    <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                      {liveSnapshot.recent_activity.map((ev: any, idx: number) => (
                        <div
                          key={ev.id || idx}
                          className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start space-x-3">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#003366] mt-1 shrink-0" />
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                {ev.student_name || 'Candidate'} {ev.roll_number ? `(${ev.roll_number})` : ''}
                              </p>
                              <p className="text-[11px] text-slate-600 font-medium">
                                {ev.event_type} {ev.details ? `— ${JSON.stringify(ev.details)}` : ''}
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono shrink-0">
                            {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : 'Live'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-16 text-slate-400 text-xs">
                      No real-time examination events recorded yet for this session.
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 4: QUESTIONS ACCURACY & BREAKDOWN */}
              {activeHostSubTab === 'QUESTIONS' && (
                <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-4">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 tracking-tight">
                        Question Accuracy & Analytics
                      </h3>
                      <p className="text-xs text-slate-500">
                        Examine candidate participation, accuracy rates, and answer distribution per question
                      </p>
                    </div>
                    <button
                      onClick={handleExportQuestionAnalytics}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#003366] hover:bg-[#002244] text-white text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV</span>
                    </button>
                  </div>

                  {liveSnapshot?.question_progress && liveSnapshot.question_progress.length > 0 ? (
                    <div className="space-y-4">
                      {liveSnapshot.question_progress.map((qp: any, qIdx: number) => {
                        const answered = qp.answered_count ?? qp.total_responses ?? 0;
                        const correct = qp.correct_count ?? 0;
                        const incorrect = qp.incorrect_count ?? Math.max(0, answered - correct);
                        const unanswered = qp.unanswered_count ?? Math.max(0, (liveSnapshot.overview?.started_count ?? 0) - answered);
                        const difficulty = qp.difficulty || (answered >= 3
                          ? (answered > 0 && (correct / answered) >= 0.8
                            ? 'EASY'
                            : answered > 0 && (correct / answered) >= 0.5
                            ? 'MODERATE'
                            : 'DIFFICULT')
                          : 'Insufficient Attempts');

                        return (
                          <div
                            key={qp.question_id || qIdx}
                            className="p-5 bg-white rounded-2xl border border-gray-200/90 shadow-sm space-y-4"
                          >
                            {/* Question Header */}
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                              <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                                <span className="w-7 h-7 rounded-lg bg-gray-900 text-white font-bold text-xs flex items-center justify-center">
                                  #{qp.question_number || qIdx + 1}
                                </span>
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-blue-100 text-blue-800 uppercase">
                                  {qp.question_type ? qp.question_type.replace('_', ' ') : 'QUESTION'}
                                </span>
                                <span className="font-bold text-xs text-gray-700">
                                  {qp.points} {qp.points === 1 ? 'Mark' : 'Marks'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full font-bold text-[10px] border ${
                                    difficulty === 'EASY'
                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      : difficulty === 'MODERATE'
                                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                                      : difficulty === 'DIFFICULT'
                                      ? 'bg-red-100 text-red-800 border-red-300'
                                      : 'bg-gray-100 text-gray-600 border-gray-300'
                                  }`}
                                >
                                  {difficulty}
                                </span>
                              </div>

                              <div className="flex items-center space-x-4 text-xs">
                                <div>
                                  <span className="text-gray-400">Total Responses: </span>
                                  <strong className="font-mono text-gray-800">{answered}</strong>
                                </div>
                                <div>
                                  <span className="text-gray-400">Avg Time: </span>
                                  <strong className="font-mono text-gray-800">{qp.avg_response_time_seconds ?? 0}s</strong>
                                </div>
                              </div>
                            </div>

                            {/* Question Text */}
                            <div className="font-bold text-sm text-gray-900 whitespace-pre-wrap leading-relaxed">
                              {qp.question_text || `Question #${qIdx + 1}`}
                            </div>

                            {/* Accuracy Donut Visualizer */}
                            <div className="p-3.5 bg-gray-50/70 border border-gray-200/80 rounded-xl">
                              <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-2">
                                Response Accuracy Proportion (Click green/red/grey to inspect candidates):
                              </span>
                              <AccuracyDonutChart
                                correct={correct}
                                incorrect={incorrect}
                                unanswered={unanswered}
                                totalResponses={answered}
                                compact={true}
                                onCorrectClick={() =>
                                  setInvestigatingQuestion({
                                    id: qp.question_id,
                                    num: qp.question_number || qIdx + 1,
                                    prompt: qp.question_text,
                                    points: qp.points,
                                    type: qp.question_type,
                                    initialTab: 'CORRECT',
                                  })
                                }
                                onIncorrectClick={() =>
                                  setInvestigatingQuestion({
                                    id: qp.question_id,
                                    num: qp.question_number || qIdx + 1,
                                    prompt: qp.question_text,
                                    points: qp.points,
                                    type: qp.question_type,
                                    initialTab: 'WRONG',
                                  })
                                }
                                onUnansweredClick={() =>
                                  setInvestigatingQuestion({
                                    id: qp.question_id,
                                    num: qp.question_number || qIdx + 1,
                                    prompt: qp.question_text,
                                    points: qp.points,
                                    type: qp.question_type,
                                    initialTab: 'SKIPPED',
                                  })
                                }
                              />
                            </div>

                            {/* Answer Key Callout */}
                            {qp.correct_answer_preview && (
                              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs flex items-center space-x-2 text-emerald-900">
                                <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                                <span>
                                  <strong>Correct Answer:</strong> {qp.correct_answer_preview}
                                </span>
                              </div>
                            )}

                            {/* Option Response Distribution Donut */}
                            {qp.options_breakdown && qp.options_breakdown.length > 0 && (
                              <OptionDistributionChart
                                options={qp.options_breakdown}
                                totalResponses={answered}
                                onOptionClick={(optId, optText, _letter, isCorrect) => {
                                  setInvestigatingQuestion({
                                    id: qp.question_id,
                                    num: qp.question_number || qIdx + 1,
                                    prompt: qp.question_text,
                                    points: qp.points,
                                    type: qp.question_type,
                                    initialTab: isCorrect ? 'CORRECT' : 'WRONG',
                                    filterOptionId: optId,
                                    filterOptionText: optText,
                                  });
                                }}
                              />
                            )}

                            <div className="pt-1 flex justify-end">
                              <button
                                onClick={() => setInvestigatingQuestion({
                                  id: qp.question_id,
                                  num: qp.question_number || qIdx + 1,
                                  prompt: qp.question_text,
                                  points: qp.points,
                                  type: qp.question_type,
                                  initialTab: 'CORRECT',
                                })}
                                className="inline-flex items-center space-x-1 px-3 py-1 bg-white hover:bg-slate-100 text-[#003366] text-xs font-bold rounded-lg border border-slate-200 transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect Responses</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-16 text-slate-400 text-xs">
                      No question telemetry available yet. Analytics populate as students submit answers.
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 5: SCOREBOARD & PODIUM */}
              {activeHostSubTab === 'SCOREBOARD' && (
                <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-6">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 tracking-tight">
                        Examination Scoreboard & Podium
                      </h3>
                      <p className="text-xs text-slate-500">
                        Top candidate standings, speed bonuses, and medal positions
                      </p>
                    </div>
                    <button
                      onClick={handleExportLeaderboard}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#003366] hover:bg-[#002244] text-white text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Leaderboard CSV</span>
                    </button>
                  </div>

                  {/* Interactive Kahoot Podium */}
                  {liveSnapshot?.scoreboard && liveSnapshot.scoreboard.length > 0 ? (
                    <div className="space-y-6">
                      <KahootPodium
                        entries={liveSnapshot.scoreboard}
                        isFinalized={isFinalized}
                        assessmentId={currentAssessment.id}
                      />

                      {/* Standings Table */}
                      <div className="overflow-x-auto border-t border-slate-100 pt-4">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-4 font-bold">Rank</th>
                              <th className="py-2.5 px-4 font-bold">Candidate</th>
                              <th className="py-2.5 px-4 font-bold">Department & Section</th>
                              <th className="py-2.5 px-4 font-bold font-mono">Score</th>
                              <th className="py-2.5 px-4 font-bold">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono">
                            {liveSnapshot.scoreboard.map((sb: any) => (
                              <tr key={sb.rank} className="hover:bg-slate-50 transition">
                                <td className="py-2.5 px-4 font-bold text-[#003366]">#{sb.rank}</td>
                                <td className="py-2.5 px-4 font-sans font-bold text-slate-900">{sb.student_name}</td>
                                <td className="py-2.5 px-4 font-sans text-slate-600">
                                  {sb.department || 'N/A'} {sb.section ? `• Sec ${sb.section}` : ''}
                                </td>
                                <td className="py-2.5 px-4 font-bold text-[#C8102E]">{formatMarks(sb.score)} pts</td>
                                <td className="py-2.5 px-4 font-sans">
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                    {sb.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-16 text-slate-400 text-xs">
                      No candidate standings recorded yet. Standings will populate upon exam submissions.
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 6: REPORTS & EXPORTS */}
              {activeHostSubTab === 'REPORTS' && (
                <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-6">
                  <div className="border-b border-slate-100 pb-3">
                    <h3 className="text-base font-black text-slate-900 tracking-tight">
                      Examination Reports & Data Exports
                    </h3>
                    <p className="text-xs text-slate-500">
                      Download comprehensive CSV datasets or open the institutional analytics report
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#003366] flex items-center justify-center">
                          <BarChart2 className="w-4 h-4" />
                        </div>
                        <h4 className="text-xs font-black text-slate-900">Question Analytics CSV</h4>
                        <p className="text-[11px] text-slate-500">
                          Complete question-by-question metrics, accuracy percentages, and response counts.
                        </p>
                      </div>
                      <button
                        onClick={handleExportQuestionAnalytics}
                        className="w-full inline-flex items-center justify-center space-x-1.5 px-3 py-2 bg-[#003366] hover:bg-[#002244] text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download CSV</span>
                      </button>
                    </div>

                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                          <Trophy className="w-4 h-4" />
                        </div>
                        <h4 className="text-xs font-black text-slate-900">Leaderboard Standings CSV</h4>
                        <p className="text-[11px] text-slate-500">
                          Official ranks, candidate identities, total scores, speed bonuses, and strike counts.
                        </p>
                      </div>
                      <button
                        onClick={handleExportLeaderboard}
                        className="w-full inline-flex items-center justify-center space-x-1.5 px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download CSV</span>
                      </button>
                    </div>

                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                          <FileSpreadsheet className="w-4 h-4" />
                        </div>
                        <h4 className="text-xs font-black text-slate-900">Option Distribution CSV</h4>
                        <p className="text-[11px] text-slate-500">
                          Granular option selection counts (A, B, C, D) for psychometric evaluation.
                        </p>
                      </div>
                      <button
                        onClick={handleExportOptionDistribution}
                        className="w-full inline-flex items-center justify-center space-x-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download CSV</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Institutional Examination Report</p>
                      <p className="text-[11px] text-slate-500">Open the comprehensive interactive assessment performance report.</p>
                    </div>
                    <button
                      onClick={() => navigate(`/coordinator/assessment-report/${currentAssessment.id}`)}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 bg-white hover:bg-slate-100 text-[#003366] text-xs font-bold rounded-xl border border-slate-200 transition shadow-2xs cursor-pointer"
                    >
                      <span>Open Full Report</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB: DESCRIPTIVE MANUAL EVALUATION WORKSPACE                          */}
          {/* ===================================================================== */}
          {activeTab === 'EVALUATION' && currentAssessment && (
            <DescriptiveEvaluationWorkspace
              assessment={currentAssessment}
              coordinatorToken={coordinatorToken || undefined}
              onRefreshDashboard={() => {
                if (selectedAssessmentId) {
                  loadAssessmentData(selectedAssessmentId);
                }
              }}
            />
          )}

          {/* ===================================================================== */}
          {/* TAB 4: PARTICIPANTS & ATTEMPTS MANAGEMENT (Top-Level View)            */}
          {/* ===================================================================== */}
          {activeTab === 'PARTICIPANTS' && (
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-center space-x-3.5">
                    <EvalixLogo size="md" variant="emblem" shape="rounded" bordered />
                    <div>
                      <h2 className="text-lg font-black text-slate-900 tracking-tight">
                        Candidate Attempt Management
                      </h2>
                      <p className="text-xs text-slate-500">
                        Audit student attempts, view live progress, inspect telemetry, or reset/delete candidate attempts within your authorized scope.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2">
                    <select
                      value={attemptStatusFilter}
                      onChange={(e) => setAttemptStatusFilter(e.target.value as any)}
                      className="px-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none cursor-pointer"
                    >
                      <option value="ALL">All Attempt Statuses</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="SUBMITTED">Submitted</option>
                      <option value="EXPIRED">Expired</option>
                      <option value="TERMINATED">Terminated</option>
                    </select>

                    <button
                      onClick={handleManualRefresh}
                      className="p-1.5 text-slate-500 hover:text-[#003366] hover:bg-slate-100 rounded-xl transition border border-slate-200 cursor-pointer"
                      title="Refresh candidate roster"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Bulk Action Ribbon (Phase 6) */}
                {selectedAttemptIds.length > 0 && (
                  <div className="flex items-center justify-between bg-red-50/90 border border-red-200 p-3.5 rounded-2xl animate-in fade-in duration-100 shadow-2xs">
                    <div className="flex items-center space-x-2 text-xs">
                      <span className="font-black text-[#C8102E]">
                        {selectedAttemptIds.length} candidate attempt(s) selected
                      </span>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedAttemptIds([])}
                        className="font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        Deselect All
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAttemptForAction(null);
                        setIsAttemptDeleteModalOpen(true);
                      }}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-2xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Selected Attempts</span>
                    </button>
                  </div>
                )}

                {/* Dynamic Cohort Filters (Phase 5) */}
                <AudienceFilterBar
                  values={attemptCohortFilter}
                  onChange={setAttemptCohortFilter}
                  data={attemptsList}
                  departmentsList={[...ASSESSMENT_DEPARTMENTS]}
                  totalFilteredCount={filteredAttempts.length}
                  totalCount={attemptsList.length}
                  compact
                />

                {/* Download Assessment Results Action Bar (Filtered & Overall) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-2xl">
                  <div className="flex items-center space-x-2 text-xs">
                    <FileSpreadsheet className="w-4 h-4 text-[#003366]" />
                    <span className="font-bold text-slate-700">Export Results:</span>
                    <span className="text-slate-400">|</span>
                    <span className="text-slate-500 font-mono text-[11px]">
                      Filtered: <strong className="text-slate-800">{filteredAttempts.length}</strong> / Total: <strong className="text-slate-800">{attemptsList.length}</strong>
                    </span>
                  </div>

                  <div className="flex items-center flex-wrap gap-2">
                    {/* A. Download Filtered Results */}
                    <div className="inline-flex rounded-xl shadow-2xs">
                      <button
                        type="button"
                        onClick={() => handleExportAttempts('FILTERED', 'excel')}
                        disabled={isExportingFiltered || isExportingOverall || filteredAttempts.length === 0}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-bold rounded-l-xl border border-r-0 border-blue-200 bg-white hover:bg-blue-50 text-[#003366] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Download matching candidate records as Excel spreadsheet"
                      >
                        {isExportingFiltered ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>Download Filtered Results ({filteredAttempts.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportAttempts('FILTERED', 'csv')}
                        disabled={isExportingFiltered || isExportingOverall || filteredAttempts.length === 0}
                        className="px-2.5 py-1.5 text-[11px] font-bold rounded-r-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100 text-[#003366] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Download Filtered Results as CSV"
                      >
                        CSV
                      </button>
                    </div>

                    {/* B. Download Overall Results */}
                    <div className="inline-flex rounded-xl shadow-2xs">
                      <button
                        type="button"
                        onClick={() => handleExportAttempts('OVERALL', 'excel')}
                        disabled={isExportingFiltered || isExportingOverall || attemptsList.length === 0}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-bold rounded-l-xl border border-r-0 border-slate-300 bg-slate-800 hover:bg-slate-900 text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Download all candidate records across all cohorts as Excel spreadsheet"
                      >
                        {isExportingOverall ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-white" />
                        ) : (
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span>Download Overall Results ({attemptsList.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportAttempts('OVERALL', 'csv')}
                        disabled={isExportingFiltered || isExportingOverall || attemptsList.length === 0}
                        className="px-2.5 py-1.5 text-[11px] font-bold rounded-r-xl border border-slate-300 bg-slate-700 hover:bg-slate-800 text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Download Overall Results as CSV"
                      >
                        CSV
                      </button>
                    </div>
                  </div>
                </div>

                {/* Export Feedback Notice */}
                {exportNotice && (
                  <div
                    className={`p-3 rounded-xl text-xs font-semibold flex items-center justify-between animate-in fade-in duration-150 ${
                      exportNotice.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-red-50 text-red-800 border border-red-200'
                    }`}
                  >
                    <span>{exportNotice.message}</span>
                    <button
                      type="button"
                      onClick={() => setExportNotice(null)}
                      className="p-1 hover:opacity-75 transition cursor-pointer"
                      aria-label="Dismiss export notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Attempt Records Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        {/* Checkbox Header */}
                        <th className="py-3 px-3 w-10 text-center">
                          <button
                            type="button"
                            onClick={toggleSelectAllVisible}
                            className="p-1 text-slate-400 hover:text-[#003366] transition inline-flex items-center justify-center cursor-pointer"
                            title={
                              filteredAttempts.length > 0 && filteredAttempts.every((a) => selectedAttemptIds.includes(a.id))
                                ? 'Deselect all visible'
                                : 'Select all visible'
                            }
                          >
                            {filteredAttempts.length > 0 && filteredAttempts.every((a) => selectedAttemptIds.includes(a.id)) ? (
                              <CheckSquare className="w-4 h-4 text-[#003366]" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300" />
                            )}
                          </button>
                        </th>
                        <th className="py-3 px-4 font-bold">Candidate Identity</th>
                        <th className="py-3 px-4 font-bold">Status</th>
                        <th className="py-3 px-4 font-bold">Progress</th>
                        <th className="py-3 px-4 font-bold">Session Timing</th>
                        <th className="py-3 px-4 font-bold">Score</th>
                        <th className="py-3 px-4 font-bold text-right">Inspect & Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAttempts.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-400">
                            No candidate attempts found matching criteria for this assessment.
                          </td>
                        </tr>
                      ) : (
                        filteredAttempts.map((att) => {
                          const isSelected = selectedAttemptIds.includes(att.id);
                          const totalQ =
                            (att.total_questions && att.total_questions > 0 ? att.total_questions : null) ??
                            (att.total_questions_count && att.total_questions_count > 0 ? att.total_questions_count : null) ??
                            (authoritativeTotalQuestions > 0 ? authoritativeTotalQuestions : null) ??
                            (currentAssessment?.total_questions_count && currentAssessment.total_questions_count > 0 ? currentAssessment.total_questions_count : null) ??
                            null;
                          const answeredQ = att.answered_count ?? 0;
                          const pct = totalQ && totalQ > 0 ? Math.min(100, Math.round((answeredQ * 100) / totalQ)) : 0;

                          return (
                            <tr key={att.id} className={`hover:bg-slate-50/80 transition ${isSelected ? 'bg-red-50/40' : ''}`}>
                              {/* Row Checkbox */}
                              <td className="py-3 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleSelectAttempt(att.id)}
                                  className="p-1 text-slate-400 hover:text-[#003366] transition inline-flex items-center justify-center cursor-pointer"
                                >
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4 text-[#C8102E]" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-300" />
                                  )}
                                </button>
                              </td>

                              <td className="py-3.5 px-4">
                                <span className="font-bold text-slate-900 block">{att.student_name}</span>
                                <span className="text-[10px] text-slate-500 font-mono">
                                  {att.roll_number} {att.department ? `• ${att.department}` : ''} {att.section ? `• Sec ${att.section}` : ''}
                                </span>
                              </td>

                              <td className="py-3.5 px-4">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  att.status === 'IN_PROGRESS'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                                    : att.status === 'SUBMITTED'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : att.status === 'TERMINATED'
                                    ? 'bg-red-50 text-[#C8102E] border border-red-200 font-black'
                                    : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {att.status}
                                </span>
                              </td>

                              {/* Authoritative Progress Column (Phase 1) */}
                              <td className="py-3.5 px-4">
                                <div className="flex items-center space-x-2">
                                  <span className="font-mono font-bold text-slate-800">
                                    {answeredQ} / {totalQ !== null ? totalQ : '—'}
                                  </span>
                                  <div className="w-16 bg-slate-100 border border-slate-200 rounded-full h-1.5 overflow-hidden">
                                    <div
                                      className="bg-[#C8102E] h-1.5 rounded-full transition-all duration-300"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                <div>Started: {att.started_at ? new Date(att.started_at).toLocaleTimeString() : '—'}</div>
                                {att.submitted_at && (
                                  <div className="text-[10px] text-slate-400">
                                    Submitted: {new Date(att.submitted_at).toLocaleTimeString()}
                                  </div>
                                )}
                              </td>

                              <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                                {att.score !== null && att.score !== undefined ? `${att.score} pts` : '—'}
                              </td>

                              <td className="py-3.5 px-4 text-right">
                                <div className="flex items-center justify-end space-x-1.5">
                                  <button
                                    onClick={() => setInspectAttempt(att)}
                                    className="p-1.5 text-slate-500 hover:text-[#003366] hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                    title="Inspect candidate attempt details"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    onClick={() => {
                                      setSelectedAttemptForAction(att);
                                      setSelectedAttemptIds([]);
                                      setIsAttemptDeleteModalOpen(true);
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-[#C8102E] hover:bg-red-50 rounded-lg transition cursor-pointer"
                                    title="Reset or delete student attempt"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 5: RESULTS & ANALYTICS WORKSPACE                                  */}
          {/* ===================================================================== */}
          {activeTab === 'RESULTS' && (
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-3xl border border-[#E2E8F0] shadow-2xs space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-center space-x-3.5">
                    <EvalixLogo size="md" variant="emblem" shape="rounded" bordered />
                    <div>
                      <h2 className="text-lg font-black text-slate-900 tracking-tight">
                        Results & Analytics Hub
                      </h2>
                      <p className="text-xs text-slate-500">
                        Authoritative student rankings, performance distributions, and examination reports.
                      </p>
                    </div>
                  </div>

                  {currentAssessment && (
                    <button
                      onClick={() => navigate(`/coordinator/assessment-report/${currentAssessment.id}`)}
                      className="inline-flex items-center space-x-2 px-4 py-2 bg-[#003366] hover:bg-[#002244] text-white text-xs font-bold rounded-xl transition shadow-2xs cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Open Full Institutional Report</span>
                    </button>
                  )}
                </div>

                {/* Scoreboard Preview */}
                {liveSnapshot?.scoreboard && liveSnapshot.scoreboard.length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Top Candidate Standings
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="min-w-[580px] w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-4 font-bold">Rank</th>
                            <th className="py-2.5 px-4 font-bold">Candidate</th>
                            <th className="py-2.5 px-4 font-bold">Department & Section</th>
                            <th className="py-2.5 px-4 font-bold font-mono">Score</th>
                            <th className="py-2.5 px-4 font-bold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {liveSnapshot.scoreboard.slice(0, 10).map((sb: any) => (
                            <tr key={sb.rank} className="hover:bg-slate-50 transition">
                              <td className="py-2.5 px-4 font-bold text-[#003366]">#{sb.rank}</td>
                              <td className="py-2.5 px-4 font-sans font-bold text-slate-900">{sb.student_name}</td>
                              <td className="py-2.5 px-4 font-sans text-slate-600">
                                {sb.department || 'N/A'} {sb.section ? `• Sec ${sb.section}` : ''}
                              </td>
                              <td className="py-2.5 px-4 font-bold text-[#C8102E]">{formatMarks(sb.score)} pts</td>
                              <td className="py-2.5 px-4 font-sans">
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                  {sb.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12 text-slate-400 text-xs">
                    No finalized candidate results yet. Results will populate as candidates submit their examinations.
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ========================================================================= */}
      {/* GLOBAL MODALS                                                             */}
      {/* ========================================================================= */}

      {/* Coordinator Attempt Delete / Reset Modal (Single & Bulk) */}
      {isAttemptDeleteModalOpen && currentAssessment && (
        <AttemptDeleteModal
          isOpen={isAttemptDeleteModalOpen}
          onClose={() => {
            setIsAttemptDeleteModalOpen(false);
            setSelectedAttemptForAction(null);
          }}
          assessmentId={currentAssessment.id}
          assessmentTitle={currentAssessment.title}
          attemptIds={
            selectedAttemptIds.length > 0
              ? selectedAttemptIds
              : selectedAttemptForAction
              ? [selectedAttemptForAction.id]
              : []
          }
          attempts={
            selectedAttemptIds.length > 0
              ? attemptsList.filter((att) => selectedAttemptIds.includes(att.id))
              : selectedAttemptForAction
              ? [{
                  id: selectedAttemptForAction.id,
                  student_name: selectedAttemptForAction.student_name,
                  roll_number: selectedAttemptForAction.roll_number,
                  score: selectedAttemptForAction.score,
                  status: selectedAttemptForAction.status,
                }]
              : []
          }
          onSuccess={(count, message) => {
            setIsAttemptDeleteModalOpen(false);
            setSelectedAttemptForAction(null);
            setSelectedAttemptIds([]);
            setActionSuccessNotice(message || `Attempt action successfully applied for ${count} candidate(s).`);
            if (currentAssessment.id) {
              loadAssessmentData(currentAssessment.id, false);
            }
          }}
        />
      )}

      {/* Individual Candidate Attempt Inspection Modal */}
      {inspectAttempt && (
        <StudentAttemptInspectionModal
          isOpen={Boolean(inspectAttempt)}
          onClose={() => setInspectAttempt(null)}
          attemptId={inspectAttempt.id}
          coordinatorToken={coordinatorToken || undefined}
          answersReleased={currentAssessment?.status === 'CLOSED'}
          assessmentStatus={currentAssessment?.status}
          fallbackCandidate={inspectAttempt}
        />
      )}

      {/* Early Close Examination Modal */}
      {isEarlyCloseModalOpen && currentAssessment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center space-x-3 text-[#C8102E]">
              <div className="p-2.5 bg-red-50 rounded-2xl border border-red-200">
                <Lock className="w-5 h-5 text-[#C8102E]" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Close Examination Early</h3>
                <p className="text-xs text-slate-500">Scheduled session conclusion</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Closing early will immediately clamp the assessment window. Active candidates will have their deadlines elapsed,
              and lingering attempts will be finalized automatically.
            </p>

            <form onSubmit={handleEarlyCloseSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Reason for Early Closure (Audited)
                </label>
                <textarea
                  required
                  rows={3}
                  value={earlyCloseReason}
                  onChange={(e) => setEarlyCloseReason(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#C8102E] focus:ring-1 focus:ring-[#C8102E] focus:bg-white transition"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEarlyCloseModalOpen(false)}
                  disabled={closingLoading}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closingLoading}
                  className="px-4 py-2 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-2xs flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {closingLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Early Closure</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Question Responses Investigation Modal */}
      {investigatingQuestion && currentAssessment && (
        <QuestionResponsesModal
          isOpen={Boolean(investigatingQuestion)}
          onClose={() => setInvestigatingQuestion(null)}
          assessmentId={currentAssessment.id}
          questionId={investigatingQuestion.id}
          questionNumber={investigatingQuestion.num}
          questionText={investigatingQuestion.prompt}
          questionType={investigatingQuestion.type}
          points={investigatingQuestion.points}
          initialTab={investigatingQuestion.initialTab || 'CORRECT'}
          coordinatorToken={coordinatorToken || undefined}
          answersReleased={true}
          filterOptionId={investigatingQuestion.filterOptionId}
          filterOptionText={investigatingQuestion.filterOptionText}
        />
      )}

      {/* Assessment Reopen Modal (Coordinator Authorization) */}
      {isReopenModalOpen && currentAssessment && (
        <AssessmentReopenModal
          isOpen={isReopenModalOpen}
          onClose={() => setIsReopenModalOpen(false)}
          assessment={currentAssessment}
          coordinatorToken={coordinatorToken}
          onSuccess={(result) => {
            setActionSuccessNotice(
              result?.message || `Assessment "${currentAssessment?.title}" successfully reopened and published.`
            );
            if (currentAssessment.id) {
              loadAssessmentData(currentAssessment.id, true);
            }
          }}
        />
      )}

      {/* Global Sign Out Modal */}
      <LogoutConfirmationModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirm={handleConfirmSignOut}
      />
    </div>
  );
}

export default CoordinatorAssessmentDashboard;
