import { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  Plus,
  Trash2,
  Edit2,
  AlertCircle,
  Trophy,
  ShieldAlert,
  Send,
  Lock,
  Archive,
  RefreshCw,
  Layers,
  CheckCircle2,
  Radio,
  UserCheck,
  Sparkles,
  UserPlus,
  Search,
  CheckSquare,
  Square,
  RotateCcw,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Check,
  X,
  BarChart3,
  GraduationCap,
  ChevronUp,
  ChevronDown,
  Building2,
  Eye,
  Settings,
} from 'lucide-react';
import {
  assessmentService,
  supabase,
  generateQuestionBankTemplateCsv,
  exportQuestionsToCsv,
  parseQuestionBankCsv,
  readTextFromFile,
  type QuestionBankImportResult,
  type Assessment,
  type AssessmentQuestion,
  type QuestionType,
  type AnswerMode,
  type LeaderboardEntry,
  extractErrorMessage,
  ACADEMIC_YEARS,
  ASSESSMENT_DEPARTMENTS,
  ALL_YEARS_OPTION,
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  DEPARTMENTS,
  getSectionsForDepartment,
  formatElapsedTime,
  formatDateTime12h,
  formatMarks,
  sumMarks,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  normalizeGuestValidationMode,
  normalizeGuestRequiredFields,
  validateMandatorySectionSelection,
  buildAssessmentDetailsDiff,
  buildAssessmentScheduleDiff,
  type GuestValidationMode,
  type GuestIdentityField,
  EvalixLogo,
} from '@kits-eos/shared';
import {
  GuestValidationConfigPanel,
  getAdminAccessModeLabel,
} from '../../components/assessments/GuestValidationConfigPanel';
import {
  StudentAttemptInspectionModal,
  type AttemptInspectionFallbackCandidate,
} from '../../components/assessments/StudentAttemptInspectionModal';
import { getCoordinatorSessionToken } from '../../utils/coordinatorSession';
import { AssessmentDeleteModal } from '../../components/assessments/AssessmentDeleteModal';
import { AttemptDeleteModal } from '../../components/assessments/AttemptDeleteModal';
import { AssessmentReopenModal } from '../../components/assessments/AssessmentReopenModal';
import { AssessmentRevisionEditorModal } from '../../components/assessments/AssessmentRevisionEditorModal';
import { AssessmentReportView } from '../../components/assessments/AssessmentReportView';
import { DescriptiveEvaluationWorkspace } from '../../components/assessments/DescriptiveEvaluationWorkspace';
import { QuestionBankImportPreviewCard } from '../../components/assessments/QuestionBankImportPreviewCard';
import { AudienceFilterBar, type AudienceFilterValues } from '../../components/assessments/AudienceFilterBar';
import { DateTimePicker } from '../../components/ui/DateTimePicker';

