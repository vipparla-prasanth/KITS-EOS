import React, { useState, useEffect } from 'react';
import {
  X,
  Save,
  Send,
  AlertCircle,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Edit2,
  CheckCircle2,
  Layers,
  Eye,
  Settings,
  Lock,
  Upload,
  Building2,
  GraduationCap,
  Users,
  Clock,
} from 'lucide-react';
import {
  assessmentService,
  parseQuestionBankCsv,
  readTextFromFile,
  extractErrorMessage,
  formatDateTime12h,
  ALL_SECTIONS_OPTION,
  normalizeSection,
  getSectionsForDepartment,
  normalizeGuestValidationMode,
  normalizeGuestRequiredFields,
  validateMandatorySectionSelection,
  type Assessment,
  type AssessmentRevision,
  type AssessmentRevisionQuestionData,
  type AssessmentQuestionOption,
  type QuestionType,
  type AnswerMode,
  type GuestValidationMode,
  type GuestIdentityField,
} from '@kits-eos/shared';
import { getCoordinatorSessionToken } from '../../utils/coordinatorSession';
import { GuestValidationConfigPanel } from './GuestValidationConfigPanel';

interface AssessmentRevisionEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  assessment: Assessment;
  onPublishedSuccess: (publishedRevNumber: number) => void;
}

