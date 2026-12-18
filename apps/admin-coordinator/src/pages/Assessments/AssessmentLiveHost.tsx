import { useEffect, useState, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Radio,
  Wifi,
  WifiOff,
  Users,
  PlayCircle,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Search,
  ArrowLeft,
  RefreshCw,
  Lock,
  Unlock,
  Zap,
  BarChart2,
  Trophy,
  Filter,
  Check,
  Hourglass,
  LogOut,
  LayoutGrid,
  Download,
  Eye,
  FileSpreadsheet,
  X,
  ChevronRight,
  ArrowUpDown,
  ChevronLeft,
} from 'lucide-react';
import {
  assessmentService,
  ASSESSMENT_DEPARTMENTS,
  supabase,
  formatElapsedTime,
  formatMarks,
  generateQuestionAnalyticsCsv,
  generateLeaderboardCsv,
  generateOptionDistributionCsv,
  generateIndividualStudentPerformanceCsv,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  type AssessmentLiveHostSnapshot,
  type AssessmentLiveEvent,
  type StudentAssessmentDetailedReport,
  EvalixLogo,
} from '@kits-eos/shared';
import { AudienceFilterBar, type AudienceFilterValues } from '../../components/assessments/AudienceFilterBar';
import {
  getCoordinatorSessionToken,
  getCoordinatorSession,
  signOutCoordinator,
} from '../../utils/coordinatorSession';
import { LogoutConfirmationModal } from '../../components/ui/LogoutConfirmationModal';
import { KahootPodium } from '../../components/assessments/KahootPodium';
import { StatusDistributionDonut } from '../../components/assessments/AssessmentCharts';
import { QuestionResponsesModal } from '../../components/assessments/QuestionResponsesModal';

