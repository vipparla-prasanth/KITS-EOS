import { useState, useEffect, useMemo, useCallback, useRef, type ReactNode } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Save,
  Clock,
  ChevronLeft,
  ChevronRight,
  FileText,
  Sparkles,
  RotateCcw,
  Lock,
  Send,
} from 'lucide-react';
import {
  assessmentService,
  ASSESSMENT_DEPARTMENTS,
  formatMarks,
  formatMarksPair,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  sumMarks,
  toCleanMarksNumber,
  type Assessment,
  type DescriptiveEvaluationDashboardData,
  type CandidateDescriptiveSummary,
  type CandidateDescriptiveWorkspaceData,
  type CandidateDescriptiveAnswerDetail,
  type CandidateEvaluationWorkflowStatus,
  type BulkPublishSummaryResponse,
  type BulkPublishResultResponse,
  EvalixLogo,
} from '@kits-eos/shared';
import { AudienceFilterBar, type AudienceFilterValues } from './AudienceFilterBar';

interface DescriptiveEvaluationWorkspaceProps {
  assessment: Assessment;
  coordinatorToken?: string;
  onRefreshDashboard?: () => void;
}

export type QueueStatusFilter =
  | 'ALL'
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'READY_TO_PUBLISH'
  | 'PUBLISHED';

type EditableMarkValue = number | '';

export interface CandidateMarksValidationSummary {
  totalQuestions: number;
  evaluatedCount: number;
  invalidQuestionIds: string[];
  missingQuestionIds: string[];
  allValidAndComplete: boolean;
  unavailableReason: string | null;
}

export function getCandidateWorkflowStatus(
  candidate: CandidateDescriptiveSummary
): CandidateEvaluationWorkflowStatus {
  if (candidate.is_published || candidate.evaluation_status === 'PUBLISHED') {
    return 'PUBLISHED';
  }
  if (candidate.evaluation_status === 'REVISION_PENDING') {
    return 'REVISION_PENDING';
  }
  const total = candidate.total_descriptive_questions || 0;
  const evalCount = candidate.evaluated_count || 0;
  if (total > 0 && evalCount >= total) {
    return 'READY_TO_PUBLISH';
  }
  if (evalCount > 0) {
    return 'IN_PROGRESS';
  }
  return 'PENDING';
}

export function evaluateCandidateMarksState(
  answers: CandidateDescriptiveAnswerDetail[] | undefined,
  marksState: Record<string, EditableMarkValue>,
  initialMarksState: Record<string, EditableMarkValue>,
  fallbackTotalQuestions = 0
): CandidateMarksValidationSummary {
  const list = answers || [];
  const invalidQuestionIds: string[] = [];
  const missingQuestionIds: string[] = [];
  let evaluatedCount = 0;

  for (const ans of list) {
    const val = marksState[ans.question_id];
    const maxM = toCleanMarksNumber(ans.max_marks, 0);
    const hasNumber = typeof val === 'number' && Number.isFinite(val);
    const inRange = hasNumber && val >= 0 && val <= maxM;
    const savedOnServer =
      ans.evaluation_status === 'EVALUATED' &&
      ans.awarded_marks !== null &&
      ans.awarded_marks !== undefined;
    const modifiedLocally = val !== initialMarksState[ans.question_id];

    if (val === '' || val === undefined) {
      if (savedOnServer) {
        invalidQuestionIds.push(ans.question_id);
      } else {
        missingQuestionIds.push(ans.question_id);
      }
    } else if (!inRange) {
      invalidQuestionIds.push(ans.question_id);
    } else if (savedOnServer || modifiedLocally || hasNumber) {
      evaluatedCount++;
    } else {
      missingQuestionIds.push(ans.question_id);
    }
  }

  const totalQuestions = list.length || fallbackTotalQuestions || 0;
  const allValidAndComplete =
    totalQuestions > 0 &&
    invalidQuestionIds.length === 0 &&
    missingQuestionIds.length === 0 &&
    evaluatedCount >= totalQuestions;

  let unavailableReason: string | null = null;
  if (totalQuestions === 0) {
    unavailableReason = 'No descriptive questions require evaluation for this attempt.';
  } else if (invalidQuestionIds.length > 0) {
    unavailableReason = `${invalidQuestionIds.length} question mark${
      invalidQuestionIds.length === 1 ? ' is' : 's are'
    } invalid or out of range (must be between 0 and max marks).`;
  } else if (missingQuestionIds.length > 0) {
    unavailableReason = `${missingQuestionIds.length} descriptive question${
      missingQuestionIds.length === 1 ? ' remains' : 's remain'
    } unevaluated. Enter marks for every required answer before publishing.`;
  }

  return {
    totalQuestions,
    evaluatedCount,
    invalidQuestionIds,
    missingQuestionIds,
    allValidAndComplete,
    unavailableReason,
  };
}

function extractReadableError(err: any, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  return err.message || err.details || err.hint || err.error_description || fallback;
}

/**
 * Resolves the next unpublished eligible candidate inside the active queue after
 * publishing the current candidate, wrapping around earlier entries if needed.
 */
export function findNextEligibleCandidate(
  queue: CandidateDescriptiveSummary[],
  refreshedCandidates: CandidateDescriptiveSummary[] | undefined,
  currentAttemptId: string
): CandidateDescriptiveSummary | null {
  if (!queue || queue.length === 0) return null;

  const refreshedMap = new Map<string, CandidateDescriptiveSummary>();
  for (const cand of refreshedCandidates || []) {
    refreshedMap.set(cand.attempt_id, cand);
  }

  const isEligibleNext = (cand: CandidateDescriptiveSummary): boolean => {
    if (cand.attempt_id === currentAttemptId) return false;
    const latest = refreshedMap.get(cand.attempt_id) || cand;
    return getCandidateWorkflowStatus(latest) !== 'PUBLISHED';
  };

  const currentIdx = queue.findIndex((c) => c.attempt_id === currentAttemptId);
  if (currentIdx >= 0) {
    for (let i = currentIdx + 1; i < queue.length; i++) {
      if (isEligibleNext(queue[i])) {
        return refreshedMap.get(queue[i].attempt_id) || queue[i];
      }
    }
    for (let i = 0; i < currentIdx; i++) {
      if (isEligibleNext(queue[i])) {
        return refreshedMap.get(queue[i].attempt_id) || queue[i];
      }
    }
    return null;
  }

  for (const cand of queue) {
    if (isEligibleNext(cand)) {
      return refreshedMap.get(cand.attempt_id) || cand;
    }
  }
  return null;
}