export function AssessmentDetails() {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const totalQuestionsPoints = useMemo(() => (questions || []).reduce((sum, q) => sum + (Number(q.points) || 0), 0), [questions]);
  const [attempts, setAttempts] = useState<any[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [coordinatorAssignment, setCoordinatorAssignment] = useState<any | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [isRevisionEditorOpen, setIsRevisionEditorOpen] = useState(false);
  const [reopenSuccessNotice, setReopenSuccessNotice] = useState<string | null>(null);

  // Question Bank Import / Export State
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importCsvText, setImportCsvText] = useState<string>('');
  const [importDefaultMarks, setImportDefaultMarks] = useState<number>(5);
  const [importParseResult, setImportParseResult] = useState<QuestionBankImportResult | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importReading, setImportReading] = useState(false);
  const [importSuccessMessage, setImportSuccessMessage] = useState<string | null>(null);
  const [importErrorMessage, setImportErrorMessage] = useState<string | null>(null);
  const [importTargetRevisionId, setImportTargetRevisionId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Attempt Record Management State
  const [selectedAttemptIds, setSelectedAttemptIds] = useState<string[]>([]);
  const [isAttemptDeleteModalOpen, setIsAttemptDeleteModalOpen] = useState(false);
  const [targetAttemptIdsToDelete, setTargetAttemptIdsToDelete] = useState<string[]>([]);
  const [attemptSearchQuery, setAttemptSearchQuery] = useState('');
  const [attemptStatusFilter, setAttemptStatusFilter] = useState<'ALL' | 'IN_PROGRESS' | 'SUBMITTED' | 'TERMINATED' | 'EXPIRED'>('ALL');
  const [attemptCohortFilter, setAttemptCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });
  const [attemptSortBy, setAttemptSortBy] = useState<
    'START_DESC' | 'START_ASC' | 'SCORE_DESC' | 'SCORE_ASC' | 'SUBMIT_DESC' | 'DURATION_DESC' | 'DURATION_ASC'
  >('START_DESC');
  const [attemptActionSuccess, setAttemptActionSuccess] = useState<string | null>(null);

  // Coordinator Assignment Modal State
  const [isAssignCoordModalOpen, setIsAssignCoordModalOpen] = useState(false);
  const [coordName, setCoordName] = useState('');
  const [coordUsername, setCoordUsername] = useState('');
  const [coordPassword, setCoordPassword] = useState('');
  const [coordPhone, setCoordPhone] = useState('');
  const [coordError, setCoordError] = useState<string | null>(null);
  const [coordLoading, setCoordLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'QUESTIONS' | 'QUESTION_BANK' | 'PREVIEW' | 'ATTEMPTS' | 'EVALUATION' | 'LEADERBOARD' | 'COORDINATOR' | 'REPORT'>('QUESTIONS');

  // Edit Assessment Settings State
  const [isEditSettingsOpen, setIsEditSettingsOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editConductedBy, setEditConductedBy] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editDurationMinutes, setEditDurationMinutes] = useState(60);
  const [editTotalQuestionsCount, setEditTotalQuestionsCount] = useState(10);
  const [editPassingPercentage, setEditPassingPercentage] = useState(40);
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editIncludeGlobal, setEditIncludeGlobal] = useState(false);
  const [editRandomizeQuestions, setEditRandomizeQuestions] = useState(false);
  const [editRandomizeOptions, setEditRandomizeOptions] = useState(false);
  const [editEventId, setEditEventId] = useState('');
  const [editSubEventId, setEditSubEventId] = useState('');
  const [editEligibleYear, setEditEligibleYear] = useState<string>('1st Year');
  const [editEligibleDepartment, setEditEligibleDepartment] = useState<string>(ALL_DEPARTMENTS_OPTION);
  const [editEligibleSection, setEditEligibleSection] = useState<string>(ALL_SECTIONS_OPTION);
  const [editEligibleSections, setEditEligibleSections] = useState<string[]>([]);
  const [editAccessMode, setEditAccessMode] = useState<'AUTHENTICATED' | 'GUEST'>('AUTHENTICATED');
  const [editGuestValidationMode, setEditGuestValidationMode] = useState<GuestValidationMode>('OPEN_GUEST');
  const [editGuestRequiredFields, setEditGuestRequiredFields] = useState<GuestIdentityField[]>(['full_name']);
  const [eventsList, setEventsList] = useState<Array<{ id: string; name: string }>>([]);
  const [subEventsList, setSubEventsList] = useState<Array<{ id: string; name: string; event_id: string }>>([]);
  const [editSettingsError, setEditSettingsError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('events').select('id, name').order('name').then(({ data }) => {
      if (data) setEventsList(data);
    });
    supabase.from('sub_events').select('id, name, event_id').order('name').then(({ data }) => {
      if (data) setSubEventsList(data);
    });
  }, []);

  // Question Modal State
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionText, setQuestionText] = useState('');
  const [questionType, setQuestionType] = useState<QuestionType>('MCQ');
  const [answerMode, setAnswerMode] = useState<AnswerMode>('SINGLE');
  const [points, setPoints] = useState<number>(5);
  const [options, setOptions] = useState<Array<{ option_text: string; is_correct: boolean }>>([
    { option_text: '', is_correct: true },
    { option_text: '', is_correct: false },
    { option_text: '', is_correct: false },
    { option_text: '', is_correct: false },
  ]);
  const [correctBoolean, setCorrectBoolean] = useState<boolean>(true);
  const [explanation, setExplanation] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);

  // Violations Audit Modal State
  const [selectedAttemptForViolations, setSelectedAttemptForViolations] = useState<any | null>(null);
  const [violationsList, setViolationsList] = useState<any[]>([]);
  const [loadingViolations, setLoadingViolations] = useState(false);

  // Detailed Answer / Attempt Inspection Modal State
  const [inspectAttempt, setInspectAttempt] = useState<AttemptInspectionFallbackCandidate | null>(null);

  const loadData = async () => {
    if (!assessmentId) return;
    setLoading(true);
    setError(null);
    try {
      const [asmRes, qRes, coordRes] = await Promise.all([
        assessmentService.getAdminAssessmentById(assessmentId),
        assessmentService.getAdminQuestions(assessmentId),
        assessmentService.getCoordinatorAssignment(assessmentId),
      ]);

      if (asmRes.error) throw asmRes.error;
      setAssessment(asmRes.data);
      setQuestions(qRes.data || []);
      setCoordinatorAssignment(coordRes.data || null);
    } catch (err: any) {
      console.error('Failed to load assessment details:', err);
      setError(err.message || 'Unable to load assessment details.');
    } finally {
      setLoading(false);
    }
  };

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let pwd = '';
    for (let i = 0; i < 10; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setCoordPassword(pwd);
  };

  const handleAssignCoordinator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessment) return;
    setCoordError(null);

    if (!coordName.trim() || !coordUsername.trim() || !coordPassword.trim()) {
      setCoordError('Display name, username, and password are required.');
      return;
    }
    if (coordUsername.trim().length < 3) {
      setCoordError('Username must be at least 3 characters.');
      return;
    }
    if (coordPassword.trim().length < 6) {
      setCoordError('Password must be at least 6 characters.');
      return;
    }

    setCoordLoading(true);
    try {
      const { error: err } = await assessmentService.assignCoordinator(assessment.id, {
        name: coordName.trim(),
        username: coordUsername.trim(),
        password: coordPassword.trim(),
        phone: coordPhone.trim() || undefined,
      });

      if (err) throw err;
      setIsAssignCoordModalOpen(false);
      setCoordName('');
      setCoordUsername('');
      setCoordPassword('');
      setCoordPhone('');
      await loadData();
    } catch (err: any) {
      console.error('Failed to assign coordinator:', err);
      setCoordError(err.message || 'Failed to assign coordinator.');
    } finally {
      setCoordLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    setSelectedAttemptIds([]);
    setAttemptActionSuccess(null);

    const coordErrorParam = searchParams.get('coordError');
    const tabParam = searchParams.get('tab');
    if (tabParam === 'COORDINATOR') {
      setActiveTab('COORDINATOR');
    }
    if (coordErrorParam) {
      setError(`Coordinator Assignment Warning: ${coordErrorParam}`);
      setIsAssignCoordModalOpen(true);
    }
  }, [assessmentId, searchParams]);

  const refreshAttempts = async () => {
    if (!assessmentId) return;
    const coordToken = getCoordinatorSessionToken();
    const res = await assessmentService.getScopedAttempts(assessmentId, coordToken || undefined);
    if (!res.error && res.data) {
      setAttempts(res.data);
    }
  };

  // Load secondary data when switching tabs
  useEffect(() => {
    if (!assessmentId) return;
    if (activeTab === 'ATTEMPTS') {
      refreshAttempts();
    } else if (activeTab === 'LEADERBOARD') {
      assessmentService.getAssessmentLeaderboard(assessmentId).then((res) => {
        if (!res.error && res.data) setLeaderboard(res.data);
      });
    }
  }, [activeTab, assessmentId]);

  const hasDescriptiveQuestions = useMemo(
    () => questions.some((q) => q.question_type === 'DESCRIPTIVE'),
    [questions]
  );

  // Attempt monitoring summary metrics
  const attemptMetrics = useMemo(() => {
    const total = attempts.length;
    const inProgress = attempts.filter((a) => a.status === 'IN_PROGRESS').length;
    const submitted = attempts.filter((a) => a.status === 'SUBMITTED').length;
    const expiredOrTerminated = attempts.filter((a) => a.status === 'EXPIRED' || a.status === 'TERMINATED').length;
    const submittedList = attempts.filter((a) => a.status === 'SUBMITTED' && a.score !== null && a.score !== undefined);

    let avgScore = '—';
    let highestScore = '—';
    let lowestScore = '—';
    let avgDuration = '—';

    if (submittedList.length > 0) {
      const scores = submittedList.map((a) => Number(a.score) || 0);
      const totalScore = sumMarks(scores);
      avgScore = formatMarks(Math.round((totalScore / submittedList.length) * 100) / 100);
      highestScore = formatMarks(Math.max(...scores));
      lowestScore = formatMarks(Math.min(...scores));

      const validDurations = submittedList
        .map((a) => Number(a.total_response_time_seconds) || 0)
        .filter((d) => d > 0);
      if (validDurations.length > 0) {
        const avgSec = Math.round(validDurations.reduce((sum, d) => sum + d, 0) / validDurations.length);
        avgDuration = formatElapsedTime(avgSec);
      }
    }

    return {
      total,
      inProgress,
      submitted,
      expiredOrTerminated,
      avgScore,
      highestScore,
      lowestScore,
      avgDuration,
    };
  }, [attempts]);

  // Filtered and sorted attempts based on search, status, department, and sort criteria
  const filteredAttempts = useMemo(() => {
    const filtered = attempts.filter((att) => {
      const q = attemptSearchQuery.trim().toLowerCase();
      const matchesSearch =
        q === '' ||
        (att.student_name && att.student_name.toLowerCase().includes(q)) ||
        (att.roll_number && att.roll_number.toLowerCase().includes(q)) ||
        (att.student_id && att.student_id.toLowerCase().includes(q)) ||
        (att.college_name && att.college_name.toLowerCase().includes(q)) ||
        (att.students?.full_name && att.students.full_name.toLowerCase().includes(q)) ||
        (att.students?.roll_number && att.students.roll_number.toLowerCase().includes(q)) ||
        (att.students?.email && att.students.email.toLowerCase().includes(q));

      const matchesStatus = attemptStatusFilter === 'ALL' || att.status === attemptStatusFilter;

      const attDept = att.department || att.guest_department || att.students?.department;
      const attYear = att.academic_year || att.year_of_study || att.students?.year_of_study;
      const attSec = att.section || att.guest_section || att.students?.section;

      const matchesDept = matchesCohortDepartment(attDept, attemptCohortFilter.department);
      const matchesYear = matchesCohortYear(attYear, attemptCohortFilter.year);
      const matchesSec = matchesCohortSection(attSec, attemptCohortFilter.section);

      return matchesSearch && matchesStatus && matchesDept && matchesYear && matchesSec;
    });

    return filtered.sort((a, b) => {
      if (attemptSortBy === 'SCORE_DESC') {
        return (Number(b.score) || 0) - (Number(a.score) || 0);
      }
      if (attemptSortBy === 'SCORE_ASC') {
        return (Number(a.score) || 0) - (Number(b.score) || 0);
      }
      if (attemptSortBy === 'START_ASC') {
        const timeA = a.started_at ? new Date(a.started_at).getTime() : 0;
        const timeB = b.started_at ? new Date(b.started_at).getTime() : 0;
        return timeA - timeB;
      }
      if (attemptSortBy === 'SUBMIT_DESC') {
        const timeA = a.submitted_at ? new Date(a.submitted_at).getTime() : 0;
        const timeB = b.submitted_at ? new Date(b.submitted_at).getTime() : 0;
        return timeB - timeA;
      }
      if (attemptSortBy === 'DURATION_DESC') {
        return (Number(b.total_response_time_seconds) || 0) - (Number(a.total_response_time_seconds) || 0);
      }
      if (attemptSortBy === 'DURATION_ASC') {
        return (Number(a.total_response_time_seconds) || 0) - (Number(b.total_response_time_seconds) || 0);
      }
      // Default: START_DESC
      const timeA = a.started_at ? new Date(a.started_at).getTime() : 0;
      const timeB = b.started_at ? new Date(b.started_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [attempts, attemptSearchQuery, attemptStatusFilter, attemptCohortFilter, attemptSortBy]);

  // Selection actions
  const toggleSelectAttempt = (id: string) => {
    setSelectedAttemptIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredAttempts.map((a) => a.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedAttemptIds.includes(id));
    if (allSelected) {
      setSelectedAttemptIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedAttemptIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleOpenSingleDelete = (attemptId: string) => {
    setTargetAttemptIdsToDelete([attemptId]);
    setIsAttemptDeleteModalOpen(true);
  };

  const handleOpenBulkDelete = () => {
    if (selectedAttemptIds.length === 0) return;
    setTargetAttemptIdsToDelete(selectedAttemptIds);
    setIsAttemptDeleteModalOpen(true);
  };

  // ==========================================================================
  // Question Bank Import / Export Handlers
  // ==========================================================================

  const downloadCsvFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadTemplate = () => {
    const csv = generateQuestionBankTemplateCsv();
    downloadCsvFile(csv, 'kits_eos_question_bank_template.csv');
  };

  const handleExportCsv = () => {
    if (!assessment || questions.length === 0) return;
    const { filename, csvContent } = exportQuestionsToCsv(questions, assessment.title);
    downloadCsvFile(csvContent, filename);
  };

  const handleCancelImportFile = () => {
    setImportFile(null);
    setImportCsvText('');
    setImportParseResult(null);
    setImportErrorMessage(null);
    setImportSuccessMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setImportErrorMessage('File size exceeds 5MB limit. Please upload a smaller CSV file.');
      try {
        inputEl.value = '';
      } catch {}
      return;
    }

    setImportErrorMessage(null);
    setImportSuccessMessage(null);
    setImportTargetRevisionId(null);
    setImportFile(file);
    setImportReading(true);

    try {
      const text = await readTextFromFile(file);

      // Validate non-binary
      if (text.includes('\0')) {
        setImportErrorMessage('The selected file contains binary data and is not a valid CSV text file.');
        setImportFile(null);
        return;
      }

      setImportCsvText(text);
      const parsed = parseQuestionBankCsv(text, { defaultMarks: importDefaultMarks });
      setImportParseResult(parsed);

      if (!parsed.isValid && parsed.validQuestions.length === 0) {
        const firstErr = parsed.errors[0]?.message || 'CSV file does not contain valid questions.';
        setImportErrorMessage(`CSV validation issue: ${firstErr}`);
      }
    } catch (err: any) {
      console.error('Failed to parse question CSV:', err);
      setImportErrorMessage(err.message || 'Failed to read the selected file. Please try again.');
      setImportFile(null);
    } finally {
      setImportReading(false);
      // Safely reset input value so re-selecting the exact same file fires onChange reliably
      try {
        inputEl.value = '';
      } catch {}
    }
  };

  const handleDefaultMarksChange = (val: number) => {
    const sanitizedVal = Math.max(0, val);
    setImportDefaultMarks(sanitizedVal);
    if (importCsvText) {
      const parsed = parseQuestionBankCsv(importCsvText, { defaultMarks: sanitizedVal });
      setImportParseResult(parsed);
    }
  };

  const handleCommitImport = async () => {
    if (!assessment || !importParseResult || importParseResult.validQuestions.length === 0) return;

    setImportLoading(true);
    setImportErrorMessage(null);
    setImportSuccessMessage(null);

    try {
      const { data, error: err } = await assessmentService.importAssessmentQuestions(
        assessment.id,
        importParseResult.validQuestions,
        importDefaultMarks,
        getCoordinatorSessionToken() || undefined
      );

      if (err) throw err;

      setImportSuccessMessage(
        data?.message || `Successfully appended ${importParseResult.validQuestions.length} questions.`
      );

      if (data?.mode === 'DRAFT_REVISION' && data?.revision_id) {
        setImportTargetRevisionId(data.revision_id);
      }

      setImportFile(null);
      setImportCsvText('');
      setImportParseResult(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      await loadData();
    } catch (err: any) {
      console.error('Question bank import failed:', err);
      setImportErrorMessage(err.message || 'Server error while importing questions.');
    } finally {
      setImportLoading(false);
    }
  };

  const openEditSettingsModal = () => {
    if (!assessment) return;
    setEditTitle(assessment.title || '');
    setEditConductedBy(assessment.conducted_by || '');
    setEditDescription(assessment.description || '');
    setEditInstructions(assessment.instructions || '');
    setEditDurationMinutes(assessment.duration_minutes || 60);
    setEditTotalQuestionsCount(assessment.total_questions_count || Math.max(questions.length, 10));
    setEditPassingPercentage(assessment.passing_percentage || 40);
    setEditStartTime(assessment.start_time || '');
    setEditEndTime(assessment.end_time || '');
    setEditIncludeGlobal(Boolean(assessment.include_in_global_leaderboard));
    setEditRandomizeQuestions(Boolean(assessment.randomize_questions));
    setEditRandomizeOptions(Boolean(assessment.randomize_options));
    setEditEventId(assessment.event_id || '');
    setEditSubEventId(assessment.sub_event_id || '');
    setEditEligibleYear(assessment.eligible_year || '1st Year');
    setEditEligibleDepartment(assessment.eligible_department || ALL_DEPARTMENTS_OPTION);
    setEditEligibleSection(assessment.eligible_section || ALL_SECTIONS_OPTION);
    setEditEligibleSections(Array.isArray(assessment.eligible_sections) ? assessment.eligible_sections : []);
    setEditAccessMode(assessment.access_mode || 'AUTHENTICATED');
    const resolvedValidationMode = normalizeGuestValidationMode(assessment.guest_validation_mode);
    setEditGuestValidationMode(resolvedValidationMode);
    setEditGuestRequiredFields(
      normalizeGuestRequiredFields(assessment.guest_required_fields, resolvedValidationMode)
    );
    setEditSettingsError(null);
    setIsEditSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessment) return;
    setEditSettingsError(null);

    if (!editTitle.trim()) {
      setEditSettingsError('Assessment title is required.');
      return;
    }

    if (!editEligibleYear) {
      setEditSettingsError('Academic year is required.');
      return;
    }

    if (editDurationMinutes < 1) {
      setEditSettingsError('Duration must be at least 1 minute.');
      return;
    }

    if (editTotalQuestionsCount < 1) {
      setEditSettingsError('Total questions count must be at least 1.');
      return;
    }

    const start = new Date(editStartTime);
    const end = new Date(editEndTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      setEditSettingsError('Please provide valid start and end dates.');
      return;
    }

    if (end <= start) {
      setEditSettingsError('Closing end time must be strictly after the start time.');
      return;
    }

    const hasCommencedAttempts = attempts.length > 0;
    if (hasCommencedAttempts && editDurationMinutes !== assessment.duration_minutes) {
      setEditSettingsError('Assessment duration cannot be changed after student attempts have commenced.');
      return;
    }
    if (hasCommencedAttempts && editTotalQuestionsCount !== assessment.total_questions_count) {
      setEditSettingsError('Planned question count cannot be changed after student attempts have commenced.');
      return;
    }


    if (hasCommencedAttempts && (editRandomizeQuestions !== Boolean(assessment.randomize_questions) || editRandomizeOptions !== Boolean(assessment.randomize_options))) {
      setEditSettingsError('Question and option randomization settings cannot be altered after student attempts have commenced.');
      return;
    }

    const sectionValidation = validateMandatorySectionSelection(editEligibleSections, editEligibleSection);
    if (!sectionValidation.valid) {
      setEditSettingsError(sectionValidation.error || 'Section eligibility selection is required.');
      return;
    }

    const detailsDiff = buildAssessmentDetailsDiff(
      {
        title: editTitle.trim(),
        description: editDescription.trim(),
        instructions: editInstructions.trim(),
        duration_minutes: editDurationMinutes,
        total_questions_count: editTotalQuestionsCount,
        passing_percentage: editPassingPercentage,
        include_in_global_leaderboard: editIncludeGlobal,
        randomize_questions: editRandomizeQuestions,
        randomize_options: editRandomizeOptions,
        event_id: editEventId || null,
        sub_event_id: editSubEventId || null,
        eligible_year: editEligibleYear,
        eligible_department: editEligibleDepartment,
        eligible_section: sectionValidation.eligibleSectionLabel,
        eligible_sections: sectionValidation.normalizedSections,
        access_mode: editAccessMode,
        guest_validation_mode: editGuestValidationMode,
        guest_required_fields: normalizeGuestRequiredFields(
          editGuestRequiredFields,
          editGuestValidationMode
        ),
        conducted_by: editConductedBy.trim() || null,
      },
      assessment
    );

    const scheduleDiff = buildAssessmentScheduleDiff(
      start.toISOString(),
      end.toISOString(),
      assessment.start_time,
      assessment.end_time
    );

    if (!detailsDiff.changed && !scheduleDiff.changed) {
      setIsEditSettingsOpen(false);
      return;
    }

    setActionLoading(true);
    try {
      // 1. Update non-schedule assessment configuration fields only if changed
      if (detailsDiff.changed) {
        const { error: err } = await assessmentService.updateAssessmentDetails(
          assessment.id,
          detailsDiff.patch
        );
        if (err) throw err;
      }

      // 2. Log section/audience change to eligibility audit table if audience scope changed
      const audienceScopeDiffer =
        detailsDiff.sectionsDiffer ||
        'eligible_year' in detailsDiff.patch ||
        'eligible_department' in detailsDiff.patch;

      if (audienceScopeDiffer) {
        const { error: secErr } = await assessmentService.adminUpdateAssessmentSections(
          assessment.id,
          sectionValidation.normalizedSections,
          editEligibleYear,
          editEligibleDepartment,
          'Updated from assessment settings modal',
          getCoordinatorSessionToken() || undefined
        );
        if (secErr) throw secErr;
      }

      // 3. Update schedule timestamps ONLY when start_time and/or end_time was explicitly changed
      if (scheduleDiff.changed) {
        const { error: schedErr } = await assessmentService.updateAssessmentSchedule(
          assessment.id,
          scheduleDiff.patch
        );
        if (schedErr) throw schedErr;
      }

      setIsEditSettingsOpen(false);
      await loadData();
    } catch (err: any) {
      console.error('Failed to update assessment settings:', err);
      setEditSettingsError(err.message || 'Failed to update assessment settings.');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePublish = async () => {
    if (!assessment) return;
    if ((questions?.length ?? 0) === 0) {
      setError('Cannot publish an assessment with zero questions. Add at least one question first.');
      return;
    }

    if (!assessment.eligible_year) {
      setError('Academic year must be selected before publishing an assessment. Please edit settings to configure the target academic year.');
      return;
    }

    const isStandalone = !assessment.event_id && !assessment.sub_event_id;
    if (isStandalone && !coordinatorAssignment) {
      setError('Standalone assessments must have an assigned coordinator before publication. Please assign an available coordinator in the "Coordinator & Live Host" tab first.');
      setActiveTab('COORDINATOR');
      setIsAssignCoordModalOpen(true);
      return;
    }

    if (!window.confirm('Are you sure you want to publish this assessment? Once published, questions are immutable.')) {
      return;
    }

    setActionLoading(true);
    setError(null);
    try {
      const { error: err } = await assessmentService.publishAssessment(assessment.id);
      if (err) throw err;
      await loadData();
    } catch (err: any) {
      console.error('Publish failed:', err);
      const formatted = extractErrorMessage(err, 'Failed to publish assessment.');
      setError(formatted);
      if (formatted.toLowerCase().includes('coordinator') || formatted.toLowerCase().includes('standalone')) {
        setActiveTab('COORDINATOR');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleClose = async () => {
    if (!assessment) return;
    if (!window.confirm('Are you sure you want to close this assessment? Students will no longer be able to start new attempts.')) {
      return;
    }

    setActionLoading(true);
    try {
      const { error: err } = await assessmentService.closeAssessment(assessment.id);
      if (err) throw err;
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to close assessment.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleArchive = async () => {
    if (!assessment) return;
    if (!window.confirm('Archive this assessment? This will safely archive it while preserving all student records.')) return;

    setActionLoading(true);
    try {
      const token = getCoordinatorSessionToken();
      const { error: err } = await assessmentService.archiveAssessment(assessment.id, token);
      if (err) throw err;
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to archive assessment.');
    } finally {
      setActionLoading(false);
    }
  };

  // Question Modal Handlers
  const openNewQuestionModal = () => {
    setEditingQuestionId(null);
    setQuestionText('');
    setQuestionType('MCQ');
    setAnswerMode('SINGLE');
    setPoints(5);
    setOptions([
      { option_text: '', is_correct: true },
      { option_text: '', is_correct: false },
      { option_text: '', is_correct: false },
      { option_text: '', is_correct: false },
    ]);
    setCorrectBoolean(true);
    setExplanation('');
    setModalError(null);
    setIsQuestionModalOpen(true);
  };

  const openEditQuestionModal = (q: AssessmentQuestion) => {
    setEditingQuestionId(q.id);
    setQuestionText(q.question_text);
    setQuestionType(q.question_type);
    setAnswerMode(q.answer_mode || 'SINGLE');
    setPoints(q.points);
    if (q.question_type === 'MCQ' && q.options && q.options.length > 0) {
      setOptions(q.options.map((o) => ({ option_text: o.option_text, is_correct: Boolean(o.is_correct) })));
    } else {
      setOptions([
        { option_text: '', is_correct: true },
        { option_text: '', is_correct: false },
        { option_text: '', is_correct: false },
      ]);
    }
    setCorrectBoolean(q.correct_boolean ?? true);
    setExplanation(q.explanation || '');
    setModalError(null);
    setIsQuestionModalOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessment) return;
    setModalError(null);

    if (!questionText.trim()) {
      setModalError('Question text cannot be empty or whitespace.');
      return;
    }

    if (points <= 0 || isNaN(points)) {
      setModalError('Points must be a positive number greater than 0.');
      return;
    }

    if (questionType === 'MCQ') {
      if (options.length < 3 || options.length > 5) {
        setModalError('MCQ questions must have between 3 and 5 options.');
        return;
      }

      for (let i = 0; i < options.length; i++) {
        if (!options[i].option_text.trim()) {
          setModalError(`Option ${i + 1} text cannot be blank.`);
          return;
        }
      }

      const correctCount = options.filter((o) => o.is_correct).length;
      if (answerMode === 'MULTIPLE') {
        if (correctCount < 2) {
          setModalError('Multiple-answer MCQ must have at least two correct options marked.');
          return;
        }
      } else {
        if (correctCount !== 1) {
          setModalError('Single-answer MCQ must have exactly one correct option marked.');
          return;
        }
      }
    }

    setActionLoading(true);
    try {
      const { error: err } = await assessmentService.saveQuestionAndOptions({
        assessment_id: assessment.id,
        question_id: editingQuestionId,
        question_text: questionText.trim(),
        question_type: questionType,
        answer_mode: questionType === 'MCQ' ? answerMode : undefined,
        points: points,
        time_limit_seconds: 60,
        is_manual_timer: false,
        explanation: explanation.trim() || null,
        options: questionType === 'MCQ' ? options : undefined,
        correct_boolean: questionType === 'TRUE_FALSE' ? correctBoolean : undefined,
      });

      if (err) throw err;
      setIsQuestionModalOpen(false);
      await loadData();
    } catch (err: any) {
      console.error('Failed to save question:', err);
      setModalError(err.message || 'Failed to save question.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!assessment) return;
    if (!window.confirm('Delete this question?')) return;
    setActionLoading(true);
    setError(null);
    try {
      const { error: err } = await assessmentService.bulkDeleteQuestions(assessment.id, [questionId]);
      if (err) throw err;
      setSelectedQuestionIds((prev) => prev.filter((id) => id !== questionId));
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete question.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBulkDeleteQuestions = async () => {
    if (!assessment || selectedQuestionIds.length === 0) return;
    if (
      !window.confirm(
        `Are you sure you want to delete ${selectedQuestionIds.length} selected question(s)?`
      )
    ) {
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      const { error: err } = await assessmentService.bulkDeleteQuestions(
        assessment.id,
        selectedQuestionIds
      );
      if (err) throw err;
      setSelectedQuestionIds([]);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete selected questions.');
    } finally {
      setActionLoading(false);
    }
  };

  const toggleSelectAllQuestions = () => {
    if (selectedQuestionIds.length === questions.length) {
      setSelectedQuestionIds([]);
    } else {
      setSelectedQuestionIds(questions.map((q) => q.id));
    }
  };

  const toggleSelectQuestion = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleMoveQuestion = async (index: number, direction: 'UP' | 'DOWN') => {
    if (!assessment) return;
    const targetIndex = direction === 'UP' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= questions.length) return;

    const updated = [...questions];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);

    const reordered = updated.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
    setQuestions(reordered);

    try {
      const qIds = reordered.map((q) => q.id);
      await assessmentService.reorderAssessmentQuestions(assessment.id, qIds);
    } catch (err: any) {
      console.error('Failed to reorder questions:', err);
      await loadData();
    }
  };

  const viewViolationsModal = async (att: any) => {
    setSelectedAttemptForViolations(att);
    setLoadingViolations(true);
    setViolationsList([]);
    try {
      const coordToken = getCoordinatorSessionToken();
      const { data, error: err } = await assessmentService.getScopedViolations(att.id, coordToken || undefined);
      if (err) throw err;
      setViolationsList(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingViolations(false);
    }
  };

  if (loading && !assessment) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-16 font-sans motion-safe:animate-pulse" role="status" aria-busy="true">
        {/* Breadcrumb / Top Bar Skeleton */}
        <div className="flex items-center justify-between">
          <div className="h-9 w-32 bg-gray-200 rounded-xl" />
          <div className="flex gap-2">
            <div className="h-9 w-24 bg-gray-200 rounded-xl" />
            <div className="h-9 w-28 bg-gray-200 rounded-xl" />
          </div>
        </div>

        {/* Command Center Hero Banner Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="h-5 w-28 bg-gray-200 rounded-md" />
              <div className="h-8 w-72 bg-gray-200 rounded-lg" />
              <div className="h-4 w-96 bg-gray-100 rounded" />
            </div>
            <div className="flex gap-2">
              <div className="h-10 w-28 bg-gray-200 rounded-xl" />
              <div className="h-10 w-32 bg-gray-200 rounded-xl" />
            </div>
          </div>
        </div>

        {/* 4 Stat Cards Skeleton */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs space-y-2">
              <div className="h-3 w-20 bg-gray-100 rounded" />
              <div className="h-7 w-16 bg-gray-200 rounded-lg" />
            </div>
          ))}
        </div>

        {/* Tabs Bar Skeleton */}
        <div className="flex gap-2 border-b border-gray-200 pb-3">
          <div className="h-9 w-28 bg-gray-200 rounded-xl" />
          <div className="h-9 w-28 bg-gray-100 rounded-xl" />
          <div className="h-9 w-28 bg-gray-100 rounded-xl" />
          <div className="h-9 w-36 bg-gray-100 rounded-xl" />
        </div>

        {/* Content Body Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4">
          <div className="h-10 w-64 bg-gray-100 rounded-xl" />
          <div className="space-y-3 pt-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-16 bg-gray-50 rounded-2xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!assessment) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4 text-center">
        <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
        <h2 className="text-lg font-bold text-gray-900 mt-2">Assessment Not Found</h2>
        <Link to="/admin/assessments" className="mt-4 inline-flex items-center text-xs font-semibold text-kits-red">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessments
        </Link>
      </div>
    );
  }

  const isDraft = assessment.status === 'DRAFT';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Navigation & Status Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl border border-gray-200/80 shadow-sm">
        <div className="flex items-start space-x-4">
          <Link
            to="/admin/assessments"
            className="p-2.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <EvalixLogo size="md" variant="emblem" shape="rounded" bordered className="shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{assessment.title}</h1>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  assessment.status === 'PUBLISHED'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : assessment.status === 'DRAFT'
                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                    : assessment.status === 'ARCHIVED'
                    ? 'bg-gray-100 text-gray-700 border border-gray-300'
                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                {assessment.status}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-300">
                Rev {assessment.current_revision_number || 1}
              </span>
              {assessment.has_draft_revision && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1 animate-pulse" />
                  Draft Pending
                </span>
              )}
              {assessment.include_in_global_leaderboard && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200">
                  <Trophy className="w-3 h-3 mr-1" />
                  Global Leaderboard
                </span>
              )}
              {assessment.conducted_by && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-200" title="Organizing Authority">
                  <Building2 className="w-3 h-3 mr-1 text-gray-500" />
                  {assessment.conducted_by}
                </span>
              )}
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                  assessment.access_mode === 'GUEST'
                    ? 'bg-blue-100 text-blue-800 border border-blue-200'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}
                title={
                  assessment.access_mode === 'GUEST'
                    ? normalizeGuestValidationMode(assessment.guest_validation_mode) === 'ROSTER_VALIDATED'
                      ? 'Guest / Public mode — roster validated (no login required)'
                      : 'Guest / Public mode — open account-free participation'
                    : 'Authenticated mode — student login'
                }
              >
                <GraduationCap className="w-3 h-3 mr-1" />
                {getAdminAccessModeLabel(assessment.access_mode, assessment.guest_validation_mode)}
              </span>
              {Array.isArray(assessment.eligible_sections) && assessment.eligible_sections.length > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                  Sec: {assessment.eligible_sections.join(', ')}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-1 max-w-2xl">{assessment.description || 'No description provided.'}</p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-2 w-full md:w-auto justify-end flex-wrap gap-y-2">
          <Link
            to={`/admin/assessments/${assessment.id}/host`}
            className="inline-flex items-center px-3.5 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5"
            title="Launch Live Host Screen"
          >
            <Radio className="w-3.5 h-3.5 text-purple-600 animate-pulse" />
            <span>Live Host</span>
          </Link>

          {/* Post-Assessment Report & Analytics Action */}
          <button
            onClick={() => setActiveTab('REPORT')}
            className={`inline-flex items-center px-3.5 py-2 text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 cursor-pointer ${
              activeTab === 'REPORT'
                ? 'bg-blue-600 text-white'
                : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200'
            }`}
            title="View Post-Assessment Report & Analytics"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Report & Analytics</span>
          </button>

          {/* Assessment Settings Action (Gear Button) */}
          <button
            onClick={openEditSettingsModal}
            disabled={actionLoading}
            className="inline-flex items-center px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50 cursor-pointer"
            title="Edit Assessment Settings & Audience Configuration"
          >
            <Settings className="w-3.5 h-3.5 text-gray-600" />
            <span>Settings</span>
          </button>

          {isDraft && (
            <button
              onClick={handlePublish}
              disabled={actionLoading}
              className="inline-flex items-center px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Publish Assessment</span>
            </button>
          )}

          {assessment.status === 'PUBLISHED' && (
            <button
              onClick={handleClose}
              disabled={actionLoading}
              className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Close Assessment</span>
            </button>
          )}

          {assessment.status === 'CLOSED' && (
            <>
              <button
                onClick={() => {
                  setError(null);
                  setReopenSuccessNotice(null);
                  setIsReopenModalOpen(true);
                }}
                disabled={actionLoading}
                className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50 cursor-pointer"
                title="Reopen Assessment for Student Attempts"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reopen Assessment</span>
              </button>

              <button
                onClick={handleArchive}
                disabled={actionLoading}
                className="inline-flex items-center px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archive</span>
              </button>
            </>
          )}

          <button
            onClick={() => setIsDeleteModalOpen(true)}
            disabled={actionLoading}
            className="inline-flex items-center px-3.5 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-xl transition shadow-sm space-x-1.5"
            title="Delete Assessment"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {isDraft && !assessment.event_id && !assessment.sub_event_id && !coordinatorAssignment && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <span>
              <strong>Standalone Assessment Notice:</strong> Exactly one dedicated coordinator must be assigned before this assessment can be published.
            </span>
          </div>
          <button
            onClick={() => {
              setCoordError(null);
              setIsAssignCoordModalOpen(true);
            }}
            className="text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 px-3 py-1.5 rounded-xl transition flex items-center space-x-1"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Assign Coordinator</span>
          </button>
        </div>
      )}

      {reopenSuccessNotice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-semibold flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{reopenSuccessNotice}</span>
          </div>
          <button
            onClick={() => setReopenSuccessNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0 text-red-600" />
            <span className="font-medium">{error}</span>
          </div>
          <div className="flex items-center space-x-2 flex-shrink-0">
            {(error.toLowerCase().includes('coordinator') || !coordinatorAssignment) && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('COORDINATOR');
                  setIsAssignCoordModalOpen(true);
                }}
                className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer whitespace-nowrap"
              >
                Assign Coordinator
              </button>
            )}
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-700 hover:text-red-900 font-bold text-xs px-2 py-1 rounded-lg hover:bg-red-100 transition cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Schedule & Eligibility Summary Banner */}
      <div className={`grid grid-cols-2 ${assessment.conducted_by ? 'md:grid-cols-6' : 'md:grid-cols-5'} gap-4 bg-white p-4 rounded-2xl border border-gray-200/80 shadow-sm text-xs`}>
        {assessment.conducted_by && (
          <div>
            <span className="text-gray-400 font-medium">Conducted By:</span>
            <p className="font-bold text-gray-800 text-sm flex items-center gap-1 truncate" title={assessment.conducted_by}>
              <Building2 className="w-3.5 h-3.5 flex-shrink-0 text-gray-500" />
              <span className="truncate">{assessment.conducted_by}</span>
            </p>
          </div>
        )}
        <div>
          <span className="text-gray-400 font-medium">Duration:</span>
          <p className="font-bold text-gray-800 text-sm">{assessment.duration_minutes} Minutes</p>
        </div>
        <div>
          <span className="text-gray-400 font-medium">Window:</span>
          <p className="font-bold text-gray-800 text-sm">
            {formatDateTime12h(assessment.start_time)} — {formatDateTime12h(assessment.end_time)}
          </p>
        </div>
        <div>
          <span className="text-gray-400 font-medium">Passing Score:</span>
          <p className="font-bold text-gray-800 text-sm">{assessment.passing_percentage}%</p>
        </div>
        <div>
          <span className="text-gray-400 font-medium">Questions:</span>
          <p className="font-bold text-gray-800 text-sm">{questions?.length ?? 0} Registered</p>
        </div>
        <div>
          <span className="text-gray-400 font-medium">Access Mode:</span>
          <p className="mt-0.5">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                assessment.access_mode === 'GUEST'
                  ? 'bg-blue-100 text-blue-800 border border-blue-200'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              {getAdminAccessModeLabel(assessment.access_mode, assessment.guest_validation_mode)}
            </span>
          </p>
        </div>
        <div>
          <span className="text-gray-400 font-medium">Eligible Audience:</span>
          <p className="font-bold text-kits-red text-sm flex items-center gap-1">
            <GraduationCap className="w-3.5 h-3.5 flex-shrink-0" />
            <span>
              {assessment.eligible_year || '1st Year'}
              {assessment.eligible_department && assessment.eligible_department !== ALL_DEPARTMENTS_OPTION ? ` • ${assessment.eligible_department}` : ''}
              {Array.isArray(assessment.eligible_sections) && assessment.eligible_sections.length > 0
                ? ` (${assessment.eligible_sections.join(', ')})`
                : assessment.eligible_section && assessment.eligible_section !== ALL_SECTIONS_OPTION
                  ? ` (${assessment.eligible_section})`
                  : ''}
            </span>
          </p>
        </div>
      </div>

      {/* Tabs Header */}
      <div className="flex border-b border-gray-200 space-x-4">
        <button
          onClick={() => setActiveTab('QUESTIONS')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
            activeTab === 'QUESTIONS'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Questions ({questions?.length ?? 0})
        </button>
        <button
          onClick={() => setActiveTab('PREVIEW')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
            activeTab === 'PREVIEW'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Candidate Preview
        </button>
        <button
          onClick={() => setActiveTab('ATTEMPTS')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
            activeTab === 'ATTEMPTS'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Attempts & Proctoring Audit
        </button>
        {hasDescriptiveQuestions && (
          <button
            onClick={() => setActiveTab('EVALUATION')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
              activeTab === 'EVALUATION'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            Descriptive Evaluation
          </button>
        )}
        <button
          onClick={() => setActiveTab('LEADERBOARD')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
            activeTab === 'LEADERBOARD'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Live Leaderboard
        </button>
        <button
          onClick={() => setActiveTab('QUESTION_BANK')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
            activeTab === 'QUESTION_BANK'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Question Bank (Import / Export)</span>
        </button>
        <button
          onClick={() => setActiveTab('COORDINATOR')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
            activeTab === 'COORDINATOR'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>Coordinator & Live Host</span>
        </button>
        <button
          onClick={() => setActiveTab('REPORT')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
            activeTab === 'REPORT'
              ? 'border-kits-red text-kits-red'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
          <span>Report & Analytics</span>
        </button>
      </div>

      {/* Tab 1: Questions Authoring */}
      {activeTab === 'QUESTIONS' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <h2 className="text-lg font-bold text-gray-900">Examination Questions</h2>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 cursor-pointer"
                title="Download Canonical Question Bank Template (CSV)"
              >
                <Download className="w-3.5 h-3.5 text-gray-600" />
                <span>Template</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={(questions?.length ?? 0) === 0}
                className="inline-flex items-center px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 disabled:opacity-50 cursor-pointer"
                title="Export Current Question Bank with Answer Keys (CSV)"
              >
                <FileText className="w-3.5 h-3.5 text-gray-600" />
                <span>Export ({questions?.length ?? 0})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('QUESTION_BANK')}
                className="inline-flex items-center px-3 py-2 bg-kits-blue hover:bg-kits-blue/90 text-white text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 cursor-pointer"
                title="Import Question Bank from CSV"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Bank</span>
              </button>
              {isDraft && (
                <button
                  onClick={openNewQuestionModal}
                  className="inline-flex items-center px-4 py-2 bg-kits-red text-white text-xs font-bold rounded-xl hover:bg-kits-red/90 transition shadow-sm space-x-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Question</span>
                </button>
              )}
            </div>
          </div>

          {!isDraft && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center space-x-2">
                <Lock className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span>
                  Assessment is currently in <strong>{assessment.status}</strong> status (Revision {assessment.current_revision_number || 1}).
                  Direct question modifying is locked to preserve examination attempt integrity. Use <strong>Edit Assessment</strong> to draft and republish revisions safely without corrupting student records.
                </span>
              </div>
              <button
                onClick={() => setIsRevisionEditorOpen(true)}
                className="self-end sm:self-auto inline-flex items-center px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition flex-shrink-0 cursor-pointer space-x-1"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Assessment</span>
              </button>
            </div>
          )}

          {(questions?.length ?? 0) === 0 ? (
            <div className="bg-white rounded-2xl border-2 border-dashed border-gray-200 p-12 text-center">
              <Layers className="w-10 h-10 text-gray-300 mx-auto" />
              <h3 className="text-sm font-bold text-gray-800 mt-2">No Questions Created Yet</h3>
              <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                Author MCQ, True/False, or Descriptive questions. Ensure each question has positive marks or maximum marks configured.
              </p>
              {isDraft && (
                <button
                  onClick={openNewQuestionModal}
                  className="mt-4 inline-flex items-center px-4 py-2 bg-kits-red text-white text-xs font-semibold rounded-xl hover:bg-kits-red/90 transition"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add First Question
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {isDraft && questions.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-gray-50 border border-gray-200/90 rounded-2xl p-3">
                  <label className="flex items-center space-x-2.5 text-xs font-bold text-gray-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={selectedQuestionIds.length > 0 && selectedQuestionIds.length === questions.length}
                      onChange={toggleSelectAllQuestions}
                      className="w-4 h-4 rounded border-gray-300 text-kits-red focus:ring-kits-red cursor-pointer"
                    />
                    <span>Select All Questions ({questions.length})</span>
                  </label>

                  {selectedQuestionIds.length > 0 && (
                    <div className="flex items-center space-x-3">
                      <span className="text-xs font-bold text-gray-600">
                        {selectedQuestionIds.length} of {questions.length} selected
                      </span>
                      <button
                        type="button"
                        onClick={handleBulkDeleteQuestions}
                        disabled={actionLoading}
                        className="inline-flex items-center px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 cursor-pointer disabled:opacity-50"
                        title="Delete selected questions"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Selected ({selectedQuestionIds.length})</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className={`bg-white rounded-2xl border ${selectedQuestionIds.includes(q.id) ? 'border-red-400 ring-2 ring-red-100' : 'border-gray-200/80'} p-5 shadow-sm space-y-3 transition`}
                >
                  <div className="flex justify-between items-start gap-4">
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                      {isDraft && (
                        <input
                          type="checkbox"
                          checked={selectedQuestionIds.includes(q.id)}
                          onChange={() => toggleSelectQuestion(q.id)}
                          className="w-4 h-4 rounded border-gray-300 text-kits-red focus:ring-kits-red cursor-pointer mr-1"
                          title={`Select question ${idx + 1}`}
                        />
                      )}
                      <span className="w-7 h-7 rounded-lg bg-gray-100 font-bold text-xs text-gray-700 flex items-center justify-center">
                        Q{idx + 1}
                      </span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {q.question_type === 'MCQ' && q.answer_mode === 'MULTIPLE' ? 'MCQ (MULTIPLE)' : q.question_type}
                      </span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {q.question_type === 'DESCRIPTIVE' ? `Max Marks: ${q.points}` : `${q.points} Points`}
                      </span>
                    </div>

                    {isDraft && (
                      <div className="flex items-center space-x-1">
                        <button
                          disabled={idx === 0}
                          onClick={() => handleMoveQuestion(idx, 'UP')}
                          className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Move Question Up"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          disabled={idx === questions.length - 1}
                          onClick={() => handleMoveQuestion(idx, 'DOWN')}
                          className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Move Question Down"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEditQuestionModal(q)}
                          className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition"
                          title="Edit Question"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                          title="Delete Question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-gray-900 whitespace-pre-wrap">{q.question_text}</p>

                  {/* Descriptive Display */}
                  {q.question_type === 'DESCRIPTIVE' && (
                    <div className="pt-2">
                      <div className="p-3 rounded-xl bg-purple-50/60 border border-purple-200 text-xs text-purple-900 flex items-center justify-between">
                        <span>Descriptive Answer (Requires manual evaluation by Coordinator)</span>
                        <span className="font-bold">Max Marks: {q.points}</span>
                      </div>
                    </div>
                  )}

                  {/* Options Display */}
                  {q.question_type === 'MCQ' && q.options && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                      {q.options.map((opt, oIdx) => (
                        <div
                          key={opt.id || oIdx}
                          className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                            opt.is_correct
                              ? 'bg-emerald-50/60 border-emerald-300 text-emerald-900 font-semibold'
                              : 'bg-gray-50 border-gray-200 text-gray-700'
                          }`}
                        >
                          <span className="truncate pr-2">
                            {String.fromCharCode(65 + oIdx)}. {opt.option_text}
                          </span>
                          {opt.is_correct && (
                            <span className="flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                              Correct Key
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* True/False Display */}
                  {q.question_type === 'TRUE_FALSE' && (
                    <div className="flex items-center space-x-3 pt-2">
                      <span
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                          q.correct_boolean === true
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-gray-100 text-gray-400'
                        }`}
                      >
                        TRUE {q.correct_boolean === true && '✓ (Correct)'}
                      </span>
                      <span
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                          q.correct_boolean === false
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-gray-100 text-gray-400'
                        }`}
                      >
                        FALSE {q.correct_boolean === false && '✓ (Correct)'}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Candidate Preview */}
      {activeTab === 'PREVIEW' && (
        <div className="bg-white rounded-2xl border border-gray-200/80 p-6 shadow-sm space-y-6">
          <div className="border-b border-gray-100 pb-4 flex justify-between items-center">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-kits-red">Candidate Examination View</span>
              <h3 className="text-lg font-bold text-gray-900">{assessment.title}</h3>
            </div>
            <div className="flex items-center space-x-2 text-xs text-gray-500 bg-gray-100 px-3 py-1.5 rounded-xl">
              <Clock className="w-3.5 h-3.5" />
              <span>Simulated Timer: {assessment.duration_minutes}:00</span>
            </div>
          </div>

          <div className="space-y-6">
            {questions.map((q, idx) => (
              <div key={q.id} className="p-4 bg-gray-50/70 rounded-xl border border-gray-200 space-y-3">
                <div className="flex justify-between items-center text-xs text-gray-400">
                  <span className="font-bold text-gray-700">Question {idx + 1} of {questions?.length ?? 0}</span>
                  <span>
                    {q.question_type === 'DESCRIPTIVE' ? `Max Marks: ${q.points}` : `${q.points} Points`}
                  </span>
                </div>
                <p className="text-sm font-semibold text-gray-900 whitespace-pre-wrap">{q.question_text}</p>

                {q.question_type === 'MCQ' && (
                  <div className="space-y-2">
                    {q.options?.map((opt, oIdx) => (
                      <label
                        key={opt.id || oIdx}
                        className="flex items-center space-x-3 p-3 bg-white rounded-xl border border-gray-200 hover:border-kits-red/50 cursor-pointer text-xs"
                      >
                        <input type="radio" name={`preview-q-${q.id}`} className="text-kits-red focus:ring-kits-red/20" />
                        <span>{opt.option_text}</span>
                      </label>
                    ))}
                  </div>
                )}

                {q.question_type === 'TRUE_FALSE' && (
                  <div className="flex space-x-3">
                    <label className="flex-1 p-3 bg-white rounded-xl border border-gray-200 hover:border-kits-red/50 cursor-pointer text-center text-xs font-bold">
                      <input type="radio" name={`preview-q-${q.id}`} className="mr-2 text-kits-red focus:ring-kits-red/20" />
                      TRUE
                    </label>
                    <label className="flex-1 p-3 bg-white rounded-xl border border-gray-200 hover:border-kits-red/50 cursor-pointer text-center text-xs font-bold">
                      <input type="radio" name={`preview-q-${q.id}`} className="mr-2 text-kits-red focus:ring-kits-red/20" />
                      FALSE
                    </label>
                  </div>
                )}

                {q.question_type === 'DESCRIPTIVE' && (
                  <div className="pt-1">
                    <textarea
                      disabled
                      rows={3}
                      placeholder={`Descriptive answer area (Max Marks: ${q.points}) — students enter a free-form written response.`}
                      className="w-full p-3 bg-white border border-dashed border-purple-300 rounded-xl text-xs text-gray-500 resize-none"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Attempts & Proctoring Audit */}
      {activeTab === 'ATTEMPTS' && (
        <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-6 space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <div className="flex items-center space-x-2.5">
                <h2 className="text-lg font-black text-[#003366] tracking-tight">
                  Student Examination Attempts
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-[#003366] border border-blue-200 font-mono">
                  {attempts?.length ?? 0} Total
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Manage candidate submissions, proctoring telemetry, individual and bulk attempt deletions.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={refreshAttempts}
                className="p-2 text-gray-500 hover:text-[#003366] hover:bg-gray-100 rounded-xl transition border border-gray-200 shadow-sm"
                title="Refresh Telemetry & Attempts"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Success Feedback Alert */}
          {attemptActionSuccess && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs flex items-center justify-between shadow-sm animate-in fade-in duration-150">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span className="font-medium">{attemptActionSuccess}</span>
              </div>
              <button
                onClick={() => setAttemptActionSuccess(null)}
                className="font-bold underline text-emerald-700 hover:text-emerald-900 ml-4"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Summary Metric Dashboard */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 text-center">
              <span className="text-[10px] font-bold uppercase text-gray-400 block truncate">Total Attempts</span>
              <span className="text-lg font-black text-[#003366] font-mono mt-0.5 block">{attemptMetrics.total}</span>
              <span className="text-[9px] text-gray-500 block truncate">Recorded</span>
            </div>
            <div className="p-3 bg-blue-50/60 rounded-2xl border border-blue-100 text-center">
              <span className="text-[10px] font-bold uppercase text-blue-600 block truncate">In Progress</span>
              <span className="text-lg font-black text-blue-700 font-mono mt-0.5 block">{attemptMetrics.inProgress}</span>
              <span className="text-[9px] text-blue-500 block truncate">Active sessions</span>
            </div>
            <div className="p-3 bg-emerald-50/60 rounded-2xl border border-emerald-100 text-center">
              <span className="text-[10px] font-bold uppercase text-emerald-600 block truncate">Submitted</span>
              <span className="text-lg font-black text-emerald-700 font-mono mt-0.5 block">{attemptMetrics.submitted}</span>
              <span className="text-[9px] text-emerald-500 block truncate">Completed</span>
            </div>
            <div className="p-3 bg-amber-50/60 rounded-2xl border border-amber-100 text-center">
              <span className="text-[10px] font-bold uppercase text-amber-600 block truncate">Expired / Term.</span>
              <span className="text-lg font-black text-amber-700 font-mono mt-0.5 block">{attemptMetrics.expiredOrTerminated}</span>
              <span className="text-[9px] text-amber-500 block truncate">Concluded</span>
            </div>
            <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 text-center">
              <span className="text-[10px] font-bold uppercase text-gray-400 block truncate">Avg Score</span>
              <span className="text-lg font-black text-gray-900 font-mono mt-0.5 block">{attemptMetrics.avgScore}</span>
              <span className="text-[9px] text-gray-500 block truncate">Submitted pts</span>
            </div>
            <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 text-center">
              <span className="text-[10px] font-bold uppercase text-gray-400 block truncate">Highest</span>
              <span className="text-lg font-black text-emerald-600 font-mono mt-0.5 block">{attemptMetrics.highestScore}</span>
              <span className="text-[9px] text-gray-500 block truncate">Top mark</span>
            </div>
            <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 text-center">
              <span className="text-[10px] font-bold uppercase text-gray-400 block truncate">Lowest</span>
              <span className="text-lg font-black text-red-600 font-mono mt-0.5 block">{attemptMetrics.lowestScore}</span>
              <span className="text-[9px] text-gray-500 block truncate">Min mark</span>
            </div>
            <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 text-center">
              <span className="text-[10px] font-bold uppercase text-gray-400 block truncate">Avg Duration</span>
              <span className="text-sm font-black text-gray-900 font-mono mt-1 block truncate">{attemptMetrics.avgDuration}</span>
              <span className="text-[9px] text-gray-500 block truncate">Time spent</span>
            </div>
          </div>

          {/* Search, Filter, and Bulk Action Ribbon */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-1">
            <div className="flex items-center space-x-3 flex-1 flex-wrap">
              {/* Search */}
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by student name, roll number, ID, or college..."
                  value={attemptSearchQuery}
                  onChange={(e) => setAttemptSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366]"
                />
              </div>

              {/* Status Filter */}
              <div className="relative w-auto min-w-[130px]">
                <select
                  value={attemptStatusFilter}
                  onChange={(e) => setAttemptStatusFilter(e.target.value as any)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366]"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="TERMINATED">Terminated</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              </div>

              {/* Sort By Dropdown */}
              <div className="relative w-auto min-w-[150px]">
                <select
                  value={attemptSortBy}
                  onChange={(e) => setAttemptSortBy(e.target.value as any)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366]"
                >
                  <option value="START_DESC">Start Time: Newest</option>
                  <option value="START_ASC">Start Time: Oldest</option>
                  <option value="SCORE_DESC">Score: High to Low</option>
                  <option value="SCORE_ASC">Score: Low to High</option>
                  <option value="SUBMIT_DESC">Submit Time: Newest</option>
                  <option value="DURATION_DESC">Duration: Longest</option>
                  <option value="DURATION_ASC">Duration: Shortest</option>
                </select>
              </div>
            </div>

            {/* Dynamic Audience Filters for Attempts (Phase 5) */}
            <AudienceFilterBar
              values={attemptCohortFilter}
              onChange={setAttemptCohortFilter}
              onReset={() => {
                setAttemptCohortFilter({ department: 'ALL', year: 'ALL', section: 'ALL' });
                setAttemptSearchQuery('');
                setAttemptStatusFilter('ALL');
              }}
              data={attempts}
              departmentsList={[...ASSESSMENT_DEPARTMENTS]}
              totalFilteredCount={filteredAttempts.length}
              totalCount={attempts.length}
              compact
            />

            {/* Bulk Action Controls */}
            {selectedAttemptIds.length > 0 && (
              <div className="flex items-center space-x-2.5 bg-red-50/70 border border-red-200/80 px-3.5 py-1.5 rounded-2xl animate-in fade-in duration-100">
                <span className="text-xs font-bold text-[#C8102E]">
                  {selectedAttemptIds.length} Selected
                </span>
                <span className="text-gray-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedAttemptIds([])}
                  className="text-xs font-semibold text-gray-600 hover:text-gray-900 transition"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={handleOpenBulkDelete}
                  className="inline-flex items-center px-3 py-1 bg-[#C8102E] hover:bg-[#a50d26] text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected</span>
                </button>
              </div>
            )}
          </div>

          {/* Table */}
          {(filteredAttempts?.length ?? 0) === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400 bg-gray-50/50 rounded-2xl border border-gray-100">
              {(attempts?.length ?? 0) === 0
                ? 'No student attempts recorded for this examination yet.'
                : 'No attempts match the current search or filter criteria.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-gray-200/80 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50/90 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-3.5 w-10 text-center">
                      <button
                        type="button"
                        onClick={toggleSelectAllVisible}
                        className="p-1 text-gray-400 hover:text-[#003366] transition inline-flex items-center justify-center"
                        title={
                          filteredAttempts.every((a) => selectedAttemptIds.includes(a.id))
                            ? 'Deselect all visible'
                            : 'Select all visible'
                        }
                      >
                        {(filteredAttempts?.length ?? 0) > 0 &&
                        filteredAttempts.every((a) => selectedAttemptIds.includes(a.id)) ? (
                          <CheckSquare className="w-4 h-4 text-[#003366]" />
                        ) : (
                          <Square className="w-4 h-4 text-gray-400" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-4">Student Candidate</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Progress</th>
                    <th className="py-3 px-3">Score</th>
                    <th className="py-3 px-3">Timing</th>
                    <th className="py-3 px-3">Strikes</th>
                    <th className="py-3 px-3">Remediation Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700 bg-white">
                  {filteredAttempts.map((att) => {
                    const isSelected = selectedAttemptIds.includes(att.id);

                    return (
                      <tr
                        key={att.id}
                        className={`hover:bg-gray-50/70 transition ${isSelected ? 'bg-red-50/30' : ''}`}
                      >
                        {/* Checkbox */}
                        <td className="py-3 px-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSelectAttempt(att.id)}
                            className="p-1 text-gray-400 hover:text-[#003366] transition inline-flex items-center justify-center"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#C8102E]" />
                            ) : (
                              <Square className="w-4 h-4 text-gray-300" />
                            )}
                          </button>
                        </td>

                        {/* Student Details */}
                        <td className="py-3 px-4">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="font-bold text-gray-900">
                              {att.student_name || att.students?.full_name || att.users?.email || 'Anonymous Student'}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                                att.access_mode === 'GUEST'
                                  ? 'bg-blue-50 text-[#003366] border border-blue-200'
                                  : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {getAdminAccessModeLabel(att.access_mode || assessment?.access_mode, att.guest_validation_mode)}
                            </span>
                          </div>
                          <div className="flex items-center flex-wrap gap-x-1.5 text-[10px] text-gray-500 font-mono mt-0.5">
                            <span>{att.roll_number || att.students?.roll_number || 'N/A'}</span>
                            {(att.year_of_study || att.department || att.section) && (
                              <span>
                                • {[att.year_of_study, att.department, att.section].filter(Boolean).join(' / ')}
                              </span>
                            )}
                            {att.college_name && (
                              <>
                                <span>•</span>
                                <span className="truncate max-w-[140px] font-sans">{att.college_name}</span>
                              </>
                            )}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              att.status === 'SUBMITTED'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : att.status === 'TERMINATED'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : att.status === 'EXPIRED'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}
                          >
                            {att.status}
                          </span>
                        </td>

                        {/* Progress */}
                        <td className="py-3 px-3">
                          {(() => {
                            const totalQ =
                              (att.total_questions && att.total_questions > 0 ? att.total_questions : null) ??
                              (att.total_questions_count && att.total_questions_count > 0 ? att.total_questions_count : null) ??
                              (assessment?.total_questions_count && assessment.total_questions_count > 0 ? assessment.total_questions_count : null) ??
                              (questions.length > 0 ? questions.length : 0);
                            const answeredQ = att.answered_count ?? 0;
                            const pct = totalQ > 0 ? Math.min(100, Math.round((answeredQ * 100) / totalQ)) : 0;
                            return (
                              <div className="flex items-center space-x-2">
                                <span className="font-mono font-bold text-xs text-gray-800">
                                  {answeredQ} / {totalQ}
                                </span>
                                <div className="w-16 bg-gray-100 border border-gray-200 rounded-full h-1.5 overflow-hidden">
                                  <div
                                    className="bg-[#C8102E] h-1.5 rounded-full transition-all duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Score */}
                        <td className="py-3 px-3">
                          <span className="font-bold font-mono text-gray-900">{formatMarks(att.score ?? 0)}</span>
                          <span className="text-[10px] text-gray-400 ml-1">pts</span>
                        </td>

                        {/* Timing */}
                        <td className="py-3 px-3 text-[11px] text-gray-500">
                          <div>Start: {att.started_at ? new Date(att.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</div>
                          {att.submitted_at ? (
                            <div className="text-[10px] text-gray-400">
                              End: {new Date(att.submitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          ) : (att.last_activity_at || att.updated_at) ? (
                            <div className="text-[10px] text-blue-600 font-medium">
                              Active: {new Date(att.last_activity_at || att.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          ) : null}
                        </td>

                        {/* Strikes */}
                        <td className="py-3 px-3">
                          <span
                            className={`font-mono font-bold text-xs ${
                              att.strike_count >= 3
                                ? 'text-red-600'
                                : att.strike_count > 0
                                ? 'text-amber-600'
                                : 'text-gray-400'
                            }`}
                          >
                            {att.strike_count || 0}/3
                          </span>
                        </td>

                        {/* Remediation Status */}
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Eligible for deletion
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() =>
                                setInspectAttempt({
                                  attempt_id: att.id,
                                  student_id: att.student_id,
                                  student_name: att.student_name || att.students?.full_name || att.users?.email || 'Anonymous Student',
                                  roll_number: att.roll_number || att.students?.roll_number || 'N/A',
                                  email: att.students?.email || att.users?.email || null,
                                  phone: att.students?.phone || null,
                                  college: att.college_name || 'KITS',
                                  department: att.department,
                                  year_of_study: att.year_of_study,
                                  section: att.section,
                                  access_mode: att.access_mode || assessment?.access_mode,
                                  guest_validation_mode: att.guest_validation_mode,
                                  status: att.status,
                                  started_at: att.started_at,
                                  submitted_at: att.submitted_at,
                                  deadline: att.deadline,
                                  last_activity_at: att.last_activity_at || att.updated_at,
                                  elapsed_seconds: att.total_response_time_seconds,
                                  strike_count: att.strike_count,
                                  answered_count: att.answered_count,
                                  total_questions: att.total_questions ?? att.total_questions_count ?? assessment?.total_questions_count,
                                  score: att.score,
                                })
                              }
                              className="inline-flex items-center px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-[#003366] rounded-lg text-[11px] font-semibold transition border border-blue-200"
                              title="Inspect attempt details and answers"
                            >
                              <Eye className="w-3 h-3 mr-1" />
                              Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => viewViolationsModal(att)}
                              className="inline-flex items-center px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-medium transition"
                              title="Audit proctoring violations"
                            >
                              <ShieldAlert className="w-3 h-3 mr-1 text-gray-500" />
                              Audit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenSingleDelete(att.id)}
                              className="p-1.5 text-gray-400 hover:text-[#C8102E] hover:bg-red-50 rounded-lg transition"
                              title="Delete attempt record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Live Leaderboard */}
      {activeTab === 'LEADERBOARD' && (
        <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-6 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Official Assessment Standings</h2>
              <p className="text-xs text-gray-500">Ranked by score, cumulative completion time, and accuracy.</p>
            </div>
            <button
              onClick={() => assessmentService.getAssessmentLeaderboard(assessment.id).then((r) => setLeaderboard(r.data || []))}
              className="p-2 text-gray-400 hover:text-gray-600 rounded-lg"
              title="Refresh Leaderboard"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {(leaderboard?.length ?? 0) === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400">
              No finalized submissions yet to display on the leaderboard.
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {leaderboard.map((entry) => (
                <div key={entry.rank} className="py-3 flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${
                        entry.rank === 1
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : entry.rank === 2
                          ? 'bg-gray-100 text-gray-700 border border-gray-300'
                          : entry.rank === 3
                          ? 'bg-orange-100 text-orange-800 border border-orange-300'
                          : 'text-gray-400'
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <span className="text-sm font-semibold text-gray-800">{entry.student_name}</span>
                  </div>
                  <span className="text-sm font-bold text-gray-900">{formatMarks(entry.score)} pts</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Question Bank (Import / Export) */}
      {activeTab === 'QUESTION_BANK' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="p-6 bg-white rounded-2xl border border-gray-200/90 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <div className="flex items-center space-x-2">
                <FileSpreadsheet className="w-5 h-5 text-kits-blue" />
                <h2 className="text-lg font-bold text-gray-900">Question Bank Management</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800">
                  {questions?.length ?? 0} Active Questions
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Admin-only question bank importing and exporting. Append questions safely from standard spreadsheet CSV files without data loss.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 text-gray-600" />
                <span>Download Template</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={(questions?.length ?? 0) === 0}
                className="inline-flex items-center px-4 py-2 bg-kits-blue hover:bg-kits-blue/90 text-white text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 disabled:opacity-50 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Export Questions (CSV)</span>
              </button>
            </div>
          </div>

          {/* Feedback Messages */}
          {importSuccessMessage && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs flex items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center space-x-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                <span className="font-medium">{importSuccessMessage}</span>
              </div>
              {importTargetRevisionId && (
                <button
                  type="button"
                  onClick={() => setIsRevisionEditorOpen(true)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition flex-shrink-0 cursor-pointer"
                >
                  Review Revision & Publish
                </button>
              )}
            </div>
          )}

          {importErrorMessage && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-800 text-xs flex items-center space-x-2.5 shadow-2xs">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
              <span className="font-medium">{importErrorMessage}</span>
            </div>
          )}

          {/* 3 Main Action Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Card 1: Download Template */}
            <div className="p-6 bg-white rounded-2xl border border-gray-200/90 shadow-sm flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center font-bold">
                  <Download className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-gray-900">1. Question Bank Template</h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Download the official CSV template with canonical headers, sample MCQ, True/False &amp; Descriptive questions, and code snippet formatting.
                </p>
                <div className="pt-2">
                  <span className="text-[11px] font-mono font-semibold text-gray-400 block">
                    Columns: sort_order, question_type, question_text, option_1..5, correct_answer, marks, explanation
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="w-full inline-flex items-center justify-center px-4 py-2.5 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl transition cursor-pointer space-x-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Download Canonical CSV Template</span>
              </button>
            </div>

            {/* Card 2: Export Current Assessment Questions */}
            <div className="p-6 bg-white rounded-2xl border border-gray-200/90 shadow-sm flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
                  <FileText className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-gray-900">2. Export Questions (CSV)</h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Export all active examination questions with correct answers, option keys, and points. Intended for administrative backup, cross-assessment question reuse, or offline curriculum auditing.
                </p>
                <div className="p-3 bg-purple-50/60 rounded-xl border border-purple-100 text-[11px] text-purple-800 space-y-1">
                  <div className="flex justify-between">
                    <span>Questions Available:</span>
                    <strong className="font-mono">{questions?.length ?? 0}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Total Marks:</span>
                    <strong className="font-mono">{totalQuestionsPoints} pts</strong>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={(questions?.length ?? 0) === 0}
                className="w-full inline-flex items-center justify-center px-4 py-2.5 bg-kits-blue hover:bg-kits-blue/90 text-white text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50 space-x-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Export Assessment Questions (CSV)</span>
              </button>
            </div>

            {/* Card 3: Safe Revision Notice / Import Workflow Status */}
            <div className="p-6 bg-white rounded-2xl border border-gray-200/90 shadow-sm flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-gray-900">Safe Revision Assurance</h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Importing questions <strong>always appends</strong> to the question bank and <strong>never silently overwrites</strong> existing questions.
                </p>
                <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-100 text-[11px] text-amber-800 space-y-1">
                  {assessment?.status === 'PUBLISHED' ? (
                    <div>
                      <strong>Published Protection Active:</strong> Questions will be appended to Draft Revision #{ (assessment.current_revision_number || 1) + 1 }. Active candidate attempts remain on the published version until you publish.
                    </div>
                  ) : (
                    <div>
                      <strong>Draft Assessment:</strong> Questions will be appended directly to the assessment question bank and are immediately editable in the editor.
                    </div>
                  )}
                </div>
              </div>
              <div className="text-[11px] text-gray-400 italic">
                Formula injection protected (OWASP). Telugu Unicode preserved.
              </div>
            </div>
          </div>

          {/* Section: Import Question Bank (CSV) Studio */}
          <div className="p-6 bg-white rounded-2xl border border-gray-200/90 shadow-sm space-y-6">
            <div className="border-b border-gray-100 pb-4">
              <h3 className="text-base font-bold text-gray-900 flex items-center space-x-2">
                <Upload className="w-5 h-5 text-kits-red" />
                <span>Import Question Bank (CSV)</span>
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Upload a CSV file containing questions. Valid questions will be validated, mapped, and appended in order.
              </p>
            </div>

            {/* Inline Error & Success Alerts in Studio for Mobile Visibility */}
            {importErrorMessage && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-800 text-xs flex items-center space-x-2.5 shadow-2xs">
                <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
                <span className="font-medium">{importErrorMessage}</span>
              </div>
            )}

            {importSuccessMessage && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center space-x-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                  <span className="font-medium">{importSuccessMessage}</span>
                </div>
                {importTargetRevisionId && (
                  <button
                    type="button"
                    onClick={() => setIsRevisionEditorOpen(true)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition flex-shrink-0 cursor-pointer"
                  >
                    Review Revision & Publish
                  </button>
                )}
              </div>
            )}

            {/* Step A: Upload File */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2 space-y-3">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                  Select Question Bank CSV File
                </label>
                <div className="relative border-2 border-dashed border-gray-200 hover:border-kits-blue rounded-2xl p-6 text-center transition bg-gray-50/50 overflow-hidden">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv,text/plain,application/vnd.ms-excel,text/comma-separated-values,application/csv,*/*"
                    onChange={handleFileSelect}
                    id="question-bank-file-input"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    title="Click or tap to select CSV file"
                  />
                  <div className="space-y-2 pointer-events-none">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-kits-blue flex items-center justify-center mx-auto">
                      {importReading ? (
                        <div className="w-6 h-6 border-2 border-kits-blue border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Upload className="w-6 h-6" />
                      )}
                    </div>
                    <div className="text-xs font-bold text-gray-800">
                      {importReading
                        ? 'Reading and validating questions from device...'
                        : importFile
                        ? importFile.name
                        : 'Click or tap to select CSV file from your device'}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      Supports Microsoft Excel CSV, UTF-8 with BOM, max 5MB
                    </div>
                  </div>
                  {importFile && !importReading && (
                    <div className="mt-3 relative z-20">
                      <button
                        type="button"
                        onClick={handleCancelImportFile}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 transition border border-red-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel / Select Another File</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Step B: Configurable Default Marks */}
              <div className="space-y-3 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                  Configurable Default Marks
                </label>
                <p className="text-[11px] text-gray-500">
                  Applied to any question row where the <code className="bg-gray-200 px-1 py-0.5 rounded text-[10px]">marks</code> cell is left empty in the CSV. Explicit marks in the CSV are always preserved.
                </p>
                <div className="flex items-center space-x-2 pt-2">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={importDefaultMarks}
                    onChange={(e) => handleDefaultMarksChange(Number(e.target.value))}
                    className="w-24 px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold font-mono focus:ring-2 focus:ring-kits-blue focus:outline-none"
                  />
                  <span className="text-xs font-bold text-gray-600">Points per question</span>
                </div>
                {importParseResult && (
                  <div className="text-[11px] text-gray-600 font-medium pt-1">
                    Rows using default marks: <strong className="font-mono text-kits-blue">{importParseResult.summary.defaultMarksAppliedCount}</strong>
                  </div>
                )}
              </div>
            </div>

            {/* Validation Feedback & Preview */}
            {importParseResult && (
              <div className="space-y-4 pt-2">
                {/* Summary Banner */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-center">
                    <span className="text-[10px] font-bold uppercase text-gray-400">Total Rows</span>
                    <div className="text-xl font-bold font-mono text-gray-900 mt-0.5">
                      {importParseResult.totalRows}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-100 text-center">
                    <span className="text-[10px] font-bold uppercase text-emerald-600">Valid Questions</span>
                    <div className="text-xl font-bold font-mono text-emerald-700 mt-0.5">
                      {importParseResult.validQuestions.length}
                    </div>
                  </div>
                  <div className="p-3 bg-red-50 rounded-xl border border-red-100 text-center">
                    <span className="text-[10px] font-bold uppercase text-red-600">Invalid Rows</span>
                    <div className="text-xl font-bold font-mono text-red-700 mt-0.5">
                      {importParseResult.errors.length}
                    </div>
                  </div>
                  <div className="p-3 bg-blue-50 rounded-xl border border-blue-100 text-center">
                    <span className="text-[10px] font-bold uppercase text-blue-600">Default Marks Used</span>
                    <div className="text-xl font-bold font-mono text-blue-700 mt-0.5">
                      {importParseResult.summary.defaultMarksAppliedCount}
                    </div>
                  </div>
                </div>

                {/* Errors Table if any */}
                {importParseResult.errors.length > 0 && (
                  <div className="p-4 bg-red-50/70 rounded-2xl border border-red-200 space-y-2">
                    <div className="flex items-center space-x-2 text-xs font-bold text-red-800">
                      <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
                      <span>{importParseResult.errors.length} Actionable Row Error(s) Detected</span>
                    </div>
                    <div className="max-h-48 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-red-100/60 text-red-900 text-[10px] font-bold uppercase">
                          <tr>
                            <th className="py-2 px-3">CSV Row #</th>
                            <th className="py-2 px-3">Question Snippet</th>
                            <th className="py-2 px-3">Field</th>
                            <th className="py-2 px-3">Issue Description</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-red-100 text-red-950 font-medium">
                          {importParseResult.errors.map((err, idx) => (
                            <tr key={idx} className="hover:bg-red-100/40">
                              <td className="py-2 px-3 font-mono font-bold">{err.rowNumber > 0 ? `Row ${err.rowNumber}` : 'Header'}</td>
                              <td className="py-2 px-3 font-mono text-[11px] truncate max-w-xs">{err.questionTextSnippet || '—'}</td>
                              <td className="py-2 px-3 font-mono text-[11px] font-bold">{err.field || 'general'}</td>
                              <td className="py-2 px-3">{err.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-red-700">
                      You can fix the indicated rows in your spreadsheet and upload again, or commit the valid questions below.
                    </p>
                  </div>
                )}

                {/* Valid Questions Preview */}
                {importParseResult.validQuestions.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                        Preview Questions to Append ({importParseResult.validQuestions.length})
                      </h4>
                      <span className="text-[11px] text-gray-400">
                        Showing all {importParseResult.validQuestions.length} parsed question(s)
                      </span>
                    </div>

                    <div className="space-y-2 max-h-[32rem] overflow-y-auto pr-1">
                      {importParseResult.validQuestions.map((q, idx) => (
                        <QuestionBankImportPreviewCard key={idx} question={q} index={idx} />
                      ))}
                    </div>

                    {/* Step C: Commit Button */}
                    <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
                      <div className="text-xs text-gray-500">
                        {assessment?.status === 'PUBLISHED'
                          ? `Will append to Draft Revision #${(assessment.current_revision_number || 1) + 1}. Live exams continue uninterrupted.`
                          : 'Will append to draft assessment question bank. Order preserved.'}
                      </div>
                      <button
                        type="button"
                        onClick={handleCommitImport}
                        disabled={importLoading || importParseResult.validQuestions.length === 0}
                        className="inline-flex items-center px-6 py-2.5 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl transition shadow-sm disabled:opacity-50 space-x-2 cursor-pointer"
                      >
                        {importLoading ? (
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Check className="w-4 h-4" />
                        )}
                        <span>Confirm & Append {importParseResult.validQuestions.length} Questions</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Dedicated Assessment Coordinator & Live Host */}
      {activeTab === 'COORDINATOR' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-gray-200/80 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-gray-900 flex items-center space-x-2">
                <UserCheck className="w-5 h-5 text-kits-blue" />
                <span>Dedicated Assessment Coordinator</span>
              </h2>
              <p className="text-xs text-gray-500 mt-1 max-w-xl">
                Standalone assessments require exactly one assigned coordinator before publication. The coordinator receives dedicated login credentials to launch and monitor the live examination telemetry.
              </p>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-y-2">
              <Link
                to={`/admin/assessments/${assessment.id}/host`}
                className="inline-flex items-center px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5"
              >
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>Launch Host Console</span>
              </Link>
              <button
                onClick={() => {
                  setCoordError(null);
                  if (coordinatorAssignment?.coordinators) {
                    setCoordName(coordinatorAssignment.coordinators.display_name || '');
                    setCoordUsername(coordinatorAssignment.coordinators.username || '');
                    setCoordPhone(coordinatorAssignment.coordinators.phone_number || '');
                  }
                  setIsAssignCoordModalOpen(true);
                }}
                className="inline-flex items-center px-4 py-2 bg-kits-blue text-white text-xs font-bold rounded-xl hover:bg-kits-blue/90 transition shadow-sm space-x-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{coordinatorAssignment ? 'Reassign Coordinator' : 'Assign Coordinator'}</span>
              </button>
            </div>
          </div>

          {coordinatorAssignment?.coordinators ? (
            <div className="bg-white p-6 rounded-2xl border border-gray-200/80 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-4">
                <div className="flex items-center space-x-3">
                  <div className="w-12 h-12 bg-blue-50 text-kits-blue rounded-2xl flex items-center justify-center font-bold text-base">
                    {coordinatorAssignment.coordinators.display_name?.charAt(0) || 'C'}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">
                      {coordinatorAssignment.coordinators.display_name}
                    </h3>
                    <p className="text-xs text-gray-500 font-mono">
                      Username: @{coordinatorAssignment.coordinators.username}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {coordinatorAssignment.coordinators.status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-gray-400 font-medium">Assigned Role:</span>
                  <p className="font-bold text-gray-800 mt-0.5">Assessment Coordinator</p>
                </div>
                <div>
                  <span className="text-gray-400 font-medium">Contact Phone:</span>
                  <p className="font-bold text-gray-800 mt-0.5">
                    {coordinatorAssignment.coordinators.phone_number || 'Not provided'}
                  </p>
                </div>
                <div>
                  <span className="text-gray-400 font-medium">Assigned Timestamp:</span>
                  <p className="font-bold text-gray-800 mt-0.5">
                    {new Date(coordinatorAssignment.assigned_at).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-amber-50 border border-amber-200 p-8 rounded-2xl text-center space-y-3">
              <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-sm font-bold text-amber-900">No Coordinator Assigned Yet</h3>
              <p className="text-xs text-amber-800 max-w-md mx-auto">
                {!assessment.event_id && !assessment.sub_event_id
                  ? 'This is a standalone assessment. You must assign exactly one dedicated coordinator before publishing this assessment.'
                  : 'This assessment is linked to an event/sub-event and currently uses the event coordinator permissions.'}
              </p>
              <button
                onClick={() => {
                  setCoordError(null);
                  setIsAssignCoordModalOpen(true);
                }}
                className="mt-2 inline-flex items-center px-4 py-2 bg-kits-blue text-white text-xs font-bold rounded-xl hover:bg-kits-blue/90 transition shadow-sm space-x-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Assign Dedicated Coordinator</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab: Post-Assessment Report & Analytics */}
      {activeTab === 'REPORT' && (
        <AssessmentReportView
          assessmentId={assessment.id}
          coordinatorToken={getCoordinatorSessionToken() || undefined}
          onBackToAssessment={() => setActiveTab('QUESTIONS')}
        />
      )}

      {/* Tab: Admin Descriptive Evaluation Workspace (Reused Component) */}
      {activeTab === 'EVALUATION' && assessment && (
        <DescriptiveEvaluationWorkspace
          assessment={assessment}
          coordinatorToken={getCoordinatorSessionToken() || undefined}
          onRefreshDashboard={loadData}
        />
      )}

      {/* Question Modal (Add / Edit) */}
      {isQuestionModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  {editingQuestionId
                    ? `Question ${(questions.findIndex((q) => q.id === editingQuestionId) + 1) || 1}`
                    : `Question ${questions.length + 1}`}
                </h3>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-gray-100 text-gray-600 self-start sm:self-auto">
                {editingQuestionId ? 'Edit Question' : 'Add Question'}
              </span>
            </div>

            {modalError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveQuestion} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Question Text <span className="text-kits-red">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Enter the question prompt..."
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Question Type</label>
                  <select
                    value={questionType}
                    onChange={(e) => setQuestionType(e.target.value as QuestionType)}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                  >
                    <option value="MCQ">Multiple Choice (MCQ)</option>
                    <option value="TRUE_FALSE">True / False</option>
                    <option value="DESCRIPTIVE">Descriptive</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    {questionType === 'DESCRIPTIVE' ? 'Maximum Marks *' : 'Points Allocated *'}
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    required
                    value={points}
                    onChange={(e) => setPoints(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Descriptive Info Banner */}
              {questionType === 'DESCRIPTIVE' && (
                <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-xl text-xs space-y-1">
                  <span className="font-bold text-[#003366]">Descriptive Question Configuration</span>
                  <p className="text-gray-600 leading-relaxed">
                    Students will provide a free-form multiline text response. No predefined options or keys are required. Academic coordinators manually evaluate answers and award marks between 0 and the configured maximum marks ({points}).
                  </p>
                </div>
              )}

              {/* MCQ Options */}
              {questionType === 'MCQ' && (
                <div className="space-y-3 pt-2 border-t border-gray-100">
                  {/* Explicit Answer Mode Selector */}
                  <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
                    <label className="block text-xs font-bold text-gray-700 uppercase">
                      MCQ Answer Configuration
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAnswerMode('SINGLE');
                          const firstCorrect = options.findIndex((o) => o.is_correct);
                          const updated = options.map((o, i) => ({
                            ...o,
                            is_correct: firstCorrect !== -1 ? i === firstCorrect : i === 0,
                          }));
                          setOptions(updated);
                        }}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                          answerMode === 'SINGLE'
                            ? 'bg-kits-red text-white border-kits-red shadow-xs'
                            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span>Single Correct Answer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnswerMode('MULTIPLE')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                          answerMode === 'MULTIPLE'
                            ? 'bg-kits-red text-white border-kits-red shadow-xs'
                            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span>Multiple Correct Answers</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      {answerMode === 'SINGLE'
                        ? 'Student selects exactly one option. Exactly one option must be marked correct.'
                        : 'Student can select multiple options. At least two options must be marked correct.'}
                    </p>
                  </div>

                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-gray-700 uppercase">
                      Options (3–5 required, {answerMode === 'SINGLE' ? 'mark exactly 1 correct' : 'mark 2 or more correct'})
                    </label>
                    {options.length < 5 && (
                      <button
                        type="button"
                        onClick={() => setOptions([...options, { option_text: '', is_correct: false }])}
                        className="text-xs font-semibold text-kits-red hover:underline"
                      >
                        + Add Option
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {options.map((opt, oIdx) => (
                      <div key={oIdx} className="flex items-center space-x-2">
                        <label className="flex items-center space-x-1 cursor-pointer" title="Toggle as correct answer">
                          <input
                            type="checkbox"
                            checked={opt.is_correct}
                            onChange={() => {
                              const updated = [...options];
                              if (answerMode === 'SINGLE') {
                                updated.forEach((o, i) => {
                                  o.is_correct = i === oIdx;
                                });
                              } else {
                                updated[oIdx] = { ...updated[oIdx], is_correct: !updated[oIdx].is_correct };
                              }
                              setOptions(updated);
                            }}
                            className="h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          {opt.is_correct && (
                            <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded">
                              Correct
                            </span>
                          )}
                        </label>
                        <span className="text-xs font-bold text-gray-400 w-4">{String.fromCharCode(65 + oIdx)}.</span>
                        <input
                          type="text"
                          required
                          placeholder={`Option ${oIdx + 1} text...`}
                          value={opt.option_text}
                          onChange={(e) => {
                            const updated = [...options];
                            updated[oIdx].option_text = e.target.value;
                            setOptions(updated);
                          }}
                          className="flex-1 px-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                        />
                        {options.length > 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              const updated = options.filter((_, idx) => idx !== oIdx);
                              setOptions(updated);
                            }}
                            className="p-1 text-gray-400 hover:text-red-500"
                            title="Remove option"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* True / False Options */}
              {questionType === 'TRUE_FALSE' && (
                <div className="space-y-2 pt-2 border-t border-gray-100">
                  <label className="text-xs font-bold text-gray-700 uppercase">Correct Answer</label>
                  <div className="flex space-x-4">
                    <label className="flex items-center space-x-2 cursor-pointer text-xs font-bold">
                      <input
                        type="radio"
                        name="tf-correct-boolean"
                        checked={correctBoolean === true}
                        onChange={() => setCorrectBoolean(true)}
                        className="text-emerald-600"
                      />
                      <span>TRUE</span>
                    </label>
                    <label className="flex items-center space-x-2 cursor-pointer text-xs font-bold">
                      <input
                        type="radio"
                        name="tf-correct-boolean"
                        checked={correctBoolean === false}
                        onChange={() => setCorrectBoolean(false)}
                        className="text-emerald-600"
                      />
                      <span>FALSE</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Optional Explanation Field */}
              <div className="space-y-1.5 pt-2 border-t border-gray-100">
                <label className="text-xs font-bold text-gray-700 uppercase flex items-center justify-between">
                  <span>Explanation (Optional)</span>
                  <span className="text-[10px] text-gray-400 font-normal lowercase">shown during answer review</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Provide an explanation for the solution, derivation, or helpful context (supports multiline text)..."
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none resize-y"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsQuestionModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2 bg-kits-red text-white text-xs font-semibold rounded-xl hover:bg-kits-red/90 disabled:opacity-50"
                >
                  {actionLoading ? 'Saving...' : 'Save Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Assessment Settings Modal */}
      {isEditSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <h3 className="text-base font-bold text-gray-900">Edit Assessment Settings</h3>
              <button
                onClick={() => setIsEditSettingsOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            {editSettingsError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{editSettingsError}</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Title <span className="text-kits-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  <Building2 className="w-3.5 h-3.5 inline mr-1 text-gray-400" />
                  Conducted By / Organizing Authority
                </label>
                <input
                  type="text"
                  placeholder="e.g. Department of AIML, Lead Club, Department of CSE"
                  value={editConductedBy}
                  onChange={(e) => setEditConductedBy(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                />
                <p className="mt-1 text-[11px] text-gray-400">
                  Displayed in the student public directory and pre-exam overview.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Instructions</label>
                <textarea
                  rows={3}
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none transition"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-gray-700 uppercase">
                      Duration (Minutes) <span className="text-kits-red">*</span>
                    </label>
                    {attempts.length > 0 && (
                      <span className="text-[10px] font-semibold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                        Locked (attempts exist)
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={1}
                    required
                    disabled={attempts.length > 0}
                    value={editDurationMinutes}
                    onChange={(e) => setEditDurationMinutes(parseInt(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                    title={attempts.length > 0 ? 'Assessment duration cannot be changed after student attempts have commenced' : undefined}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Planned Question Count <span className="text-kits-red">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={editTotalQuestionsCount}
                    onChange={(e) => setEditTotalQuestionsCount(parseInt(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Target number of questions planned for this examination.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Passing Percentage (%) <span className="text-kits-red">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    required
                    value={editPassingPercentage}
                    onChange={(e) => setEditPassingPercentage(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <DateTimePicker
                    id="edit_assessment_start_time"
                    label="Start Window"
                    required
                    value={editStartTime}
                    onChange={(iso) => setEditStartTime(iso)}
                  />
                </div>
                <div>
                  <DateTimePicker
                    id="edit_assessment_end_time"
                    label="Closing Deadline"
                    required
                    value={editEndTime}
                    onChange={(iso) => setEditEndTime(iso)}
                    minDate={editStartTime}
                  />
                </div>
              </div>

              {/* Audience Eligibility & Cohort Targeting (Part A1) */}
              <div className="pt-2 border-t border-gray-100 space-y-2">
                <div className="flex items-center space-x-1.5 text-xs font-bold text-gray-700 uppercase">
                  <GraduationCap className="w-4 h-4 text-kits-red" />
                  <span>Audience Eligibility</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">
                      Academic Year <span className="text-kits-red">*</span>
                    </label>
                    <select
                      value={editEligibleYear}
                      onChange={(e) => setEditEligibleYear(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                    >
                      <option value={ALL_YEARS_OPTION}>{ALL_YEARS_OPTION}</option>
                      {ACADEMIC_YEARS.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Department</label>
                    <select
                      value={editEligibleDepartment}
                      onChange={(e) => {
                        const newDept = e.target.value;
                        setEditEligibleDepartment(newDept);
                        const validSections = getSectionsForDepartment(newDept);
                        if (editEligibleSection !== ALL_SECTIONS_OPTION && !validSections.includes(editEligibleSection)) {
                          setEditEligibleSection(ALL_SECTIONS_OPTION);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                    >
                      <option value={ALL_DEPARTMENTS_OPTION}>{ALL_DEPARTMENTS_OPTION}</option>
                      {DEPARTMENTS.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Section</label>
                    <select
                      value={editEligibleSection}
                      onChange={(e) => {
                        const sec = e.target.value;
                        setEditEligibleSection(sec);
                        if (sec === ALL_SECTIONS_OPTION) {
                          setEditEligibleSections([]);
                        } else {
                          setEditEligibleSections([sec]);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                    >
                      <option value={ALL_SECTIONS_OPTION}>{ALL_SECTIONS_OPTION}</option>
                      {getSectionsForDepartment(editEligibleDepartment)
                        .filter((sec) => sec !== ALL_SECTIONS_OPTION)
                        .map((sec) => (
                          <option key={sec} value={sec}>
                            {sec}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="md:col-span-3 pt-1">
                    <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Dynamic Section Filter (Multi-select)</label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditEligibleSection(ALL_SECTIONS_OPTION);
                          setEditEligibleSections([]);
                        }}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition ${
                          editEligibleSection === ALL_SECTIONS_OPTION && editEligibleSections.length === 0
                            ? 'bg-[#003366] text-white border-[#003366]'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        All Sections
                      </button>
                      {getSectionsForDepartment(editEligibleDepartment)
                        .filter((sec) => sec !== ALL_SECTIONS_OPTION)
                        .map((sec) => {
                          const isSelected = editEligibleSections.includes(sec) || (editEligibleSection === sec && editEligibleSections.length === 0);
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => {
                                let next: string[];
                                if (editEligibleSections.includes(sec)) {
                                  next = editEligibleSections.filter((s) => s !== sec);
                                } else {
                                  next = [...editEligibleSections, sec];
                                }
                                setEditEligibleSections(next);
                                if (next.length === 1) {
                                  setEditEligibleSection(next[0]);
                                } else if (next.length === 0) {
                                  setEditEligibleSection('');
                                } else {
                                  setEditEligibleSection(next.join(', '));
                                }
                              }}
                              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition ${
                                isSelected
                                  ? 'bg-kits-red text-white border-kits-red'
                                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                              }`}
                            >
                              {sec}
                            </button>
                          );
                        })}
                    </div>
                    {!editEligibleSection && editEligibleSections.length === 0 && (
                      <p className="text-[11px] text-red-600 font-semibold mt-1">
                        Required: Select "All Sections" or at least one section above before saving.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Access Mode Configuration */}
              <div className="pt-2 border-t border-gray-100">
                <label className="block text-xs font-bold text-gray-700 uppercase mb-2">Access Mode & Candidate Validation</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`flex items-start p-3 rounded-xl border cursor-pointer transition ${
                      editAccessMode === 'AUTHENTICATED'
                        ? 'border-kits-red bg-red-50/20'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="edit_access_mode"
                      value="AUTHENTICATED"
                      checked={editAccessMode === 'AUTHENTICATED'}
                      onChange={() => setEditAccessMode('AUTHENTICATED')}
                      className="mt-0.5 text-kits-red focus:ring-kits-red"
                    />
                    <div className="ml-2.5">
                      <span className="block text-xs font-bold text-gray-900">Authenticated Mode</span>
                      <span className="block text-[11px] text-gray-500">Requires institutional student login credentials.</span>
                    </div>
                  </label>

                  <label
                    className={`flex items-start p-3 rounded-xl border cursor-pointer transition ${
                      editAccessMode === 'GUEST'
                        ? 'border-[#003366] bg-blue-50/20'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="edit_access_mode"
                      value="GUEST"
                      checked={editAccessMode === 'GUEST'}
                      onChange={() => setEditAccessMode('GUEST')}
                      className="mt-0.5 text-[#003366] focus:ring-[#003366]"
                    />
                    <div className="ml-2.5">
                      <span className="block text-xs font-bold text-gray-900">Guest / Public Mode</span>
                      <span className="block text-[11px] text-gray-500">Account-free public access or passwordless roster verification.</span>
                    </div>
                  </label>
                </div>

                {editAccessMode === 'GUEST' && (
                  <GuestValidationConfigPanel
                    guestValidationMode={editGuestValidationMode}
                    onChangeGuestValidationMode={setEditGuestValidationMode}
                    guestRequiredFields={editGuestRequiredFields}
                    onChangeGuestRequiredFields={setEditGuestRequiredFields}
                    eligibleYear={editEligibleYear}
                    eligibleDepartment={editEligibleDepartment}
                    eligibleSection={editEligibleSection}
                    eligibleSections={editEligibleSections}
                    radioGroupName="edit_guest_validation_mode"
                    compact
                  />
                )}
              </div>

              {/* Event / Sub-Event Affiliation */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Linked Main Event</label>
                  <select
                    value={editEventId}
                    onChange={(e) => {
                      setEditEventId(e.target.value);
                      setEditSubEventId('');
                    }}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none"
                  >
                    <option value="">Standalone (No Event Link)</option>
                    {eventsList.map((evt) => (
                      <option key={evt.id} value={evt.id}>
                        {evt.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Linked Sub-Event / Round</label>
                  <select
                    value={editSubEventId}
                    onChange={(e) => setEditSubEventId(e.target.value)}
                    disabled={!editEventId}
                    className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none disabled:opacity-50"
                  >
                    <option value="">No specific sub-event</option>
                    {subEventsList
                      .filter((se) => se.event_id === editEventId)
                      .map((se) => (
                        <option key={se.id} value={se.id}>
                          {se.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Shuffling & Global Leaderboard Toggles */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                {attempts.length > 0 && (
                  <div className="p-2.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-800 flex items-center space-x-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Duration and question/option randomization are locked because student attempts have already commenced.</span>
                  </div>
                )}
                <label className={`flex items-center space-x-2 text-xs font-medium ${attempts.length > 0 ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    disabled={attempts.length > 0}
                    checked={editRandomizeQuestions}
                    onChange={(e) => setEditRandomizeQuestions(e.target.checked)}
                    className="rounded text-kits-red focus:ring-kits-red/20 disabled:cursor-not-allowed"
                  />
                  <span>Randomize Question Order for candidates</span>
                </label>
                <label className={`flex items-center space-x-2 text-xs font-medium ${attempts.length > 0 ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    disabled={attempts.length > 0}
                    checked={editRandomizeOptions}
                    onChange={(e) => setEditRandomizeOptions(e.target.checked)}
                    className="rounded text-kits-red focus:ring-kits-red/20 disabled:cursor-not-allowed"
                  />
                  <span>Randomize Option Choices (MCQ)</span>
                </label>
                <label className="flex items-center space-x-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIncludeGlobal}
                    onChange={(e) => setEditIncludeGlobal(e.target.checked)}
                    className="rounded text-kits-red focus:ring-kits-red/20"
                  />
                  <span>Include in Global Campus Leaderboard</span>
                </label>
              </div>

              <div className="flex justify-end space-x-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsEditSettingsOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2 bg-kits-red text-white text-xs font-semibold rounded-xl hover:bg-kits-red/90 disabled:opacity-50"
                >
                  {actionLoading ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Proctoring Violations Audit Modal */}
      {selectedAttemptForViolations && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">Anti-Cheat Proctoring Telemetry</h3>
                <p className="text-xs text-gray-500">
                  Candidate:{' '}
                  {selectedAttemptForViolations.students?.full_name ||
                    selectedAttemptForViolations.users?.email ||
                    'Candidate'}
                </p>
              </div>
              <button
                onClick={() => setSelectedAttemptForViolations(null)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            {loadingViolations ? (
              <div className="py-8 text-center text-xs text-gray-400">Loading violation audit logs...</div>
            ) : (violationsList?.length ?? 0) === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400">
                Clean session: zero tab-switch or focus violations recorded.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {violationsList.map((v, idx) => (
                  <div key={v.id} className="p-3 bg-red-50/60 rounded-xl border border-red-200 text-xs space-y-1">
                    <div className="flex justify-between items-start">
                      <span className="font-bold text-red-700">
                        Strike {v.violation_number || idx + 1}: {v.violation_type}
                      </span>
                      <span className="text-gray-400 text-[10px]">
                        {new Date(v.recorded_at).toLocaleTimeString()}
                      </span>
                    </div>
                    {v.question_text && (
                      <p className="text-[11px] text-gray-700 font-medium">
                        Context Question: {v.question_text}
                      </p>
                    )}
                    <div className="flex items-center space-x-3 text-[10px] text-gray-500">
                      <span>Questions Attempted: {v.attempted_questions_count ?? 'N/A'}</span>
                      <span>•</span>
                      <span>Episode: {v.episode_id}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-gray-100">
              <button
                onClick={() => setSelectedAttemptForViolations(null)}
                className="px-4 py-2 bg-gray-100 text-gray-700 text-xs font-semibold rounded-xl hover:bg-gray-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detailed Attempt / Answer Inspection Modal */}
      <StudentAttemptInspectionModal
        isOpen={Boolean(inspectAttempt)}
        onClose={() => setInspectAttempt(null)}
        attemptId={inspectAttempt?.attempt_id || null}
        coordinatorToken={getCoordinatorSessionToken() || undefined}
        answersReleased={assessment.status === 'CLOSED'}
        assessmentStatus={assessment.status}
        fallbackCandidate={inspectAttempt}
      />

      {/* Assign / Reassign Dedicated Assessment Coordinator Modal */}
      {isAssignCoordModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center space-x-3 pb-3 border-b border-gray-100">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center font-bold">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {coordinatorAssignment ? 'Reassign Assessment Coordinator' : 'Assign Assessment Coordinator'}
                </h3>
                <p className="text-xs text-gray-500">Dedicated live host account provisioning</p>
              </div>
            </div>

            <form onSubmit={handleAssignCoordinator} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                  Coordinator Display Name <span className="text-kits-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dr. Ramesh Kumar"
                  value={coordName}
                  onChange={(e) => setCoordName(e.target.value)}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                  Coordinator Username <span className="text-kits-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. sravan@123 or coord_physics_2026"
                  value={coordUsername}
                  onChange={(e) => setCoordUsername(e.target.value)}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
                />
                <p className="mt-1 text-[11px] text-gray-500">
                  Tip: Existing coordinator accounts (e.g. Faculty) can be assigned directly without resetting their existing password.
                </p>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-600">
                    Password Setup <span className="text-kits-red">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={generateRandomPassword}
                    className="text-[11px] font-bold text-kits-blue hover:underline flex items-center space-x-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Generate</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Minimum 6 characters"
                  value={coordPassword}
                  onChange={(e) => setCoordPassword(e.target.value)}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                  Phone Number (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. +91 9876543210"
                  value={coordPhone}
                  onChange={(e) => setCoordPhone(e.target.value)}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
                />
              </div>

              {coordError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                  {coordError}
                </div>
              )}

              <div className="flex justify-end space-x-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsAssignCoordModalOpen(false)}
                  disabled={coordLoading}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={coordLoading}
                  className="px-5 py-2 bg-kits-blue text-white text-xs font-bold rounded-xl hover:bg-kits-blue/90 disabled:opacity-50 flex items-center space-x-1.5"
                >
                  {coordLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Assignment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assessment Delete & Safe Archive Modal */}
      <AssessmentDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        assessment={assessment}
        onSuccess={(action, message) => {
          navigate('/admin/assessments', {
            state: {
              notice:
                message ||
                (action === 'PERMANENTLY_DELETED'
                  ? 'Assessment permanently deleted.'
                  : 'Assessment archived because student records exist.'),
            },
          });
        }}
      />

      {/* Attempt Deletion Modal (Individual & Bulk with Typed DELETE Confirmation) */}
      <AttemptDeleteModal
        isOpen={isAttemptDeleteModalOpen}
        onClose={() => {
          setIsAttemptDeleteModalOpen(false);
          setTargetAttemptIdsToDelete([]);
        }}
        assessmentId={assessment?.id || ''}
        assessmentTitle={assessment?.title || 'Examination'}
        attemptIds={targetAttemptIdsToDelete}
        attempts={attempts}
        onSuccess={(count) => {
          setAttemptActionSuccess(`Successfully deleted ${count} student assessment attempt record(s).`);
          setSelectedAttemptIds((prev) => prev.filter((id) => !targetAttemptIdsToDelete.includes(id)));
          refreshAttempts();
        }}
      />

      {/* Assessment Reopen Modal */}
      <AssessmentReopenModal
        isOpen={isReopenModalOpen}
        onClose={() => setIsReopenModalOpen(false)}
        assessment={assessment}
        onSuccess={(result) => {
          setReopenSuccessNotice(
            result?.message || `Assessment "${assessment?.title}" successfully reopened and published.`
          );
          loadData();
        }}
      />

      {/* Assessment Revision & Republish Editor Modal */}
      {isRevisionEditorOpen && assessment && (
        <AssessmentRevisionEditorModal
          isOpen={isRevisionEditorOpen}
          onClose={() => setIsRevisionEditorOpen(false)}
          assessment={assessment}
          onPublishedSuccess={(newRev) => {
            setReopenSuccessNotice(
              `Assessment revised and published successfully as Revision ${newRev}! Examination data integrity guaranteed.`
            );
            loadData();
          }}
        />
      )}
    </div>
  );
}
export default AssessmentDetails;