export function AssessmentLiveHost() {
  const { assessmentId: routeAssessmentId } = useParams<{ assessmentId?: string }>();
  const navigate = useNavigate();

  // Coordinator Session resolution
  const coordSession = getCoordinatorSession();
  const coordinatorToken = getCoordinatorSessionToken();
  const isCoordinator = coordSession?.coordinator?.coordinator_type === 'ASSESSMENT_COORDINATOR' ||
    (coordSession?.coordinator as any)?.coordinator_type === 'FACULTY' ||
    (coordSession?.coordinator as any)?.coordinator_type === 'ORGANIZER';

  // Resolved active assessmentId
  const initialId = routeAssessmentId || (coordSession?.coordinator as any)?.assigned_assessment?.id || '';
  const [assessmentId, setAssessmentId] = useState<string>(initialId);

  // Unassigned State
  const [isUnassigned, setIsUnassigned] = useState(false);
  const [unassignedMessage, setUnassignedMessage] = useState<string>('');

  // Telemetry Snapshot & Loading State
  const [snapshot, setSnapshot] = useState<AssessmentLiveHostSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Realtime Connection State
  const [connectionState, setConnectionState] = useState<'CONNECTED' | 'RECONNECTING' | 'OFFLINE'>('CONNECTING' as any);
  const [lastHeartbeat, setLastHeartbeat] = useState<Date>(new Date());

  // Interactive UI State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'IN_PROGRESS' | 'SUBMITTED' | 'TERMINATED' | 'EXPIRED'>('ALL');
  const [cohortFilter, setCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });
  const [activeHostTab, setActiveHostTab] = useState<'PARTICIPANTS' | 'ACTIVITY' | 'QUESTIONS' | 'SCOREBOARD'>('PARTICIPANTS');

  // Early Closure Modal State
  const [isEarlyCloseModalOpen, setIsEarlyCloseModalOpen] = useState(false);
  const [earlyCloseReason, setEarlyCloseReason] = useState('Scheduled examination session concluded by host coordinator');
  const [closingLoading, setClosingLoading] = useState(false);
  const [closeSuccessNotice, setCloseSuccessNotice] = useState<string | null>(null);

  // Sign out confirmation modal state
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  // Response details investigation modal state
  const [investigatingQuestion, setInvestigatingQuestion] = useState<{
    id: string;
    num: number;
    prompt: string;
    points: number;
    type: string;
    initialTab?: 'CORRECT' | 'WRONG' | 'SKIPPED';
  } | null>(null);

  // Individual Student Performance Detailed Report modal state
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [studentReport, setStudentReport] = useState<StudentAssessmentDetailedReport | null>(null);
  const [studentReportLoading, setStudentReportLoading] = useState(false);

  // Export dropdown state
  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);

  // Helper: Trigger CSV Download
  const downloadCsvFile = (csvContent: string, fileName: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleOpenQuestionInvestigation = (
    q: any,
    num: number,
    initialTab: 'CORRECT' | 'WRONG' | 'SKIPPED' = 'CORRECT'
  ) => {
    if (!assessmentId) return;
    setInvestigatingQuestion({
      id: q.question_id,
      num,
      prompt: q.question_text,
      points: q.points,
      type: q.question_type,
      initialTab,
    });
  };

  const handleOpenStudentReport = async (attemptId: string) => {
    setSelectedAttemptId(attemptId);
    setStudentReportLoading(true);
    try {
      const res = await assessmentService.getStudentAssessmentDetailedReport(
        attemptId,
        coordinatorToken || undefined
      );
      if (res.data) {
        setStudentReport(res.data);
      }
    } catch (err) {
      console.error('Failed to load student performance report:', err);
    } finally {
      setStudentReportLoading(false);
    }
  };

  const handleExportQuestionAnalytics = () => {
    if (!snapshot) return;
    const reportData: any = {
      assessment: snapshot.assessment,
      summary: {
        completed_attempts: snapshot.overview.submitted_count + snapshot.overview.expired_count,
      },
      questions: snapshot.question_progress.map((qp, idx) => ({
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
    downloadCsvFile(csv, `Question_Analytics_${snapshot.assessment?.title || 'Assessment'}.csv`);
  };

  const handleExportLeaderboard = () => {
    if (!snapshot) return;
    const entries = (snapshot.scoreboard || []).map((sb) => ({
      rank: sb.rank,
      student_name: sb.student_name,
      score: sb.score,
      question_score: sb.question_score,
      strike_count: (sb as any).strike_count ?? 0,
      is_tied: (sb as any).is_tied ?? false,
    }));
    const csv = generateLeaderboardCsv(entries, snapshot.assessment?.title || 'Assessment');
    downloadCsvFile(csv, `Leaderboard_${snapshot.assessment?.title || 'Assessment'}.csv`);
  };

  const handleExportOptionDistribution = () => {
    if (!snapshot) return;
    const reportData: any = {
      assessment: snapshot.assessment,
      questions: snapshot.question_progress.map((qp, idx) => ({
        question_number: idx + 1,
        question_text: qp.question_text,
        total_responses: qp.answered_count,
        options_breakdown: qp.options_distribution ?? [],
      })),
    };
    const csv = generateOptionDistributionCsv(reportData);
    downloadCsvFile(csv, `Option_Distribution_${snapshot.assessment?.title || 'Assessment'}.csv`);
  };

  const handleExportIndividualStudentReport = () => {
    if (!studentReport) return;
    const csv = generateIndividualStudentPerformanceCsv(studentReport);
    downloadCsvFile(csv, `Candidate_Report_${studentReport.roll_number || studentReport.student_name}.csv`);
  };

  const channelRef = useRef<any>(null);
  const reconnectTimeoutRef = useRef<any>(null);
  const debounceFetchRef = useRef<any>(null);

  // 1. Authoritative Assessment Discovery (Resolves assignment if routeParam is empty)
  useEffect(() => {
    let isCancelled = false;

    const resolveAssessmentId = async () => {
      if (routeAssessmentId) {
        setAssessmentId(routeAssessmentId);
        return;
      }

      // Check if session has multiple assessment assignments; if so, send to selection screen
      const sessionAssessments = coordSession?.assigned_assessments || [];
      if (sessionAssessments.length > 1) {
        navigate('/coordinator/select', { replace: true });
        return;
      }

      if (sessionAssessments.length === 1 && sessionAssessments[0]?.id) {
        setAssessmentId(sessionAssessments[0].id);
        return;
      }

      if ((coordSession?.coordinator as any)?.assigned_assessment?.id) {
        setAssessmentId((coordSession?.coordinator as any).assigned_assessment.id);
        return;
      }

      // Query coordinator assigned assessment via secure RPC
      if (coordinatorToken) {
        setLoading(true);
        setError(null);
        try {
          const { data, error: err } = await assessmentService.getAssignedAssessment(coordinatorToken);
          if (isCancelled) return;

          if (err) {
            setError(err.message || 'Unable to verify coordinator assessment assignment.');
            setLoading(false);
            return;
          }

          if (data?.success) {
            if (data.assigned && data.assessment?.id) {
              setAssessmentId(data.assessment.id);
            } else {
              // If coordinator is primarily an Event Coordinator or has dual duties, redirect to selection or event operations
              if (
                coordSession?.coordinator?.coordinator_type !== 'ASSESSMENT_COORDINATOR' ||
                (coordSession?.assignments && coordSession.assignments.length > 0)
              ) {
                navigate('/coordinator/select', { replace: true });
                return;
              }
              setIsUnassigned(true);
              setUnassignedMessage(
                data.message || 'Your coordinator account is active, but is not currently assigned to an examination.'
              );
              setLoading(false);
            }
          } else {
            setError(data?.message || 'Authentication error verifying coordinator assignment.');
            setLoading(false);
          }
        } catch (fetchErr: any) {
          if (isCancelled) return;
          setError(fetchErr.message || 'Network error verifying coordinator assignment.');
          setLoading(false);
        }
      } else {
        // Neither route param nor coordinator token
        setError('No assessment specified. Please select an assessment from the administration portal.');
        setLoading(false);
      }
    };

    resolveAssessmentId();

    return () => {
      isCancelled = true;
    };
  }, [routeAssessmentId, coordinatorToken]);

  // Master safety timeout (10 seconds) to ensure the loading state NEVER hangs indefinitely
  useEffect(() => {
    if (!loading || snapshot) return;
    const fallbackTimer = setTimeout(() => {
      setLoading(false);
      setError((prev) => prev || 'Connection to examination telemetry timed out. Please verify coordinator authorization and network connectivity.');
    }, 10000);
    return () => clearTimeout(fallbackTimer);
  }, [loading, snapshot]);

  // 2. Fetch Authoritative Live Host Snapshot with Timeout Safety
  const fetchSnapshot = async (targetId: string, showSpinner = false) => {
    if (!targetId) {
      setLoading(false);
      return;
    }
    if (showSpinner) setLoading(true);
    setError(null);

    // 12-second timeout guard to ensure the loading spinner NEVER hangs indefinitely
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Live host telemetry request timed out. Please check your network and retry.')), 12000);
    });

    try {
      const fetchPromise = assessmentService.getLiveHostSnapshot(
        targetId,
        coordinatorToken || undefined
      );

      const res: any = await Promise.race([fetchPromise, timeoutPromise]);
      const { data, error: err } = res;

      if (err) throw err;
      if (data) {
        setSnapshot(data as AssessmentLiveHostSnapshot);
        setLastHeartbeat(new Date());
        setConnectionState('CONNECTED');
      } else {
        throw new Error('Received empty response from examination telemetry service.');
      }
    } catch (err: any) {
      console.error('Failed to load assessment live host snapshot:', err);
      setError(err.message || 'Unable to load live host data. Check authorization.');
      setConnectionState('OFFLINE');
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  // 3. Setup Realtime Subscription and Reconciliation
  useEffect(() => {
    if (!assessmentId) return;

    fetchSnapshot(assessmentId, true);

    // Clean up previous subscription if any
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    // Subscribe to PostgreSQL Realtime events
    const channelName = `assessment-host-${assessmentId}-${Date.now()}`;
    const channel = supabase.channel(channelName);
    channelRef.current = channel;

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'assessment_live_events',
          filter: `assessment_id=eq.${assessmentId}`,
        },
        (payload) => {
          const newEvent = payload.new as AssessmentLiveEvent;
          setSnapshot((prev) => {
            if (!prev) return prev;
            const currentList = prev.recent_activity || (prev as any).recent_events || [];
            return {
              ...prev,
              recent_activity: [newEvent, ...currentList.slice(0, 49)],
            };
          });

          // Opportunistic reconciliation on stateful events
          if (
            newEvent.event_type === 'ATTEMPT_STARTED' ||
            newEvent.event_type === 'ATTEMPT_SUBMITTED' ||
            newEvent.event_type === 'ATTEMPT_TERMINATED' ||
            newEvent.event_type === 'STRIKE_RECORDED' ||
            newEvent.event_type === 'ASSESSMENT_CLOSED' ||
            newEvent.event_type === 'ASSESSMENT_REOPENED'
          ) {
            fetchSnapshot(assessmentId, false);
          } else if (newEvent.event_type === 'ANSWER_SAVED') {
            if (debounceFetchRef.current) clearTimeout(debounceFetchRef.current);
            debounceFetchRef.current = setTimeout(() => {
              fetchSnapshot(assessmentId, false);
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
            fetchSnapshot(assessmentId, false);
          }, 4000);
        }
      });

    // 15-second heartbeat telemetry poll
    const pollInterval = setInterval(() => {
      fetchSnapshot(assessmentId, false);
    }, 15000);

    const handleOnline = () => {
      setConnectionState('RECONNECTING');
      fetchSnapshot(assessmentId, false);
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
    };
  }, [assessmentId]);

  // Handle Early Close Assessment
  const handleEarlyCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessmentId) return;

    setClosingLoading(true);
    try {
      const { error: err } = await assessmentService.closeAssessmentEarly(
        assessmentId,
        coordinatorToken || undefined,
        earlyCloseReason.trim()
      );

      if (err) throw err;
      setIsEarlyCloseModalOpen(false);
      setCloseSuccessNotice('Assessment successfully closed early. Active attempts have been finalized.');
      await fetchSnapshot(assessmentId, true);
    } catch (err: any) {
      console.error('Failed to close assessment early:', err);
      alert(err.message || 'Failed to close assessment early.');
    } finally {
      setClosingLoading(false);
    }
  };

  // Sign out coordinator safely with session invalidation and Realtime channel teardown
  const handleConfirmSignOut = async () => {
    setIsLogoutModalOpen(false);
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
    }
    await signOutCoordinator(navigate);
  };

  // Filtered Participants
  const filteredParticipants = useMemo(() => {
    if (!snapshot?.participants || !Array.isArray(snapshot.participants)) return [];
    return snapshot.participants.filter((p) => {
      const sQuery = searchQuery.trim().toLowerCase();
      const matchesSearch =
        sQuery === '' ||
        (p.student_name || '').toLowerCase().includes(sQuery) ||
        (p.roll_number || '').toLowerCase().includes(sQuery) ||
        (p.department || '').toLowerCase().includes(sQuery) ||
        (p.section || '').toLowerCase().includes(sQuery) ||
        ((p as any).college_name || p.college || '').toLowerCase().includes(sQuery);

      const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;
      const matchesDept = matchesCohortDepartment(p.department, cohortFilter.department);
      const matchesYear = matchesCohortYear(
        (p as any).academic_year ?? p.year_of_study,
        cohortFilter.year
      );
      const matchesSec = matchesCohortSection(p.section, cohortFilter.section);

      return matchesSearch && matchesStatus && matchesDept && matchesYear && matchesSec;
    });
  }, [snapshot?.participants, searchQuery, statusFilter, cohortFilter]);

  // Participant Table Sorting & Pagination State
  const [participantSortField, setParticipantSortField] = useState<'CANDIDATE' | 'STATUS' | 'PROGRESS' | 'TIME' | 'STRIKES' | 'SCORE'>('PROGRESS');
  const [participantSortDirection, setParticipantSortDirection] = useState<'asc' | 'desc'>('desc');
  const [participantCurrentPage, setParticipantCurrentPage] = useState(1);
  const [participantPageSize, setParticipantPageSize] = useState<number>(25);

  // Reset to page 1 on search or filter change
  useEffect(() => {
    setParticipantCurrentPage(1);
  }, [searchQuery, statusFilter, cohortFilter]);

  const handleSort = (field: 'CANDIDATE' | 'STATUS' | 'PROGRESS' | 'TIME' | 'STRIKES' | 'SCORE') => {
    if (participantSortField === field) {
      setParticipantSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setParticipantSortField(field);
      setParticipantSortDirection(field === 'CANDIDATE' || field === 'STATUS' ? 'asc' : 'desc');
    }
    setParticipantCurrentPage(1);
  };

  const sortedParticipants = useMemo(() => {
    const list = [...filteredParticipants];
    return list.sort((a, b) => {
      let comparison = 0;
      switch (participantSortField) {
        case 'CANDIDATE': {
          const nameA = (a.student_name || '').toLowerCase();
          const nameB = (b.student_name || '').toLowerCase();
          comparison = nameA.localeCompare(nameB);
          if (comparison === 0) {
            comparison = (a.roll_number || '').localeCompare(b.roll_number || '');
          }
          break;
        }
        case 'STATUS': {
          const statusOrder: Record<string, number> = {
            IN_PROGRESS: 1,
            SUBMITTED: 2,
            EXPIRED: 3,
            TERMINATED: 4,
          };
          const orderA = statusOrder[a.status] || 99;
          const orderB = statusOrder[b.status] || 99;
          comparison = orderA - orderB;
          break;
        }
        case 'PROGRESS': {
          const ansA = a.answered_count ?? 0;
          const ansB = b.answered_count ?? 0;
          comparison = ansA - ansB;
          break;
        }
        case 'TIME': {
          const timeA = a.elapsed_seconds ?? 0;
          const timeB = b.elapsed_seconds ?? 0;
          comparison = timeA - timeB;
          break;
        }
        case 'STRIKES': {
          const strikeA = a.strike_count ?? 0;
          const strikeB = b.strike_count ?? 0;
          comparison = strikeA - strikeB;
          break;
        }
        case 'SCORE': {
          const scoreA = Number(a.question_score ?? a.score ?? -1);
          const scoreB = Number(b.question_score ?? b.score ?? -1);
          comparison = scoreA - scoreB;
          break;
        }
        default:
          comparison = 0;
      }
      return participantSortDirection === 'asc' ? comparison : -comparison;
    });
  }, [filteredParticipants, participantSortField, participantSortDirection]);

  // Paginated Slice
  const totalParticipantPages = Math.max(1, Math.ceil(sortedParticipants.length / (participantPageSize === -1 ? sortedParticipants.length || 1 : participantPageSize)));
  const paginatedParticipants = useMemo(() => {
    if (participantPageSize === -1) return sortedParticipants;
    const start = (participantCurrentPage - 1) * participantPageSize;
    return sortedParticipants.slice(start, start + participantPageSize);
  }, [sortedParticipants, participantCurrentPage, participantPageSize]);

  // 1. Error State with Actionable Retry (Prioritized over loading to prevent masking)
  if (error && !snapshot) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-red-200 p-8 rounded-3xl text-center shadow-lg space-y-5">
          <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center text-[#C8102E] mx-auto border border-red-200">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#003366] tracking-tight">Authorization or Connection Error</h2>
            <p className="mt-1 text-xs text-gray-600">{error}</p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              onClick={() => (assessmentId ? fetchSnapshot(assessmentId, true) : window.location.reload())}
              className="flex-1 inline-flex items-center justify-center px-4 py-2.5 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Retry Connection
            </button>
            <button
              onClick={() => navigate(isCoordinator ? '/coordinator/select' : '/admin/assessments')}
              className="flex-1 inline-flex items-center justify-center px-4 py-2.5 border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold rounded-xl transition shadow-sm cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1.5" /> Return
            </button>
            {isCoordinator && (
              <button
                onClick={handleConfirmSignOut}
                className="flex-1 inline-flex items-center justify-center px-4 py-2.5 border border-red-200 text-[#C8102E] hover:bg-red-50 text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 mr-1.5" /> Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. Unassigned State: Coordinator has valid session but no active assessment assigned
  if (isUnassigned && !snapshot) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-gray-200 p-8 rounded-3xl text-center shadow-lg space-y-5">
          <div className="w-14 h-14 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-600 mx-auto border border-amber-200">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#003366] tracking-tight">No Assessment Assigned</h2>
            <p className="mt-1 text-xs text-gray-600">{unassignedMessage}</p>
          </div>

          {coordSession?.coordinator && (
            <div className="bg-gray-50 p-4 rounded-2xl text-xs text-left space-y-2 border border-gray-100">
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">Coordinator:</span>
                <span className="font-bold text-gray-900">{coordSession.coordinator.display_name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">Username:</span>
                <span className="font-mono font-bold text-gray-700">{coordSession.coordinator.username}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">Account Status:</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                  {coordSession.coordinator.status || 'ACTIVE'}
                </span>
              </div>
            </div>
          )}

          <div className="text-[11px] text-gray-500 bg-blue-50/60 p-3 rounded-xl border border-blue-100 text-left">
            Institutional examinations require an administrator to assign your account as the host coordinator. Once assigned, your live monitoring dashboard will activate automatically.
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              onClick={() => navigate('/coordinator/select')}
              className="flex-1 inline-flex items-center justify-center px-4 py-2.5 bg-[#003366] hover:bg-[#002852] text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 mr-1.5" /> All Dashboards
            </button>
            <button
              onClick={() => window.location.reload()}
              className="flex-1 inline-flex items-center justify-center px-4 py-2.5 border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold rounded-xl transition shadow-sm cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Check Assignment
            </button>
            <button
              onClick={handleConfirmSignOut}
              className="flex-1 inline-flex items-center justify-center px-4 py-2.5 border border-red-200 text-[#C8102E] hover:bg-red-50 text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 mr-1.5" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Loading Screen (KITS-EOS Brand Theme: Clean light surface, KITS Red spinner, NO PURPLE)
  if (loading && !snapshot) {
    return (
      <div className="min-h-screen bg-gray-50 p-4 sm:p-6 space-y-6 max-w-7xl mx-auto font-sans" role="status" aria-busy="true">
        {/* Header Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-6 shadow-2xs flex items-center justify-between motion-safe:animate-pulse">
          <div className="flex items-center gap-3">
            <div className="h-9 w-32 bg-gray-200 rounded-xl" />
            <div className="h-5 w-48 bg-gray-100 rounded" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-24 bg-gray-100 rounded-xl" />
            <div className="h-9 w-28 bg-red-100 rounded-xl" />
          </div>
        </div>

        {/* Central Connecting Telemetry Banner */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-8 text-center shadow-2xs space-y-3">
          <div className="relative inline-block">
            <div className="w-12 h-12 rounded-full border-4 border-gray-200 border-t-[#C8102E] animate-spin" />
            <Radio className="w-5 h-5 text-[#003366] absolute inset-0 m-auto animate-pulse" />
          </div>
          <h2 className="text-base font-extrabold text-[#003366] tracking-tight">Initializing Live Host Console...</h2>
          <p className="text-xs text-gray-500 font-mono">Connecting to real-time examination telemetry</p>
        </div>

        {/* Stat Cards Skeleton */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 motion-safe:animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs space-y-2">
              <div className="h-3 w-16 bg-gray-100 rounded" />
              <div className="h-7 w-20 bg-gray-200 rounded-lg" />
            </div>
          ))}
        </div>

        {/* Live Board Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4 motion-safe:animate-pulse">
          <div className="h-4 w-40 bg-gray-200 rounded" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 bg-gray-50 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const assessment = snapshot?.assessment;
  const overview = snapshot?.overview;
  const isClosed = assessment?.status === 'CLOSED';
  const allAttemptsFinalized = overview && overview.started_count > 0 && overview.in_progress_count === 0 && ((overview.submitted_count + overview.terminated_count + overview.expired_count) === overview.started_count);
  const isFinalized = isClosed || Boolean(allAttemptsFinalized);
  const answersReleased = Boolean(overview?.answers_released);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 selection:bg-[#C8102E] selection:text-white">
      {/* Top Live Broadcast Header (Official EVALIX Brand Theme: White surface, Navy typography, Red accents) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-gray-200/90 px-4 sm:px-6 py-3.5 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center space-x-3.5">
            <button
              onClick={() => navigate(isCoordinator ? '/coordinator' : `/admin/assessments/${assessmentId}`)}
              className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition border border-gray-200 cursor-pointer"
              title="Return"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <EvalixLogo size="md" variant="emblem" shape="rounded" bordered />
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-red-50 rounded-xl text-[#C8102E] border border-red-200 shadow-sm">
                <Radio className="w-4 h-4 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                  <h1 className="text-base sm:text-lg font-black tracking-tight text-[#003366]">
                    {assessment?.title || 'Live Examination Console'}
                  </h1>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider inline-flex items-center ${
                      assessment?.status === 'PUBLISHED'
                        ? 'bg-red-50 text-[#C8102E] border border-red-200'
                        : assessment?.status === 'CLOSED'
                        ? 'bg-gray-100 text-gray-700 border border-gray-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {assessment?.status === 'PUBLISHED' ? (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#C8102E] mr-1.5 animate-pulse" />
                        LIVE HOST
                      </>
                    ) : (
                      assessment?.status
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 font-medium">
                  Host: <span className="text-[#003366] font-bold">{assessment?.coordinator_name || 'Administrator'}</span>
                  {assessment?.coordinator_username && (
                    <span className="text-gray-400 font-normal"> (@{assessment.coordinator_username})</span>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Connection Indicator & Actions */}
          <div className="flex items-center space-x-2.5 justify-end flex-wrap gap-y-2">
            {/* Realtime Connection Badge */}
            <div
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold border transition ${
                connectionState === 'CONNECTED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : connectionState === 'RECONNECTING'
                  ? 'bg-amber-50 text-amber-700 border-amber-200 animate-pulse'
                  : 'bg-red-50 text-red-700 border-red-200'
              }`}
            >
              {connectionState === 'CONNECTED' ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Realtime Connected ({lastHeartbeat.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })})</span>
                </>
              ) : connectionState === 'RECONNECTING' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                  <span>Reconnecting...</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-red-600" />
                  <span>Offline (Snapshot Mode)</span>
                </>
              )}
            </div>

            <button
              onClick={() => fetchSnapshot(assessmentId, true)}
              className="p-2 text-gray-600 hover:text-[#003366] hover:bg-gray-100 rounded-xl transition border border-gray-200 shadow-sm"
              title="Manual Telemetry Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {isCoordinator && (
              <button
                onClick={() => navigate('/coordinator/select')}
                className="inline-flex items-center px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 shadow-2xs transition cursor-pointer"
                title="All Dashboards & Assignments"
              >
                <LayoutGrid className="w-3.5 h-3.5 mr-1.5 text-[#003366]" />
                <span className="hidden sm:inline">All Dashboards</span>
              </button>
            )}

            {isCoordinator && (
              <button
                onClick={() => setIsLogoutModalOpen(true)}
                className="inline-flex items-center px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-bold text-[#C8102E] shadow-2xs transition cursor-pointer"
                title="Sign Out of Live Host"
              >
                <LogOut className="w-3.5 h-3.5 mr-1.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}

            <button
              onClick={() => {
                if (isCoordinator) {
                  navigate(`/coordinator/assessment-report/${assessmentId}`);
                } else {
                  navigate(`/admin/assessments/${assessmentId}/report`);
                }
              }}
              className="inline-flex items-center px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#003366] text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 border border-blue-200 cursor-pointer"
              title="Post-Assessment Analytics & Report"
            >
              <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Report & Analytics</span>
            </button>

            {/* Quick Export Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsExportDropdownOpen(!isExportDropdownOpen)}
                className="inline-flex items-center px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition space-x-1.5 border border-gray-300 cursor-pointer"
                title="Export Assessment Reports"
              >
                <Download className="w-3.5 h-3.5 text-gray-600" />
                <span>Exports</span>
              </button>

              {isExportDropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-gray-200 py-1.5 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportDropdownOpen(false);
                      handleExportQuestionAnalytics();
                    }}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center space-x-2"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                    <span>Question Analytics (CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportDropdownOpen(false);
                      handleExportLeaderboard();
                    }}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center space-x-2"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-500" />
                    <span>Competition Leaderboard (CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportDropdownOpen(false);
                      handleExportOptionDistribution();
                    }}
                    className="w-full text-left px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center space-x-2"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-purple-600" />
                    <span>Option Distribution (CSV)</span>
                  </button>
                </div>
              )}
            </div>

            {assessment?.status === 'PUBLISHED' && (
              <button
                onClick={() => setIsEarlyCloseModalOpen(true)}
                className="inline-flex items-center px-3.5 py-1.5 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5 border border-[#C8102E]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Close Exam Early</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {closeSuccessNotice && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-center justify-between shadow-sm">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>{closeSuccessNotice}</span>
            </div>
            <button onClick={() => setCloseSuccessNotice(null)} className="font-bold underline text-emerald-700 hover:text-emerald-900">
              Dismiss
            </button>
          </div>
        )}

        {/* 6 Statistic Cards (KITS-EOS Brand Theme: White surfaces, subtle gray borders, navy typography, red accents) */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          {/* Card 1: Eligible */}
          <div className="bg-white border border-gray-200/90 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider flex items-center">
              <Users className="w-3.5 h-3.5 mr-1 text-gray-400" /> Eligible
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">{overview?.total_eligible ?? 0}</p>
            <span className="text-[10px] text-gray-500">Active campus accounts</span>
          </div>

          {/* Card 2: Started (Principal KITS Red brand accent) */}
          <div className="bg-white border border-red-200/80 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-[#C8102E] uppercase tracking-wider flex items-center">
              <PlayCircle className="w-3.5 h-3.5 mr-1 text-[#C8102E]" /> Started
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">{overview?.started_count ?? 0}</p>
            <span className="text-[10px] text-gray-500">Attempts initiated</span>
          </div>

          {/* Card 3: In Progress (Restrained semantic warning) */}
          <div className="bg-white border border-gray-200/90 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider flex items-center">
              <Hourglass className="w-3.5 h-3.5 mr-1 text-amber-500" /> In Progress
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">{overview?.in_progress_count ?? 0}</p>
            <span className="text-[10px] text-gray-500">Actively testing</span>
          </div>

          {/* Card 4: Submitted (Restrained semantic success) */}
          <div className="bg-white border border-gray-200/90 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider flex items-center">
              <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-500" /> Submitted
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">{overview?.submitted_count ?? 0}</p>
            <span className="text-[10px] text-gray-500">Finalized exams</span>
          </div>

          {/* Card 5: Terminated (Restrained semantic danger) */}
          <div className="bg-white border border-gray-200/90 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-red-600 uppercase tracking-wider flex items-center">
              <ShieldAlert className="w-3.5 h-3.5 mr-1 text-red-500" /> Terminated
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">
              {(overview?.terminated_count ?? 0) + (overview?.expired_count ?? 0)}
            </p>
            <span className="text-[10px] text-gray-500">
              {overview?.terminated_count ?? 0} strikes, {overview?.expired_count ?? 0} expired
            </span>
          </div>

          {/* Card 6: Completion (Brand Navy/Slate) */}
          <div className="bg-white border border-gray-200/90 p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-[#003366] uppercase tracking-wider flex items-center">
              <Zap className="w-3.5 h-3.5 mr-1 text-[#003366]" /> Completion
            </span>
            <p className="mt-1 text-2xl font-black text-gray-900">{overview?.completion_rate ?? 0}%</p>
            <span className="text-[10px] text-gray-500">{overview?.not_started_count ?? 0} yet to attempt</span>
          </div>
        </div>

        {/* Live Session Telemetry & Status Distribution Visualizer */}
        {overview && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
              <StatusDistributionDonut
                completed={overview.submitted_count ?? 0}
                inProgress={overview.in_progress_count ?? 0}
                notStarted={overview.not_started_count ?? 0}
                terminated={overview.terminated_count ?? 0}
                expired={overview.expired_count ?? 0}
                totalEligible={overview.total_eligible ?? 0}
                title="Candidate Participation & Live Status"
                subtitle="Real-time proportion of submitted, active, and pending examination sessions"
              />
            </div>
            <div className="lg:col-span-5 bg-white border border-gray-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <h3 className="text-sm font-bold text-[#003366] uppercase tracking-wider">Turnout & Completion Metrics</h3>
                  <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {overview.completion_rate ?? 0}% Completed
                  </span>
                </div>
                <p className="text-[11px] text-gray-500">Live examination progress against total eligible campus enrollment</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                  <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block">Turnout Rate</span>
                  <span className="text-xl font-black text-gray-900 font-mono">
                    {overview.total_eligible > 0
                      ? `${Math.round(((overview.started_count ?? 0) * 100) / overview.total_eligible)}%`
                      : '0%'}
                  </span>
                  <span className="text-[10px] text-gray-500 block mt-0.5">
                    {overview.started_count ?? 0} of {overview.total_eligible ?? 0} active
                  </span>
                </div>
                <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                  <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block">Submitted</span>
                  <span className="text-xl font-black text-emerald-700 font-mono">
                    {overview.submitted_count ?? 0}
                  </span>
                  <span className="text-[10px] text-gray-500 block mt-0.5">
                    {overview.in_progress_count ?? 0} currently testing
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100">
                <div className="flex justify-between text-xs font-semibold mb-1.5">
                  <span className="text-[#003366] font-bold">Overall Session Completion</span>
                  <span className="font-mono text-gray-700 font-bold">{overview.completion_rate ?? 0}%</span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-[#003366] h-2.5 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, overview.completion_rate ?? 0))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Examination Concluded Finalized Banner */}
        {isClosed && (
          <div className="bg-gradient-to-r from-amber-500 via-yellow-600 to-amber-600 text-white p-4 rounded-2xl shadow-sm border border-amber-400 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-white/20 rounded-xl backdrop-blur-xs">
                <Trophy className="w-5 h-5 text-yellow-100" />
              </div>
              <div>
                <h3 className="text-sm font-black tracking-tight">Examination Concluded — Official Final Results Finalized</h3>
                <p className="text-xs text-amber-100">Ranks and official scores are locked. View the official presentation podium below.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  if (isCoordinator) {
                    navigate(`/coordinator/assessment-report/${assessmentId}`);
                  } else {
                    navigate(`/admin/assessments/${assessmentId}/report`);
                  }
                }}
                className="px-3.5 py-1.5 bg-white text-amber-900 rounded-xl text-xs font-bold hover:bg-amber-50 transition shadow-sm whitespace-nowrap cursor-pointer"
              >
                View Full Report & Exports
              </button>
              {activeHostTab !== 'SCOREBOARD' && (
                <button
                  onClick={() => setActiveHostTab('SCOREBOARD')}
                  className="px-3.5 py-1.5 bg-amber-800 text-white rounded-xl text-xs font-bold hover:bg-amber-900 transition shadow-sm whitespace-nowrap cursor-pointer"
                >
                  View Final Podium
                </button>
              )}
            </div>
          </div>
        )}

        {/* Navigation Tabs Header (Clean, Flat, Professional with Pill Count Badges) */}
        <div className="flex border-b border-gray-200 space-x-1 sm:space-x-3 overflow-x-auto no-scrollbar bg-white px-2 sm:px-4 rounded-2xl shadow-xs">
          {[
            { id: 'PARTICIPANTS', label: 'Live Participants', count: snapshot?.participants?.length ?? 0, icon: Users },
            { id: 'ACTIVITY', label: 'Activity Feed', count: ((snapshot?.recent_activity ?? (snapshot as any)?.recent_events) || []).length, icon: Radio },
            { id: 'QUESTIONS', label: 'Question Progress', count: snapshot?.question_progress?.length ?? 0, icon: BarChart2 },
            { id: 'SCOREBOARD', label: 'Scoreboard & Podium', count: snapshot?.scoreboard?.length ?? 0, icon: Trophy },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeHostTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveHostTab(tab.id as any)}
                className={`py-3.5 px-3 sm:px-4 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E] cursor-pointer ${
                  isActive
                    ? 'border-[#C8102E] text-[#C8102E] bg-red-50/40 rounded-t-lg'
                    : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-[#C8102E]' : 'text-gray-400'}`} />
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    isActive ? 'bg-[#C8102E]/10 text-[#C8102E]' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Live Participant Table */}
        {activeHostTab === 'PARTICIPANTS' && (
          <div className="space-y-4">
            {/* Cohort Filters (Department, Year, Section) */}
            <AudienceFilterBar
              values={cohortFilter}
              onChange={setCohortFilter}
              onReset={() => {
                setCohortFilter({ department: 'ALL', year: 'ALL', section: 'ALL' });
                setSearchQuery('');
                setStatusFilter('ALL');
              }}
              data={snapshot?.participants || []}
              departmentsList={[...ASSESSMENT_DEPARTMENTS]}
              totalFilteredCount={filteredParticipants.length}
              totalCount={snapshot?.participants?.length ?? 0}
              compact
            />

            {/* Search and Filters */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-gray-200 shadow-sm">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Search student name, roll number, or college..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#C8102E] focus:ring-1 focus:ring-[#C8102E] focus:bg-white transition"
                />
              </div>

              <div className="flex items-center space-x-2">
                <Filter className="w-3.5 h-3.5 text-gray-400 ml-1" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:outline-none focus:border-[#C8102E] focus:ring-1 focus:ring-[#C8102E] focus:bg-white transition"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="TERMINATED">Terminated</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 text-gray-500 uppercase text-[10px] tracking-wider border-b border-gray-200">
                    <tr>
                      <th
                        onClick={() => handleSort('CANDIDATE')}
                        className="py-3 px-4 font-bold cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Candidate Name"
                      >
                        <div className="flex items-center space-x-1">
                          <span>Candidate</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'CANDIDATE' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('STATUS')}
                        className="py-3 px-4 font-bold cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Attempt Status"
                      >
                        <div className="flex items-center space-x-1">
                          <span>Status</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'STATUS' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('PROGRESS')}
                        className="py-3 px-4 font-bold cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Questions Answered"
                      >
                        <div className="flex items-center space-x-1">
                          <span>Progress</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'PROGRESS' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('TIME')}
                        className="py-3 px-4 font-bold cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Elapsed Time"
                      >
                        <div className="flex items-center space-x-1">
                          <span>Elapsed Time</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'TIME' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('STRIKES')}
                        className="py-3 px-4 font-bold cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Proctoring Strikes"
                      >
                        <div className="flex items-center space-x-1">
                          <span>Proctoring Strikes</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'STRIKES' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('SCORE')}
                        className="py-3 px-4 font-bold text-right cursor-pointer hover:bg-gray-100 transition select-none group"
                        title="Sort by Score or Rank"
                      >
                        <div className="flex items-center justify-end space-x-1">
                          <span>Score / Rank</span>
                          <ArrowUpDown className={`w-3 h-3 ${participantSortField === 'SCORE' ? 'text-[#C8102E]' : 'text-gray-400 group-hover:text-gray-600'}`} />
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(filteredParticipants?.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-gray-500 text-xs space-y-2">
                          <div>No active participants match the filter criteria.</div>
                          {(searchQuery.trim() !== '' ||
                            statusFilter !== 'ALL' ||
                            cohortFilter.department !== 'ALL' ||
                            cohortFilter.year !== 'ALL' ||
                            cohortFilter.section !== 'ALL') && (
                            <button
                              type="button"
                              onClick={() => {
                                setCohortFilter({ department: 'ALL', year: 'ALL', section: 'ALL' });
                                setSearchQuery('');
                                setStatusFilter('ALL');
                              }}
                              className="inline-flex items-center px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                              Clear Filters
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      paginatedParticipants.map((p) => {
                        const authoritativeTotal =
                          (snapshot?.assessment?.total_questions_count && snapshot.assessment.total_questions_count > 0 ? snapshot.assessment.total_questions_count : null) ??
                          (snapshot?.question_progress?.length && snapshot.question_progress.length > 0 ? snapshot.question_progress.length : null) ??
                          40;

                        const totalQuestions =
                          (p.total_questions && p.total_questions > 0 ? p.total_questions : null) ??
                          ((p as any).total_questions_count && (p as any).total_questions_count > 0 ? (p as any).total_questions_count : null) ??
                          authoritativeTotal;
                        const answeredCount = p.answered_count ?? 0;

                        return (
                          <tr key={p.attempt_id} className="hover:bg-gray-50 transition">
                            <td className="py-3.5 px-4">
                              {answersReleased ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenStudentReport(p.attempt_id)}
                                  className="font-bold text-gray-900 hover:text-kits-red text-left flex items-center space-x-1 group"
                                  title="Click to view candidate performance report"
                                >
                                  <span>{p.student_name}</span>
                                  <ChevronRight className="w-3 h-3 text-gray-400 group-hover:translate-x-0.5 transition-transform" />
                                </button>
                              ) : (
                                <span className="font-bold text-gray-900">{p.student_name}</span>
                              )}
                              <p className="text-[10px] text-gray-500 font-mono">
                                {p.roll_number} {p.department && p.department !== 'N/A' ? `• ${p.department}` : ''} {p.section && p.section !== 'N/A' ? `• Sec ${p.section}` : ''} • {p.college}
                              </p>
                            </td>

                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                  p.status === 'IN_PROGRESS'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                                    : p.status === 'SUBMITTED'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : p.status === 'TERMINATED'
                                    ? 'bg-red-50 text-[#C8102E] border border-red-200 font-black'
                                    : 'bg-gray-100 text-gray-700 border border-gray-200'
                                }`}
                              >
                                {p.status}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="flex items-center space-x-2">
                                <span className="font-mono font-bold text-gray-800">
                                  {answeredCount} / {totalQuestions}
                                </span>
                                <div className="w-16 bg-gray-100 border border-gray-200 rounded-full h-1.5 overflow-hidden">
                                  <div
                                    className="bg-[#C8102E] h-1.5 rounded-full transition-all duration-300"
                                    style={{
                                      width: `${totalQuestions > 0 ? (answeredCount * 100) / totalQuestions : 0}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 font-mono text-gray-600">
                              {formatElapsedTime(p.elapsed_seconds)}
                            </td>

                            <td className="py-3.5 px-4">
                              {p.strike_count > 0 ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    p.strike_count >= 3
                                      ? 'bg-red-50 text-[#C8102E] border border-red-200'
                                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                                  }`}
                                >
                                  <ShieldAlert className="w-3 h-3 mr-1" />
                                  {p.strike_count} / 3 Strikes
                                </span>
                              ) : (
                                <span className="text-gray-400 text-[11px]">0 strikes</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-right">
                              {p.score !== null && p.score !== undefined ? (
                                <div>
                                  <span className="font-bold text-gray-900 text-sm font-mono">{formatMarks(p.question_score ?? p.score)} pts</span>
                                  {p.percentage !== null && (
                                    <p className="text-[10px] text-gray-500">
                                      {formatMarks(p.percentage)}% {p.is_passed ? '• Passed' : '• Below threshold'}
                                    </p>
                                  )}
                                  {p.rank && (
                                    <span className="text-[10px] font-bold text-[#C8102E] uppercase block">
                                      Official Rank {p.rank}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-gray-400 italic">In progress</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pagination Controls */}
            {filteredParticipants.length > 0 && (
              <div className="bg-white px-4 py-3 rounded-2xl border border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-700 shadow-sm">
                <div className="flex items-center space-x-2">
                  <span>
                    Showing <span className="font-bold font-mono text-gray-900">{participantPageSize === -1 ? 1 : Math.min(filteredParticipants.length, (participantCurrentPage - 1) * participantPageSize + 1)}</span> to{' '}
                    <span className="font-bold font-mono text-gray-900">{participantPageSize === -1 ? filteredParticipants.length : Math.min(filteredParticipants.length, participantCurrentPage * participantPageSize)}</span> of{' '}
                    <span className="font-bold font-mono text-gray-900">{filteredParticipants.length}</span> candidates
                  </span>
                  {filteredParticipants.length !== (snapshot?.participants?.length ?? 0) && (
                    <span className="text-gray-400">
                      (filtered from {snapshot?.participants?.length ?? 0} total)
                    </span>
                  )}
                </div>

                <div className="flex items-center space-x-4 flex-wrap gap-y-2">
                  <div className="flex items-center space-x-1.5">
                    <label className="text-gray-500 font-medium">Rows per page:</label>
                    <select
                      value={participantPageSize}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setParticipantPageSize(val);
                        setParticipantCurrentPage(1);
                      }}
                      className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 focus:outline-none focus:border-[#C8102E]"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={-1}>All ({filteredParticipants.length})</option>
                    </select>
                  </div>

                  {participantPageSize !== -1 && (
                    <div className="flex items-center space-x-1">
                      <button
                        type="button"
                        onClick={() => setParticipantCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={participantCurrentPage <= 1}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-gray-700"
                        title="Previous Page"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="px-2 py-1 font-mono font-bold text-gray-800">
                        Page {participantCurrentPage} of {totalParticipantPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setParticipantCurrentPage((prev) => Math.min(totalParticipantPages, prev + 1))}
                        disabled={participantCurrentPage >= totalParticipantPages}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-gray-700"
                        title="Next Page"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Activity Feed */}
        {activeHostTab === 'ACTIVITY' && (
          <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#003366]">
                Real-Time Event Stream (Chronological)
              </h3>
              <span className="text-[11px] text-gray-500">Auto-updates on participant actions</span>
            </div>

            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
              {(() => {
                const activityList: AssessmentLiveEvent[] =
                  (snapshot?.recent_activity ?? (snapshot as any)?.recent_events) || [];
                return activityList.length === 0 ? (
                  <p className="py-12 text-center text-gray-400 text-xs">No activity events recorded yet.</p>
                ) : (
                  activityList.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-start space-x-3 text-xs"
                  >
                    <div className="mt-0.5">
                      {ev.event_type === 'ATTEMPT_STARTED' && <PlayCircle className="w-4 h-4 text-[#C8102E]" />}
                      {ev.event_type === 'ANSWER_SAVED' && <Check className="w-4 h-4 text-emerald-600" />}
                      {ev.event_type === 'ATTEMPT_SUBMITTED' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                      {ev.event_type === 'STRIKE_RECORDED' && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                      {ev.event_type === 'ATTEMPT_TERMINATED' && <ShieldAlert className="w-4 h-4 text-[#C8102E]" />}
                      {ev.event_type === 'ATTEMPT_RESUMED' && <RefreshCw className="w-4 h-4 text-blue-600" />}
                      {ev.event_type === 'ASSESSMENT_CLOSED' && <Lock className="w-4 h-4 text-[#C8102E]" />}
                      {ev.event_type === 'ASSESSMENT_REOPENED' && <Unlock className="w-4 h-4 text-emerald-600" />}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-gray-900">{ev.student_name}</span>
                        <span className="text-[10px] text-gray-400 font-mono">
                          {new Date(ev.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 mt-0.5">{ev.question_context || ev.event_type}</p>
                    </div>
                  </div>
                ))
              );
            })()}
            </div>
          </div>
        )}

        {/* TAB 3: Question Progress & Analytics */}
        {activeHostTab === 'QUESTIONS' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Question Accuracy & Performance Distribution</h3>
                <p className="text-xs text-gray-500">Live candidate responses, difficulty indices, and student response breakdown</p>
              </div>
              <button
                type="button"
                onClick={handleExportQuestionAnalytics}
                className="inline-flex items-center px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition space-x-1 border border-gray-300"
              >
                <Download className="w-3.5 h-3.5 text-gray-500" />
                <span>Export Analytics (CSV)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(snapshot?.question_progress || []).map((qp, idx) => {
                const totalAttempts = qp.total_attempts || 1;
                const answered = qp.answered_count || 0;
                const correct = qp.correct_count ?? 0;
                const wrong = qp.wrong_count ?? 0;
                const skipped = qp.skipped_count ?? Math.max(0, totalAttempts - answered);
                const hasDetailedAnalytics = answersReleased && (qp.correct_count !== null && qp.correct_count !== undefined);

                const correctPct = answered > 0 ? Math.round((correct / answered) * 100) : 0;
                const wrongPct = answered > 0 ? Math.round((wrong / answered) * 100) : 0;

                return (
                  <div
                    key={qp.question_id}
                    className="bg-white border border-gray-200 p-5 rounded-2xl shadow-sm space-y-3.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <span className="w-6 h-6 rounded-lg bg-gray-900 text-white font-bold font-mono text-xs inline-flex items-center justify-center">
                            #{idx + 1}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200">
                            {qp.question_type}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono">
                            {qp.points} {qp.points === 1 ? 'pt' : 'pts'}
                          </span>

                          {/* Difficulty Indicator Pill (Phase 8) */}
                          {hasDetailedAnalytics && qp.difficulty && (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                                qp.difficulty === 'EASY'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : qp.difficulty === 'MODERATE'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : qp.difficulty === 'DIFFICULT'
                                  ? 'bg-red-100 text-red-800 border border-red-300'
                                  : 'bg-gray-100 text-gray-600 border border-gray-300'
                              }`}
                            >
                              {qp.difficulty.replace('_', ' ')}
                            </span>
                          )}
                        </div>

                        {/* View Response Details Button (Phase 5: Only after answers released) */}
                        {answersReleased && (
                          <button
                            type="button"
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1)}
                            className="inline-flex items-center px-2.5 py-1 bg-red-50 hover:bg-red-100 text-[#C8102E] rounded-lg text-xs font-bold transition space-x-1 border border-red-200 cursor-pointer flex-shrink-0"
                            title="Investigate student responses for this question"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Responses</span>
                          </button>
                        )}
                      </div>

                      <p className="text-xs font-semibold text-gray-900 line-clamp-3 leading-relaxed">
                        {qp.question_text}
                      </p>
                    </div>

                    {/* Progress / Accuracy Visualizer */}
                    {hasDetailedAnalytics ? (
                      <div className="space-y-2 pt-2 border-t border-gray-100">
                        {/* Two-color stacked bar: Green for correct, Red for wrong, Gray for skipped (Interactive) */}
                        <div className="w-full bg-gray-100 border border-gray-200 rounded-full h-2.5 flex overflow-hidden">
                          <button
                            type="button"
                            className="bg-emerald-500 h-2.5 transition-all duration-300 hover:brightness-110 cursor-pointer"
                            style={{ width: `${totalAttempts > 0 ? (correct / totalAttempts) * 100 : 0}%` }}
                            title={`Correct: ${correct} (${correctPct}%) - Click to inspect candidates`}
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'CORRECT')}
                          />
                          <button
                            type="button"
                            className="bg-[#C8102E] h-2.5 transition-all duration-300 hover:brightness-110 cursor-pointer"
                            style={{ width: `${totalAttempts > 0 ? (wrong / totalAttempts) * 100 : 0}%` }}
                            title={`Wrong: ${wrong} (${wrongPct}%) - Click to inspect candidates`}
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'WRONG')}
                          />
                          <button
                            type="button"
                            className="bg-gray-300 h-2.5 transition-all duration-300 hover:brightness-110 cursor-pointer"
                            style={{ width: `${totalAttempts > 0 ? (skipped / totalAttempts) * 100 : 0}%` }}
                            title={`Skipped: ${skipped} - Click to inspect candidates`}
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'SKIPPED')}
                          />
                        </div>

                        {/* 4-Stat Metric Box (Interactive Correct / Wrong / Skipped) */}
                        <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                          <div className="p-1.5 bg-gray-50 rounded-lg border border-gray-100">
                            <span className="text-gray-400 block font-medium">Attempted</span>
                            <span className="font-bold text-gray-800 font-mono">{answered}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'CORRECT')}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100/80 rounded-lg border border-emerald-200 transition cursor-pointer text-center group"
                            title="Click to view students who answered correctly"
                          >
                            <span className="text-emerald-700 block font-medium group-hover:underline">Correct</span>
                            <span className="font-bold text-emerald-900 font-mono">{correct} ({correctPct}%)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'WRONG')}
                            className="p-1.5 bg-red-50 hover:bg-red-100/80 rounded-lg border border-red-200 transition cursor-pointer text-center group"
                            title="Click to view students who answered incorrectly"
                          >
                            <span className="text-red-700 block font-medium group-hover:underline">Wrong</span>
                            <span className="font-bold text-red-900 font-mono">{wrong} ({wrongPct}%)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenQuestionInvestigation(qp, idx + 1, 'SKIPPED')}
                            className="p-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition cursor-pointer text-center group"
                            title="Click to view students who skipped"
                          >
                            <span className="text-gray-500 block font-medium group-hover:underline">Skipped</span>
                            <span className="font-bold text-gray-700 font-mono">{skipped}</span>
                          </button>
                        </div>

                        {/* MCQ Option Distribution Breakdown (Phase 10) */}
                        {qp.options_distribution && qp.options_distribution.length > 0 && (
                          <div className="space-y-1 pt-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                              Option Selection Breakdown
                            </span>
                            <div className="space-y-1">
                              {qp.options_distribution.map((opt: any, oIdx: number) => {
                                const optPct = answered > 0 ? Math.round((opt.selected_count / answered) * 100) : 0;
                                return (
                                  <div key={opt.option_id || oIdx} className="space-y-0.5">
                                    <div className="flex justify-between items-center text-[10px]">
                                      <span className={`truncate max-w-[200px] ${answersReleased && opt.is_correct ? 'font-bold text-emerald-800' : 'text-gray-600'}`}>
                                        {String.fromCharCode(65 + oIdx)}. {opt.option_text} {answersReleased && opt.is_correct && '✓ (Key)'}
                                      </span>
                                      <span className="font-mono text-gray-500 font-semibold flex-shrink-0">
                                        {opt.selected_count} ({optPct}%)
                                      </span>
                                    </div>
                                    <div className="w-full bg-gray-100 rounded-full h-1 overflow-hidden">
                                      <div
                                        className={`h-1 rounded-full ${answersReleased && opt.is_correct ? 'bg-emerald-500' : 'bg-gray-400'}`}
                                        style={{ width: `${optPct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Live In-Progress View Before Closure */
                      <div className="space-y-1.5 pt-2 border-t border-gray-100">
                        <div className="flex justify-between text-xs">
                          <span className="text-gray-500 font-medium">Responses Logged</span>
                          <span className="font-bold text-gray-800 font-mono">
                            {qp.answered_count} of {qp.total_attempts} candidates ({qp.participation_pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-gray-100 border border-gray-200 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-[#C8102E] h-2 rounded-full transition-all duration-500"
                            style={{ width: `${qp.participation_pct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: Live Scoreboard & Podium */}
        {activeHostTab === 'SCOREBOARD' && (
          <div className="space-y-6">
            <KahootPodium
              entries={snapshot?.scoreboard ?? []}
              isFinalized={isFinalized}
              assessmentId={snapshot?.assessment?.id || assessmentId}
            />
          </div>
        )}
      </main>

      {/* Early Close Modal (KITS-EOS Brand Theme: White card, KITS Red destructive action) */}
      {isEarlyCloseModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-200 space-y-4">
            <div className="flex items-center space-x-3 text-[#C8102E]">
              <div className="p-2.5 bg-red-50 rounded-xl border border-red-200">
                <Lock className="w-5 h-5 text-[#C8102E]" />
              </div>
              <h3 className="text-base font-bold text-gray-900">Close Examination Early</h3>
            </div>

            <p className="text-xs text-gray-600">
              Closing early will immediately clamp the assessment window. Active candidates will have their deadlines elapsed,
              and lingering attempts will be finalized automatically.
            </p>

            <form onSubmit={handleEarlyCloseSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Reason for Early Closure (Audited)
                </label>
                <textarea
                  required
                  rows={3}
                  value={earlyCloseReason}
                  onChange={(e) => setEarlyCloseReason(e.target.value)}
                  className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#C8102E] focus:ring-1 focus:ring-[#C8102E] focus:bg-white transition"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEarlyCloseModalOpen(false)}
                  disabled={closingLoading}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closingLoading}
                  className="px-4 py-2 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center space-x-1.5 border border-[#C8102E]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]"
                >
                  {closingLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Early Closure</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Global Logout Confirmation Modal */}
      <LogoutConfirmationModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirm={handleConfirmSignOut}
      />

      {/* QUESTION RESPONSE INVESTIGATION MODAL */}
      {investigatingQuestion && (
        <QuestionResponsesModal
          isOpen={Boolean(investigatingQuestion)}
          onClose={() => setInvestigatingQuestion(null)}
          assessmentId={assessmentId}
          questionId={investigatingQuestion.id}
          questionNumber={investigatingQuestion.num}
          questionText={investigatingQuestion.prompt}
          questionType={investigatingQuestion.type}
          points={investigatingQuestion.points}
          initialTab={investigatingQuestion.initialTab || 'CORRECT'}
          coordinatorToken={coordinatorToken || undefined}
          answersReleased={answersReleased}
        />
      )}

      {/* INDIVIDUAL STUDENT PERFORMANCE DETAILED REPORT MODAL (Phase 9) */}
      {selectedAttemptId && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-gray-200 space-y-5 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-gray-100">
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-[#003366] uppercase tracking-wider">
                  Individual Candidate Performance Transcript
                </span>
                <h3 className="text-lg font-black text-gray-900 flex items-center space-x-2">
                  <span>{studentReport?.student_name || 'Candidate Transcript'}</span>
                  {studentReport?.status && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase bg-gray-100 text-gray-700">
                      {studentReport.status}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-gray-500 font-mono">
                  {studentReport?.roll_number} • {studentReport?.college} • {studentReport?.department}
                </p>
              </div>
              <div className="flex items-center space-x-2">
                {studentReport && (
                  <button
                    type="button"
                    onClick={handleExportIndividualStudentReport}
                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition flex items-center space-x-1 border border-gray-300"
                  >
                    <Download className="w-3.5 h-3.5 text-gray-600" />
                    <span>Download CSV</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAttemptId(null);
                    setStudentReport(null);
                  }}
                  className="p-1.5 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {studentReportLoading ? (
              <div className="py-20 text-center text-xs text-gray-400">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-gray-400" />
                Loading detailed student examination performance...
              </div>
            ) : studentReport ? (
              <div className="space-y-4 overflow-y-auto flex-1 pr-1">
                {/* Metrics Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Score</span>
                    <span className="text-xl font-black text-gray-900 font-mono mt-0.5 block">
                      {studentReport.total_score} pts
                    </span>
                    <span className="text-[10px] text-gray-500">{studentReport.percentage}%</span>
                  </div>

                  <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Competition Rank</span>
                    <span className="text-xl font-black text-[#C8102E] font-mono mt-0.5 block">
                      {studentReport.rank ? studentReport.rank : '—'}
                    </span>
                    <span className="text-[10px] text-gray-500">
                      {studentReport.is_tied ? 'Tied with peers' : 'Unique Rank'}
                    </span>
                  </div>

                  <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Accuracy</span>
                    <span className="text-sm font-bold text-emerald-700 mt-1 block">
                      {studentReport.correct_count} Correct
                    </span>
                    <span className="text-[10px] text-gray-500">
                      {studentReport.wrong_count} Wrong • {studentReport.skipped_count} Skipped
                    </span>
                  </div>

                  <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Elapsed Time</span>
                    <span className="text-base font-bold text-gray-900 font-mono mt-1 block">
                      {formatElapsedTime(studentReport.elapsed_seconds)}
                    </span>
                    <span className="text-[10px] text-gray-500">
                      {studentReport.is_passed ? 'Passed Examination' : 'Below Passing Threshold'}
                    </span>
                  </div>
                </div>

                {/* Question-by-Question Breakdown */}
                <div className="border border-gray-200 rounded-2xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-3">#</th>
                        <th className="py-2.5 px-3">Question Prompt</th>
                        <th className="py-2.5 px-3">Selected Choice</th>
                        <th className="py-2.5 px-3">Correct Answer</th>
                        <th className="py-2.5 px-3 text-center">Result</th>
                        <th className="py-2.5 px-3 text-right">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(studentReport.question_breakdown || []).map((qb, qIdx) => (
                        <tr key={qb.question_id || qIdx} className="hover:bg-gray-50/70 transition">
                          <td className="py-2.5 px-3 font-mono font-bold text-gray-700">{qIdx + 1}</td>
                          <td className="py-2.5 px-3 font-semibold text-gray-900 max-w-xs truncate">{qb.question_text}</td>
                          <td className="py-2.5 px-3 text-gray-700 font-medium">{qb.selected_answer}</td>
                          <td className="py-2.5 px-3 font-medium text-emerald-800">{qb.correct_answer}</td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                qb.is_correct
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : qb.selected_answer === 'Unattempted'
                                  ? 'bg-gray-100 text-gray-600'
                                  : 'bg-red-50 text-red-700 border border-red-200'
                              }`}
                            >
                              {qb.is_correct ? 'Correct' : qb.selected_answer === 'Unattempted' ? 'Skipped' : 'Wrong'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                            {qb.points_awarded} / {qb.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export default AssessmentLiveHost;