export function DescriptiveEvaluationWorkspace({
  assessment,
  coordinatorToken,
  onRefreshDashboard,
}: DescriptiveEvaluationWorkspaceProps) {
  // Overall Dashboard State
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<DescriptiveEvaluationDashboardData | null>(null);

  // Queue Filters & Pagination (preserved across Screen 1 <-> Screen 2 navigation)
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>('ALL');
  const [cohortFilter, setCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Screen Mode: selectedCandidate = null -> Overview Queue Screen; non-null -> Individual Candidate Evaluation Screen
  const [selectedCandidate, setSelectedCandidate] = useState<CandidateDescriptiveSummary | null>(null);
  const [workspaceData, setWorkspaceData] = useState<CandidateDescriptiveWorkspaceData | null>(null);
  const [loadingCandidate, setLoadingCandidate] = useState(false);

  // Candidate Marks State: question_id -> awarded_marks (or '' when still awaiting entry)
  const [marksState, setMarksState] = useState<Record<string, EditableMarkValue>>({});
  const [initialMarksState, setInitialMarksState] = useState<Record<string, EditableMarkValue>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  // Unsaved Changes Navigation Guard Modal
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // Individual Candidate Publication Modal & Re-entrancy Guard
  const [candidateToPublish, setCandidateToPublish] = useState<CandidateDescriptiveSummary | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishModalError, setPublishModalError] = useState<string | null>(null);
  const publishInFlightRef = useRef(false);

  // Bulk Assessment-Wide Publishing Modal & Summary State
  const [isBulkPublishModalOpen, setIsBulkPublishModalOpen] = useState(false);
  const [loadingBulkSummary, setLoadingBulkSummary] = useState(false);
  const [bulkPublishSummary, setBulkPublishSummary] = useState<BulkPublishSummaryResponse | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState(false);
  const [bulkPublishError, setBulkPublishError] = useState<string | null>(null);
  const [bulkPublishResult, setBulkPublishResult] = useState<BulkPublishResultResponse | null>(null);
  const bulkSummaryInFlightRef = useRef(false);
  const bulkPublishInFlightRef = useRef(false);

  // Post-Publication Reopen Evaluation Modal
  const [candidateToReopen, setCandidateToReopen] = useState<CandidateDescriptiveSummary | null>(null);
  const [reopenReason, setReopenReason] = useState('Correction of descriptive marks after review');
  const [reopening, setReopening] = useState(false);
  const [reopenModalError, setReopenModalError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // 1. Data Fetching
  // ---------------------------------------------------------------------------

  const loadDashboardData = useCallback(
    async (isSilent = false): Promise<DescriptiveEvaluationDashboardData | null> => {
      if (!isSilent) setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        const res = await assessmentService.getDescriptiveEvaluationDashboard(
          assessment.id,
          coordinatorToken
        );

        if (res.error) throw res.error;
        if (res.data && res.data.success === false) {
          throw new Error((res.data as any).message || 'Failed to load descriptive evaluation dashboard.');
        }

        setDashboardData(res.data);

        // Keep selectedCandidate synced with authoritative server record
        if (res.data?.candidates) {
          setSelectedCandidate((prev) => {
            if (!prev) return prev;
            const refreshed = res.data!.candidates.find((c) => c.attempt_id === prev.attempt_id);
            return refreshed || prev;
          });
        }

        return res.data;
      } catch (err: any) {
        console.error('Failed to load descriptive evaluation dashboard:', err);
        setError(extractReadableError(err, 'Failed to load descriptive evaluation dashboard.'));
        return null;
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [assessment.id, coordinatorToken]
  );

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  // Load individual candidate descriptive answers
  const fetchCandidateAnswers = useCallback(
    async (candidate: CandidateDescriptiveSummary, preserveSuccessNotice = false) => {
      setSelectedCandidate((prev) => {
        if (!prev || prev.attempt_id !== candidate.attempt_id) {
          setWorkspaceData(null);
          setMarksState({});
          setInitialMarksState({});
        }
        return candidate;
      });
      setLoadingCandidate(true);
      setError(null);
      if (!preserveSuccessNotice) {
        setSuccessMessage(null);
      }

      try {
        const res = await assessmentService.getCandidateDescriptiveAnswers(
          candidate.attempt_id,
          coordinatorToken
        );

        if (res.error) throw res.error;
        if (!res.data || res.data.success === false) {
          throw new Error((res.data as any)?.message || 'Failed to load candidate answers.');
        }
        setWorkspaceData(res.data);

        // Sync candidate lifecycle status if workspace returned newer state
        setSelectedCandidate((prev) =>
          prev && prev.attempt_id === res.data!.attempt_id
            ? {
                ...prev,
                is_published: res.data!.is_published ?? prev.is_published,
                evaluation_status: res.data!.evaluation_status ?? prev.evaluation_status,
                published_at: res.data!.published_at ?? prev.published_at,
                reopened_at: res.data!.reopened_at ?? prev.reopened_at,
                reopened_count: res.data!.reopened_count ?? prev.reopened_count,
              }
            : prev
        );

        // Populate current marks cleanly (keep unevaluated answers empty so coordinator intent is explicit)
        const marksMap: Record<string, EditableMarkValue> = {};
        res.data.answers.forEach((ans: CandidateDescriptiveAnswerDetail) => {
          if (
            ans.evaluation_status === 'EVALUATED' &&
            ans.awarded_marks !== null &&
            ans.awarded_marks !== undefined
          ) {
            marksMap[ans.question_id] = toCleanMarksNumber(ans.awarded_marks, 0);
          } else {
            marksMap[ans.question_id] = '';
          }
        });
        setMarksState(marksMap);
        setInitialMarksState(marksMap);
      } catch (err: any) {
        console.error('Failed to load candidate answers:', err);
        setError(extractReadableError(err, 'Failed to load candidate answers.'));
      } finally {
        setLoadingCandidate(false);
      }
    },
    [coordinatorToken]
  );

  // ---------------------------------------------------------------------------
  // 2. Queue Filtering & Helpers (Combined Department, Year, Section + Search + Status)
  // ---------------------------------------------------------------------------

  const candidateWorkflowStatuses = useMemo(() => {
    const map = new Map<string, CandidateEvaluationWorkflowStatus>();
    dashboardData?.candidates?.forEach((cand) => {
      map.set(cand.attempt_id, getCandidateWorkflowStatus(cand));
    });
    return map;
  }, [dashboardData?.candidates]);

  const cohortFilteredCandidates = useMemo(() => {
    if (!dashboardData?.candidates) return [];
    return dashboardData.candidates.filter((c) => {
      const matchesDept = matchesCohortDepartment(c.department, cohortFilter.department);
      const matchesYear = matchesCohortYear(c.academic_year, cohortFilter.year);
      const matchesSec = matchesCohortSection(c.section, cohortFilter.section);
      return matchesDept && matchesYear && matchesSec;
    });
  }, [dashboardData?.candidates, cohortFilter]);

  const filteredCandidates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return cohortFilteredCandidates.filter((c) => {
      const name = (c.student_name || '').toLowerCase();
      const roll = (c.roll_number || '').toLowerCase();
      const dept = (c.department || '').toLowerCase();
      const sec = (c.section || '').toLowerCase();
      const matchesSearch =
        !query || name.includes(query) || roll.includes(query) || dept.includes(query) || sec.includes(query);

      const status = candidateWorkflowStatuses.get(c.attempt_id) || 'PENDING';

      let matchesStatus = true;
      if (statusFilter === 'PENDING') {
        matchesStatus = status === 'PENDING';
      } else if (statusFilter === 'IN_PROGRESS') {
        matchesStatus = status === 'IN_PROGRESS' || status === 'REVISION_PENDING';
      } else if (statusFilter === 'READY_TO_PUBLISH') {
        matchesStatus = status === 'READY_TO_PUBLISH';
      } else if (statusFilter === 'PUBLISHED') {
        matchesStatus = status === 'PUBLISHED';
      }

      return matchesSearch && matchesStatus;
    });
  }, [cohortFilteredCandidates, searchQuery, statusFilter, candidateWorkflowStatuses]);

  // Status counts reflect currently selected cohort filters
  const queueStatusCounts = useMemo(() => {
    let pending = 0;
    let inProgress = 0;
    let readyToPublish = 0;
    let published = 0;

    cohortFilteredCandidates.forEach((c) => {
      const st = candidateWorkflowStatuses.get(c.attempt_id) || 'PENDING';
      if (st === 'PUBLISHED') published++;
      else if (st === 'READY_TO_PUBLISH') readyToPublish++;
      else if (st === 'IN_PROGRESS' || st === 'REVISION_PENDING') inProgress++;
      else pending++;
    });

    return {
      all: cohortFilteredCandidates.length,
      pending,
      inProgress,
      readyToPublish,
      published,
    };
  }, [cohortFilteredCandidates, candidateWorkflowStatuses]);

  const hasAnyFilterActive =
    searchQuery.trim() !== '' ||
    statusFilter !== 'ALL' ||
    cohortFilter.department !== 'ALL' ||
    cohortFilter.year !== 'ALL' ||
    cohortFilter.section !== 'ALL';

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setCohortFilter({ department: 'ALL', year: 'ALL', section: 'ALL' });
    setCurrentPage(1);
  };

  // Pagination for Queue
  const totalPages = Math.max(1, Math.ceil(filteredCandidates.length / pageSize));
  const paginatedCandidates = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCandidates.slice(start, start + pageSize);
  }, [filteredCandidates, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, cohortFilter]);

  // Active navigation queue preserves current filters when navigating in Screen 2
  const navigationCandidates = useMemo(() => {
    if (!dashboardData?.candidates) return [];
    if (
      selectedCandidate &&
      filteredCandidates.some((c) => c.attempt_id === selectedCandidate.attempt_id)
    ) {
      return filteredCandidates;
    }
    if (filteredCandidates.length > 0 && hasAnyFilterActive) {
      return filteredCandidates;
    }
    return dashboardData.candidates;
  }, [dashboardData?.candidates, filteredCandidates, selectedCandidate, hasAnyFilterActive]);

  // Unsaved changes check
  const hasUnsavedChanges = useMemo(() => {
    if (!workspaceData?.answers) return false;
    for (const ans of workspaceData.answers) {
      const current = marksState[ans.question_id];
      const initial = initialMarksState[ans.question_id];
      if (current !== initial) {
        return true;
      }
    }
    return false;
  }, [workspaceData?.answers, marksState, initialMarksState]);

  const answerValidation = useMemo(
    () =>
      evaluateCandidateMarksState(
        workspaceData?.answers,
        marksState,
        initialMarksState,
        selectedCandidate?.total_descriptive_questions || 0
      ),
    [workspaceData?.answers, marksState, initialMarksState, selectedCandidate?.total_descriptive_questions]
  );

  const requestNavigation = (action: () => void) => {
    if (hasUnsavedChanges) {
      setPendingNavAction(() => action);
      setShowUnsavedModal(true);
    } else {
      action();
    }
  };

  const confirmDiscardAndNavigate = () => {
    setShowUnsavedModal(false);
    if (pendingNavAction) {
      const act = pendingNavAction;
      setPendingNavAction(null);
      act();
    }
  };

  const cancelNavigation = () => {
    setShowUnsavedModal(false);
    setPendingNavAction(null);
  };

  // ---------------------------------------------------------------------------
  // 3. Mark Editing & Saving
  // ---------------------------------------------------------------------------

  const handleMarkChange = (questionId: string, maxMarks: number, value: string) => {
    if (value.trim() === '') {
      setMarksState((prev) => ({ ...prev, [questionId]: '' }));
      return;
    }
    const num = Number(value);
    if (Number.isNaN(num) || !Number.isFinite(num)) return;
    const cleanMax = toCleanMarksNumber(maxMarks, 0);
    const clamped = toCleanMarksNumber(Math.max(0, Math.min(cleanMax, num)), 0);
    setMarksState((prev) => ({ ...prev, [questionId]: clamped }));
  };

  const setQuickMarks = (questionId: string, maxMarks: number, ratio: number) => {
    const cleanMax = toCleanMarksNumber(maxMarks, 0);
    const val =
      ratio <= 0
        ? 0
        : ratio >= 1
        ? cleanMax
        : toCleanMarksNumber(cleanMax * ratio, 0);
    setMarksState((prev) => ({ ...prev, [questionId]: val }));
  };

  const handleSaveQuestion = async (questionId: string) => {
    if (!selectedCandidate) return;
    const rawVal = marksState[questionId];
    const targetQuestion = workspaceData?.answers.find((a) => a.question_id === questionId);
    const maxMarks = toCleanMarksNumber(targetQuestion?.max_marks, 0);
    const marksToSave = rawVal === '' || rawVal === undefined ? 0 : toCleanMarksNumber(rawVal, 0);

    if (marksToSave < 0 || marksToSave > maxMarks) {
      setError(`Marks for question must be between 0 and ${formatMarks(maxMarks)}.`);
      return;
    }

    setSavingQuestionId(questionId);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await assessmentService.saveDescriptiveEvaluation(
        selectedCandidate.attempt_id,
        questionId,
        marksToSave,
        coordinatorToken
      );

      if (res.error) throw res.error;
      if (res.data && res.data.success === false) {
        throw new Error(res.data.message || 'Server rejected saving descriptive marks.');
      }

      setMarksState((prev) => ({ ...prev, [questionId]: marksToSave }));
      setInitialMarksState((prev) => ({ ...prev, [questionId]: marksToSave }));

      setWorkspaceData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          evaluation_status: res.data?.candidate_evaluation_status || prev.evaluation_status,
          answers: prev.answers.map((ans) =>
            ans.question_id === questionId
              ? {
                  ...ans,
                  awarded_marks: marksToSave,
                  evaluation_status: 'EVALUATED',
                  classification:
                    marksToSave >= ans.max_marks
                      ? 'CORRECT'
                      : marksToSave <= 0
                      ? 'WRONG'
                      : 'PARTIALLY_CORRECT',
                  evaluated_at: new Date().toISOString(),
                }
              : ans
          ),
        };
      });

      setSuccessMessage('Marks saved successfully.');
      await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();
    } catch (err: any) {
      console.error('Failed to save descriptive evaluation:', err);
      setError(extractReadableError(err, 'Failed to save descriptive evaluation.'));
    } finally {
      setSavingQuestionId(null);
    }
  };

  /**
   * Validates and persists all dirty or unevaluated numeric entries for the active candidate.
   * Returns true if save succeeded or no changes were needed, false on validation/network failure.
   */
  const persistPendingCandidateMarks = async (
    candidate: CandidateDescriptiveSummary,
    options?: { suppressSuccessNotice?: boolean }
  ): Promise<{ saved: boolean; errorMessage?: string }> => {
    const answers = workspaceData?.answers || [];
    if (answers.length === 0) return { saved: true };

    for (const ans of answers) {
      const val = marksState[ans.question_id];
      const maxM = toCleanMarksNumber(ans.max_marks, 0);
      if (val === '' || val === undefined) {
        const msg = `Question ${ans.question_number || ''} requires marks before saving and publishing.`;
        return { saved: false, errorMessage: msg };
      }
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > maxM) {
        const msg = `Marks for Question ${ans.question_number || ''} must be between 0 and ${formatMarks(maxM)}.`;
        return { saved: false, errorMessage: msg };
      }
    }

    const updatedInitial: Record<string, EditableMarkValue> = { ...initialMarksState };

    for (const ans of answers) {
      const currentVal = toCleanMarksNumber(marksState[ans.question_id], 0);
      const initialVal = initialMarksState[ans.question_id];
      const needsSave =
        currentVal !== initialVal ||
        ans.evaluation_status !== 'EVALUATED' ||
        ans.awarded_marks === null ||
        ans.awarded_marks === undefined;

      if (needsSave) {
        const res = await assessmentService.saveDescriptiveEvaluation(
          candidate.attempt_id,
          ans.question_id,
          currentVal,
          coordinatorToken
        );
        if (res.error) {
          throw res.error;
        }
        if (res.data && res.data.success === false) {
          throw new Error(res.data.message || 'Server rejected saving descriptive marks.');
        }
        updatedInitial[ans.question_id] = currentVal;
      }
    }

    setInitialMarksState(updatedInitial);
    if (!options?.suppressSuccessNotice) {
      setSuccessMessage('All evaluation marks for this candidate have been saved.');
    }
    return { saved: true };
  };

  const handleSaveAllQuestions = async (): Promise<boolean> => {
    if (!selectedCandidate || !workspaceData?.answers || savingAll) return false;
    setSavingAll(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const answersToSave = workspaceData.answers.filter((ans) => {
        const current = marksState[ans.question_id];
        const initial = initialMarksState[ans.question_id];
        return current !== '' && current !== undefined && current !== initial;
      });

      if (answersToSave.length === 0) {
        return true;
      }

      const nextInitial = { ...initialMarksState };
      for (const ans of answersToSave) {
        const marks = toCleanMarksNumber(marksState[ans.question_id], 0);
        const maxM = toCleanMarksNumber(ans.max_marks, 0);
        if (marks < 0 || marks > maxM) {
          throw new Error(
            `Marks for Question ${ans.question_number || ''} must be between 0 and ${formatMarks(maxM)}.`
          );
        }
        const res = await assessmentService.saveDescriptiveEvaluation(
          selectedCandidate.attempt_id,
          ans.question_id,
          marks,
          coordinatorToken
        );
        if (res.error) throw res.error;
        if (res.data && res.data.success === false) {
          throw new Error(res.data.message || 'Failed to save descriptive evaluation.');
        }
        nextInitial[ans.question_id] = marks;
      }

      setInitialMarksState(nextInitial);
      setSuccessMessage('All evaluation marks for this candidate have been saved.');
      await fetchCandidateAnswers(selectedCandidate, true);
      await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();
      return true;
    } catch (err: any) {
      console.error('Failed to save evaluations:', err);
      setError(extractReadableError(err, 'Failed to save candidate evaluations.'));
      return false;
    } finally {
      setSavingAll(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 4. Candidate Publication & Controlled Reopening
  // ---------------------------------------------------------------------------

  const openPublishModal = (candidate: CandidateDescriptiveSummary) => {
    if (publishing || savingAll) return;
    setPublishModalError(null);

    if (selectedCandidate && selectedCandidate.attempt_id === candidate.attempt_id && workspaceData?.answers) {
      if (!answerValidation.allValidAndComplete) {
        setError(
          answerValidation.unavailableReason ||
            'Please evaluate all descriptive answers before publishing.'
        );
        return;
      }
    } else {
      const totalQ = candidate.total_descriptive_questions || 0;
      const evalCount = candidate.evaluated_count || 0;
      if (totalQ === 0 || evalCount < totalQ) {
        const remaining = Math.max(0, totalQ - evalCount);
        setError(
          totalQ === 0
            ? 'No descriptive questions require publication for this candidate.'
            : `Cannot publish yet: ${remaining} descriptive question${remaining === 1 ? '' : 's'} remain unevaluated.`
        );
        return;
      }
    }

    setError(null);
    setCandidateToPublish(candidate);
  };

  const openReopenModal = (candidate: CandidateDescriptiveSummary) => {
    if (reopening) return;
    setReopenModalError(null);
    setCandidateToReopen(candidate);
  };

  const handlePublishCandidate = async () => {
    if (!candidateToPublish || publishing || publishInFlightRef.current) return;
    publishInFlightRef.current = true;
    setPublishing(true);
    setPublishModalError(null);
    setError(null);

    try {
      // If publishing from within the active candidate evaluation workspace,
      // validate & persist any pending evaluation changes first.
      if (
        selectedCandidate &&
        selectedCandidate.attempt_id === candidateToPublish.attempt_id &&
        workspaceData?.answers
      ) {
        const persistResult = await persistPendingCandidateMarks(selectedCandidate, {
          suppressSuccessNotice: true,
        });
        if (!persistResult.saved) {
          throw new Error(
            persistResult.errorMessage || 'Pending descriptive marks must be valid before publication.'
          );
        }
      } else {
        const totalQ = candidateToPublish.total_descriptive_questions || 0;
        const evalCount = candidateToPublish.evaluated_count || 0;
        if (totalQ === 0 || evalCount < totalQ) {
          throw new Error(
            `Cannot publish candidate result. ${Math.max(0, totalQ - evalCount)} descriptive question(s) remain unevaluated.`
          );
        }
      }

      const res = await assessmentService.publishCandidateEvaluation(
        candidateToPublish.attempt_id,
        coordinatorToken
      );

      if (res.error) throw res.error;
      if (!res.data || res.data.success !== true) {
        throw new Error(
          res.data?.message || 'Publication did not receive confirmation from server.'
        );
      }

      const publishedAttemptId = candidateToPublish.attempt_id;
      const publishedName = candidateToPublish.student_name;
      const updatedCandidateSnapshot: CandidateDescriptiveSummary = {
        ...candidateToPublish,
        is_published: true,
        evaluation_status: 'PUBLISHED',
        published_at: res.data.published_at || new Date().toISOString(),
        total_score:
          res.data.score !== undefined && res.data.score !== null
            ? toCleanMarksNumber(res.data.score, candidateToPublish.total_score)
            : candidateToPublish.total_score,
      };

      setCandidateToPublish(null);
      setPublishModalError(null);

      // Refresh workspace & queue from authoritative database state
      if (selectedCandidate?.attempt_id === publishedAttemptId) {
        setSelectedCandidate(updatedCandidateSnapshot);
        await fetchCandidateAnswers(updatedCandidateSnapshot, true);
      }
      await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();

      setSuccessMessage(
        res.data.already_published
          ? `Results for ${publishedName} are already finalized and published.`
          : `Results for ${publishedName} have been finalized and published! The candidate can now view their official results.`
      );
    } catch (err: any) {
      console.error('Failed to publish candidate evaluation:', err);
      const readable = extractReadableError(
        err,
        'Failed to publish candidate evaluation. Your saved marks have been preserved — please retry.'
      );
      setPublishModalError(readable);
      setError(readable);
    } finally {
      publishInFlightRef.current = false;
      setPublishing(false);
    }
  };

  /**
   * Publishes ONLY the currently selected candidate's evaluation (saving dirty
   * marks safely first if present), then advances to the next eligible student
   * strictly after backend confirmation succeeds.
   */
  const handlePublishResultAndNext = async () => {
    if (!selectedCandidate || publishInFlightRef.current || publishing || savingAll || loadingCandidate) {
      return;
    }

    if (!answerValidation.allValidAndComplete) {
      setError(
        answerValidation.unavailableReason ||
          'Please evaluate all descriptive answers before publishing.'
      );
      return;
    }

    publishInFlightRef.current = true;
    setPublishing(true);
    setError(null);
    setSuccessMessage(null);

    const targetAttemptId = selectedCandidate.attempt_id;
    const targetName = selectedCandidate.student_name;

    try {
      // Never silently publish stale marks if faculty modified inputs without clicking Save All Questions
      if (hasUnsavedChanges && workspaceData?.answers) {
        const persistResult = await persistPendingCandidateMarks(selectedCandidate, {
          suppressSuccessNotice: true,
        });
        if (!persistResult.saved) {
          throw new Error(
            persistResult.errorMessage ||
              'Unsaved evaluation marks must be saved cleanly before publishing.'
          );
        }
      }

      const res = await assessmentService.publishCandidateEvaluation(
        targetAttemptId,
        coordinatorToken
      );

      if (res.error) throw res.error;
      if (!res.data || res.data.success !== true) {
        throw new Error(
          res.data?.message || 'Publication did not receive confirmation from server.'
        );
      }

      const refreshedDashboard = await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();

      const nextCandidate = findNextEligibleCandidate(
        navigationCandidates,
        refreshedDashboard?.candidates,
        targetAttemptId
      );

      const pubPrefix = res.data.already_published
        ? `Result for ${targetName} was already published.`
        : `Result published for ${targetName}!`;

      if (nextCandidate) {
        setSuccessMessage(`${pubPrefix} Loaded next student: ${nextCandidate.student_name}.`);
        await fetchCandidateAnswers(nextCandidate, true);
      } else {
        setSelectedCandidate(null);
        setWorkspaceData(null);
        setMarksState({});
        setInitialMarksState({});
        setSuccessMessage(`${pubPrefix} All eligible candidates in this queue have been published.`);
      }
    } catch (err: any) {
      console.error('Failed to publish result & advance:', err);
      const readable = extractReadableError(
        err,
        'Failed to publish candidate result. You remain on the current student — please verify saved marks and retry.'
      );
      setError(readable);
    } finally {
      publishInFlightRef.current = false;
      setPublishing(false);
    }
  };

  /**
   * Fetches authoritative database counts for Publish All confirmation dialog.
   */
  const handleOpenBulkPublishModal = async () => {
    if (
      bulkSummaryInFlightRef.current ||
      bulkPublishInFlightRef.current ||
      loadingBulkSummary ||
      bulkPublishing
    ) {
      return;
    }

    bulkSummaryInFlightRef.current = true;
    setLoadingBulkSummary(true);
    setBulkPublishError(null);
    setBulkPublishResult(null);
    setError(null);

    try {
      const res = await assessmentService.getBulkPublishSummary(
        assessment.id,
        coordinatorToken
      );
      if (res.error) throw res.error;
      if (!res.data || res.data.success !== true) {
        throw new Error((res.data as any)?.message || 'Failed to compute bulk publishing eligibility.');
      }

      setBulkPublishSummary(res.data);
      setIsBulkPublishModalOpen(true);
    } catch (err: any) {
      console.error('Failed to load bulk publish summary:', err);
      setError(
        extractReadableError(
          err,
          'Unable to verify eligible saved evaluations for bulk publishing.'
        )
      );
    } finally {
      bulkSummaryInFlightRef.current = false;
      setLoadingBulkSummary(false);
    }
  };

  /**
   * Executes single server-side bulk publish RPC (or retries specific failed attempt IDs).
   */
  const handleConfirmBulkPublish = async (retryAttemptIds?: string[]) => {
    if (bulkPublishInFlightRef.current || bulkPublishing) return;

    bulkPublishInFlightRef.current = true;
    setBulkPublishing(true);
    setBulkPublishError(null);
    setError(null);

    try {
      const res = await assessmentService.bulkPublishCandidateEvaluations(
        assessment.id,
        coordinatorToken,
        retryAttemptIds && retryAttemptIds.length > 0 ? retryAttemptIds : null
      );

      if (res.error) throw res.error;
      if (!res.data || res.data.success !== true) {
        throw new Error((res.data as any)?.message || 'Bulk publishing did not confirm completion.');
      }

      setBulkPublishResult(res.data);

      // Refresh authoritative counts & queue cards immediately after server confirmation
      await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();

      // Re-fetch summary so if user retries or inspects remaining eligibility, counts are live
      const summaryRes = await assessmentService.getBulkPublishSummary(
        assessment.id,
        coordinatorToken
      );
      if (!summaryRes.error && summaryRes.data?.success) {
        setBulkPublishSummary(summaryRes.data);
      }
    } catch (err: any) {
      console.error('Bulk publish operation failed:', err);
      const readable = extractReadableError(
        err,
        'Bulk publish failed. No partial invalid state was marked published — please retry.'
      );
      setBulkPublishError(readable);
    } finally {
      bulkPublishInFlightRef.current = false;
      setBulkPublishing(false);
    }
  };

  const handleReopenCandidate = async () => {
    if (!candidateToReopen || reopening) return;
    setReopening(true);
    setReopenModalError(null);
    setError(null);

    try {
      const res = await assessmentService.reopenCandidateEvaluation(
        candidateToReopen.attempt_id,
        reopenReason,
        coordinatorToken
      );

      if (res.error) throw res.error;
      if (!res.data || res.data.success !== true) {
        throw new Error(res.data?.message || 'Failed to reopen candidate evaluation.');
      }

      const reopenedAttemptId = candidateToReopen.attempt_id;
      const reopenedName = candidateToReopen.student_name;
      const reopenedSnapshot: CandidateDescriptiveSummary = {
        ...candidateToReopen,
        is_published: false,
        evaluation_status: 'REVISION_PENDING',
        reopened_at: res.data.reopened_at || new Date().toISOString(),
        reopened_count: res.data.reopened_count ?? (candidateToReopen.reopened_count || 0) + 1,
      };

      setCandidateToReopen(null);
      setReopenModalError(null);

      if (selectedCandidate?.attempt_id === reopenedAttemptId) {
        setSelectedCandidate(reopenedSnapshot);
        await fetchCandidateAnswers(reopenedSnapshot, true);
      }
      await loadDashboardData(true);
      if (onRefreshDashboard) onRefreshDashboard();

      setSuccessMessage(
        `Evaluation for ${reopenedName} has been reopened. Marks can now be revised. Remember to republish once complete.`
      );
    } catch (err: any) {
      console.error('Failed to reopen candidate evaluation:', err);
      const readable = extractReadableError(err, 'Failed to reopen candidate evaluation.');
      setReopenModalError(readable);
      setError(readable);
    } finally {
      setReopening(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 5. Sequential Navigation Controls (Filter-Aware)
  // ---------------------------------------------------------------------------

  const currentCandidateIndex = useMemo(() => {
    if (!selectedCandidate || navigationCandidates.length === 0) return -1;
    return navigationCandidates.findIndex(
      (c) => c.attempt_id === selectedCandidate.attempt_id
    );
  }, [selectedCandidate, navigationCandidates]);

  const handleBackToQueue = () => {
    requestNavigation(() => {
      setSelectedCandidate(null);
      setWorkspaceData(null);
      setMarksState({});
      setInitialMarksState({});
      setError(null);
      setSuccessMessage(null);
    });
  };

  const handlePrevCandidate = () => {
    if (currentCandidateIndex > 0) {
      const prev = navigationCandidates[currentCandidateIndex - 1];
      requestNavigation(() => fetchCandidateAnswers(prev));
    }
  };

  const handleNextCandidate = () => {
    if (
      currentCandidateIndex >= 0 &&
      currentCandidateIndex < navigationCandidates.length - 1
    ) {
      const next = navigationCandidates[currentCandidateIndex + 1];
      requestNavigation(() => fetchCandidateAnswers(next));
    }
  };

  const handleSaveAndNext = async () => {
    if (hasUnsavedChanges) {
      const ok = await handleSaveAllQuestions();
      if (!ok) return;
    }

    if (navigationCandidates.length === 0) return;

    // Smart Skip within active filtered queue
    let nextCandidate: CandidateDescriptiveSummary | null = null;
    for (let i = currentCandidateIndex + 1; i < navigationCandidates.length; i++) {
      const cand = navigationCandidates[i];
      const st = candidateWorkflowStatuses.get(cand.attempt_id);
      if (
        st === 'PENDING' ||
        st === 'IN_PROGRESS' ||
        st === 'READY_TO_PUBLISH' ||
        st === 'REVISION_PENDING'
      ) {
        nextCandidate = cand;
        break;
      }
    }

    if (!nextCandidate && currentCandidateIndex < navigationCandidates.length - 1) {
      nextCandidate = navigationCandidates[currentCandidateIndex + 1];
    }

    if (nextCandidate) {
      await fetchCandidateAnswers(nextCandidate);
    } else {
      setSuccessMessage('All candidates in the current filtered queue have been evaluated!');
      setTimeout(() => {
        handleBackToQueue();
      }, 1200);
    }
  };

  // ---------------------------------------------------------------------------
  // 6. Global Stats
  // ---------------------------------------------------------------------------

  const totalCandidates = dashboardData?.total_candidates ?? 0;
  const pendingAnswers = dashboardData?.pending_answers ?? 0;
  const totalAnswers = dashboardData?.total_descriptive_answers ?? 0;
  const evaluatedAnswers = dashboardData?.evaluated_answers ?? 0;
  const progressPct = toCleanMarksNumber(dashboardData?.evaluation_progress_percentage ?? 0, 0);
  const globalReadyToPublishCount = useMemo(() => {
    if (!dashboardData?.candidates) {
      return dashboardData?.ready_to_publish_candidates_count ?? 0;
    }
    return dashboardData.candidates.filter(
      (cand) => getCandidateWorkflowStatus(cand) === 'READY_TO_PUBLISH'
    ).length;
  }, [dashboardData?.candidates, dashboardData?.ready_to_publish_candidates_count]);

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center space-y-4 shadow-xs">
        <div className="w-10 h-10 border-4 border-[#003366] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-bold text-slate-600">Loading Descriptive Evaluation Workspace...</p>
      </div>
    );
  }

  // Compute Screen 2 values cleanly before rendering so modals are always mounted alongside both screens
  let screenContent: ReactNode;

  if (selectedCandidate) {
    const candidateTotalQ = answerValidation.totalQuestions;
    const candidateEvaluatedCount = answerValidation.evaluatedCount;
    const candidateProgressPct =
      candidateTotalQ > 0 ? Math.round((candidateEvaluatedCount / candidateTotalQ) * 100) : 100;
    const candidateIsComplete = answerValidation.allValidAndComplete;

    const currentWorkflowStatus = getCandidateWorkflowStatus(selectedCandidate);
    const isCandidatePublished =
      selectedCandidate.is_published === true ||
      currentWorkflowStatus === 'PUBLISHED' ||
      workspaceData?.is_published === true;
    const isUnderRevision =
      currentWorkflowStatus === 'REVISION_PENDING' ||
      workspaceData?.evaluation_status === 'REVISION_PENDING';
    const isReadyToPublish = !isCandidatePublished && candidateIsComplete;

    // Precision-safe descriptive marks sum (eliminates float noise like 42.400000000000006)
    const descriptiveMarksAwarded = sumMarks(
      Object.values(marksState).map((v) => (typeof v === 'number' ? v : 0))
    );
    const descriptiveMaxMarks = sumMarks(
      (workspaceData?.answers || []).map((q) => q.max_marks)
    );

    const publishDisabled =
      publishing || savingAll || loadingCandidate || !isReadyToPublish;
    const publishDisabledTitle = isCandidatePublished
      ? 'Candidate result is already published'
      : publishing
      ? 'Publishing candidate result...'
      : !candidateIsComplete
      ? answerValidation.unavailableReason || 'Complete all descriptive evaluations first'
      : hasUnsavedChanges
      ? 'Save pending marks, publish result for this student, and open next eligible student'
      : 'Publish saved result for this student and open next eligible student';

    screenContent = (
      <div className="space-y-6 max-w-5xl mx-auto pb-28">
        {/* Feedback Notices */}
        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center justify-between text-xs text-red-700 shadow-xs">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-700 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {successMessage && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs text-emerald-800 shadow-xs">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-600 hover:text-emerald-800 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Navigation Bar: Back, Filter Preserved Indicator & Candidate Action */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={handleBackToQueue}
              className="inline-flex items-center space-x-2 text-xs font-bold text-slate-700 hover:text-[#003366] transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Candidate Queue</span>
            </button>
            {hasAnyFilterActive && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#003366] border border-blue-200">
                Queue Filters Active ({navigationCandidates.length})
              </span>
            )}
          </div>

          <div className="flex items-center space-x-3 w-full sm:w-auto justify-between sm:justify-end flex-wrap gap-y-2">
            <span className="text-xs font-semibold text-slate-500">
              Candidate{' '}
              <strong className="text-slate-900 font-bold">
                {currentCandidateIndex >= 0 ? currentCandidateIndex + 1 : 1}
              </strong>{' '}
              of{' '}
              <strong className="text-slate-900 font-bold">
                {navigationCandidates.length || 1}
              </strong>
            </span>

            {isCandidatePublished ? (
              <button
                type="button"
                disabled={reopening}
                onClick={() => openReopenModal(selectedCandidate)}
                className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-800 border border-amber-300 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-700" />
                <span>Reopen Evaluation</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={publishDisabled}
                title={publishDisabledTitle}
                onClick={handlePublishResultAndNext}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 shadow-xs ${
                  publishDisabled
                    ? 'bg-emerald-600/40 text-white cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                }`}
              >
                {publishing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{publishing ? 'Publishing...' : 'Publish Result & Next'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Publication Availability Explanation Notice when not yet ready */}
        {!isCandidatePublished && !candidateIsComplete && !loadingCandidate && answerValidation.unavailableReason && (
          <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center space-x-2 text-xs text-amber-900">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Publication locked for this candidate:</strong> {answerValidation.unavailableReason}
            </span>
          </div>
        )}

        {/* Status Callout Banner */}
        {isCandidatePublished && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs text-emerald-900 shadow-xs">
            <div className="flex items-center space-x-2">
              <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
              <div>
                <span className="font-bold">Candidate Result Finalized & Published.</span> Marks are
                visible to the student and locked from accidental edits.
              </div>
            </div>
            <button
              type="button"
              disabled={reopening}
              onClick={() => openReopenModal(selectedCandidate)}
              className="text-xs font-bold text-amber-900 underline hover:no-underline cursor-pointer ml-3 shrink-0 disabled:opacity-50"
            >
              Reopen to Edit
            </button>
          </div>
        )}

        {isUnderRevision && (
          <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center space-x-2 text-xs text-indigo-900 shadow-xs">
            <RotateCcw className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <span className="font-bold">Post-Publication Revision in Progress.</span> Previous
              marks are hidden from the student portal while under review. Update marks below and
              republish when ready.
            </div>
          </div>
        )}

        {/* Candidate Profile Banner */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
                <h2 className="text-xl font-black text-slate-900">
                  {workspaceData?.student_name || selectedCandidate.student_name}
                </h2>
                {isCandidatePublished ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center space-x-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Published</span>
                  </span>
                ) : isUnderRevision ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center space-x-1">
                    <RotateCcw className="w-3 h-3 text-indigo-600" />
                    <span>Revision Pending</span>
                  </span>
                ) : isReadyToPublish ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-200 flex items-center space-x-1">
                    <Sparkles className="w-3 h-3 text-purple-600" />
                    <span>Ready to Publish</span>
                  </span>
                ) : candidateEvaluatedCount > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200 flex items-center space-x-1">
                    <Clock className="w-3 h-3 text-blue-600" />
                    <span>In Progress</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 flex items-center space-x-1">
                    <AlertCircle className="w-3 h-3 text-amber-600" />
                    <span>Pending Evaluation</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono">
                Reg: {workspaceData?.roll_number || selectedCandidate.roll_number} • Dept:{' '}
                {workspaceData?.department || selectedCandidate.department} • Year:{' '}
                {workspaceData?.academic_year || selectedCandidate.academic_year || 'N/A'} • Sec:{' '}
                {workspaceData?.section || selectedCandidate.section || 'N/A'}
              </p>
            </div>

            <div className="flex items-center space-x-4 text-xs font-semibold text-slate-600">
              <div className="text-right">
                <p className="text-[10px] uppercase font-bold text-slate-400">Descriptive Marks</p>
                <p className="text-sm font-bold text-slate-900 font-mono">
                  {formatMarksPair(descriptiveMarksAwarded, descriptiveMaxMarks)}
                </p>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div className="text-right">
                <p className="text-[10px] uppercase font-bold text-slate-400">Progress</p>
                <p className="text-sm font-bold text-[#003366]">
                  {candidateEvaluatedCount} / {candidateTotalQ} Qs ({candidateProgressPct}%)
                </p>
              </div>
            </div>
          </div>

          <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isCandidatePublished
                  ? 'bg-emerald-500'
                  : candidateIsComplete
                  ? 'bg-purple-500'
                  : 'bg-[#003366]'
              }`}
              style={{ width: `${candidateProgressPct}%` }}
            />
          </div>
        </div>

        {/* Loading Spinner for Candidate */}
        {loadingCandidate ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center space-y-4 shadow-xs">
            <div className="w-8 h-8 border-4 border-[#003366] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-bold text-slate-500">Loading candidate descriptive answers...</p>
          </div>
        ) : !workspaceData?.answers || workspaceData.answers.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
            <FileText className="w-10 h-10 text-slate-400 mx-auto" />
            <h3 className="text-sm font-bold text-slate-800">No Descriptive Answers Found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              This candidate attempt did not record answers for any descriptive questions.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {workspaceData.answers.map((item, idx) => {
              const rawVal = marksState[item.question_id];
              const hasNumericInput = typeof rawVal === 'number' && Number.isFinite(rawVal);
              const numericMarks = hasNumericInput ? rawVal : 0;
              const isSaved = item.evaluation_status === 'EVALUATED';
              const isSavingThis = savingQuestionId === item.question_id;
              const cleanMax = toCleanMarksNumber(item.max_marks, 0);

              let liveClassification = 'PENDING';
              if (isSaved || hasNumericInput) {
                if (numericMarks >= cleanMax) liveClassification = 'CORRECT';
                else if (numericMarks <= 0) liveClassification = 'WRONG';
                else liveClassification = 'PARTIALLY_CORRECT';
              }

              return (
                <div
                  key={item.question_id}
                  className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6 transition hover:border-slate-300"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold font-mono">
                          Question {item.question_number || idx + 1}
                        </span>
                        <span className="text-xs font-semibold text-slate-400">
                          Max: {formatMarks(item.max_marks)} marks
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 leading-relaxed pt-1">
                        {item.question_text}
                      </p>
                    </div>

                    <div className="shrink-0 flex items-center space-x-2">
                      {liveClassification === 'CORRECT' && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Correct</span>
                        </span>
                      )}
                      {liveClassification === 'PARTIALLY_CORRECT' && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 flex items-center space-x-1">
                          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                          <span>Partially Correct</span>
                        </span>
                      )}
                      {liveClassification === 'WRONG' && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200 flex items-center space-x-1">
                          <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                          <span>Wrong</span>
                        </span>
                      )}
                      {liveClassification === 'PENDING' && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center space-x-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          <span>Needs Marks</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Student Submitted Answer */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                      <span>Candidate's Submitted Answer</span>
                      {item.text_answer && item.text_answer.trim() !== '' && item.submitted_at ? (
                        <span className="text-[11px] text-slate-400 font-mono">
                          Submitted:{' '}
                          {new Date(item.submitted_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-mono">
                          Not answered
                        </span>
                      )}
                    </div>

                    <div className="bg-slate-50/80 rounded-2xl border border-slate-200/90 p-5 sm:p-6 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed font-sans select-text">
                      {item.text_answer !== null &&
                      item.text_answer !== undefined &&
                      String(item.text_answer).trim() !== '' ? (
                        item.text_answer
                      ) : (
                        <span className="text-slate-400 italic text-xs">
                          (No answer was submitted by the candidate for this question)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Marks Evaluation & Classification Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="text-xs font-bold text-slate-700">Award Marks:</label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max={cleanMax}
                          placeholder="0"
                          value={rawVal === undefined ? '' : rawVal}
                          disabled={isCandidatePublished || isSavingThis || savingAll || publishing}
                          onChange={(e) =>
                            handleMarkChange(item.question_id, item.max_marks, e.target.value)
                          }
                          className={`w-24 px-3 py-1.5 rounded-xl border text-sm font-bold text-center focus:ring-2 focus:ring-[#003366] focus:outline-none ${
                            isCandidatePublished
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <span className="ml-1.5 text-xs text-slate-500 font-semibold font-mono">
                          / {formatMarks(item.max_marks)}
                        </span>
                      </div>

                      {!isCandidatePublished && (
                        <div className="flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setQuickMarks(item.question_id, item.max_marks, 0)}
                            disabled={isSavingThis || savingAll || publishing}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
                          >
                            0
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickMarks(item.question_id, item.max_marks, 0.5)}
                            disabled={isSavingThis || savingAll || publishing}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
                          >
                            Half
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickMarks(item.question_id, item.max_marks, 1)}
                            disabled={isSavingThis || savingAll || publishing}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
                          >
                            Full
                          </button>
                        </div>
                      )}
                    </div>

                    {!isCandidatePublished && (
                      <button
                        type="button"
                        onClick={() => handleSaveQuestion(item.question_id)}
                        disabled={isSavingThis || savingAll || publishing}
                        className="px-4 py-2 bg-[#003366] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                      >
                        {isSavingThis ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{isSavingThis ? 'Saving...' : 'Save Question'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sticky Bottom Action Bar */}
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 py-3.5 px-4 shadow-lg">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={handlePrevCandidate}
              disabled={currentCandidateIndex <= 0}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Previous Candidate</span>
              <span className="sm:hidden">Prev</span>
            </button>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {!isCandidatePublished && (
                <>
                  <button
                    type="button"
                    onClick={handleSaveAllQuestions}
                    disabled={savingAll || publishing || !hasUnsavedChanges}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:cursor-not-allowed shadow-xs"
                  >
                    {savingAll ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{savingAll ? 'Saving...' : 'Save All Questions'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveAndNext}
                    disabled={savingAll || publishing}
                    className="px-4 py-2 bg-[#003366] hover:bg-blue-900 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <span>Save & Next Student</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {isCandidatePublished ? (
                <button
                  type="button"
                  disabled={reopening}
                  onClick={() => openReopenModal(selectedCandidate)}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reopen Evaluation</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={publishDisabled}
                  title={publishDisabledTitle}
                  onClick={handlePublishResultAndNext}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 shadow-xs ${
                    publishDisabled
                      ? 'bg-emerald-600/40 text-white cursor-not-allowed'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                  }`}
                >
                  {publishing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{publishing ? 'Publishing...' : 'Publish Result & Next'}</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleNextCandidate}
              disabled={
                currentCandidateIndex < 0 ||
                currentCandidateIndex >= navigationCandidates.length - 1
              }
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              <span className="hidden sm:inline">Next Candidate</span>
              <span className="sm:hidden">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  } else {
    screenContent = (
      <div className="space-y-6 max-w-6xl mx-auto pb-16">
        {/* Feedback Notices */}
        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center justify-between text-xs text-red-700 shadow-xs">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-700 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {successMessage && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs text-emerald-800 shadow-xs">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-600 hover:text-emerald-800 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Header & Overview Stats */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6">
            <div className="flex items-start sm:items-center space-x-3.5">
              <EvalixLogo size="lg" variant="emblem" shape="rounded" bordered className="shrink-0 mt-0.5 sm:mt-0" />
              <div className="space-y-1">
                <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
                  <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                    Descriptive Evaluation
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                    Individual Finalization Mode
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Assessment: <strong className="text-slate-800 font-bold">{assessment.title}</strong>{' '}
                  • Grade each candidate independently and publish results as they complete.
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3 flex-wrap gap-y-2">
              <button
                type="button"
                onClick={handleOpenBulkPublishModal}
                disabled={loading || loadingBulkSummary || bulkPublishing || totalCandidates === 0}
                title="Inspect database readiness and publish all saved, eligible student evaluations for this assessment"
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded-xl text-xs font-black transition flex items-center space-x-2 cursor-pointer disabled:cursor-not-allowed shadow-xs"
              >
                {loadingBulkSummary || bulkPublishing ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {loadingBulkSummary
                    ? 'Checking Eligible...'
                    : bulkPublishing
                    ? 'Publishing All...'
                    : globalReadyToPublishCount > 0
                    ? `Publish All (${globalReadyToPublishCount})`
                    : 'Publish All'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => loadDashboardData(true)}
                disabled={refreshing || bulkPublishing}
                className="p-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl transition cursor-pointer"
                title="Refresh queue and metrics"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Overview Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Total Candidates
              </p>
              <p className="text-xl font-black text-slate-900">{totalCandidates}</p>
              <p className="text-[10px] text-slate-400">
                {dashboardData?.total_descriptive_questions || 0} descriptive Qs
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Evaluated Answers
              </p>
              <p className="text-xl font-black text-slate-900">
                {evaluatedAnswers} <span className="text-xs font-semibold text-slate-400">/ {totalAnswers}</span>
              </p>
              <p className="text-[10px] text-slate-400">
                {pendingAnswers} pending answer{pendingAnswers === 1 ? '' : 's'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Published
              </p>
              <p className="text-xl font-black text-emerald-900">
                {queueStatusCounts.published}
              </p>
              <p className="text-[10px] text-emerald-700">Official results released</p>
            </div>

            <div className="p-4 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-800">
                Ready to Publish
              </p>
              <p className="text-xl font-black text-purple-900">
                {queueStatusCounts.readyToPublish}
              </p>
              <p className="text-[10px] text-purple-700">All Qs graded, awaiting publish</p>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                Incomplete
              </p>
              <p className="text-xl font-black text-amber-900">
                {queueStatusCounts.pending + queueStatusCounts.inProgress}
              </p>
              <p className="text-[10px] text-amber-700">Needs manual grading</p>
            </div>
          </div>

          <div className="space-y-1.5 pt-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Overall Evaluation Progress</span>
              <span className="font-bold text-[#003366]">{formatMarks(progressPct)}%</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-[#003366] h-full transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Candidate Evaluation Queue */}
        <div className="space-y-4">
          {/* Cohort Filter Bar (Department, Year, Section) */}
          <AudienceFilterBar
            values={cohortFilter}
            onChange={setCohortFilter}
            onReset={handleClearAllFilters}
            data={(dashboardData?.candidates || []).map((c) => ({
              department: c.department,
              year: c.academic_year,
              section: c.section,
            }))}
            departmentsList={[...ASSESSMENT_DEPARTMENTS]}
            totalFilteredCount={filteredCandidates.length}
            totalCount={dashboardData?.candidates?.length || 0}
            compact
          />

          {/* Search & Status Tabs Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search candidate by name or registration number..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#003366] focus:outline-none"
              />
            </div>

            <div className="flex items-center space-x-1 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({queueStatusCounts.all})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('PENDING')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === 'PENDING'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                Pending ({queueStatusCounts.pending})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('IN_PROGRESS')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === 'IN_PROGRESS'
                    ? 'bg-blue-600 text-white'
                    : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                }`}
              >
                In Progress ({queueStatusCounts.inProgress})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('READY_TO_PUBLISH')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === 'READY_TO_PUBLISH'
                    ? 'bg-purple-600 text-white'
                    : 'bg-purple-50 text-purple-800 hover:bg-purple-100'
                }`}
              >
                Ready ({queueStatusCounts.readyToPublish})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('PUBLISHED')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === 'PUBLISHED'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                Published ({queueStatusCounts.published})
              </button>
            </div>
          </div>

          {/* Candidate Cards List */}
          {paginatedCandidates.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800">No Matching Candidates Found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                No candidate submissions match your active department, year, section, search, or status filters.
              </p>
              {hasAnyFilterActive && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="inline-flex items-center px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {paginatedCandidates.map((cand) => {
                const totalQ = cand.total_descriptive_questions || 0;
                const evalCount = cand.evaluated_count || 0;
                const pendingQ = cand.pending_count || 0;

                const candStatus = candidateWorkflowStatuses.get(cand.attempt_id) || 'PENDING';
                const isPub = candStatus === 'PUBLISHED';
                const isRev = candStatus === 'REVISION_PENDING';
                const isReady = candStatus === 'READY_TO_PUBLISH';

                return (
                  <div
                    key={cand.attempt_id}
                    className="bg-white rounded-2xl border border-slate-200 hover:border-slate-300 p-5 shadow-xs transition flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900">
                          {cand.student_name}
                        </h3>

                        {isPub ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center space-x-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Published</span>
                          </span>
                        ) : isRev ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center space-x-1">
                            <RotateCcw className="w-3 h-3 text-indigo-600" />
                            <span>Revision Pending</span>
                          </span>
                        ) : isReady ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-200 flex items-center space-x-1">
                            <Sparkles className="w-3 h-3 text-purple-600" />
                            <span>Ready to Publish</span>
                          </span>
                        ) : evalCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200 flex items-center space-x-1">
                            <Clock className="w-3 h-3 text-blue-600" />
                            <span>In Progress</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 flex items-center space-x-1">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            <span>Pending Evaluation</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 font-mono">
                        Reg: {cand.roll_number} • Dept: {cand.department} • Year:{' '}
                        {cand.academic_year || 'N/A'} • Sec: {cand.section || 'N/A'}
                      </p>
                    </div>

                    <div className="flex items-center space-x-4 md:space-x-6 flex-wrap gap-y-2">
                      <div className="text-right">
                        <p className="text-xs font-bold text-slate-800">
                          {evalCount} / {totalQ} Evaluated
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {isPub
                            ? `Official Score: ${formatMarks(cand.total_score)} pts`
                            : pendingQ === 0
                            ? 'All answers evaluated'
                            : `${pendingQ} question${pendingQ === 1 ? '' : 's'} remaining`}
                        </p>
                      </div>

                      <div className="flex items-center space-x-2">
                        {isReady && (
                          <button
                            type="button"
                            disabled={publishing}
                            onClick={() => openPublishModal(cand)}
                            className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                            title="Finalize candidate marks and make results visible to student"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Publish</span>
                          </button>
                        )}

                        {isPub && (
                          <button
                            type="button"
                            disabled={reopening}
                            onClick={() => openReopenModal(cand)}
                            className="px-3 py-2 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                            title="Reopen evaluation to correct marks"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-amber-700" />
                            <span>Reopen</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => fetchCandidateAnswers(cand)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs ${
                            isPub
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              : 'bg-[#003366] hover:bg-blue-900 text-white'
                          }`}
                        >
                          <span>{isPub ? 'View Evaluation' : isRev ? 'Revise Marks' : 'Evaluate'}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Bar */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between bg-white px-4 py-3 rounded-2xl border border-slate-200 text-xs text-slate-600 shadow-xs">
              <span className="font-semibold">
                Showing {(currentPage - 1) * pageSize + 1} to{' '}
                {Math.min(currentPage * pageSize, filteredCandidates.length)} of{' '}
                {filteredCandidates.length} candidates
              </span>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50 transition cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-slate-800">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50 transition cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {screenContent}

      {/* ===================================================================== */}
      {/* MODAL 1: PUBLISH CANDIDATE RESULT (Always mounted in both screens)    */}
      {/* ===================================================================== */}
      {candidateToPublish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-100">
            <div className="flex items-center space-x-3 text-emerald-600">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 flex items-center justify-center border border-emerald-200">
                <Send className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Publish Candidate Result?
                </h3>
                <p className="text-xs text-slate-500">
                  Candidate: {candidateToPublish.student_name}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {selectedCandidate?.attempt_id === candidateToPublish.attempt_id && hasUnsavedChanges
                ? 'Pending mark changes will be saved automatically first, and this candidate’s finalized result will become visible in the Student Portal.'
                : 'All descriptive answers for this candidate have been evaluated. Publishing will finalize this candidate’s result and make their official marks and review available in the Student Portal.'}
            </p>

            {publishModalError && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-red-800">Publication Failed</p>
                  <p>{publishModalError}</p>
                </div>
              </div>
            )}

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Candidate:</span>
                <span className="font-bold text-slate-800">{candidateToPublish.student_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Registration Number:</span>
                <span className="font-mono font-bold text-slate-800">{candidateToPublish.roll_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Descriptive Questions:</span>
                <span className="font-bold text-slate-800">
                  {selectedCandidate?.attempt_id === candidateToPublish.attempt_id
                    ? `${answerValidation.evaluatedCount} / ${answerValidation.totalQuestions}`
                    : `${candidateToPublish.evaluated_count} / ${candidateToPublish.total_descriptive_questions}`}{' '}
                  Evaluated
                </span>
              </div>
              {selectedCandidate?.attempt_id === candidateToPublish.attempt_id && workspaceData?.answers && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Descriptive Marks:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {formatMarksPair(
                      sumMarks(Object.values(marksState).map((v) => (typeof v === 'number' ? v : 0))),
                      sumMarks(workspaceData.answers.map((a) => a.max_marks))
                    )}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Assessment:</span>
                <span className="font-semibold text-slate-800">{assessment.title}</span>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                disabled={publishing}
                onClick={() => {
                  setCandidateToPublish(null);
                  setPublishModalError(null);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishing}
                onClick={handlePublishCandidate}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
              >
                {publishing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {publishing
                    ? 'Publishing...'
                    : publishModalError
                    ? 'Retry Publish'
                    : 'Confirm & Publish Result'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: REOPEN EVALUATION (Always mounted in both screens)           */}
      {/* ===================================================================== */}
      {candidateToReopen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-100">
            <div className="flex items-center space-x-3 text-amber-600">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 flex items-center justify-center border border-amber-200">
                <RotateCcw className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Reopen Evaluation?
                </h3>
                <p className="text-xs text-slate-500">
                  Controlled Post-Publication Recovery
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              This candidate's results have already been published. You are about to reopen
              evaluation for this candidate. Continuing will allow you to award or revise marks,
              temporarily hide results from the student portal, and require the updated results to
              be published again.
            </p>

            {reopenModalError && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{reopenModalError}</span>
              </div>
            )}

            <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-amber-900">Candidate Name:</span>
                <span className="font-bold text-amber-950">{candidateToReopen.student_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-900">Registration Number:</span>
                <span className="font-mono font-bold text-amber-950">{candidateToReopen.roll_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-900">Assessment:</span>
                <span className="font-semibold text-amber-950">{assessment.title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-900">Current Status:</span>
                <span className="font-bold text-emerald-700">PUBLISHED</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Reason for Reopening (recorded in audit logs):
              </label>
              <input
                type="text"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="e.g. Correction of descriptive marks after review"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#003366] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                disabled={reopening}
                onClick={() => {
                  setCandidateToReopen(null);
                  setReopenModalError(null);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reopening}
                onClick={handleReopenCandidate}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
              >
                {reopening && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{reopening ? 'Reopening...' : 'Confirm & Reopen Evaluation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: UNSAVED CHANGES GUARD (Always mounted in both screens)       */}
      {/* ===================================================================== */}
      {showUnsavedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-100">
            <div className="flex items-center space-x-3 text-amber-600">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 flex items-center justify-center border border-amber-200">
                <AlertCircle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Unsaved Marks Notice</h3>
                <p className="text-xs text-slate-500">Changes will be discarded</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              You have entered or adjusted marks for this candidate that have not yet been saved. If
              you navigate away now, those modifications will be discarded.
            </p>

            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={cancelNavigation}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Stay on Candidate
              </button>
              <button
                type="button"
                onClick={confirmDiscardAndNavigate}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Discard & Proceed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: ASSESSMENT-LEVEL BULK PUBLISH CONFIRMATION & RESULTS SUMMARY */}
      {/* ===================================================================== */}
      {isBulkPublishModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            {bulkPublishResult ? (
              <>
                <div className="flex items-center space-x-3">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                      bulkPublishResult.failed_count > 0
                        ? 'bg-amber-50 border-amber-200 text-amber-600'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                    }`}
                  >
                    {bulkPublishResult.failed_count > 0 ? (
                      <AlertCircle className="w-5 h-5" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Publishing Completed</h3>
                    <p className="text-xs text-slate-500">Assessment: {assessment.title}</p>
                  </div>
                </div>

                {bulkPublishError && (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{bulkPublishError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Successfully published
                    </span>
                    <p className="text-2xl font-black text-emerald-900">
                      {bulkPublishResult.published_count}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Already published / skipped
                    </span>
                    <p className="text-2xl font-black text-slate-800">
                      {bulkPublishResult.skipped_already_published_count}
                    </p>
                  </div>
                  <div
                    className={`p-3.5 rounded-2xl border space-y-1 ${
                      bulkPublishResult.failed_count > 0
                        ? 'bg-red-50 border-red-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        bulkPublishResult.failed_count > 0 ? 'text-red-700' : 'text-slate-500'
                      }`}
                    >
                      Failed
                    </span>
                    <p
                      className={`text-2xl font-black ${
                        bulkPublishResult.failed_count > 0 ? 'text-red-800' : 'text-slate-800'
                      }`}
                    >
                      {bulkPublishResult.failed_count}
                    </p>
                  </div>
                </div>

                {bulkPublishResult.excluded_incomplete_count > 0 && (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                    <strong>Excluded (unsaved, incomplete, or under revision):</strong>{' '}
                    {bulkPublishResult.excluded_incomplete_count} candidate evaluation
                    {bulkPublishResult.excluded_incomplete_count === 1 ? '' : 's'} left unpublished until saved and completed.
                  </p>
                )}

                {bulkPublishResult.failed_count > 0 &&
                  bulkPublishResult.failed_candidates &&
                  bulkPublishResult.failed_candidates.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold text-red-800">
                        Affected Students (saved evaluations preserved — retry does not re-publish completed results):
                      </p>
                      <div className="max-h-44 overflow-y-auto divide-y divide-red-100 rounded-2xl border border-red-200 bg-red-50/40">
                        {bulkPublishResult.failed_candidates.map((fc) => (
                          <div key={fc.attempt_id} className="p-3 text-xs space-y-0.5">
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span>{fc.student_name}</span>
                              <span className="font-mono text-slate-600">{fc.roll_number}</span>
                            </div>
                            <p className="text-[11px] text-red-700">{fc.error}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="flex items-center justify-end space-x-3 pt-2">
                  {bulkPublishResult.failed_count > 0 && (
                    <button
                      type="button"
                      disabled={bulkPublishing}
                      onClick={() =>
                        handleConfirmBulkPublish(
                          bulkPublishResult.failed_candidates.map((f) => f.attempt_id)
                        )
                      }
                      className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                    >
                      {bulkPublishing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {bulkPublishing
                          ? 'Retrying...'
                          : `Retry Failed (${bulkPublishResult.failed_count})`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={bulkPublishing}
                    onClick={() => {
                      const pubCount = bulkPublishResult.published_count;
                      const skippedCount = bulkPublishResult.skipped_already_published_count;
                      const failCount = bulkPublishResult.failed_count;
                      setIsBulkPublishModalOpen(false);
                      setBulkPublishResult(null);
                      setBulkPublishError(null);
                      setSuccessMessage(
                        failCount === 0
                          ? `Publishing Completed: ${pubCount} published, ${skippedCount} already published/skipped.`
                          : `Publishing Completed with ${failCount} failure(s): ${pubCount} published, ${skippedCount} skipped.`
                      );
                    }}
                    className="px-5 py-2 bg-[#003366] hover:bg-blue-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
                  >
                    Done
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center space-x-3 text-emerald-600">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 flex items-center justify-center border border-emerald-200">
                    <Send className="w-5 h-5 text-emerald-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Publish All Results?</h3>
                    <p className="text-xs text-slate-500">
                      Assessment: {bulkPublishSummary?.assessment_title || assessment.title}
                    </p>
                  </div>
                </div>

                {bulkPublishSummary && bulkPublishSummary.eligible_count > 0 ? (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    You are about to publish{' '}
                    <strong className="text-slate-900">{bulkPublishSummary.eligible_count}</strong>{' '}
                    saved student evaluation{bulkPublishSummary.eligible_count === 1 ? '' : 's'} for
                    this assessment. Once published, students will be able to view their results
                    according to the configured result-visibility rules.
                  </p>
                ) : (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl p-3.5 leading-relaxed">
                    There are currently <strong>0</strong> saved, unpublished student evaluations
                    eligible for publishing in the database for this assessment. Save all required
                    question evaluations for at least one pending candidate before publishing.
                  </p>
                )}

                {bulkPublishError && (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-red-800">Bulk Publishing Error</p>
                      <p>{bulkPublishError}</p>
                    </div>
                  </div>
                )}

                {bulkPublishSummary && (
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-600 font-medium">
                        Total saved evaluations eligible for publishing:
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black">
                        {bulkPublishSummary.eligible_count}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-600 font-medium">
                        Already published evaluations (skipped):
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800 font-bold">
                        {bulkPublishSummary.already_published_count}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-600 font-medium">
                        Unsaved or incomplete evaluations excluded:
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                        {bulkPublishSummary.excluded_incomplete_count}
                      </span>
                    </div>
                    {(bulkPublishSummary.revision_pending_count > 0 ||
                      bulkPublishSummary.invalid_count > 0) && (
                      <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                        Includes{' '}
                        {bulkPublishSummary.revision_pending_count > 0
                          ? `${bulkPublishSummary.revision_pending_count} under revision`
                          : ''}
                        {bulkPublishSummary.revision_pending_count > 0 &&
                        bulkPublishSummary.invalid_count > 0
                          ? ' and '
                          : ''}
                        {bulkPublishSummary.invalid_count > 0
                          ? `${bulkPublishSummary.invalid_count} invalid marks`
                          : ''}
                        .
                      </p>
                    )}
                  </div>
                )}

                {bulkPublishing && (
                  <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl flex items-center space-x-2.5 text-xs text-blue-900">
                    <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                    <span>
                      Publishing saved evaluations on the server... Please wait for confirmation.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end space-x-3 pt-2">
                  <button
                    type="button"
                    disabled={bulkPublishing}
                    onClick={() => {
                      setIsBulkPublishModalOpen(false);
                      setBulkPublishError(null);
                    }}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      bulkPublishing ||
                      !bulkPublishSummary ||
                      bulkPublishSummary.eligible_count === 0
                    }
                    onClick={() => handleConfirmBulkPublish()}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:cursor-not-allowed shadow-xs"
                  >
                    {bulkPublishing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {bulkPublishing
                        ? 'Publishing All...'
                        : bulkPublishError
                        ? 'Retry & Publish All'
                        : 'Confirm & Publish All'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
