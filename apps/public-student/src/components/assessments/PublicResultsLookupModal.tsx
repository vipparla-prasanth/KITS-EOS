import { useState, useId } from 'react';
import {
  X,
  Search,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Lock,
  Download,
  AlertCircle,
  Building2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  assessmentService,
  type PublicAssessmentResultLookupItem,
  type AssessmentQuestion,
  type AssessmentAttemptAnswer,
} from '@kits-eos/shared';
import {
  downloadAssessmentResultAsImage,
  downloadAssessmentResultAsPdf,
} from '../../utils/assessmentExport';

interface PublicResultsLookupModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableAssessments?: Array<{ id: string; title: string }>;
  initialAssessmentId?: string | null;
}

function getBrowserFingerprint(): string {
  if (typeof window === 'undefined') return 'fp-ssr';
  try {
    const cached = window.sessionStorage.getItem('kits_eos_lookup_fp');
    if (cached) return cached;
    const generated =
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'fp-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
    window.sessionStorage.setItem('kits_eos_lookup_fp', generated);
    return generated;
  } catch {
    return 'fp-anon';
  }
}

export function PublicResultsLookupModal({
  isOpen,
  onClose,
  availableAssessments = [],
  initialAssessmentId = null,
}: PublicResultsLookupModalProps) {
  const [rollNumber, setRollNumber] = useState('');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string>(
    initialAssessmentId || ''
  );
  const [loading, setLoading] = useState(false);
  const [rateLimited, setRateLimited] = useState(false);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [results, setResults] = useState<PublicAssessmentResultLookupItem[] | null>(null);
  const [expandedBreakdowns, setExpandedBreakdowns] = useState<Record<string, boolean>>({});
  const [exportingAttemptId, setExportingAttemptId] = useState<string | null>(null);

  const rollInputId = useId();
  const assessmentSelectId = useId();

  if (!isOpen) return null;

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoll = rollNumber.trim().toUpperCase();
    if (!cleanRoll) {
      setErrorMessage('Please enter your institutional Roll Number.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    setNotice(null);
    setRateLimited(false);
    setRetryAfter(null);

    try {
      const fp = getBrowserFingerprint();
      const res = await assessmentService.lookupGuestAssessmentResultsByRoll({
        rollNumber: cleanRoll,
        assessmentId: selectedAssessmentId || null,
        clientFingerprint: fp,
      });

      if (res.error) {
        setErrorMessage(res.error.message || 'Unable to complete result lookup.');
        return;
      }

      if (res.data?.rate_limited) {
        setRateLimited(true);
        setRetryAfter(res.data.retry_after_seconds || 60);
        setErrorMessage(
          res.data.message || 'Too many lookup requests. Please wait before trying again.'
        );
        return;
      }

      setResults(res.data?.results || []);
      setNotice(res.data?.notice || null);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Result lookup encountered a network error.');
    } finally {
      setLoading(false);
    }
  };

  const toggleBreakdown = (assessmentId: string) => {
    setExpandedBreakdowns((prev) => ({
      ...prev,
      [assessmentId]: !prev[assessmentId],
    }));
  };

  const handleDownloadPdf = async (item: PublicAssessmentResultLookupItem) => {
    setExportingAttemptId(item.assessment_id);
    try {
      const pdfQuestions: AssessmentQuestion[] = (item.question_breakdown || []).map(
        (qb, idx) =>
          ({
            id: qb.question_id,
            assessment_id: item.assessment_id,
            question_text: qb.question_text,
            question_type: qb.question_type,
            points: qb.points,
            sort_order: qb.question_number || idx + 1,
            options: qb.options?.map((o) => ({
              id: o.id,
              question_id: qb.question_id,
              option_text: o.option_text,
              sort_order: o.sort_order,
              is_correct: o.is_correct,
            })),
            created_at: '',
            updated_at: '',
          } as AssessmentQuestion)
      );

      const pdfAnswers: AssessmentAttemptAnswer[] = (item.question_breakdown || []).map(
        (qb) =>
          ({
            id: `ans-${qb.question_id}`,
            attempt_id: item.assessment_id,
            question_id: qb.question_id,
            selected_option_id: qb.selected_option_id || null,
            selected_option_ids: qb.selected_option_ids || null,
            selected_boolean: qb.selected_boolean ?? null,
            text_answer: qb.text_answer ?? (qb.selected_answer_text && qb.question_type === 'DESCRIPTIVE' && qb.selected_answer_text !== 'Not Answered' ? qb.selected_answer_text : null),
            evaluation_status: qb.evaluation_status || null,
            awarded_marks: qb.marks_awarded ?? qb.awarded_marks ?? qb.points_awarded ?? null,
            is_correct: qb.is_correct,
            points_awarded: qb.marks_awarded ?? qb.awarded_marks ?? qb.points_awarded ?? 0,
            answered_at: qb.answered_at || null,
            response_time_seconds: qb.response_time_seconds || null,
            created_at: '',
            updated_at: '',
          } as AssessmentAttemptAnswer)
      );

      const solutionsMap: Record<string, any> = {};
      for (const qb of item.question_breakdown || []) {
        solutionsMap[qb.question_id] = {
          explanation: qb.explanation,
          model_answer: qb.explanation,
          correct_option_ids: qb.options?.filter((o) => o.is_correct).map((o) => o.id),
          correct_option_id: qb.options?.find((o) => o.is_correct)?.id,
        };
      }

      await downloadAssessmentResultAsPdf({
        assessmentTitle: item.assessment_title,
        studentName: item.candidate_name || 'Candidate',
        rollNumber: item.roll_number,
        department: item.department || undefined,
        college: 'KITS Akshar Institute of Technology',
        completionDate: item.submitted_at || item.started_at || new Date().toISOString(),
        earnedScore: item.score ?? 0,
        totalPoints: item.total_possible_points ?? 0,
        percentage: item.percentage ?? 0,
        isPassed: Boolean(item.is_passed),
        passingPercentage: item.passing_percentage ?? 40,
        rank: item.rank,
        correctCount: item.correct_count ?? 0,
        incorrectCount: item.wrong_count ?? 0,
        unattemptedCount: item.skipped_count ?? 0,
        totalQuestions: item.total_questions ?? (item.question_breakdown || []).length,
        strikeCount: item.strike_count ?? 0,
        resultReferenceId: item.assessment_id,
        questions: pdfQuestions,
        answers: pdfAnswers,
        solutionsMap,
        isClosed: true,
      });
    } catch (err) {
      console.error('PDF export error:', err);
    } finally {
      setExportingAttemptId(null);
    }
  };

  const handleDownloadImage = async (item: PublicAssessmentResultLookupItem) => {
    setExportingAttemptId(item.assessment_id);
    try {
      await downloadAssessmentResultAsImage({
        assessmentTitle: item.assessment_title,
        studentName: item.candidate_name || 'Candidate',
        rollNumber: item.roll_number,
        department: item.department || undefined,
        college: 'KITS Akshar Institute of Technology',
        completionDate: item.submitted_at || item.started_at || new Date().toISOString(),
        earnedScore: item.score ?? 0,
        totalPoints: item.total_possible_points ?? 0,
        percentage: item.percentage ?? 0,
        isPassed: Boolean(item.is_passed),
        passingPercentage: item.passing_percentage ?? 40,
        rank: item.rank,
        correctCount: item.correct_count ?? 0,
        incorrectCount: item.wrong_count ?? 0,
        unattemptedCount: item.skipped_count ?? 0,
        totalQuestions: item.total_questions ?? (item.question_breakdown || []).length,
        strikeCount: item.strike_count ?? 0,
        resultReferenceId: item.assessment_id,
      });
    } catch (err) {
      console.error('Image export error:', err);
    } finally {
      setExportingAttemptId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="results-lookup-title"
    >
      <div className="bg-white rounded-3xl max-w-3xl w-full p-6 sm:p-8 shadow-2xl border border-gray-200 space-y-6 my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-[#003366] uppercase tracking-wider">
              Student Examination Portal
            </span>
            <h2 id="results-lookup-title" className="text-xl sm:text-2xl font-black text-gray-900">
              Public Assessment Result Lookup
            </h2>
            <p className="text-xs text-gray-500">
              Completely account-free. Enter your Roll Number to inspect your submission status, scorecard, and answer explanations.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition"
            aria-label="Close result lookup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Lookup Form */}
        <form onSubmit={handleLookup} className="space-y-3 bg-gray-50/80 p-4 rounded-2xl border border-gray-200">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor={rollInputId} className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                Candidate Roll Number <span className="text-[#C8102E]">*</span>
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
                <input
                  id={rollInputId}
                  type="text"
                  required
                  placeholder="e.g. 23B91A0501 or GUEST-101"
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value.toUpperCase())}
                  className="w-full pl-10 pr-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor={assessmentSelectId} className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                Filter Assessment
              </label>
              <select
                id={assessmentSelectId}
                value={selectedAssessmentId}
                onChange={(e) => setSelectedAssessmentId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366]"
              >
                <option value="">All Assessments</option>
                {availableAssessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-gray-400">
              No password or student account required.
            </span>
            <button
              type="submit"
              disabled={loading || rateLimited}
              className="px-5 py-2 bg-[#003366] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center space-x-1.5 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Searching...</span>
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  <span>View Results</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Notices & Alerts */}
        {errorMessage && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium space-y-0.5">
              <p>{errorMessage}</p>
              {rateLimited && retryAfter && (
                <p className="text-[11px] text-red-600 font-normal">Cool down active: retry in approximately {retryAfter}s.</p>
              )}
            </div>
          </div>
        )}

        {notice && !errorMessage && (
          <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl text-center space-y-1 text-xs text-gray-600">
            <p className="font-semibold text-gray-800">Lookup Notice</p>
            <p>{notice}</p>
          </div>
        )}

        {/* Results Container */}
        <div className="overflow-y-auto flex-1 space-y-4 pr-1">
          {results && results.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>
                  Found <strong>{results.length}</strong> record{results.length === 1 ? '' : 's'} for{' '}
                  <span className="font-mono font-bold text-gray-800">{rollNumber}</span>
                </span>
              </div>

              {results.map((item) => {
                const isExpanded = Boolean(expandedBreakdowns[item.assessment_id]);
                const isExporting = exportingAttemptId === item.assessment_id;

                if (!item.is_released) {
                  return (
                    <div
                      key={item.assessment_id}
                      className="p-5 bg-gradient-to-br from-amber-50/70 to-orange-50/50 border border-amber-200 rounded-2xl space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 uppercase">
                            Awaiting Official Release
                          </span>
                          <h3 className="text-base font-bold text-gray-900">{item.assessment_title}</h3>
                          {item.conducted_by && (
                            <p className="text-[11px] text-gray-500 flex items-center gap-1 font-medium">
                              <Building2 className="w-3 h-3 text-gray-400" />
                              {item.conducted_by}
                            </p>
                          )}
                        </div>
                        <div className="text-right text-[11px] font-mono text-gray-500">
                          <div>Submitted: {item.submitted_at ? new Date(item.submitted_at).toLocaleDateString() : 'Recorded'}</div>
                        </div>
                      </div>

                      <div className="p-3 bg-white/80 rounded-xl border border-amber-200/80 text-xs text-amber-900 flex items-start space-x-2">
                        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          Your examination attempt has been securely recorded. To maintain competitive integrity, answers, question keys, and scorecards remain sealed until the scheduled closing deadline on{' '}
                          <strong>
                            {item.release_at
                              ? new Date(item.release_at).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'assessment completion'}
                          </strong>
                          .
                        </p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={item.assessment_id}
                    className="p-5 bg-white border border-gray-200 rounded-3xl shadow-sm space-y-4"
                  >
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-gray-100 pb-3">
                      <div>
                        <div className="flex items-center flex-wrap gap-2">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                              item.is_passed
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {item.is_passed ? 'Passing Standard Met' : 'Below Passing Standard'}
                          </span>
                          {item.conducted_by && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 border border-gray-200 inline-flex items-center">
                              <Building2 className="w-3 h-3 mr-1 text-gray-500" />
                              {item.conducted_by}
                            </span>
                          )}
                        </div>
                        <h3 className="text-base sm:text-lg font-black text-gray-900 mt-1">
                          {item.assessment_title}
                        </h3>
                        <p className="text-xs text-gray-500 font-mono mt-0.5">
                          {item.candidate_name || 'Candidate'} • {item.roll_number}
                          {(item.academic_year || item.department || item.section) && (
                            <span>
                              {' '}
                              • {[item.academic_year, item.department, item.section].filter(Boolean).join(' / ')}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => handleDownloadPdf(item)}
                          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition flex items-center space-x-1 border border-gray-300 disabled:opacity-60 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-gray-600" />
                          <span>PDF Review</span>
                        </button>
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => handleDownloadImage(item)}
                          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition flex items-center space-x-1 border border-gray-300 disabled:opacity-60 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-gray-600" />
                          <span>PNG Score</span>
                        </button>
                      </div>
                    </div>

                    {/* Metrics Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                        <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Score</span>
                        <span className="text-xl font-black text-gray-900 font-mono mt-0.5 block">
                          {item.score ?? 0} pts
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {item.percentage}% ({item.total_possible_points} max)
                        </span>
                      </div>

                      <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                        <span className="text-[10px] uppercase font-bold text-gray-400 block">Competition Rank</span>
                        <span className="text-xl font-black text-[#C8102E] font-mono mt-0.5 block">
                          {item.rank ? `#${item.rank}` : '—'}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {item.is_tied ? 'Tied with peers' : 'Unique Rank'}
                        </span>
                      </div>

                      <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                        <span className="text-[10px] uppercase font-bold text-gray-400 block">Accuracy Split</span>
                        <span className="text-sm font-bold text-emerald-700 mt-1 block">
                          {item.correct_count ?? 0} Correct
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {item.wrong_count ?? 0} Wrong • {item.skipped_count ?? 0} Skipped
                        </span>
                      </div>

                      <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                        <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Time</span>
                        <span className="text-base font-bold text-gray-900 font-mono mt-1 block">
                          {item.total_response_time_seconds ?? 0}s
                        </span>
                        <span className="text-[10px] text-gray-500">
                          Cutoff: {item.passing_percentage}%
                        </span>
                      </div>
                    </div>

                    {/* Breakdown Toggle */}
                    {item.question_breakdown && item.question_breakdown.length > 0 && (
                      <div className="border border-gray-200 rounded-2xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleBreakdown(item.assessment_id)}
                          className="w-full px-4 py-2.5 bg-gray-50 hover:bg-gray-100 text-left text-xs font-bold text-gray-800 flex items-center justify-between transition cursor-pointer"
                        >
                          <span>
                            Question-by-Question Grading & Explanations ({item.question_breakdown.length} Questions)
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-gray-500" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-gray-500" />
                          )}
                        </button>

                        {isExpanded && (
                          <div className="divide-y divide-gray-100 p-3 space-y-3">
                            {item.question_breakdown.map((qb, qIdx) => {
                              const isCorrect = qb.is_correct;
                              const isSkipped = qb.is_skipped;

                              return (
                                <div key={qb.question_id || qIdx} className="pt-2 text-xs space-y-1.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="font-semibold text-gray-900 leading-snug">
                                      <span className="font-mono text-gray-500 mr-1.5">
                                        Q{qb.question_number || qIdx + 1}.
                                      </span>
                                      {qb.question_text}
                                    </div>
                                    <span
                                      className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                        isCorrect
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : isSkipped
                                          ? 'bg-gray-100 text-gray-600'
                                          : 'bg-red-50 text-red-700 border border-red-200'
                                      }`}
                                    >
                                      {isCorrect ? (
                                        <>
                                          <CheckCircle2 className="w-3 h-3 mr-1" /> Correct (+{qb.marks_awarded} pts)
                                        </>
                                      ) : isSkipped ? (
                                        <>
                                          <MinusCircle className="w-3 h-3 mr-1" /> Skipped (0 pts)
                                        </>
                                      ) : (
                                        <>
                                          <XCircle className="w-3 h-3 mr-1" /> Wrong (0 pts)
                                        </>
                                      )}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                                    <div className="p-2 rounded-xl bg-gray-50 border border-gray-200">
                                      <span className="text-[10px] uppercase font-bold text-gray-400 block">
                                        Your Choice:
                                      </span>
                                      <p className="font-medium text-gray-800 mt-0.5">
                                        {qb.selected_answer_text || 'Not Answered'}
                                      </p>
                                    </div>
                                    <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200">
                                      <span className="text-[10px] uppercase font-bold text-emerald-700 block">
                                        Correct Answer:
                                      </span>
                                      <p className="font-medium text-emerald-950 mt-0.5">
                                        {qb.correct_answer_text || '—'}
                                      </p>
                                    </div>
                                  </div>

                                  {qb.explanation && (
                                    <div className="p-2.5 rounded-xl bg-blue-50/50 border border-blue-100 text-[11px] text-blue-950">
                                      <span className="font-bold text-blue-800">Explanation: </span>
                                      {qb.explanation}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

