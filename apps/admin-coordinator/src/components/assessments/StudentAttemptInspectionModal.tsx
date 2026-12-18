import { useEffect, useState } from 'react';
import {
  X,
  Download,
  RefreshCw,
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Building2,
  Lock,
  Calendar,
} from 'lucide-react';
import {
  assessmentService,
  formatElapsedTime,
  formatMarks,
  formatMarksPercentage,
  generateIndividualStudentPerformanceCsv,
  type AttemptStatus,
  type StudentAssessmentDetailedReport,
} from '@kits-eos/shared';
import { getAdminAccessModeLabel } from './GuestValidationConfigPanel';

export interface AttemptInspectionFallbackCandidate {
  attempt_id: string;
  student_id?: string | null;
  student_name?: string | null;
  roll_number?: string | null;
  email?: string | null;
  phone?: string | null;
  college?: string | null;
  department?: string | null;
  academic_year?: string | number | null;
  year_of_study?: string | number | null;
  section?: string | null;
  access_mode?: 'AUTHENTICATED' | 'GUEST';
  guest_validation_mode?: 'OPEN_GUEST' | 'ROSTER_VALIDATED' | null;
  status?: AttemptStatus;
  started_at?: string | null;
  submitted_at?: string | null;
  deadline?: string | null;
  last_activity_at?: string | null;
  elapsed_seconds?: number | null;
  strike_count?: number | null;
  answered_count?: number | null;
  total_questions?: number | null;
  score?: number | null;
  client_ip?: string | null;
  user_agent?: string | null;
}

interface StudentAttemptInspectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  attemptId: string | null;
  coordinatorToken?: string;
  answersReleased?: boolean;
  assessmentStatus?: string;
  fallbackCandidate?: AttemptInspectionFallbackCandidate | null;
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Shared Admin & Coordinator Attempt Inspection Modal.
 * Loads question-wise answers, explanations, timing, and proctoring state from
 * admin_get_student_assessment_report once released, and safely displays attempt
 * metadata + confidentiality notice when the assessment window is still active.
 */