export function AssessmentRevisionEditorModal({
  isOpen,
  onClose,
  assessment,
  onPublishedSuccess,
}: AssessmentRevisionEditorModalProps) {
  const coordToken = getCoordinatorSessionToken() || undefined;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Active Tab: 'SETTINGS' | 'QUESTIONS' | 'PREVIEW'
  const [activeTab, setActiveTab] = useState<'SETTINGS' | 'QUESTIONS' | 'PREVIEW'>('QUESTIONS');

  // Revision Metadata
  const [revisionNumber, setRevisionNumber] = useState<number>((assessment.current_revision_number || 1) + 1);
  const [changeSummary, setChangeSummary] = useState('');
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [activeAttemptsCount, setActiveAttemptsCount] = useState(0);

  // Form State
  const [title, setTitle] = useState(assessment.title || '');
  const [conductedBy, setConductedBy] = useState(assessment.conducted_by || '');
  const [description, setDescription] = useState(assessment.description || '');
  const [instructions, setInstructions] = useState(assessment.instructions || '');
  const [durationMinutes, setDurationMinutes] = useState(assessment.duration_minutes || 60);
  const [passingPercentage, setPassingPercentage] = useState(assessment.passing_percentage ?? 40);
  const [includeInGlobalLeaderboard, setIncludeInGlobalLeaderboard] = useState(
    Boolean(assessment.include_in_global_leaderboard)
  );
  const [randomizeQuestions, setRandomizeQuestions] = useState(Boolean(assessment.randomize_questions));
  const [randomizeOptions, setRandomizeOptions] = useState(Boolean(assessment.randomize_options));
  const [accessMode, setAccessMode] = useState<'AUTHENTICATED' | 'GUEST'>(assessment.access_mode || 'AUTHENTICATED');
  const initialGuestMode = normalizeGuestValidationMode(assessment.guest_validation_mode);
  const [guestValidationMode, setGuestValidationMode] = useState<GuestValidationMode>(initialGuestMode);
  const [guestRequiredFields, setGuestRequiredFields] = useState<GuestIdentityField[]>(
    normalizeGuestRequiredFields(assessment.guest_required_fields, initialGuestMode)
  );
  const [eligibleSections, setEligibleSections] = useState<string[]>(assessment.eligible_sections || []);
  const [allSectionsExplicit, setAllSectionsExplicit] = useState<boolean>(
    !Array.isArray(assessment.eligible_sections) ||
      assessment.eligible_sections.length === 0 ||
      normalizeSection(assessment.eligible_section || ALL_SECTIONS_OPTION) === ALL_SECTIONS_OPTION
  );

  // Questions State
  const [questions, setQuestions] = useState<AssessmentRevisionQuestionData[]>([]);
  // Multiple Question Selection State for Bulk Operations
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

  // Question Edit Sub-Modal / Drawer State
  const [editingQuestionIndex, setEditingQuestionIndex] = useState<number | null>(null);
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [qText, setQText] = useState('');
  const [qType, setQType] = useState<QuestionType>('MCQ');
  const [qAnswerMode, setQAnswerMode] = useState<AnswerMode>('SINGLE');
  const [qPoints, setQPoints] = useState(5);
  const [qOptions, setQOptions] = useState<AssessmentQuestionOption[]>([
    { id: '1', option_text: '', sort_order: 0, is_correct: true },
    { id: '2', option_text: '', sort_order: 1, is_correct: false },
    { id: '3', option_text: '', sort_order: 2, is_correct: false },
    { id: '4', option_text: '', sort_order: 3, is_correct: false },
  ]);
  const [qCorrectBoolean, setQCorrectBoolean] = useState<boolean>(true);
  const [qExplanation, setQExplanation] = useState<string>('');
  const [qModalError, setQModalError] = useState<string | null>(null);

  // Initialize or fetch draft revision on modal open
  useEffect(() => {
    if (!isOpen) return;

    setSelectedQuestionIds([]);
    let isMounted = true;
    async function initRevision() {
      setLoading(true);
      setError(null);
      setSuccessMessage(null);

      try {
        // First check revision status
        const statusRes = await assessmentService.getAssessmentRevisionStatus(assessment.id, coordToken);
        if (statusRes.error) throw statusRes.error;

        if (!isMounted) return;
        const statusData = statusRes.data;
        if (statusData) {
          setActiveAttemptsCount(statusData.active_attempts_count || 0);

          if (!statusData.can_edit && statusData.block_reason) {
            setError(statusData.block_reason);
            setLoading(false);
            return;
          }
        }

        // Initiate or resume draft
        const initRes = await assessmentService.initiateAssessmentRevision(assessment.id, coordToken);
        if (initRes.error) throw initRes.error;

        if (!isMounted) return;
        const rev = initRes.data?.revision;
        if (rev) {
          setRevisionNumber(rev.revision_number);
          setTitle(rev.title || assessment.title);
          setConductedBy(rev.conducted_by || assessment.conducted_by || '');
          setDescription(rev.description || '');
          setInstructions(rev.instructions || '');
          setDurationMinutes(rev.duration_minutes || 60);
          setPassingPercentage(rev.passing_percentage ?? 40);
          setIncludeInGlobalLeaderboard(Boolean(rev.include_in_global_leaderboard));
          setRandomizeQuestions(Boolean(rev.randomize_questions));
          setRandomizeOptions(Boolean(rev.randomize_options));
          if (rev.access_mode) {
            setAccessMode(rev.access_mode as 'AUTHENTICATED' | 'GUEST');
          }
          const resolvedGuestMode = normalizeGuestValidationMode(
            rev.guest_validation_mode ?? assessment.guest_validation_mode
          );
          setGuestValidationMode(resolvedGuestMode);
          setGuestRequiredFields(
            normalizeGuestRequiredFields(
              rev.guest_required_fields ?? assessment.guest_required_fields,
              resolvedGuestMode
            )
          );
          if (Array.isArray(rev.eligible_sections)) {
            setEligibleSections(rev.eligible_sections);
            setAllSectionsExplicit(rev.eligible_sections.length === 0);
          }


          setChangeSummary(rev.change_summary || '');

          // Normalize questions_data
          const loadedQuestions = (rev.questions_data || []).map((q: any, idx: number) => ({
            id: q.id || `temp-${idx}`,
            question_text: q.question_text || '',
            question_type: (q.question_type as QuestionType) || 'MCQ',
            answer_mode: q.answer_mode || undefined,
            points: Number(q.points) || 5,
            time_limit_seconds: Number(q.time_limit_seconds) || 30,
            is_manual_timer: Boolean(q.is_manual_timer),
            sort_order: idx + 1,
            explanation: q.explanation || undefined,
            options:
              q.question_type === 'DESCRIPTIVE'
                ? undefined
                : (q.options || []).map((o: any, oIdx: number) => ({
                    id: o.id || `opt-${idx}-${oIdx}`,
                    option_text: o.option_text || '',
                    sort_order: oIdx,
                    is_correct: Boolean(o.is_correct),
                  })),
            correct_boolean: q.correct_boolean ?? null,
          }));

          setQuestions(loadedQuestions);
          if (!initRes.data?.is_new) {
            setLastSavedTime('Previously saved draft resumed');
          }
        }
      } catch (err: any) {
        console.error('Failed to initialize revision:', err);
        setError(err.message || 'Unable to initialize revision editor.');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initRevision();
    return () => {
      isMounted = false;
    };
  }, [isOpen, assessment.id, coordToken]);

  if (!isOpen) return null;

  // Build current payload for saving/publishing
  const getRevisionPayload = (): Partial<AssessmentRevision> => ({
    title: title.trim(),
    conducted_by: conductedBy.trim() || null,
    description: description.trim(),
    instructions: instructions.trim(),
    duration_minutes: durationMinutes,
    // Always preserve parent assessment's exact persisted schedule verbatim; schedule changes are strictly scoped to Settings
    start_time: assessment.start_time,
    end_time: assessment.end_time,
    passing_percentage: passingPercentage,
    include_in_global_leaderboard: includeInGlobalLeaderboard,
    randomize_questions: randomizeQuestions,
    randomize_options: randomizeOptions,
    access_mode: accessMode,
    guest_validation_mode: guestValidationMode,
    guest_required_fields: normalizeGuestRequiredFields(
      guestRequiredFields,
      guestValidationMode
    ),
    eligible_sections: eligibleSections,
    change_summary: changeSummary.trim(),
    questions_data: questions.map((q, idx) => ({
      ...q,
      sort_order: idx + 1,
    })),
  });

  // Client validation
  const validateBeforePublish = (): string | null => {
    if (!title.trim()) return 'Assessment title is required.';
    if (durationMinutes < 1) return 'Duration must be at least 1 minute.';

    const s = new Date(assessment.start_time);
    const e = new Date(assessment.end_time);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return 'Assessment schedule has invalid start or end timestamps.';
    if (e <= s) return 'Assessment closing time must be strictly after the opening start time.';

    if (passingPercentage < 0 || passingPercentage > 100) {
      return 'Passing score must be between 0 and 100%.';
    }

    const secCheck = validateMandatorySectionSelection(
      allSectionsExplicit ? [ALL_SECTIONS_OPTION] : eligibleSections
    );
    if (!secCheck.valid) {
      return secCheck.error || 'Section eligibility selection is required.';
    }

    if (questions.length < 1) {
      return 'Please add at least one question before publishing the revision.';
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        return `Question ${i + 1} has empty question text.`;
      }
      if (q.points <= 0 || isNaN(q.points)) {
        return `Question ${i + 1} must have a positive points value.`;
      }

      if (q.question_type === 'MCQ') {
        const opts = q.options || [];
        if (opts.length < 3 || opts.length > 5) {
          return `Question ${i + 1} (MCQ) must have between 3 and 5 options.`;
        }
        for (let j = 0; j < opts.length; j++) {
          if (!opts[j].option_text.trim()) {
            return `Question ${i + 1}, Option ${j + 1} text cannot be blank.`;
          }
        }
        const correctCount = opts.filter((o) => o.is_correct).length;
        if (q.answer_mode === 'MULTIPLE') {
          if (correctCount < 2) {
            return `Question ${i + 1} (Multiple-answer MCQ) must have at least two correct options marked.`;
          }
        } else {
          if (correctCount !== 1) {
            return `Question ${i + 1} (Single-answer MCQ) must have exactly one correct option marked.`;
          }
        }
      } else if (q.question_type === 'TRUE_FALSE') {
        if (q.correct_boolean === null || q.correct_boolean === undefined) {
          return `Question ${i + 1} (True/False) requires a correct boolean answer.`;
        }
      }
    }

    return null;
  };

  // Save Draft
  const handleSaveDraft = async () => {
    setError(null);
    setSuccessMessage(null);

    if (!title.trim()) {
      setError('Assessment title cannot be empty.');
      return;
    }

    const secCheck = validateMandatorySectionSelection(
      allSectionsExplicit ? [ALL_SECTIONS_OPTION] : eligibleSections
    );
    if (!secCheck.valid) {
      setError(secCheck.error || 'Section eligibility selection is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = getRevisionPayload();
      const res = await assessmentService.saveAssessmentRevisionDraft(assessment.id, payload, coordToken);
      if (res.error) throw res.error;

      const timeStr = new Date().toLocaleTimeString();
      setLastSavedTime(`Draft saved at ${timeStr}`);
      setSuccessMessage(`Draft revision ${revisionNumber} saved successfully.`);
    } catch (err: any) {
      console.error('Save draft error:', err);
      setError(err.message || 'Failed to save draft revision.');
    } finally {
      setSaving(false);
    }
  };

  // Publish Revised Assessment
  const handlePublishRevision = async () => {
    setError(null);
    setSuccessMessage(null);

    const valErr = validateBeforePublish();
    if (valErr) {
      setError(valErr);
      return;
    }

    if (
      !window.confirm(
        `Are you sure you want to publish Revision ${revisionNumber} with ${questions.length} questions? Once published, candidate attempts will access this revision.`
      )
    ) {
      return;
    }

    setPublishing(true);
    try {
      // 1. Save latest draft state first to guarantee consistency
      const payload = getRevisionPayload();
      const saveRes = await assessmentService.saveAssessmentRevisionDraft(assessment.id, payload, coordToken);
      if (saveRes.error) throw saveRes.error;

      // 2. Publish atomically
      const pubRes = await assessmentService.publishAssessmentRevision(
        assessment.id,
        changeSummary.trim() || `Revision ${revisionNumber} published`,
        coordToken
      );
      if (pubRes.error) throw pubRes.error;

      const publishedRev = pubRes.data?.revision_number || revisionNumber;
      onPublishedSuccess(publishedRev);
      onClose();
    } catch (err: any) {
      console.error('Publish revision error:', err);
      setError(extractErrorMessage(err, 'Failed to publish revised assessment.'));
    } finally {
      setPublishing(false);
    }
  };

  // Cancel / Discard
  const handleCancel = async () => {
    if (window.confirm('Do you want to discard your uncommitted draft changes and revert to the published version?')) {
      try {
        await assessmentService.discardAssessmentRevision(assessment.id, coordToken);
      } catch (err) {
        console.warn('Discard notice:', err);
      }
      setSelectedQuestionIds([]);
      onClose();
    }
  };

  // Helper to resolve stable question key
  const getQuestionKey = (q: AssessmentRevisionQuestionData, idx: number): string =>
    q.id || `rev-q-${idx}`;

  // Toggle selection of all visible questions
  const toggleSelectAllQuestions = () => {
    if (selectedQuestionIds.length === questions.length) {
      setSelectedQuestionIds([]);
    } else {
      setSelectedQuestionIds(questions.map((q, idx) => getQuestionKey(q, idx)));
    }
  };

  // Toggle selection of individual question
  const toggleSelectQuestion = (qKey: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qKey) ? prev.filter((id) => id !== qKey) : [...prev, qKey]
    );
  };

  // Bulk Delete Selected Questions
  const handleBulkDeleteQuestions = () => {
    if (selectedQuestionIds.length === 0) return;
    if (
      !window.confirm(
        `Are you sure you want to delete ${selectedQuestionIds.length} selected question(s)?`
      )
    ) {
      return;
    }
    const remaining = questions.filter(
      (q, idx) => !selectedQuestionIds.includes(getQuestionKey(q, idx))
    );
    const reordered = remaining.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
    setQuestions(reordered);
    setSelectedQuestionIds([]);
  };

  // Reorder Questions
  const moveQuestion = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= questions.length) return;
    const updated = [...questions];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    const reordered = updated.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
    setQuestions(reordered);
  };

  // Delete Individual Question
  const deleteQuestion = (index: number) => {
    if (window.confirm(`Delete Question ${index + 1}?`)) {
      const qKey = getQuestionKey(questions[index], index);
      const remaining = questions.filter((_, idx) => idx !== index);
      const reordered = remaining.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
      setQuestions(reordered);
      setSelectedQuestionIds((prev) => prev.filter((id) => id !== qKey));
    }
  };

  // Question Modal Openers
  const openNewQuestion = () => {
    setEditingQuestionIndex(null);
    setQText('');
    setQType('MCQ');
    setQAnswerMode('SINGLE');
    setQPoints(5);
    setQOptions([
      { id: '1', option_text: '', sort_order: 0, is_correct: true },
      { id: '2', option_text: '', sort_order: 1, is_correct: false },
      { id: '3', option_text: '', sort_order: 2, is_correct: false },
      { id: '4', option_text: '', sort_order: 3, is_correct: false },
    ]);
    setQCorrectBoolean(true);
    setQExplanation('');
    setQModalError(null);
    setIsQuestionModalOpen(true);
  };

  const openEditQuestion = (index: number) => {
    const q = questions[index];
    setEditingQuestionIndex(index);
    setQText(q.question_text);
    setQType(q.question_type);
    setQAnswerMode(q.answer_mode || 'SINGLE');
    setQPoints(q.points);

    if (q.question_type === 'MCQ' && q.options && q.options.length > 0) {
      setQOptions(q.options.map((o) => ({ ...o })));
    } else {
      setQOptions([
        { id: '1', option_text: '', sort_order: 0, is_correct: true },
        { id: '2', option_text: '', sort_order: 1, is_correct: false },
        { id: '3', option_text: '', sort_order: 2, is_correct: false },
      ]);
    }

    setQCorrectBoolean(q.correct_boolean ?? true);
    setQExplanation(q.explanation || '');
    setQModalError(null);
    setIsQuestionModalOpen(true);
  };

  const handleQuickImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setError('File size exceeds 5MB limit. Please upload a smaller CSV file.');
      try {
        inputEl.value = '';
      } catch {}
      return;
    }

    setError(null);
    setSuccessMessage(null);

    try {
      const text = await readTextFromFile(file);

      // Validate non-binary
      if (text.includes('\0')) {
        setError('The selected file contains binary data and is not a valid CSV text file.');
        return;
      }

      const parsed = parseQuestionBankCsv(text, { defaultMarks: 5 });
      if (parsed.errors.length > 0) {
        const formattedErrors = parsed.errors
          .slice(0, 5)
          .map((rowErr) => (rowErr.rowNumber > 0 ? `Row ${rowErr.rowNumber}: ${rowErr.message}` : rowErr.message))
          .join(' | ');
        const extraSuffix = parsed.errors.length > 5 ? ` (+${parsed.errors.length - 5} more error(s))` : '';
        setError(`CSV validation failed (${parsed.errors.length} error(s)): ${formattedErrors}${extraSuffix}`);
        return;
      }

      if (parsed.validQuestions.length > 0) {
        const nextOrder = questions.length + 1;
        const newQuestions: AssessmentRevisionQuestionData[] = parsed.validQuestions.map((vq, idx) => ({
          id: `imp-${Date.now()}-${idx}`,
          question_text: vq.question_text,
          question_type: vq.question_type,
          answer_mode: vq.answer_mode,
          points: vq.points,
          time_limit_seconds: vq.time_limit_seconds,
          sort_order: nextOrder + idx,
          explanation: vq.explanation || undefined,
          options:
            vq.question_type === 'DESCRIPTIVE'
              ? undefined
              : vq.options.map((opt, oIdx) => ({
                  id: `opt-${Date.now()}-${idx}-${oIdx}`,
                  option_text: opt.option_text,
                  sort_order: opt.sort_order,
                  is_correct: opt.is_correct,
                })),
          correct_boolean: vq.correct_boolean,
        }));

        setQuestions((prev) => [...prev, ...newQuestions]);
        setSuccessMessage(`Successfully appended ${newQuestions.length} questions from CSV to draft revision.`);
      }
    } catch (err: any) {
      console.error('Quick CSV import error:', err);
      setError(err.message || 'Failed to parse CSV file.');
    } finally {
      try {
        inputEl.value = '';
      } catch {}
    }
  };

  // Save Individual Question into State
  const handleSaveQuestionToDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setQModalError(null);

    if (!qText.trim()) {
      setQModalError('Question text cannot be blank.');
      return;
    }

    if (qPoints <= 0 || isNaN(qPoints)) {
      setQModalError('Points must be a positive number.');
      return;
    }

    if (qType === 'MCQ') {
      if (qOptions.length < 3 || qOptions.length > 5) {
        setQModalError('MCQ must have between 3 and 5 options.');
        return;
      }
      for (let i = 0; i < qOptions.length; i++) {
        if (!qOptions[i].option_text.trim()) {
          setQModalError(`Option ${i + 1} text cannot be blank.`);
          return;
        }
      }
      const correctCount = qOptions.filter((o) => o.is_correct).length;
      if (qAnswerMode === 'MULTIPLE') {
        if (correctCount < 2) {
          setQModalError('Multiple-answer MCQ must have at least two correct options marked.');
          return;
        }
      } else {
        if (correctCount !== 1) {
          setQModalError('Single-answer MCQ must have exactly one correct option marked.');
          return;
        }
      }
    }

    const questionItem: AssessmentRevisionQuestionData = {
      id: editingQuestionIndex !== null ? questions[editingQuestionIndex].id : `temp-${Date.now()}`,
      question_text: qText.trim(),
      question_type: qType,
      answer_mode: qType === 'MCQ' ? qAnswerMode : undefined,
      points: Number(qPoints),
      time_limit_seconds: 60,
      is_manual_timer: false,
      sort_order: editingQuestionIndex !== null ? editingQuestionIndex + 1 : questions.length + 1,
      options: qType === 'MCQ' ? qOptions.map((o, idx) => ({ ...o, sort_order: idx })) : undefined,
      correct_boolean: qType === 'TRUE_FALSE' ? qCorrectBoolean : null,
      explanation: qExplanation.trim() || undefined,
    };

    if (editingQuestionIndex !== null) {
      const updated = [...questions];
      updated[editingQuestionIndex] = questionItem;
      setQuestions(updated);
    } else {
      setQuestions([...questions, questionItem]);
    }

    setIsQuestionModalOpen(false);
  };

  // Calculations
  const totalPoints = questions.reduce((acc, q) => acc + (Number(q.points) || 0), 0);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-200">
        {/* Header Bar */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div>
            <div className="flex items-center space-x-2.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                Draft Revision {revisionNumber}
              </span>
              <span className="text-xs text-gray-500 font-medium">
                Current Published: Rev {assessment.current_revision_number || 1}
              </span>
              {lastSavedTime && (
                <span className="text-[11px] text-emerald-600 font-medium flex items-center">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  {lastSavedTime}
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-gray-900 mt-1 truncate max-w-xl">
              Edit & Republish Assessment: {assessment.title}
            </h2>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleCancel}
              className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-200 rounded-xl transition"
              title="Close Editor"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 border-b border-gray-200 bg-white flex space-x-6 flex-shrink-0">
          <button
            onClick={() => setActiveTab('QUESTIONS')}
            className={`py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
              activeTab === 'QUESTIONS'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Questions ({questions.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('SETTINGS')}
            className={`py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
              activeTab === 'SETTINGS'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings & Window</span>
          </button>
          <button
            onClick={() => setActiveTab('PREVIEW')}
            className={`py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 flex items-center space-x-1.5 ${
              activeTab === 'PREVIEW'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Candidate Preview</span>
          </button>
        </div>

        {/* Status / Alert Notices */}
        {error && (
          <div className="mx-6 mt-4 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-xs flex items-center space-x-2 flex-shrink-0">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="mx-6 mt-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs flex items-center space-x-2 flex-shrink-0">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {activeAttemptsCount > 0 && (
          <div className="mx-6 mt-4 p-4 bg-amber-50 border border-amber-300 rounded-2xl text-amber-900 text-xs flex items-start space-x-3 flex-shrink-0">
            <Lock className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Active Participant Sessions in Progress</p>
              <p className="mt-0.5 text-amber-800">
                There are currently {activeAttemptsCount} active student sessions running. To preserve candidate
                integrity, publishing this revision is blocked until active sessions finish or are closed.
              </p>
            </div>
          </div>
        )}

        {/* Modal Body / Scrollable Tabs */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="py-24 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-3 border-kits-red border-t-transparent mx-auto" />
              <p className="mt-3 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                Loading revision workspace...
              </p>
            </div>
          ) : (
            <>
              {/* Tab 1: Questions Management */}
              {activeTab === 'QUESTIONS' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/80 p-3.5 rounded-2xl border border-gray-200">
                    <div className="flex items-center space-x-4 text-xs font-semibold text-gray-700">
                      <span>Total Questions: <strong>{questions.length}</strong></span>
                      <span>Total Points: <strong>{totalPoints}</strong></span>
                      <span>Passing Mark: <strong>{Math.ceil((totalPoints * passingPercentage) / 100)} pts</strong></span>
                    </div>

                    <div className="flex items-center space-x-2">
                      <div className="relative">
                        <input
                          type="file"
                          accept=".csv,text/csv,text/plain,application/vnd.ms-excel,text/comma-separated-values,application/csv,*/*"
                          onChange={handleQuickImportCsv}
                          id="revision-quick-import-csv"
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                          title="Import questions from CSV into this revision"
                        />
                        <button
                          type="button"
                          className="inline-flex items-center px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 pointer-events-none"
                          title="Import questions from CSV into this revision"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Import CSV</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={openNewQuestion}
                        className="inline-flex items-center px-4 py-2 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add Question</span>
                      </button>
                    </div>
                  </div>

                  {questions.length === 0 ? (
                    <div className="p-12 text-center border-2 border-dashed border-gray-200 rounded-2xl">
                      <Layers className="w-10 h-10 text-gray-300 mx-auto" />
                      <h4 className="text-sm font-bold text-gray-700 mt-2">No Questions in This Revision</h4>
                      <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                        Add Multiple Choice, True/False, or Descriptive questions to this assessment revision.
                      </p>
                      <button
                        type="button"
                        onClick={openNewQuestion}
                        className="mt-4 px-4 py-2 bg-kits-red text-white text-xs font-bold rounded-xl hover:bg-kits-red/90 transition"
                      >
                        Add First Question
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Select All & Bulk Delete Bar */}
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
                              className="inline-flex items-center px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition shadow-2xs space-x-1.5 cursor-pointer"
                              title="Delete selected questions"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Selected ({selectedQuestionIds.length})</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {questions.map((q, idx) => {
                        const qKey = getQuestionKey(q, idx);
                        const isSelected = selectedQuestionIds.includes(qKey);
                        return (
                          <div
                            key={qKey}
                            className={`p-4 bg-white rounded-2xl border ${
                              isSelected ? 'border-red-400 ring-2 ring-red-100' : 'border-gray-200'
                            } shadow-2xs hover:border-gray-300 transition space-y-2.5`}
                          >
                            <div className="flex justify-between items-start gap-4">
                              <div className="flex items-center space-x-2">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelectQuestion(qKey)}
                                  className="w-4 h-4 rounded border-gray-300 text-kits-red focus:ring-kits-red cursor-pointer mr-1"
                                  title={`Select question ${idx + 1}`}
                                />
                                <span className="w-7 h-7 rounded-lg bg-gray-100 font-bold text-xs text-gray-700 flex items-center justify-center">
                                  Q{idx + 1}
                                </span>
                              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700">
                                {q.question_type === 'MCQ' && q.answer_mode === 'MULTIPLE' ? 'MCQ (MULTIPLE)' : q.question_type}
                              </span>
                              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {q.question_type === 'DESCRIPTIVE' ? `Max Marks: ${q.points}` : `${q.points} Points`}
                              </span>
                            </div>

                            <div className="flex items-center space-x-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveQuestion(idx, idx - 1)}
                                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg disabled:opacity-30"
                                title="Move Up"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === questions.length - 1}
                                onClick={() => moveQuestion(idx, idx + 1)}
                                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg disabled:opacity-30"
                                title="Move Down"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditQuestion(idx)}
                                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
                                title="Edit Question"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteQuestion(idx)}
                                className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                                title="Delete Question"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-sm font-semibold text-gray-900 whitespace-pre-wrap">{q.question_text}</p>

                          {/* Descriptive Question Indicator */}
                          {q.question_type === 'DESCRIPTIVE' && (
                            <div className="pt-1">
                              <div className="p-2.5 rounded-xl bg-purple-50/60 border border-purple-200 text-xs text-purple-900 flex items-center justify-between">
                                <span>Descriptive Response (Requires manual coordinator evaluation)</span>
                                <span className="font-bold">Max Marks: {q.points}</span>
                              </div>
                            </div>
                          )}

                          {q.question_type === 'MCQ' && q.options && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {q.options.map((opt, oIdx) => (
                                <div
                                  key={opt.id || oIdx}
                                  className={`p-2 rounded-xl text-xs flex items-center space-x-2 border ${
                                    opt.is_correct
                                      ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900 font-semibold'
                                      : 'bg-gray-50 border-gray-200 text-gray-700'
                                  }`}
                                >
                                  <span className="font-bold text-[10px] w-4 text-center">
                                    {String.fromCharCode(65 + oIdx)}.
                                  </span>
                                  <span className="flex-1 truncate">{opt.option_text}</span>
                                  {opt.is_correct && (
                                    <span className="text-[10px] uppercase font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                      Correct
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {q.question_type === 'TRUE_FALSE' && (
                            <div className="pt-1 flex items-center space-x-2 text-xs">
                              <span className="text-gray-500 font-medium">Correct Answer:</span>
                              <span
                                className={`px-2 py-0.5 rounded font-bold ${
                                  q.correct_boolean
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-red-100 text-red-800'
                                }`}
                              >
                                {q.correct_boolean ? 'TRUE' : 'FALSE'}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Settings & Schedule */}
              {activeTab === 'SETTINGS' && (
                <div className="space-y-6">
                  {/* General Details */}
                  <div className="bg-gray-50/60 p-5 rounded-2xl border border-gray-200 space-y-4">
                    <h3 className="text-sm font-bold text-gray-900">General Information</h3>
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Assessment Title *</label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. C Programming Comprehensive Assessment"
                        className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        <Building2 className="w-3.5 h-3.5 inline mr-1 text-gray-400" />
                        Conducted By / Organizing Authority
                      </label>
                      <input
                        type="text"
                        value={conductedBy}
                        onChange={(e) => setConductedBy(e.target.value)}
                        placeholder="e.g. Department of AIML, Lead Club, Department of CSE"
                        className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                      />
                      <p className="mt-1 text-[11px] text-gray-400">
                        Displays in student assessment directory and exam details.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Description</label>
                      <textarea
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Detailed examination scope, topics covered, syllabus, etc."
                        className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Instructions for Candidates</label>
                      <textarea
                        rows={3}
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        placeholder="Exam rules, time limit guidelines, tab-switch warning, etc."
                        className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition font-mono text-xs"
                      />
                    </div>
                  </div>

                  {/* Timing & Passing Score */}
                  <div className="bg-gray-50/60 p-5 rounded-2xl border border-gray-200 space-y-4">
                    <h3 className="text-sm font-bold text-gray-900">Timing & Grading Rules</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">Duration (Minutes) *</label>
                        <input
                          type="number"
                          min={1}
                          max={360}
                          value={durationMinutes}
                          onChange={(e) => setDurationMinutes(parseInt(e.target.value) || 60)}
                          className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">Passing Percentage (%) *</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={passingPercentage}
                          onChange={(e) => setPassingPercentage(parseFloat(e.target.value) || 40)}
                          className="w-full px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
                        />
                      </div>

                      <div className="sm:col-span-2 bg-white border border-gray-200 rounded-xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-800">
                            <Clock className="w-3.5 h-3.5 text-kits-blue" />
                            Locked Assessment Schedule Window
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600 border border-gray-200">
                            <Lock className="w-2.5 h-2.5" />
                            Managed in Settings
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="px-3 py-2 bg-gray-50 rounded-lg border border-gray-200/80">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                              Window Start Time
                            </span>
                            <span className="font-bold text-gray-800">
                              {formatDateTime12h(assessment.start_time)}
                            </span>
                          </div>
                          <div className="px-3 py-2 bg-gray-50 rounded-lg border border-gray-200/80">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                              Window Closing End Time
                            </span>
                            <span className="font-bold text-gray-800">
                              {formatDateTime12h(assessment.end_time)}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-gray-500">
                          Schedule timestamps are preserved verbatim when saving or publishing revisions. To modify the window or deadline, use Assessment Settings.
                        </p>
                      </div>
                    </div>
                  </div>


                  {/* Anti-Cheating & Randomization Toggles */}
                  <div className="bg-gray-50/60 p-5 rounded-2xl border border-gray-200 space-y-3">
                    <h3 className="text-sm font-bold text-gray-900">Shuffling & Leaderboard Toggles</h3>
                    <div className="space-y-2.5">
                      <label className="flex items-center space-x-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={randomizeQuestions}
                          onChange={(e) => setRandomizeQuestions(e.target.checked)}
                          className="w-4 h-4 text-kits-red rounded border-gray-300 focus:ring-kits-red"
                        />
                        <span className="text-xs font-semibold text-gray-700">
                          Randomize question order for each candidate attempt
                        </span>
                      </label>

                      <label className="flex items-center space-x-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={randomizeOptions}
                          onChange={(e) => setRandomizeOptions(e.target.checked)}
                          className="w-4 h-4 text-kits-red rounded border-gray-300 focus:ring-kits-red"
                        />
                        <span className="text-xs font-semibold text-gray-700">
                          Randomize option order for multiple-choice questions
                        </span>
                      </label>

                      <label className="flex items-center space-x-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeInGlobalLeaderboard}
                          onChange={(e) => setIncludeInGlobalLeaderboard(e.target.checked)}
                          className="w-4 h-4 text-kits-red rounded border-gray-300 focus:ring-kits-red"
                        />
                        <span className="text-xs font-semibold text-gray-700">
                          Include results in student portal global leaderboard
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Access Mode & Security */}
                  <div className="bg-gray-50/60 p-5 rounded-2xl border border-gray-200 space-y-4">
                    <div className="flex items-center space-x-2">
                      <GraduationCap className="w-4 h-4 text-kits-red" />
                      <h3 className="text-sm font-bold text-gray-900">Assessment Access Mode</h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label
                        className={`flex flex-col p-4 rounded-xl border cursor-pointer transition ${
                          accessMode === 'AUTHENTICATED'
                            ? 'border-kits-red bg-red-50/30 ring-1 ring-kits-red/20'
                            : 'border-gray-200 bg-white hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-gray-900">Authenticated Mode</span>
                          <input
                            type="radio"
                            name="rev_access_mode"
                            value="AUTHENTICATED"
                            checked={accessMode === 'AUTHENTICATED'}
                            onChange={() => setAccessMode('AUTHENTICATED')}
                            className="text-kits-red focus:ring-kits-red"
                          />
                        </div>
                        <p className="text-[11px] text-gray-500">
                          Requires active student login. Linked directly to authenticated user profile.
                        </p>
                      </label>

                      <label
                        className={`flex flex-col p-4 rounded-xl border cursor-pointer transition ${
                          accessMode === 'GUEST'
                            ? 'border-[#003366] bg-blue-50/30 ring-1 ring-[#003366]/20'
                            : 'border-gray-200 bg-white hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-gray-900">Guest / Public Mode</span>
                          <input
                            type="radio"
                            name="rev_access_mode"
                            value="GUEST"
                            checked={accessMode === 'GUEST'}
                            onChange={() => setAccessMode('GUEST')}
                            className="text-[#003366] focus:ring-[#003366]"
                          />
                        </div>
                        <p className="text-[11px] text-gray-500">
                          Account-free public participation or passwordless institutional roster verification. Device recovery enabled.
                        </p>
                      </label>
                    </div>

                    {accessMode === 'GUEST' && (
                      <GuestValidationConfigPanel
                        guestValidationMode={guestValidationMode}
                        onChangeGuestValidationMode={setGuestValidationMode}
                        guestRequiredFields={guestRequiredFields}
                        onChangeGuestRequiredFields={setGuestRequiredFields}
                        eligibleYear={assessment.eligible_year}
                        eligibleDepartment={assessment.eligible_department}
                        eligibleSection={assessment.eligible_section}
                        eligibleSections={eligibleSections}
                        radioGroupName="rev_guest_validation_mode"
                        compact
                      />
                    )}
                  </div>

                  {/* Dynamic Target Sections */}
                  <div className="bg-gray-50/60 p-5 rounded-2xl border border-gray-200 space-y-3">
                    <div className="flex items-center space-x-2">
                      <Users className="w-4 h-4 text-[#003366]" />
                      <h3 className="text-sm font-bold text-gray-900">Dynamic Target Section Eligibility</h3>
                    </div>
                    <p className="text-xs text-gray-500">
                      Select specific sections allowed to access this assessment within{' '}
                      <span className="font-semibold text-gray-700">{assessment.eligible_department || 'All Departments'}</span>.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAllSectionsExplicit(true);
                          setEligibleSections([]);
                        }}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                          allSectionsExplicit && eligibleSections.length === 0
                            ? 'bg-[#003366] text-white border-[#003366]'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        All Sections (Unrestricted)
                      </button>
                      {(getSectionsForDepartment(assessment.eligible_department || 'All') || ['A', 'B', 'C', 'D'])
                        .filter((sec) => sec !== ALL_SECTIONS_OPTION)
                        .map((sec) => {
                        const isSelected = eligibleSections.includes(sec);
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => {
                              setAllSectionsExplicit(false);
                              if (isSelected) {
                                setEligibleSections(eligibleSections.filter((s) => s !== sec));
                              } else {
                                setEligibleSections([...eligibleSections, sec]);
                              }
                            }}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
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
                    <p className={`text-[11px] ${!allSectionsExplicit && eligibleSections.length === 0 ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
                      {eligibleSections.length > 0
                        ? `Only students in section(s): ${eligibleSections.join(', ')} will be eligible.`
                        : allSectionsExplicit
                          ? 'Students from all sections in the eligible department/year may participate.'
                          : 'Required: Select "All Sections (Unrestricted)" or at least one section above.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Tab 3: Candidate Preview */}
              {activeTab === 'PREVIEW' && (
                <div className="space-y-6">
                  <div className="bg-gradient-to-r from-gray-900 to-gray-800 text-white p-6 rounded-3xl shadow-sm">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/20 uppercase tracking-wider">
                      Candidate Examination Preview
                    </span>
                    <h3 className="text-xl font-bold mt-2">{title || 'Untitled Assessment'}</h3>
                    {conductedBy && (
                      <p className="text-xs text-blue-200 mt-0.5 flex items-center gap-1 font-medium">
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Conducted by: {conductedBy}</span>
                      </p>
                    )}
                    <p className="text-xs text-gray-300 mt-1 max-w-2xl">{description || 'No description provided.'}</p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 pt-4 border-t border-white/10 text-xs">
                      <div>
                        <span className="text-gray-400">Duration:</span>
                        <p className="font-bold">{durationMinutes} Minutes</p>
                      </div>
                      <div>
                        <span className="text-gray-400">Total Questions:</span>
                        <p className="font-bold">{questions.length}</p>
                      </div>
                      <div>
                        <span className="text-gray-400">Total Marks:</span>
                        <p className="font-bold">{totalPoints} Points</p>
                      </div>
                      <div>
                        <span className="text-gray-400">Passing Mark:</span>
                        <p className="font-bold">
                          {passingPercentage}% ({Math.ceil((totalPoints * passingPercentage) / 100)} pts)
                        </p>
                      </div>
                    </div>
                  </div>

                  {instructions && (
                    <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-2xl text-xs text-amber-900">
                      <span className="font-bold uppercase tracking-wider text-[10px] block mb-1">
                        Examination Instructions
                      </span>
                      <p className="whitespace-pre-wrap">{instructions}</p>
                    </div>
                  )}

                  <div className="space-y-4">
                    <h4 className="text-sm font-bold text-gray-900">Candidate Questions Flow ({questions.length})</h4>
                    {questions.map((q, idx) => (
                      <div key={q.id || idx} className="p-5 bg-white rounded-2xl border border-gray-200 space-y-3">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-bold text-gray-500">Question {idx + 1} of {questions.length}</span>
                          <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            {q.question_type === 'DESCRIPTIVE' ? `Max Marks: ${q.points}` : `${q.points} Points`}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-gray-900 whitespace-pre-wrap">{q.question_text}</p>

                        {q.question_type === 'MCQ' && q.options && (
                          <div className="space-y-2 pt-1">
                            {q.options.map((opt, oIdx) => (
                              <div
                                key={opt.id || oIdx}
                                className="p-3 rounded-xl border border-gray-200 bg-gray-50/60 text-xs text-gray-800 flex items-center space-x-2"
                              >
                                <span className="w-5 h-5 rounded-full border border-gray-300 flex items-center justify-center font-bold text-[10px] text-gray-600">
                                  {String.fromCharCode(65 + oIdx)}
                                </span>
                                <span>{opt.option_text}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {q.question_type === 'TRUE_FALSE' && (
                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <div className="p-3 text-center border border-gray-200 rounded-xl bg-gray-50 text-xs font-bold text-gray-700">
                              TRUE
                            </div>
                            <div className="p-3 text-center border border-gray-200 rounded-xl bg-gray-50 text-xs font-bold text-gray-700">
                              FALSE
                            </div>
                          </div>
                        )}

                        {q.question_type === 'DESCRIPTIVE' && (
                          <div className="pt-1">
                            <div className="p-3 bg-purple-50/40 border border-dashed border-purple-200 rounded-xl text-xs text-purple-700 italic">
                              Descriptive answer text area (student enters open-ended response)
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Actions Bar */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 flex-shrink-0">
          <div className="w-full sm:w-auto flex-1 max-w-md">
            <input
              type="text"
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              placeholder="Revision notes (e.g. Corrected typo in Q3, updated duration)"
              className="w-full px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
            />
          </div>

          <div className="flex items-center space-x-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving || publishing}
              className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-semibold rounded-xl transition disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving || publishing}
              className="inline-flex items-center px-4 py-2 bg-gray-800 hover:bg-gray-900 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Draft'}</span>
            </button>

            <button
              type="button"
              onClick={handlePublishRevision}
              disabled={saving || publishing || activeAttemptsCount > 0}
              className="inline-flex items-center px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{publishing ? 'Publishing...' : `Publish Revision ${revisionNumber}`}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Sub-Modal: Add / Edit Individual Question */}
      {isQuestionModalOpen && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-gray-200 animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex justify-between items-center">
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {editingQuestionIndex !== null ? `Question ${editingQuestionIndex + 1}` : `Question ${questions.length + 1}`}
                </h3>
              </div>
              <button
                onClick={() => setIsQuestionModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestionToDraft} className="flex-1 overflow-y-auto p-6 space-y-4">
              {qModalError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{qModalError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Question Type *</label>
                  <select
                    value={qType}
                    onChange={(e) => setQType(e.target.value as QuestionType)}
                    className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                  >
                    <option value="MCQ">Multiple Choice (MCQ)</option>
                    <option value="TRUE_FALSE">True / False</option>
                    <option value="DESCRIPTIVE">Descriptive</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    {qType === 'DESCRIPTIVE' ? 'Maximum Marks *' : 'Points Value *'}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="100"
                    value={qPoints}
                    onChange={(e) => setQPoints(parseFloat(e.target.value) || 5)}
                    className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                  />
                </div>
              </div>

              {/* Descriptive Info Callout */}
              {qType === 'DESCRIPTIVE' && (
                <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl text-xs space-y-1">
                  <span className="font-bold text-[#003366]">Descriptive Question</span>
                  <p className="text-gray-600 leading-relaxed">
                    Students will submit a free-form multiline text response. No options or automated answer keys are needed. The coordinator will manually evaluate submissions and award marks up to {qPoints}.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Question Text *</label>
                <textarea
                  rows={3}
                  value={qText}
                  onChange={(e) => setQText(e.target.value)}
                  placeholder="Enter the full question prompt here..."
                  className="w-full px-3.5 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                />
              </div>

              {/* MCQ Options Authoring */}
              {qType === 'MCQ' && (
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
                          setQAnswerMode('SINGLE');
                          const firstCorrect = qOptions.findIndex((o) => o.is_correct);
                          const updated = qOptions.map((o, i) => ({
                            ...o,
                            is_correct: firstCorrect !== -1 ? i === firstCorrect : i === 0,
                          }));
                          setQOptions(updated);
                        }}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                          qAnswerMode === 'SINGLE'
                            ? 'bg-kits-red text-white border-kits-red shadow-xs'
                            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span>Single Correct Answer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQAnswerMode('MULTIPLE')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                          qAnswerMode === 'MULTIPLE'
                            ? 'bg-kits-red text-white border-kits-red shadow-xs'
                            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span>Multiple Correct Answers</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      {qAnswerMode === 'SINGLE'
                        ? 'Student selects exactly one option. Exactly one option must be marked correct.'
                        : 'Student can select multiple options. At least two options must be marked correct.'}
                    </p>
                  </div>

                  <div className="flex justify-between items-center">
                    <label className="block text-xs font-bold text-gray-700">
                      Options (3 to 5 options, {qAnswerMode === 'SINGLE' ? 'mark exactly 1 correct' : 'mark 2 or more correct'})
                    </label>
                    {qOptions.length < 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          setQOptions([
                            ...qOptions,
                            { id: `opt-${Date.now()}`, option_text: '', sort_order: qOptions.length, is_correct: false },
                          ])
                        }
                        className="text-[11px] font-bold text-kits-red hover:underline flex items-center"
                      >
                        <Plus className="w-3 h-3 mr-0.5" /> Add Option
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {qOptions.map((opt, idx) => (
                      <div key={opt.id || idx} className="flex items-center space-x-2">
                        <label className="flex items-center space-x-1 cursor-pointer" title="Toggle as correct answer">
                          <input
                            type="checkbox"
                            checked={opt.is_correct}
                            onChange={() => {
                              const updated = [...qOptions];
                              if (qAnswerMode === 'SINGLE') {
                                updated.forEach((o, i) => {
                                  o.is_correct = i === idx;
                                });
                              } else {
                                updated[idx] = { ...updated[idx], is_correct: !updated[idx].is_correct };
                              }
                              setQOptions(updated);
                            }}
                            className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          {opt.is_correct && (
                            <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded">
                              Correct
                            </span>
                          )}
                        </label>
                        <span className="font-bold text-xs text-gray-500 w-5 text-center">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <input
                          type="text"
                          value={opt.option_text}
                          onChange={(e) => {
                            const updated = [...qOptions];
                            updated[idx].option_text = e.target.value;
                            setQOptions(updated);
                          }}
                          placeholder={`Option ${String.fromCharCode(65 + idx)} text`}
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                        />
                        {qOptions.length > 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              const updated = qOptions.filter((_, oIdx) => oIdx !== idx);
                              // If deleted option was correct, mark first remaining option
                              if (opt.is_correct && updated.length > 0) {
                                updated[0].is_correct = true;
                              }
                              setQOptions(updated);
                            }}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded"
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

              {/* True / False Selection */}
              {qType === 'TRUE_FALSE' && (
                <div className="pt-2 border-t border-gray-100 space-y-2">
                  <label className="block text-xs font-bold text-gray-700">Correct Answer Key *</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setQCorrectBoolean(true)}
                      className={`py-2.5 rounded-xl text-xs font-bold transition border ${
                        qCorrectBoolean
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                      }`}
                    >
                      TRUE
                    </button>
                    <button
                      type="button"
                      onClick={() => setQCorrectBoolean(false)}
                      className={`py-2.5 rounded-xl text-xs font-bold transition border ${
                        !qCorrectBoolean
                          ? 'bg-red-600 text-white border-red-600 shadow-sm'
                          : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                      }`}
                    >
                      FALSE
                    </button>
                  </div>
                </div>
              )}

              {/* Optional Explanation Field */}
              <div className="pt-2 border-t border-gray-100">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Explanation (Optional)
                </label>
                <textarea
                  rows={3}
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  placeholder="Provide multiline explanation, hints, or solution rationale to assist student review..."
                  className="w-full px-3.5 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red leading-relaxed"
                />
              </div>

              <div className="pt-4 border-t border-gray-200 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsQuestionModalOpen(false)}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-semibold rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl transition shadow-sm"
                >
                  Save Question
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
