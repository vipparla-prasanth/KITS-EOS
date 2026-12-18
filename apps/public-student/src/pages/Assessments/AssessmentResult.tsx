import { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  Lock,
  ArrowLeft,
  RefreshCw,
  Download,
  Sparkles,
  FileText,
  Image as ImageIcon,
  ShieldAlert,
  Clock,
  Trophy,
  Medal,
  Award,
  Flame,
  Search,
  Info,
  Building2,
  UserPlus,
} from 'lucide-react';
import {
  assessmentService,
  formatMarks,
  sumMarks,
  toCleanMarksNumber,
  calculateMarksPercentage,
  supabase,
  type Assessment,
  type AssessmentAttempt,
  type AssessmentQuestion,
  type AssessmentAttemptAnswer,
  type LeaderboardEntry,
  getRandomAssessmentMessage,
} from '@kits-eos/shared';
import { useAuth } from '../../context/AuthContext';
import {
  downloadAssessmentResultAsPdf,
  downloadAssessmentResultAsImage,
} from '../../utils/assessmentExport';
import {
  getPendingAnswers,
  type LocalAnswerRecord,
} from '../../utils/assessmentStorage';
import { LeaderboardCelebration } from '../../components/assessments/LeaderboardCelebration';
import {
  getGuestCandidateSession,
  clearGuestCandidateSession,
} from '../../utils/guestExamHelpers';

interface AssessmentResultViewProps {
  assessment: Assessment;
  attempt: AssessmentAttempt;
  questions: AssessmentQuestion[];
  answers: AssessmentAttemptAnswer[];
  leaderboard: LeaderboardEntry[];
  solutionsMap: Record<string, any>;
  profile: any;
  onRefreshLeaderboard: () => void;
  unacknowledgedAnswers?: LocalAnswerRecord[];
  realtimeStatus?: 'CONNECTED' | 'RECONNECTING' | 'STATIC';
}

/**
 * Presentational child component for displaying finalized assessment results.
 * Isolated to strictly guarantee identical Hook order and unconditional Hook execution
 * on every render pass, completely preventing React Hook error #310.
 */