export function StudentAttemptInspectionModal({
  isOpen,
  onClose,
  attemptId,
  coordinatorToken,
  answersReleased = true,
  assessmentStatus,
  fallbackCandidate,
}: StudentAttemptInspectionModalProps) {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<StudentAssessmentDetailedReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSealedConfidential, setIsSealedConfidential] = useState(false);

  useEffect(() => {
    if (!isOpen || !attemptId) {
      setReport(null);
      setErrorMsg(null);
      setIsSealedConfidential(false);
      return;
    }

    let cancelled = false;
    const loadReport = async () => {
      setLoading(true);
      setErrorMsg(null);
      setIsSealedConfidential(false);
      try {
        const res = await assessmentService.getStudentAssessmentDetailedReport(
          attemptId,
          coordinatorToken || undefined
        );
        if (cancelled) return;
        if (res.error) {
          const msg = String(res.error?.message || res.error || '');
          const isExplicitlyClosed = assessmentStatus === 'CLOSED';
          const isConfidentialNotice =
            !isExplicitlyClosed &&
            (msg.toLowerCase().includes('confidential') ||
             msg.toLowerCase().includes('before the assessment closes') ||
             msg.toLowerCase().includes('until the assessment is closed'));

          if (isConfidentialNotice) {
            setIsSealedConfidential(true);
            setReport(null);
          } else {
            setErrorMsg(msg || 'Unable to load detailed candidate inspection.');
          }
          return;
        }
        setReport(res.data || null);
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Unable to inspect attempt.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadReport();
    return () => {
      cancelled = true;
    };
  }, [isOpen, attemptId, coordinatorToken, answersReleased, assessmentStatus]);

  if (!isOpen || !attemptId) return null;

  const breakdown =
    (report?.question_breakdown && report.question_breakdown.length > 0
      ? report.question_breakdown
      : report?.breakdown) || [];

  const candidateObj = (report as any)?.candidate;
  const displayName =
    report?.student_name || candidateObj?.student_name || fallbackCandidate?.student_name || 'Candidate Transcript';
  const displayRoll = report?.roll_number || candidateObj?.roll_number || fallbackCandidate?.roll_number || 'N/A';
  const displayDept = report?.department || candidateObj?.department || fallbackCandidate?.department || '—';
  const displayYear =
    report?.year_of_study ??
    candidateObj?.academic_year ??
    fallbackCandidate?.year_of_study ??
    fallbackCandidate?.academic_year ??
    '—';
  const displaySection = report?.section || candidateObj?.section || fallbackCandidate?.section || '—';
  const displayCollege = report?.college || candidateObj?.college || fallbackCandidate?.college || 'KITS';
  const displayStudentId = fallbackCandidate?.student_id;
  const displayEmail = fallbackCandidate?.email;
  const displayPhone = fallbackCandidate?.phone;
  const displayStatus = report?.status || fallbackCandidate?.status;
  const displayAccessMode = report?.access_mode || fallbackCandidate?.access_mode;
  const displayGuestMode =
    report?.guest_validation_mode || fallbackCandidate?.guest_validation_mode;
  const displayStarted = report?.started_at || fallbackCandidate?.started_at;
  const displaySubmitted = report?.submitted_at ?? fallbackCandidate?.submitted_at;
  const displayDeadline = report?.deadline ?? fallbackCandidate?.deadline;
  const displayLastActivity = report?.last_activity_at ?? fallbackCandidate?.last_activity_at;
  const displayElapsed = report?.elapsed_seconds ?? fallbackCandidate?.elapsed_seconds ?? 0;
  const displayStrikes = report?.strike_count ?? fallbackCandidate?.strike_count;

  const handleExportCsv = () => {
    if (!report) return;
    const csv = generateIndividualStudentPerformanceCsv(report as any);
    const safeName = (report.student_name || 'Student').replace(/[^a-zA-Z0-9]/g, '_');
    const safeRoll = (report.roll_number || 'Roll').replace(/[^a-zA-Z0-9]/g, '_');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Student_Report_${safeRoll}_${safeName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Candidate Attempt Inspection"
    >
      <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col border border-gray-200">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-[10px] font-bold text-[#003366] uppercase tracking-wider">
                Candidate Attempt Inspection
              </span>
              {displayAccessMode && (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    displayAccessMode === 'GUEST'
                      ? 'bg-blue-50 text-[#003366] border border-blue-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {getAdminAccessModeLabel(displayAccessMode, displayGuestMode)}
                </span>
              )}
              {report?.conducted_by && (
                <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 border border-gray-200">
                  <Building2 className="w-3 h-3 mr-1 text-gray-500" />
                  {report.conducted_by}
                </span>
              )}
            </div>
            <div className="flex items-center flex-wrap gap-2">
              <h3 className="text-lg font-black text-gray-900">{displayName}</h3>
              {displayStatus && (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    displayStatus === 'SUBMITTED'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : displayStatus === 'TERMINATED'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : displayStatus === 'EXPIRED'
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                  }`}
                >
                  {displayStatus}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 font-mono">
              Roll: <span className="font-bold text-gray-800">{displayRoll}</span>
              {displayStudentId && (
                <> • ID: <span className="text-gray-600 truncate max-w-[130px] inline-block align-bottom">{displayStudentId}</span></>
              )}
              {displayEmail && (
                <> • <span className="text-gray-600">{displayEmail}</span></>
              )}
              {displayPhone && (
                <> • <span className="text-gray-600">{displayPhone}</span></>
              )}
              {' '}• Year: {displayYear} • Dept: {displayDept} • Sec: {displaySection} • {displayCollege}
            </p>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {report && breakdown.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl transition flex items-center space-x-1 border border-gray-300"
              >
                <Download className="w-3.5 h-3.5 text-gray-600" />
                <span>Download CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition"
              aria-label="Close inspection modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[11px] bg-gray-50/80 border border-gray-200/80 rounded-2xl p-3">
          <div>
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center">
              <Calendar className="w-3 h-3 mr-1" /> Started
            </span>
            <p className="font-semibold text-gray-800 mt-0.5 font-mono">
              {formatDateTimeShort(displayStarted)}
            </p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center">
              <Clock className="w-3 h-3 mr-1" /> Last Activity
            </span>
            <p className="font-semibold text-gray-800 mt-0.5 font-mono">
              {formatDateTimeShort(displayLastActivity || displaySubmitted || displayStarted)}
            </p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-gray-400 block">
              {displaySubmitted ? 'Submitted At' : 'Deadline'}
            </span>
            <p className="font-semibold text-gray-800 mt-0.5 font-mono">
              {formatDateTimeShort(displaySubmitted || displayDeadline)}
            </p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-gray-400 block">Elapsed</span>
            <p className="font-semibold text-gray-800 mt-0.5 font-mono">
              {formatElapsedTime(Number(displayElapsed) || 0)}
            </p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center">
              <ShieldAlert className="w-3 h-3 mr-1" /> Strikes
            </span>
            <p
              className={`font-bold mt-0.5 font-mono ${
                Number(displayStrikes || 0) >= 3
                  ? 'text-red-600'
                  : Number(displayStrikes || 0) > 0
                  ? 'text-amber-600'
                  : 'text-gray-600'
              }`}
            >
              {displayStrikes ?? 0} / 3
            </p>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="py-16 text-center text-xs text-gray-400">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-gray-400" />
            Loading detailed candidate answers and grading transcript...
          </div>
        ) : isSealedConfidential ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center space-y-2.5 my-2">
            <Lock className="w-8 h-8 text-amber-600 mx-auto" />
            <h4 className="text-sm font-bold text-amber-950">
              Question Keys & Item Grading Sealed Until Assessment Closes
            </h4>
            <p className="text-xs text-amber-800 max-w-lg mx-auto leading-relaxed">
              Per institutional exam integrity policy, candidate answer keys and question-by-question evaluations become accessible once the assessment reaches status <span className="font-bold">CLOSED</span> after the scheduled window ends. Live progress:{' '}
              <span className="font-mono font-bold">
                {fallbackCandidate?.answered_count ?? '—'} / {fallbackCandidate?.total_questions ?? '—'}
              </span>{' '}
              questions answered.
            </p>
          </div>
        ) : errorMsg ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-center text-xs text-red-700 font-medium">
            {errorMsg}
          </div>
        ) : report ? (
          <div className="space-y-4 overflow-y-auto flex-1 pr-1">
            {/* Live Sealed Notice if Not Yet Released */}
            {report.is_released === false && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-amber-900 text-xs shadow-2xs">
                <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-amber-950">Live Attempt Inspection (Confidential Answer Keys Sealed)</h4>
                  <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                    Viewing real-time candidate answers and session telemetry ({report.questions_answered ?? fallbackCandidate?.answered_count ?? 0} of {report.questions_total ?? fallbackCandidate?.total_questions ?? 0} questions answered). Authoritative scoring keys and automated grading remain strictly sealed until the assessment window closes.
                  </p>
                </div>
              </div>
            )}

            {/* Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">
                  {report.is_released === false ? 'Provisional Score' : 'Final Score'}
                </span>
                <span className="text-xl font-black text-gray-900 font-mono mt-0.5 block">
                  {report.is_released === false
                    ? fallbackCandidate?.score !== undefined && fallbackCandidate?.score !== null
                      ? `${formatMarks(fallbackCandidate.score)} pts`
                      : 'Pending'
                    : `${formatMarks(report.total_score ?? report.score ?? 0)} pts`}
                </span>
                <span className="text-[10px] text-gray-500">
                  {report.is_released === false
                    ? 'Provisional (in-progress)'
                    : `${formatMarks(report.percentage ?? formatMarksPercentage(report.total_score ?? report.score ?? 0, report.question_points ?? report.total_possible_points ?? 0))}% (${formatMarks(report.question_points ?? report.total_possible_points ?? 0)} max)`}
                </span>
              </div>

              <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">
                  Competition Rank
                </span>
                <span className="text-xl font-black text-[#C8102E] font-mono mt-0.5 block">
                  {report.is_released === false ? '—' : report.rank ? `#${report.rank}` : '—'}
                </span>
                <span className="text-[10px] text-gray-500">
                  {report.is_released === false
                    ? 'Available post-exam'
                    : report.is_tied
                    ? 'Tied rank'
                    : 'Competition standing'}
                </span>
              </div>

              <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">
                  {report.is_released === false ? 'Progress Split' : 'Accuracy Split'}
                </span>
                <span className="text-sm font-bold text-emerald-700 mt-1 block">
                  {report.is_released === false
                    ? `${report.questions_answered ?? 0} Answered`
                    : `${report.correct_count ?? 0} Correct`}
                </span>
                <span className="text-[10px] text-gray-500">
                  {report.is_released === false
                    ? `${report.questions_unanswered ?? report.skipped_count ?? 0} Remaining`
                    : `${report.wrong_count ?? 0} Wrong • ${report.skipped_count ?? 0} Skipped`}
                </span>
              </div>

              <div className="p-3 bg-gray-50 rounded-2xl border border-gray-100 text-center">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">
                  Result Threshold
                </span>
                <span
                  className={`text-sm font-black mt-1 block ${
                    report.is_released === false
                      ? 'text-blue-700'
                      : report.is_passed
                      ? 'text-emerald-700'
                      : 'text-red-600'
                  }`}
                >
                  {report.is_released === false
                    ? `Status: ${report.status || 'IN_PROGRESS'}`
                    : report.is_passed
                    ? 'Passed Standard'
                    : 'Below Standard'}
                </span>
                <span className="text-[10px] text-gray-500">
                  Pass cutoff: {report.passing_percentage ?? 40}%
                </span>
              </div>
            </div>

            {/* Question Breakdown */}
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Question Prompt</th>
                    <th className="py-2.5 px-3">Candidate Answer</th>
                    <th className="py-2.5 px-3">Correct Answer</th>
                    <th className="py-2.5 px-3 text-center">Outcome</th>
                    <th className="py-2.5 px-3 text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {breakdown.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-gray-400">
                        No question responses found for this attempt.
                      </td>
                    </tr>
                  ) : (
                    breakdown.map((qb, idx) => {
                      let chosen = qb.selected_answer || qb.selected_answer_text;
                      if (!chosen) {
                        if (qb.question_type === 'DESCRIPTIVE') {
                          chosen = qb.text_answer || undefined;
                        } else if (qb.question_type === 'TRUE_FALSE') {
                          if (qb.selected_boolean === true) chosen = 'True';
                          else if (qb.selected_boolean === false) chosen = 'False';
                        } else if (Array.isArray(qb.options) && qb.options.length > 0) {
                          const selIds = qb.selected_option_ids;
                          if (Array.isArray(selIds) && selIds.length > 0) {
                            const texts = qb.options
                              .filter((o: any) => selIds.includes(o.id))
                              .map((o: any) => o.option_text);
                            if (texts.length > 0) chosen = texts.join(', ');
                          } else if (qb.selected_option_id) {
                            const opt = qb.options.find((o: any) => o.id === qb.selected_option_id);
                            if (opt) chosen = opt.option_text;
                          }
                        }
                      }
                      if (!chosen) chosen = 'Unattempted';

                      const isReleased = report.is_released !== false;
                      let expected = isReleased ? (qb.correct_answer || qb.correct_answer_text) : 'Sealed (Confidential)';
                      if (qb.question_type === 'DESCRIPTIVE') {
                        expected = 'Manual Evaluation';
                      } else if (isReleased && !expected) {
                        if (qb.question_type === 'TRUE_FALSE') {
                          if (qb.correct_boolean === true) expected = 'True';
                          else if (qb.correct_boolean === false) expected = 'False';
                        } else if (Array.isArray(qb.options) && qb.options.length > 0) {
                          const correctOpts = qb.options.filter((o: any) => o.is_correct || o.id === qb.correct_option_id);
                          if (correctOpts.length > 0) {
                            expected = correctOpts.map((o: any) => o.option_text).join(', ');
                          }
                        }
                      }
                      if (!expected) expected = '—';

                      const awarded = qb.question_type === 'DESCRIPTIVE'
                        ? (qb.evaluation_status === 'EVALUATED' ? formatMarks(qb.awarded_marks ?? 0) : 'Pending')
                        : (isReleased ? formatMarks(qb.points_awarded ?? qb.marks_awarded ?? 0) : '—');
                      const isSkipped =
                        chosen === 'Unattempted' || chosen === 'Not Answered' || chosen === '—';

                      return (
                        <tr key={qb.question_id || idx} className="hover:bg-gray-50/70 transition align-top">
                          <td className="py-3 px-3 font-mono font-bold text-gray-700">{idx + 1}</td>
                          <td className="py-3 px-3 space-y-1 max-w-sm">
                            <p className="font-semibold text-gray-900 leading-snug">
                              {qb.question_text}
                            </p>
                            {qb.explanation && isReleased && (
                              <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-200/80 rounded-lg px-2 py-1">
                                <span className="font-bold text-gray-600">Explanation: </span>
                                {qb.explanation}
                              </p>
                            )}
                            {qb.answered_at && (
                              <span className="inline-block text-[10px] font-mono text-gray-400">
                                Answer saved: {new Date(qb.answered_at).toLocaleTimeString()}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-gray-700 font-medium">
                            <span className={isSkipped ? 'text-gray-400 italic' : 'font-semibold text-gray-900'}>
                              {chosen}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-medium">
                            {isReleased ? (
                              <span className="text-emerald-800">{expected}</span>
                            ) : (
                              <span className="text-gray-400 italic flex items-center gap-1">
                                <Lock className="w-3 h-3 text-amber-500" /> Sealed
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {qb.question_type === 'DESCRIPTIVE' ? (
                              isSkipped ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 text-gray-600">
                                  <MinusCircle className="w-3 h-3 mr-1" /> Skipped
                                </span>
                              ) : qb.evaluation_status === 'EVALUATED' ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                    Number(qb.awarded_marks) === Number(qb.points)
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : Number(qb.awarded_marks) > 0
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-red-50 text-red-700 border border-red-200'
                                  }`}
                                >
                                  {Number(qb.awarded_marks) === Number(qb.points) ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 mr-1" /> Correct
                                    </>
                                  ) : Number(qb.awarded_marks) > 0 ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 mr-1 text-amber-600" /> Partially Correct
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="w-3 h-3 mr-1" /> Wrong
                                    </>
                                  )}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Clock className="w-3 h-3 mr-1" /> Pending Evaluation
                                </span>
                              )
                            ) : isReleased ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                  qb.is_correct
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : isSkipped
                                    ? 'bg-gray-100 text-gray-600'
                                    : 'bg-red-50 text-red-700 border border-red-200'
                                }`}
                              >
                                {qb.is_correct ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 mr-1" /> Correct
                                  </>
                                ) : isSkipped ? (
                                  <>
                                    <MinusCircle className="w-3 h-3 mr-1" /> Skipped
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="w-3 h-3 mr-1" /> Wrong
                                  </>
                                )}
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                  isSkipped
                                    ? 'bg-gray-100 text-gray-500'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {isSkipped ? 'Unanswered' : 'Answer Saved'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-gray-900">
                            {awarded} / {formatMarks(qb.points)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
export default StudentAttemptInspectionModal;