export function AssessmentResultView({
  assessment,
  attempt,
  questions,
  answers,
  leaderboard,
  solutionsMap,
  profile,
  onRefreshLeaderboard,
  unacknowledgedAnswers = [],
  realtimeStatus = 'STATIC',
}: AssessmentResultViewProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'SCORE' | 'REVIEW' | 'LEADERBOARD'>('SCORE');
  const [downloadingResultPdf, setDownloadingResultPdf] = useState(false);
  const [downloadingResultPng, setDownloadingResultPng] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const candidateDisplayName = useMemo(() => {
    return (
      profile?.full_name ||
      attempt.guest_full_name ||
      attempt.identity_snapshot?.full_name ||
      'Guest Participant'
    );
  }, [profile?.full_name, attempt.guest_full_name, attempt.identity_snapshot]);

  const candidateRollNumber = useMemo(() => {
    return (
      profile?.roll_number ||
      attempt.guest_roll_number ||
      attempt.identity_snapshot?.roll_number ||
      ''
    );
  }, [profile?.roll_number, attempt.guest_roll_number, attempt.identity_snapshot]);

  const candidateDepartment = useMemo(() => {
    return (
      profile?.department ||
      attempt.guest_department ||
      attempt.identity_snapshot?.department ||
      ''
    );
  }, [profile?.department, attempt.guest_department, attempt.identity_snapshot]);

  const isCurrentStudent = useCallback(
    (entry: LeaderboardEntry) => {
      const targetStudentId = profile?.user_id || attempt.student_id;
      if (entry.student_id && targetStudentId && entry.student_id === targetStudentId) {
        return true;
      }
      if (
        candidateRollNumber &&
        entry.roll_number &&
        entry.roll_number.trim().toUpperCase() === candidateRollNumber.trim().toUpperCase()
      ) {
        return true;
      }
      const myName = candidateDisplayName.trim().toLowerCase();
      if (
        myName &&
        myName !== 'guest participant' &&
        entry.student_name &&
        entry.student_name.trim().toLowerCase() === myName
      ) {
        return true;
      }
      return false;
    },
    [profile?.user_id, attempt.student_id, candidateRollNumber, candidateDisplayName]
  );

  // Calculate total possible points (precision-safe)
  const totalPoints = useMemo(
    () => sumMarks(questions.map((q) => Number(q.points) || 0)),
    [questions]
  );

  const hasDescriptive = useMemo(() => {
    return questions.some((q) => q.question_type === 'DESCRIPTIVE');
  }, [questions]);

  const earnedScore = toCleanMarksNumber(attempt.question_score ?? attempt.score, 0);
  const scorePercentage = calculateMarksPercentage(earnedScore, totalPoints, 1);
  const isPassed = scorePercentage >= assessment.passing_percentage;
  const isTerminated =
    attempt.status === 'TERMINATED' || (attempt.strike_count != null && attempt.strike_count >= 3);

  // Answers Map: questionId -> answer
  const answersByQuestionId = useMemo(() => {
    const map: Record<string, AssessmentAttemptAnswer> = {};
    answers.forEach((ans) => {
      map[ans.question_id] = ans;
    });
    return map;
  }, [answers]);

  // Analytics counts
  const { correctCount, incorrectCount, unattemptedCount } = useMemo(() => {
    const correct = answers.filter((a) => a.is_correct === true).length;
    const incorrect = answers.filter((a) => a.is_correct === false).length;
    const unattempted = Math.max(0, questions.length - answers.length);
    return { correctCount: correct, incorrectCount: incorrect, unattemptedCount: unattempted };
  }, [answers, questions.length]);

  // Closing Time Check - Confidentiality Guard (CLOSED, non-null end_time, current time >= end_time)
  const isClosed = useMemo(() => {
    if (!assessment?.end_time || assessment?.status !== 'CLOSED') return false;
    return new Date() >= new Date(assessment.end_time);
  }, [assessment?.end_time, assessment?.status]);

  // Find official rank if closed
  const officialRank = useMemo(() => {
    return isClosed ? leaderboard.find((l) => isCurrentStudent(l))?.rank ?? null : null;
  }, [isClosed, leaderboard, isCurrentStudent]);

  // Campus-appropriate result message (terminated proctoring, passing celebration, or encouragement)
  const resultMessage = useMemo(() => {
    if (isTerminated) {
      return getRandomAssessmentMessage('PROCTORING_TERMINATED');
    }
    if (isPassed) {
      return getRandomAssessmentMessage('RESULT_QUALIFYING_PASS');
    }
    return getRandomAssessmentMessage('RESULT_ENCOURAGEMENT');
  }, [isTerminated, isPassed]);

  // Export Options Payload
  const getExportOptions = useCallback(
    () => ({
      assessmentTitle: assessment.title,
      studentName: candidateDisplayName,
      rollNumber: candidateRollNumber,
      department: candidateDepartment,
      college: profile?.college || 'KITS Akshar Institute of Technology',
      completionDate: attempt.submitted_at
        ? new Date(attempt.submitted_at).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : new Date().toLocaleDateString('en-IN'),
      earnedScore,
      totalPoints,
      percentage: scorePercentage,
      isPassed: isTerminated ? false : isPassed,
      passingPercentage: assessment.passing_percentage,
      rank: isTerminated ? null : officialRank,
      totalCandidates: leaderboard.length > 0 ? leaderboard.length : null,
      awardType: null,
      correctCount,
      incorrectCount,
      unattemptedCount,
      totalQuestions: questions.length,
      strikeCount: attempt.strike_count || 0,
      resultReferenceId: `KITS-RES-${attempt.id.slice(0, 8)}`,
      questions,
      answers,
      solutionsMap,
      isClosed,
    }),
    [
      assessment.title,
      assessment.passing_percentage,
      candidateDisplayName,
      candidateRollNumber,
      candidateDepartment,
      profile?.college,
      attempt.submitted_at,
      attempt.strike_count,
      attempt.id,
      earnedScore,
      totalPoints,
      scorePercentage,
      isPassed,
      isTerminated,
      officialRank,
      leaderboard.length,
      correctCount,
      incorrectCount,
      unattemptedCount,
      questions,
      answers,
      solutionsMap,
      isClosed,
    ]
  );

  const handleDownloadResultPdf = async () => {
    setDownloadingResultPdf(true);
    try {
      await downloadAssessmentResultAsPdf(getExportOptions());
    } catch (err) {
      console.error('Failed to download PDF result:', err);
    } finally {
      setDownloadingResultPdf(false);
    }
  };

  const handleDownloadResultPng = async () => {
    setDownloadingResultPng(true);
    try {
      await downloadAssessmentResultAsImage(getExportOptions());
    } catch (err) {
      console.error('Failed to download PNG result:', err);
    } finally {
      setDownloadingResultPng(false);
    }
  };

  const myLeaderboardEntry = useMemo(() => {
    return leaderboard.find((entry) => isCurrentStudent(entry)) || null;
  }, [leaderboard, isCurrentStudent]);

  const filteredLeaderboard = useMemo(() => {
    if (!searchTerm.trim()) return leaderboard;
    const term = searchTerm.toLowerCase();
    return leaderboard.filter((entry) => entry.student_name.toLowerCase().includes(term));
  }, [leaderboard, searchTerm]);

  const remainingEntries = useMemo(() => {
    if (isClosed && !searchTerm) {
      return filteredLeaderboard.slice(3);
    }
    return filteredLeaderboard;
  }, [filteredLeaderboard, isClosed, searchTerm]);

  const top1 = leaderboard[0] || null;
  const top2 = leaderboard[1] || null;
  const top3 = leaderboard[2] || null;
  const formattedDeadlineTime = useMemo(() => {
    if (!assessment?.end_time) return 'Assessment Deadline';
    const d = new Date(assessment.end_time);
    return (
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) +
      ' on ' +
      d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
    );
  }, [assessment?.end_time]);

  // Candidate-Level Publication Check for Descriptive Assessments
  const isUnderRevision = attempt.evaluation_status === 'REVISION_PENDING';
  const isCandidatePublished = Boolean(
    (attempt.is_published || assessment.results_published) && !isUnderRevision
  );

  // Descriptive Assessment Waiting Screen (Hides provisional marks, ranks, and analytics until candidate is individually published)
  if (hasDescriptive && !isCandidatePublished && attempt.status !== 'IN_PROGRESS') {
    return (
      <div className="min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <Link
            to="/assessments"
            className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-gray-800 transition"
          >
            <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessment Directory
          </Link>

          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-8 sm:p-12 text-center space-y-6">
            <div className={`w-20 h-20 rounded-3xl flex items-center justify-center mx-auto border shadow-sm ${
              isUnderRevision ? 'bg-blue-50 text-blue-600 border-blue-200' : 'bg-amber-50 text-amber-600 border-amber-200'
            }`}>
              <Clock className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              {assessment.conducted_by && (
                <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 text-[#003366] border border-blue-200 mx-auto">
                  <Building2 className="w-3.5 h-3.5 mr-1 text-[#003366]" />
                  Conducted by: {assessment.conducted_by}
                </span>
              )}
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                {isUnderRevision
                  ? 'Assessment Result — Under Post-Publication Review'
                  : 'Assessment Submitted — Under Evaluation'}
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
                {isUnderRevision
                  ? 'Your assessment results are currently undergoing authorized review by your academic coordinator. Updated marks will be published soon.'
                  : 'Your answers have been securely recorded. This assessment contains descriptive questions that require manual evaluation by your academic coordinator.'}
              </p>
            </div>

            <div className={`p-5 sm:p-6 rounded-2xl border max-w-lg mx-auto space-y-2 ${
              isUnderRevision
                ? 'bg-gradient-to-br from-blue-50 to-indigo-50/50 border-blue-200/80'
                : 'bg-gradient-to-br from-amber-50 to-orange-50/50 border-amber-200/80'
            }`}>
              <div className={`flex items-center justify-center space-x-1.5 text-xs font-bold uppercase tracking-wider ${
                isUnderRevision ? 'text-blue-800' : 'text-amber-800'
              }`}>
                <Clock className={`w-4 h-4 ${isUnderRevision ? 'text-blue-600' : 'text-amber-600'}`} />
                <span>{isUnderRevision ? 'Evaluation Revision In Progress' : 'Manual Evaluation In Progress'}</span>
              </div>
              <p className="text-sm font-semibold text-gray-800">
                {isUnderRevision ? 'Awaiting Revised Result Publication' : 'Awaiting Coordinator Evaluation & Publication'}
              </p>
              <p className={`text-xs pt-1 leading-relaxed ${isUnderRevision ? 'text-blue-800' : 'text-amber-800'}`}>
                {isUnderRevision
                  ? 'Your previous results have been temporarily withdrawn for marks correction. Your revised score and question review will be visible once published.'
                  : 'Your total score, awarded marks, and detailed question review will be published once your candidate evaluation is finalized by the coordinator.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto px-6 py-2.5 bg-[#003366] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center justify-center space-x-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Page Now</span>
              </button>
              <Link
                to="/assessments"
                className="w-full sm:w-auto px-6 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition text-center"
              >
                Back to Assessments
              </Link>
            </div>

            <div className="pt-4 border-t border-gray-100 text-[11px] text-gray-400 font-mono">
              Submission ID: {attempt.id} • Submitted at: {attempt.submitted_at ? new Date(attempt.submitted_at).toLocaleTimeString() : 'Recorded'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Pre-deadline Submission Waiting Screen (Delayed Answer Disclosure for objective assessments)
  if (!hasDescriptive && !isClosed && attempt.status === 'SUBMITTED' && !isTerminated) {
    return (
      <div className="min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <Link
            to="/assessments"
            className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-gray-800 transition"
          >
            <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessment Directory
          </Link>

          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-8 sm:p-12 text-center space-y-6">
            <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto border border-emerald-200 shadow-sm">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              {assessment.conducted_by && (
                <span className="inline-flex items-center text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 text-[#003366] border border-blue-200 mx-auto">
                  <Building2 className="w-3.5 h-3.5 mr-1 text-[#003366]" />
                  Conducted by: {assessment.conducted_by}
                </span>
              )}
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                Assessment Submitted Successfully
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
                Your answers and assessment results will be available after the assessment deadline.
                Please keep this page open. You can refresh this page after <strong>{formattedDeadlineTime}</strong> to view your results.
              </p>
            </div>

            <div className="p-5 sm:p-6 bg-gradient-to-br from-blue-50 to-indigo-50/50 rounded-2xl border border-blue-200/80 max-w-lg mx-auto space-y-2">
              <div className="flex items-center justify-center space-x-1.5 text-[#003366] text-xs font-bold uppercase tracking-wider">
                <Clock className="w-4 h-4 text-blue-600" />
                <span>Scheduled Assessment Deadline</span>
              </div>
              <p className="text-xl sm:text-2xl font-black text-gray-900 font-mono">
                {formattedDeadlineTime}
              </p>
              <p className="text-xs text-blue-800 pt-1 leading-relaxed">
                Answer keys, question explanations, and official rankings will be published once all candidates have concluded their sessions.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto px-6 py-2.5 bg-[#003366] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center justify-center space-x-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Page Now</span>
              </button>
              <Link
                to="/assessments"
                className="w-full sm:w-auto px-6 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition text-center"
              >
                Back to Assessments
              </Link>
            </div>

            <div className="pt-4 border-t border-gray-100 text-[11px] text-gray-400 font-mono">
              Submission ID: {attempt.id} • Submitted at: {attempt.submitted_at ? new Date(attempt.submitted_at).toLocaleTimeString() : 'Recorded'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <Link
            to="/assessments"
            className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-gray-800 transition"
          >
            <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessment Directory
          </Link>

          {/* Download Result Document Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {assessment.access_mode === 'GUEST' && (
              <button
                type="button"
                onClick={() => {
                  if (assessment.id) {
                    clearGuestCandidateSession(assessment.id);
                  }
                  navigate(`/assessments/${assessment.id}`);
                }}
                className="inline-flex items-center px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 shadow-2xs transition cursor-pointer"
                title="Start a new candidate session on this device"
              >
                <UserPlus className="w-3.5 h-3.5 mr-1.5 text-blue-600" />
                <span>New Candidate</span>
              </button>
            )}

            <button
              onClick={handleDownloadResultPdf}
              disabled={downloadingResultPdf}
              className="inline-flex items-center px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 shadow-2xs transition cursor-pointer disabled:opacity-50"
              title="Download print-ready official score report PDF"
            >
              {downloadingResultPdf ? (
                <div className="w-3.5 h-3.5 border-2 border-gray-600 border-t-transparent rounded-full animate-spin mr-1.5" />
              ) : (
                <FileText className="w-3.5 h-3.5 mr-1.5 text-kits-red" />
              )}
              Download Result (PDF)
            </button>

            <button
              onClick={handleDownloadResultPng}
              disabled={downloadingResultPng}
              className="inline-flex items-center px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 shadow-2xs transition cursor-pointer disabled:opacity-50"
              title="Download high-resolution score report PNG"
            >
              {downloadingResultPng ? (
                <div className="w-3.5 h-3.5 border-2 border-gray-600 border-t-transparent rounded-full animate-spin mr-1.5" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5 mr-1.5 text-kits-blue" />
              )}
              Download Result (PNG)
            </button>
          </div>
        </div>

        {/* Hero Score Card */}
        <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-100 pb-6">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Examination Finalized
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight mt-1">
                {assessment.title}
              </h1>
              {assessment.conducted_by && (
                <div className="flex items-center gap-2 mt-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200/80 px-3 py-1.5 rounded-xl w-fit">
                  <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>Conducted by: {assessment.conducted_by}</span>
                </div>
              )}
            </div>

            <span
              className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                attempt.status === 'SUBMITTED'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : attempt.status === 'TERMINATED'
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              Session Status: {attempt.status}
            </span>
          </div>

          {/* Kahoot-Style Post-Exam Motivational Banner */}
          {resultMessage && (
            <div
              className={`flex items-center space-x-3 px-4 py-3 rounded-2xl border text-xs font-semibold shadow-2xs ${
                isTerminated
                  ? 'bg-red-50/90 border-red-200 text-red-800'
                  : 'bg-gradient-to-r from-red-50/70 via-white to-blue-50/70 border-gray-200 text-gray-800'
              }`}
            >
              {isTerminated ? (
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              ) : (
                <Sparkles className="w-4 h-4 text-kits-red shrink-0" />
              )}
              <span>{resultMessage.text}</span>
            </div>
          )}

          {/* Proctoring Warning Callout if Terminated */}
          {isTerminated && (
            <div className="p-4 bg-red-50/80 border border-red-200 rounded-2xl flex items-start space-x-3 text-red-800 text-xs">
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Proctoring Enforcement Record: Session Terminated</p>
                <p className="mt-0.5 text-red-700 leading-relaxed">
                  This examination session was automatically terminated and locked because 3 tab-switch or window focus violations were detected during proctoring. All answers saved up to the moment of termination have been securely recorded and scored.
                </p>
              </div>
            </div>
          )}

          {/* Large Metrics Grid (Part E: EOS Speed Points removed) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Academic Score
              </span>
              <div className="text-3xl font-extrabold text-gray-900 mt-1 font-mono">
                {formatMarks(earnedScore)}
                <span className="text-xs font-normal text-gray-400"> / {formatMarks(totalPoints)} pts</span>
              </div>
              <span className="text-[10px] text-gray-500 font-mono block mt-1">
                Standard Question Marks
              </span>
            </div>

            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Score Percentage
              </span>
              <div className="text-3xl font-extrabold text-gray-900 mt-1 font-mono">
                {formatMarks(scorePercentage)}%
              </div>
              <span className="text-[10px] text-gray-500 font-mono block mt-1">
                Required: {assessment.passing_percentage}%
              </span>
            </div>

            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-center flex flex-col justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Evaluation
              </span>
              <div className="my-1">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${
                    isTerminated
                      ? 'bg-red-100 text-red-800 border border-red-300'
                      : isPassed
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : 'bg-amber-100 text-amber-800 border border-amber-300'
                  }`}
                >
                  {isTerminated ? 'DISQUALIFIED / TERMINATED' : isPassed ? 'PASSED' : 'NOT PASSED'}
                </span>
              </div>
              <p className="text-[11px] font-semibold leading-tight">
                {isTerminated ? (
                  <span className="text-red-700">Session terminated by proctor</span>
                ) : isPassed ? (
                  <span className="text-emerald-700">Congratulations! You've successfully cleared the assessment.</span>
                ) : (
                  <span className="text-amber-700">Better luck next time! Keep learning and keep improving.</span>
                )}
              </p>
            </div>

            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Proctoring Telemetry
              </span>
              <div className="text-2xl font-extrabold mt-1">
                <span className={(attempt.strike_count || 0) >= 3 ? 'text-red-600' : 'text-gray-900'}>
                  {attempt.strike_count || 0} / 3 Strikes
                </span>
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                {(attempt.strike_count || 0) >= 3
                  ? 'Session terminated by proctor'
                  : (attempt.strike_count || 0) > 0
                  ? 'Violations recorded'
                  : 'Clean proctoring log'}
              </p>
            </div>
          </div>
        </div>

        {/* ================================================================= */}
        {/* ACADEMIC STATUS & ACHIEVEMENT SUMMARY                             */}
        {/* ================================================================= */}
        {isTerminated ? (
          <div className="p-5 bg-red-50/70 border border-red-200 rounded-3xl flex items-start space-x-3.5 text-red-900">
            <ShieldAlert className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
            <div className="text-xs space-y-1">
              <h4 className="font-bold text-sm text-red-950">
                Examination Terminated — Proctoring Disqualification
              </h4>
              <p className="text-red-800 leading-relaxed">
                Because this examination session incurred 3 proctoring strikes for window focus loss or tab switching, it has been disqualified from institutional distinctions and leaderboard awards. Your saved answers and score transcript remain on record for administrative verification.
              </p>
            </div>
          </div>
        ) : !isClosed ? (
          <div className="p-5 bg-blue-50/70 border border-blue-200 rounded-3xl flex items-start space-x-3.5 text-blue-900">
            <Lock className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
            <div className="text-xs space-y-1">
              <h4 className="font-bold text-sm text-blue-950">
                Final Institutional Rankings & Official Awards Pending
              </h4>
              <p className="text-blue-800 leading-relaxed">
                This examination is currently open campus-wide. Official institutional rankings, Gold/Silver/Bronze score distinctions, and verified result transcripts will be officially processed and published once the assessment closes on{' '}
                <strong>
                  {new Date(assessment.end_time).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </strong>
                .
              </p>
              <p className="text-[11px] text-blue-700">
                You can download your preliminary score report and proctoring clearance transcript at any time using the buttons above.
              </p>
            </div>
          </div>
        ) : isPassed ? (
          <div className="p-5 bg-gradient-to-br from-emerald-50 to-teal-50/40 border border-emerald-200 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-emerald-900 shadow-2xs">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-800 border border-emerald-200">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 flex-shrink-0" />
              </div>
              <div>
                <span className="font-extrabold text-sm text-emerald-950 block">Passing Standard Achieved!</span>
                <p className="text-emerald-800 mt-0.5">
                  You scored <strong>{earnedScore} pts</strong> ({scorePercentage.toFixed(1)}%) satisfying the examination passing threshold of <strong>{assessment.passing_percentage}%</strong>.
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={handleDownloadResultPdf}
                disabled={downloadingResultPdf}
                className="inline-flex items-center px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl font-bold text-xs shadow-2xs transition cursor-pointer disabled:opacity-50 space-x-1.5"
                title="Download Official Score Report PDF"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Result Slip</span>
              </button>
            </div>
          </div>
        ) : (
          /* Constructive Motivational Message for Failed Candidates */
          <div className="p-6 bg-gradient-to-br from-rose-50/60 to-orange-50/30 border border-rose-200/80 rounded-3xl space-y-3">
            <div className="flex items-center space-x-2.5 text-rose-800">
              <Sparkles className="w-5 h-5 flex-shrink-0" />
              <h4 className="font-bold text-sm text-gray-900">Academic Progress & Reflection</h4>
            </div>
            <p className="text-xs text-gray-700 leading-relaxed font-medium">
              "Every attempt is progress. Review what you learned, strengthen the topics you found difficult, and keep practising. Your next result can be better."
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3 text-xs text-gray-500">
              <span>
                Earned: <strong>{earnedScore} pts</strong> ({scorePercentage.toFixed(1)}%)
              </span>
              <span>•</span>
              <span>
                Required Pass Threshold: <strong>{assessment.passing_percentage}%</strong>
              </span>
              <span>•</span>
              <span className="italic">
                You can download your official score report above.
              </span>
            </div>
          </div>
        )}

        {/* Unconfirmed Local Responses Recovery Notice */}
        {unacknowledgedAnswers && unacknowledgedAnswers.length > 0 && (
          <div className="rounded-3xl border border-amber-200 bg-amber-50/90 p-6 text-amber-900 shadow-2xs space-y-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-950">
                  Notice: Unconfirmed Local Responses Excluded from Score ({unacknowledgedAnswers.length})
                </h3>
                <p className="text-xs text-amber-900 leading-relaxed">
                  The official score displayed above was computed strictly from responses received and confirmed by the examination server prior to finalization. {unacknowledgedAnswers.length} answer{unacknowledgedAnswers.length > 1 ? 's' : ''} on this device could not be confirmed by the server before submission and {unacknowledgedAnswers.length > 1 ? 'were' : 'was'} not counted in your official result.
                </p>
                <p className="text-xs text-amber-800">
                  Your local responses, timestamps, and revision identifiers remain safely preserved in this browser for audit and administrative review. Locally stored responses are not counted in official exam results, and no deadline extension is granted.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-amber-200">
              <details className="text-xs text-amber-950 group">
                <summary className="font-semibold cursor-pointer select-none hover:text-amber-900 flex items-center justify-between">
                  <span>View unconfirmed response records for dispute reference</span>
                  <span className="text-[10px] uppercase font-bold text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded">
                    Audit Data
                  </span>
                </summary>
                <div className="mt-3 space-y-2 max-h-48 overflow-y-auto pr-1">
                  {unacknowledgedAnswers.map((u, idx) => {
                    const qObj = questions.find((q) => q.id === u.questionId);
                    const qIndex = questions.findIndex((q) => q.id === u.questionId);
                    return (
                      <div
                        key={u.questionId || idx}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-white/80 border border-amber-200/80 text-[11px]"
                      >
                        <div className="min-w-0 pr-2">
                          <span className="font-bold text-gray-900">
                            Question {qIndex >= 0 ? qIndex + 1 : idx + 1}:
                          </span>{' '}
                          <span className="text-gray-700 truncate inline-block max-w-[200px] sm:max-w-xs align-bottom">
                            {qObj?.question_text || u.questionId}
                          </span>
                        </div>
                        <div className="text-right text-gray-500 text-[10px] shrink-0">
                          <div>Recorded: {new Date(u.updatedAt).toLocaleTimeString()}</div>
                          <div className="text-amber-800 font-mono">Rev #{u.revision}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>
          </div>
        )}

        {/* Tab Selection */}
        <div className="flex border-b border-gray-200 space-x-6">
          <button
            onClick={() => setActiveTab('SCORE')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer ${
              activeTab === 'SCORE'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('REVIEW')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer ${
              activeTab === 'REVIEW'
                ? 'border-kits-red text-kits-red'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            Question Review {!isClosed && !assessment.results_published && !attempt.is_published && '(Locked)'}
          </button>
          {!hasDescriptive && (
            <button
              onClick={() => setActiveTab('LEADERBOARD')}
              className={`pb-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer ${
                activeTab === 'LEADERBOARD'
                  ? 'border-kits-red text-kits-red'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              Assessment Leaderboard
            </button>
          )}
        </div>

        {/* Tab 1: Overview */}
        {activeTab === 'SCORE' && (
          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Session Summary</h3>
            <div className="divide-y divide-gray-100 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Attempt Started At:</span>
                <span className="font-semibold text-gray-800">
                  {new Date(attempt.started_at).toLocaleString()}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Attempt Submitted At:</span>
                <span className="font-semibold text-gray-800">
                  {attempt.submitted_at
                    ? new Date(attempt.submitted_at).toLocaleString()
                    : 'Automated Expiry'}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Total Questions:</span>
                <span className="font-semibold text-gray-800">{questions.length} questions</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Questions Answered:</span>
                <span className="font-semibold text-gray-800">
                  {answers.length} of {questions.length} questions
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Correct Answers Verified:</span>
                <span className="font-semibold text-emerald-600">{correctCount} Questions</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Incorrect Answers:</span>
                <span className="font-semibold text-red-600">{incorrectCount} Questions</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-gray-500">Unattempted Questions:</span>
                <span className="font-semibold text-amber-600">{unattemptedCount} Questions</span>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Question Review */}
        {activeTab === 'REVIEW' && (
          <div className="space-y-4">
            {isClosed ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>
                  Examination window closed. Full question solutions and verified answer keys are now revealed below.
                </span>
              </div>
            ) : (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-xs flex items-center space-x-2">
                <Lock className="w-4 h-4 flex-shrink-0 text-amber-600" />
                <span>
                  Examination is ongoing across campus. Your question correctness status is verified below, but specific answer keys remain confidential until the examination closes on{' '}
                  <strong>{new Date(assessment.end_time).toLocaleString()}</strong>.
                </span>
              </div>
            )}

            <div className="space-y-4">
              {questions.map((q, idx) => {
                const candidateAns = answersByQuestionId[q.id];
                const isAnswered = Boolean(
                  candidateAns && (
                    candidateAns.selected_option_id ||
                    (candidateAns.selected_option_ids && candidateAns.selected_option_ids.length > 0) ||
                    candidateAns.selected_boolean !== null ||
                    (candidateAns.text_answer && candidateAns.text_answer.trim().length > 0)
                  )
                );
                const isCorrect = candidateAns?.is_correct === true;
                const correctOptionId = isClosed ? solutionsMap[q.id]?.correct_option_id : null;
                const correctOptionIds = isClosed ? solutionsMap[q.id]?.correct_option_ids : null;
                const correctBoolean = isClosed ? solutionsMap[q.id]?.correct_boolean : null;

                return (
                  <div
                    key={q.id}
                    className={`bg-white rounded-2xl border p-5 shadow-sm space-y-3 ${
                      !isAnswered
                        ? 'border-amber-200 bg-amber-50/20'
                        : q.question_type === 'DESCRIPTIVE'
                        ? candidateAns?.evaluation_status === 'EVALUATED'
                          ? Number(candidateAns?.awarded_marks) === Number(q.points)
                            ? 'border-emerald-300 bg-emerald-50/10'
                            : Number(candidateAns?.awarded_marks) > 0
                            ? 'border-amber-300 bg-amber-50/10'
                            : 'border-red-300 bg-red-50/10'
                          : 'border-slate-300 bg-slate-50/20'
                        : isCorrect
                        ? 'border-emerald-300 bg-emerald-50/10'
                        : 'border-red-300 bg-red-50/10'
                    }`}
                  >
                    <div className="flex justify-between items-center text-xs">
                      <div className="flex items-center space-x-2">
                        <span className="font-bold text-gray-900">Question {idx + 1}</span>
                        {q.question_type === 'DESCRIPTIVE' && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                            Descriptive (Max {q.points} Marks)
                          </span>
                        )}
                        {q.answer_mode === 'MULTIPLE' && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                            Multiple Answers
                          </span>
                        )}
                      </div>
                      <div className="flex items-center space-x-2">
                        {!isAnswered ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                            Unattempted (0 pts)
                          </span>
                        ) : q.question_type === 'DESCRIPTIVE' ? (
                          candidateAns?.evaluation_status === 'EVALUATED' ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                Number(candidateAns?.awarded_marks) === Number(q.points)
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : Number(candidateAns?.awarded_marks) > 0
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {Number(candidateAns?.awarded_marks) === Number(q.points)
                                ? `Correct (+${candidateAns?.awarded_marks ?? 0} pts)`
                                : Number(candidateAns?.awarded_marks) > 0
                                ? `Partially Correct (+${candidateAns?.awarded_marks ?? 0} pts)`
                                : `Wrong (0 pts)`}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              Pending Evaluation
                            </span>
                          )
                        ) : isCorrect ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            Correct (+{candidateAns.points_awarded} pts)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
                            Incorrect (0 pts)
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-sm font-semibold text-gray-900">{q.question_text}</p>

                    {/* MCQ Options Display */}
                    {q.question_type === 'MCQ' && (
                      <div className="space-y-2 pt-1">
                        {q.options?.map((opt, oIdx) => {
                          const candidateSelectedIds = candidateAns?.selected_option_ids && candidateAns.selected_option_ids.length > 0
                            ? candidateAns.selected_option_ids
                            : (candidateAns?.selected_option_id ? [candidateAns.selected_option_id] : []);
                          const isSelected = Boolean(opt.id && candidateSelectedIds.includes(opt.id));

                          const targetCorrectIds = correctOptionIds && correctOptionIds.length > 0
                            ? correctOptionIds
                            : (correctOptionId ? [correctOptionId] : []);
                          const isCorrectKey = Boolean(opt.id && isClosed && targetCorrectIds.includes(opt.id));

                          const isIncorrectSelection = isSelected && isClosed ? !isCorrectKey : isSelected && !isCorrect;
                          const isCorrectSelection = isSelected && isClosed ? isCorrectKey : isSelected && isCorrect;

                          return (
                            <div
                              key={opt.id}
                              className={`p-3 rounded-xl border text-xs flex items-center justify-between transition ${
                                isCorrectSelection
                                  ? 'bg-emerald-50 border-emerald-500 font-semibold text-emerald-950 shadow-xs'
                                  : isIncorrectSelection
                                  ? 'bg-red-50 border-red-400 font-semibold text-red-950'
                                  : isCorrectKey
                                  ? 'bg-emerald-50/70 border-emerald-500 border-2 font-semibold text-emerald-950'
                                  : 'bg-gray-50 border-gray-200 text-gray-600'
                              }`}
                            >
                              <span className="leading-snug pr-2">
                                <strong className="text-gray-900 mr-1">{String.fromCharCode(65 + oIdx)}.</strong>
                                {opt.option_text}
                              </span>
                              <div className="flex items-center space-x-1.5 flex-shrink-0">
                                {isCorrectSelection && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-700 text-white flex items-center space-x-1 shadow-2xs">
                                    <span>Your Choice (Correct)</span>
                                    <span>✓</span>
                                  </span>
                                )}
                                {isIncorrectSelection && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-700 text-white flex items-center space-x-1 shadow-2xs">
                                    <span>Your Choice (Incorrect)</span>
                                    <span>✕</span>
                                  </span>
                                )}
                                {!isSelected && isCorrectKey && (
                                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white flex items-center space-x-1 shadow-2xs">
                                    <span>Correct Answer</span>
                                    <span>✓</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* True/False Display */}
                    {q.question_type === 'TRUE_FALSE' && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        {[
                          { label: 'TRUE', val: true },
                          { label: 'FALSE', val: false },
                        ].map((choice) => {
                          const isSelected = candidateAns?.selected_boolean === choice.val;
                          const isCorrectKey = isClosed && correctBoolean === choice.val;
                          const isIncorrectSelection = isSelected && isClosed ? !isCorrectKey : isSelected && !isCorrect;
                          const isCorrectSelection = isSelected && isClosed ? isCorrectKey : isSelected && isCorrect;

                          return (
                            <div
                              key={choice.label}
                              className={`p-3 rounded-xl border text-center text-xs font-bold transition flex flex-col items-center justify-center space-y-1.5 min-h-[56px] ${
                                isCorrectSelection
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950 shadow-xs'
                                  : isIncorrectSelection
                                  ? 'bg-red-50 border-red-400 text-red-950'
                                  : isCorrectKey
                                  ? 'bg-emerald-50/70 border-emerald-500 border-2 text-emerald-950'
                                  : 'bg-gray-50 border-gray-200 text-gray-500'
                              }`}
                            >
                              <span className="text-sm tracking-wide">{choice.label}</span>
                              <div className="flex flex-wrap items-center justify-center gap-1">
                                {isCorrectSelection && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-700 text-white shadow-2xs">
                                    Your Choice (Correct) ✓
                                  </span>
                                )}
                                {isIncorrectSelection && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-700 text-white shadow-2xs">
                                    Your Choice (Incorrect) ✕
                                  </span>
                                )}
                                {!isSelected && isCorrectKey && (
                                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-2xs">
                                    Correct Answer ✓
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Descriptive Display */}
                    {q.question_type === 'DESCRIPTIVE' && (
                      <div className="space-y-3 pt-2">
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                            <span>Your Submitted Answer:</span>
                            <span className="text-[11px] font-normal text-slate-500">
                              Max Marks: {q.points}
                            </span>
                          </div>
                          {candidateAns?.text_answer ? (
                            <p className="text-sm text-slate-900 whitespace-pre-wrap font-sans leading-relaxed">
                              {candidateAns.text_answer}
                            </p>
                          ) : (
                            <p className="text-xs text-slate-400 italic">No answer submitted.</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between text-xs px-1 gap-2">
                          <span className="font-semibold text-slate-600">
                            Evaluation Status:{' '}
                            <span className={candidateAns?.evaluation_status === 'EVALUATED' ? 'text-emerald-700 font-bold' : 'text-amber-600 font-bold'}>
                              {candidateAns?.evaluation_status === 'EVALUATED' ? 'Evaluated' : 'Pending Evaluation'}
                            </span>
                          </span>
                          {candidateAns?.evaluation_status === 'EVALUATED' && (
                            <span className="font-bold text-slate-900">
                              Marks Awarded: {formatMarks(candidateAns.awarded_marks ?? 0)} / {formatMarks(q.points)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Explanation Callout (Revealed when review permitted) */}
                    {(isClosed || assessment.results_published || attempt.is_published) && (
                      <div className={`mt-3 p-3.5 rounded-xl text-xs space-y-1.5 ${
                        (solutionsMap[q.id]?.explanation || q.explanation)
                          ? 'bg-blue-50/70 border border-blue-200/90'
                          : 'bg-gray-50 border border-gray-200'
                      }`}>
                        <div className="flex items-center space-x-1.5 font-bold text-blue-900">
                          <Sparkles className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                          <span>Explanation:</span>
                        </div>
                        <p className={`whitespace-pre-line leading-relaxed pl-5 ${
                          (solutionsMap[q.id]?.explanation || q.explanation) ? 'text-gray-700' : 'text-gray-500 italic'
                        }`}>
                          {solutionsMap[q.id]?.explanation || q.explanation || 'No explanation available.'}
                        </p>
                      </div>
                    )}

                    {!isClosed && !assessment.results_published && !attempt.is_published && (
                      <p className="text-[10px] text-gray-400 italic pt-1">
                        Answer key and evaluation review hidden until examination closing and results publication.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Leaderboard (strictly disabled for assessments with descriptive questions) */}
        {!hasDescriptive && activeTab === 'LEADERBOARD' && (
          <div className="space-y-6 relative">
            <LeaderboardCelebration
              assessmentId={assessment?.id || attempt.assessment_id}
              isRevealed={isClosed && leaderboard.length > 0}
            />
            {/* Header Card */}
            <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-lg font-extrabold text-gray-900 tracking-tight">
                      {isClosed ? 'Official Final Rankings' : 'Live Assessment Leaderboard'}
                    </h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center ${
                        isClosed
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {isClosed ? 'Finalized Snapshot' : 'Provisional Live'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    {isClosed
                      ? 'The examination has concluded. Rankings and podium positions are authoritative and immutable.'
                      : 'Real-time candidate standings. Rankings recalculate automatically as peer responses are evaluated.'}
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  {/* Realtime Status Indicator */}
                  {!isClosed && (
                    <span
                      className={`inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                        realtimeStatus === 'CONNECTED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : realtimeStatus === 'RECONNECTING'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-gray-50 text-gray-600 border-gray-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full mr-1.5 ${
                          realtimeStatus === 'CONNECTED'
                            ? 'bg-emerald-500 animate-pulse'
                            : realtimeStatus === 'RECONNECTING'
                            ? 'bg-amber-500 animate-ping'
                            : 'bg-gray-400'
                        }`}
                      />
                      {realtimeStatus === 'CONNECTED'
                        ? 'Live Connected'
                        : realtimeStatus === 'RECONNECTING'
                        ? 'Reconnecting...'
                        : 'Static'}
                    </span>
                  )}

                  <button
                    onClick={onRefreshLeaderboard}
                    className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-xl border border-gray-200 transition cursor-pointer"
                    title="Refresh rankings"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Current Student's Personal Ranking Card */}
              {myLeaderboardEntry && (
                <div className="p-4 bg-gradient-to-r from-blue-50/80 via-indigo-50/50 to-blue-50/80 border border-blue-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-xl bg-kits-blue text-white font-black text-sm flex items-center justify-center shadow-xs">
                      #{myLeaderboardEntry.rank}
                    </div>
                    <div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-xs font-bold text-gray-900">{candidateDisplayName || 'Your Standing'}</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-kits-blue text-white uppercase">You</span>
                      </div>
                      <p className="text-[11px] text-gray-500">
                        {isClosed ? 'Official Final Placement' : 'Current Provisional Position'} among {leaderboard.length} candidates
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-4 text-xs">
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase font-bold">Total Marks</span>
                      <strong className="font-mono text-gray-900 text-sm font-bold">{earnedScore} pts</strong>
                    </div>
                    <div className="h-6 w-px bg-blue-200" />
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase font-bold">Strikes</span>
                      <strong className="font-mono text-gray-900 text-sm font-bold">{attempt.strike_count || 0}</strong>
                    </div>
                    <div className="h-6 w-px bg-blue-200" />
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase font-bold">Status</span>
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                        {isPassed ? 'Passed' : 'Attempted'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Search filter if there are multiple entries */}
              {leaderboard.length > 5 && (
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search candidate name..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
                  />
                </div>
              )}
            </div>

            {/* Empty State */}
            {leaderboard.length === 0 ? (
              <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center text-xs text-gray-400 shadow-sm">
                <Trophy className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                No candidate submissions recorded yet for this examination.
              </div>
            ) : (
              <>
                {/* Top 3 Final Podium (Shown when examination is closed and no search filter) */}
                {isClosed && !searchTerm && top1 && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-6 pb-2 items-end">
                      {/* Rank 2 (Silver) */}
                      {top2 ? (
                        <div
                          className={`podium-reveal-2 bg-gradient-to-b from-slate-50 to-slate-100 rounded-3xl p-6 border-2 border-slate-300 shadow-md text-center flex flex-col items-center relative order-2 md:order-1 transition ${
                            isCurrentStudent(top2) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                          }`}
                        >
                          <div className="w-14 h-14 rounded-full bg-slate-200 text-slate-700 font-black text-lg flex items-center justify-center border-3 border-slate-300 shadow-sm mb-2.5">
                            <Medal className="h-7 w-7 text-slate-600" />
                          </div>
                          <div className="flex items-center gap-1.5 mb-2 flex-wrap justify-center">
                            <span className="px-3 py-0.5 bg-slate-200 text-slate-800 rounded-full text-[11px] font-black uppercase tracking-wider">
                              Rank #2 • Silver
                            </span>
                            {(top2 as any).is_tied && (
                              <span className="px-2 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 rounded-full text-[10px] font-black uppercase tracking-wider">
                                Tied Rank
                              </span>
                            )}
                          </div>
                          <h4 className="text-base font-extrabold text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                            <span>{top2.student_name}</span>
                            {isCurrentStudent(top2) && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                                You
                              </span>
                            )}
                          </h4>
                          <p className="text-2xl font-black text-slate-800 mt-2 font-mono">
                            {top2.score ?? top2.question_score ?? 0}{' '}
                            <span className="text-xs font-bold text-gray-500">MARKS</span>
                          </p>
                          <span className="text-[10px] font-mono text-gray-500 mt-1">
                            {top2.strike_count != null ? (top2.strike_count === 0 ? '0 strikes' : `${top2.strike_count} strike${top2.strike_count > 1 ? 's' : ''}`) : ''}
                          </span>
                        </div>
                      ) : (
                        <div className="order-2 md:order-1" />
                      )}

                      {/* Rank 1 (Gold Champion) */}
                      <div
                        className={`podium-reveal-1 bg-gradient-to-b from-amber-50 via-yellow-50 to-amber-100 rounded-3xl p-7 border-2 border-amber-400 shadow-xl text-center flex flex-col items-center relative order-1 md:order-2 transform md:-translate-y-3 transition ${
                          isCurrentStudent(top1) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                        }`}
                      >
                        <div className="absolute -top-4 left-1/2 -translate-x-1/2 p-2 bg-amber-400 text-amber-950 rounded-full shadow-md">
                          <Flame className="h-5 w-5" />
                        </div>
                        <div className="w-18 h-18 rounded-full bg-amber-400/20 text-amber-600 font-black text-2xl flex items-center justify-center border-4 border-amber-400 shadow-md mb-2.5 mt-1">
                          <Trophy className="h-9 w-9 text-amber-600" />
                        </div>
                        <div className="flex items-center gap-1.5 mb-2 flex-wrap justify-center">
                          <span className="px-3.5 py-1 bg-amber-400 text-amber-950 rounded-full text-xs font-black uppercase tracking-wider shadow-xs">
                            Champion • Rank #1
                          </span>
                          {(top1 as any).is_tied && (
                            <span className="px-2 py-0.5 bg-amber-200 border border-amber-400 text-amber-950 rounded-full text-[10px] font-black uppercase tracking-wider">
                              Tied Rank
                            </span>
                          )}
                        </div>
                        <h4 className="text-lg font-extrabold text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                          <span>{top1.student_name}</span>
                          {isCurrentStudent(top1) && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                              You
                            </span>
                          )}
                        </h4>
                        <p className="text-3xl font-black text-amber-700 mt-2 font-mono">
                          {top1.score ?? top1.question_score ?? 0}{' '}
                          <span className="text-sm font-bold text-amber-900/70">MARKS</span>
                        </p>
                        <span className="text-[10px] font-mono text-gray-600 mt-1">
                          {top1.strike_count != null ? (top1.strike_count === 0 ? '0 strikes' : `${top1.strike_count} strike${top1.strike_count > 1 ? 's' : ''}`) : ''}
                        </span>
                      </div>

                      {/* Rank 3 (Bronze) */}
                      {top3 ? (
                        <div
                          className={`podium-reveal-3 bg-gradient-to-b from-orange-50 to-amber-50 rounded-3xl p-6 border-2 border-amber-300 shadow-md text-center flex flex-col items-center relative order-3 transition ${
                            isCurrentStudent(top3) ? 'ring-4 ring-kits-blue/40 border-kits-blue' : ''
                          }`}
                        >
                          <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-800 font-black text-lg flex items-center justify-center border-3 border-amber-300 shadow-sm mb-2.5">
                            <Award className="h-7 w-7 text-amber-700" />
                          </div>
                          <div className="flex items-center gap-1.5 mb-2 flex-wrap justify-center">
                            <span className="px-3 py-0.5 bg-amber-200 text-amber-900 rounded-full text-[11px] font-black uppercase tracking-wider">
                              Rank #3 • Bronze
                            </span>
                            {(top3 as any).is_tied && (
                              <span className="px-2 py-0.5 bg-amber-100 border border-amber-300 text-amber-900 rounded-full text-[10px] font-black uppercase tracking-wider">
                                Tied Rank
                              </span>
                            )}
                          </div>
                          <h4 className="text-base font-extrabold text-gray-900 truncate max-w-full flex items-center gap-1.5 justify-center">
                            <span>{top3.student_name}</span>
                            {isCurrentStudent(top3) && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-kits-blue text-white shadow-2xs">
                                You
                              </span>
                            )}
                          </h4>
                          <p className="text-2xl font-black text-amber-800 mt-2 font-mono">
                            {top3.score ?? top3.question_score ?? 0}{' '}
                            <span className="text-xs font-bold text-gray-500">MARKS</span>
                          </p>
                          <span className="text-[10px] font-mono text-gray-500 mt-1">
                            {top3.strike_count != null ? (top3.strike_count === 0 ? '0 strikes' : `${top3.strike_count} strike${top3.strike_count > 1 ? 's' : ''}`) : ''}
                          </span>
                        </div>
                      ) : (
                        <div className="order-3" />
                      )}
                    </div>

                    {/* Tie-Breaker Policy Callout */}
                    <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-xs text-gray-600 flex items-start space-x-2.5">
                      <Info className="w-4 h-4 text-gray-500 flex-shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-relaxed">
                        <strong className="text-gray-900 font-bold">Standard Competition Ranking Rule:</strong>{' '}
                        Student ranking is determined exclusively by Total Score (marks). Candidates with identical marks share the same rank (e.g. 1, 2, 2, 4), and ties are never broken by completion time.
                      </div>
                    </div>
                  </div>
                )}

                {/* Complete Rankings List / 4th Place Onward */}
                <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 space-y-3">
                  <div className="flex justify-between items-center pb-3 border-b border-gray-100">
                    <h4 className="text-sm font-bold text-gray-900">
                      {isClosed && !searchTerm ? 'Remaining Standings (Rank #4 Onward)' : 'Candidate Rankings'}
                    </h4>
                    <span className="text-xs text-gray-400">
                      Showing {remainingEntries.length} candidate{remainingEntries.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {remainingEntries.length === 0 ? (
                    <div className="py-8 text-center text-xs text-gray-400">
                      {searchTerm ? 'No candidates match your search.' : 'All ranked candidates are displayed on the Top 3 Podium above.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100">
                      {remainingEntries.map((entry) => {
                        const isMe = isCurrentStudent(entry);
                        return (
                          <div
                            key={`${entry.rank}-${entry.student_name}`}
                            className={`py-3 px-3 rounded-xl flex items-center justify-between transition ${
                              isMe ? 'bg-blue-50/80 border border-blue-200 font-bold shadow-2xs' : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="flex items-center space-x-3">
                              <span
                                className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                                  entry.rank === 1
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : entry.rank === 2
                                    ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                    : entry.rank === 3
                                    ? 'bg-orange-100 text-orange-800 border border-orange-300'
                                    : isMe
                                    ? 'bg-kits-blue text-white'
                                    : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {entry.rank}
                              </span>
                              <div>
                                <div className="flex items-center space-x-1.5">
                                  <span className={`text-sm ${isMe ? 'text-kits-blue font-extrabold' : 'text-gray-900 font-semibold'}`}>
                                    {entry.student_name}
                                  </span>
                                  {(entry as any).is_tied && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300 uppercase tracking-wider">
                                      Tied
                                    </span>
                                  )}
                                  {isMe && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-kits-blue text-white uppercase">
                                      You
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-gray-400 flex items-center space-x-2">
                                  <span>{entry.strike_count || 0} strikes</span>
                                </div>
                              </div>
                            </div>
                            <span className="text-sm font-bold font-mono text-gray-900">
                              {entry.score ?? entry.question_score ?? 0} pts
                            </span>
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
      </div>
    </div>
  );
}

/**
 * Container component for loading and lifecycle management of assessment results.
 * Manages data retrieval, authentication state, and error handling.
 * Unconditional Hook declarations guarantee identical Hook execution order across all states.
 */
export function AssessmentResult() {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [attempt, setAttempt] = useState<AssessmentAttempt | null>(null);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [answers, setAnswers] = useState<AssessmentAttemptAnswer[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [solutionsMap, setSolutionsMap] = useState<Record<string, any>>({});
  const [unacknowledgedAnswers, setUnacknowledgedAnswers] = useState<LocalAnswerRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFinalizingPending, setIsFinalizingPending] = useState(false);
  const [isVerifyingStatus, setIsVerifyingStatus] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'CONNECTED' | 'RECONNECTING' | 'STATIC'>('STATIC');

  const fetchAttemptRecord = useCallback(
    async (asmId: string, accessMode?: string): Promise<{ data: AssessmentAttempt | null; error: any }> => {
      if (accessMode === 'GUEST') {
        const guestToken = getGuestCandidateSession(asmId);
        if (guestToken) {
          return assessmentService.guestGetAttemptState(asmId, guestToken);
        }
        return { data: null, error: null };
      }
      return assessmentService.getMyAttempt(asmId);
    },
    []
  );

  const loadResultData = useCallback(async () => {
    if (!assessmentId) return;
    setLoading(true);
    setError(null);
    try {
      const asmRes = await assessmentService.getStudentAssessmentById(assessmentId);
      if (asmRes.error || !asmRes.data) throw asmRes.error || new Error('Assessment not found');

      const isGuest = asmRes.data.access_mode === 'GUEST';
      const guestToken = isGuest ? getGuestCandidateSession(assessmentId) : null;
      const attRes = await fetchAttemptRecord(assessmentId, asmRes.data.access_mode);

      if (!attRes.data) throw new Error('Attempt record not found.');

      // Check if attempt is still in progress
      if (attRes.data.status === 'IN_PROGRESS') {
        const isDeadlinePassed =
          new Date() >= new Date(attRes.data.deadline) ||
          Boolean(asmRes.data.end_time && new Date() >= new Date(asmRes.data.end_time));

        if (isDeadlinePassed) {
          // Deadline elapsed: do NOT redirect back to /attempt (strictly prevents infinite redirect loop)
          setAssessment(asmRes.data);
          setAttempt(attRes.data);
          setIsFinalizingPending(true);
          setLoading(false);
          return;
        }

        // Active ongoing attempt: return to the active examination cockpit
        navigate(`/assessments/${assessmentId}/attempt`, { replace: true });
        return;
      }

      // Finalized attempt: clear any pending state
      setIsFinalizingPending(false);

      // Pass attempt ID and guest session token to preserve stable candidate question order
      const qRes = await assessmentService.getCandidateQuestions(assessmentId, attRes.data.id, guestToken);

      const questionsList = qRes.data || [];
      const hasDesc = questionsList.some((q) => q.question_type === 'DESCRIPTIVE');
      const isPublishedForStudent = Boolean(
        (attRes.data.is_published || asmRes.data.results_published) &&
          attRes.data.evaluation_status !== 'REVISION_PENDING'
      );

      setAssessment(asmRes.data);
      setAttempt(attRes.data);
      setQuestions(questionsList);

      // Load saved answers
      const ansRes = await assessmentService.getSavedAnswers(attRes.data.id, guestToken);
      if (ansRes.data) {
        setAnswers(ansRes.data);
      }

      // Check for locally preserved, unacknowledged answers
      try {
        const unack = await getPendingAnswers(attRes.data.id);
        setUnacknowledgedAnswers(unack);
      } catch (e) {
        console.warn('[AssessmentResult] Failed to inspect local answers:', e);
      }

      // Strictly block fetching solutions and leaderboard when candidate descriptive evaluation is unpublished
      if (hasDesc && !isPublishedForStudent) {
        setSolutionsMap({});
        setLeaderboard([]);
      } else {
        // Check if assessment is strictly closed to fetch solutions
        const isClosedNow =
          asmRes.data.status === 'CLOSED' &&
          !!asmRes.data.end_time &&
          new Date() >= new Date(asmRes.data.end_time);
        if (isClosedNow) {
          try {
            const solRes = await assessmentService.getClosedAssessmentSolutions(assessmentId);

            if (solRes.data) {
              const sMap: Record<string, any> = {};
              solRes.data.forEach((s: any) => {
                sMap[s.question_id] = s;
              });
              setSolutionsMap(sMap);
            }
          } catch (e) {
            console.error('Failed to load closed solutions:', e);
          }
        }

        // Pre-load leaderboard
        const leadRes = await assessmentService.getAssessmentLeaderboard(assessmentId);
        if (leadRes.data) {
          setLeaderboard(leadRes.data);
        }
      }
    } catch (err: any) {
      console.error('Failed to load assessment results:', err);
      setError(err.message || 'Unable to load examination results.');
    } finally {
      setLoading(false);
    }
  }, [assessmentId, navigate]);

  useEffect(() => {
    loadResultData();
  }, [loadResultData]);

  // Supabase Realtime Subscription for Live Leaderboard Events & Assessment Closure
  useEffect(() => {
    if (!assessmentId) return;

    let active = true;
    let retryTimer: any = null;
    let refreshDebounceTimer: any = null;
    let isFetchingLeaderboard = false;
    let pendingRefreshAfterInFlight = false;

    const debouncedRefreshLeaderboard = () => {
      if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer);

      // Trailing debounce with 2500ms window + randomized jitter (0 to 1000ms) to desynchronize fan-out
      const jitterMs = Math.floor(Math.random() * 1000);
      refreshDebounceTimer = setTimeout(async () => {
        if (!active) return;
        if (isFetchingLeaderboard) {
          pendingRefreshAfterInFlight = true;
          return;
        }

        isFetchingLeaderboard = true;
        try {
          const leadRes = await assessmentService.getAssessmentLeaderboard(assessmentId);
          if (active && leadRes.data) {
            setLeaderboard(leadRes.data);
          }
        } catch (err) {
          console.warn('[AssessmentResult] Realtime leaderboard refresh notice:', err);
        } finally {
          isFetchingLeaderboard = false;
          if (pendingRefreshAfterInFlight && active) {
            pendingRefreshAfterInFlight = false;
            debouncedRefreshLeaderboard();
          }
        }
      }, 2500 + jitterMs);
    };

    const setupSubscription = () => {
      const channelName = `assessment-result-live:${assessmentId}`;
      const channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'assessment_leaderboard_events',
            filter: `assessment_id=eq.${assessmentId}`,
          },
          () => {
            if (!active) return;
            debouncedRefreshLeaderboard();
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'assessments',
            filter: `id=eq.${assessmentId}`,
          },
          async (payload) => {
            if (payload.new) {
              setAssessment((prev) => (prev ? { ...prev, ...payload.new } : (payload.new as Assessment)));
              const isClosedPayload =
                payload.new.status === 'CLOSED' &&
                !!payload.new.end_time &&
                new Date() >= new Date(payload.new.end_time);
              if (isClosedPayload) {
                try {
                  const [solRes, leadRes] = await Promise.all([
                    assessmentService.getClosedAssessmentSolutions(assessmentId),
                    assessmentService.getAssessmentLeaderboard(assessmentId),
                  ]);
                if (active && solRes.data) {
                  const sMap: Record<string, any> = {};
                  solRes.data.forEach((s: any) => {
                    sMap[s.question_id] = s;
                  });
                  setSolutionsMap(sMap);
                }
                if (active && leadRes.data) {
                  setLeaderboard(leadRes.data);
                }
              } catch (err) {
                console.warn('[AssessmentResult] Realtime closure resolution notice:', err);
              }
            }
          }
        }
      )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            setRealtimeStatus('CONNECTED');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setRealtimeStatus('RECONNECTING');
            retryTimer = setTimeout(() => {
              if (active) {
                supabase.removeChannel(channel);
                setupSubscription();
              }
            }, 3000);
          } else if (status === 'CLOSED') {
            setRealtimeStatus('STATIC');
          }
        });

      return channel;
    };

    const channel = setupSubscription();

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [assessmentId]);

  // Periodic status polling when attempt is pending finalization after deadline
  useEffect(() => {
    if (!isFinalizingPending || !assessmentId) return;
    const interval = setInterval(async () => {
      try {
        const attRes = await fetchAttemptRecord(assessmentId, assessment?.access_mode);
        if (attRes.data && attRes.data.status !== 'IN_PROGRESS') {
          clearInterval(interval);
          await loadResultData();
        }
      } catch (err) {
        console.warn('[AssessmentResult] Status polling check notice:', err);
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [isFinalizingPending, assessmentId, assessment?.access_mode, fetchAttemptRecord, loadResultData]);

  const handleManualCheckFinalization = async () => {
    if (!assessmentId) return;
    setIsVerifyingStatus(true);
    try {
      const attRes = await fetchAttemptRecord(assessmentId, assessment?.access_mode);
      if (attRes.data && attRes.data.status !== 'IN_PROGRESS') {
        await loadResultData();
      }
    } catch (err) {
      console.warn('[AssessmentResult] Manual verification notice:', err);
    } finally {
      setIsVerifyingStatus(false);
    }
  };

  const handleRefreshLeaderboard = useCallback(async () => {
    if (!assessmentId) return;
    try {
      const leadRes = await assessmentService.getAssessmentLeaderboard(assessmentId);
      if (leadRes.data) {
        setLeaderboard(leadRes.data);
      }
    } catch (err) {
      console.error('Failed to refresh leaderboard:', err);
    }
  }, [assessmentId]);

  // Pending Server Finalization State (Strict loop protection)
  if (isFinalizingPending) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-gray-200/90 shadow-lg p-8 max-w-md w-full text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto">
            <Clock className="w-8 h-8 animate-pulse text-blue-600" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-extrabold text-gray-900">Finalizing Examination Results</h2>
            <p className="text-xs text-gray-600 leading-relaxed">
              Your assessment session deadline has elapsed. The server is currently verifying and scoring your responses under high campus traffic.
            </p>
          </div>
          <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-2xl text-[11px] text-blue-800">
            Please keep this page open. Your results will automatically appear as soon as server-side processing completes.
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={handleManualCheckFinalization}
              disabled={isVerifyingStatus}
              className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              {isVerifyingStatus ? 'Checking Status...' : 'Check Status Now'}
            </button>
            <button
              type="button"
              onClick={() => navigate(`/assessments/${assessmentId}/attempt`)}
              className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition cursor-pointer"
            >
              Return to Cockpit
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Loading State
  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6 pb-20 font-sans motion-safe:animate-pulse" role="status" aria-busy="true">
        {/* Result Header Hero Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-10 shadow-2xs text-center space-y-4">
          <div className="h-20 w-20 mx-auto rounded-full bg-gray-200" />
          <div className="h-6 w-48 mx-auto bg-gray-200 rounded-lg" />
          <div className="h-4 w-72 mx-auto bg-gray-100 rounded" />
          <div className="flex justify-center gap-3 pt-2">
            <div className="h-10 w-36 bg-gray-200 rounded-xl" />
            <div className="h-10 w-36 bg-gray-100 rounded-xl" />
          </div>
        </div>

        {/* 4 Performance Metric Cards Skeleton */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs space-y-2">
              <div className="h-3 w-16 bg-gray-100 rounded" />
              <div className="h-7 w-20 bg-gray-200 rounded-lg" />
            </div>
          ))}
        </div>

        {/* Detailed Review Skeleton */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4">
          <div className="h-5 w-40 bg-gray-200 rounded-md" />
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-20 bg-gray-50 rounded-2xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Error or Missing State
  if (error || !assessment || !attempt) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <AlertCircle className="w-12 h-12 text-red-500 mb-2" />
        <h2 className="text-lg font-bold text-gray-900">Result Unavailable</h2>
        <p className="text-xs text-gray-500 mt-1">{error || 'Session record missing.'}</p>
        <Link
          to="/assessments"
          className="mt-4 inline-flex items-center text-xs font-semibold text-kits-red"
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessments
        </Link>
      </div>
    );
  }

  return (
    <AssessmentResultView
      assessment={assessment}
      attempt={attempt}
      questions={questions}
      answers={answers}
      leaderboard={leaderboard}
      solutionsMap={solutionsMap}
      profile={profile}
      onRefreshLeaderboard={handleRefreshLeaderboard}
      unacknowledgedAnswers={unacknowledgedAnswers}
      realtimeStatus={realtimeStatus}
    />
  );
}

export default AssessmentResult;
