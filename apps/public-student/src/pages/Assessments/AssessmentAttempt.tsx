import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Send,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Maximize2,
  Minimize2,
  Sparkles,
  X,
  Star,
} from 'lucide-react';
import {
  assessmentService,
  type Assessment,
  type AssessmentQuestion,
  type AssessmentAttempt,
  type AssessmentAttemptAnswer,
} from '@kits-eos/shared';
import { playRegistrationSuccessSound } from '../../utils/registrationSound';
import {
  saveLocalAnswer,
  getLocalAnswers,
  getPendingAnswers,
  markAnswerSynced,
  markAnswerSyncError,
  clearAttemptLocalAnswers,
  getOrCreateSubmissionIdempotencyKey,
  clearSubmissionIdempotencyKey,
  getNextRevision,
  type LocalAnswerRecord,
} from '../../utils/assessmentStorage';

const LOCAL_MOTIVATIONAL_QUOTES = [
  "Focus on the logic, you're doing great!",
  "One question at a time. Steady progress!",
  "Keep your composure, every mark counts!",
  "Trust your preparation and instincts!",
  "Stay calm, think clearly, and keep going!",
  "Even complex systems compile one line at a time.",
  "Quality thinking beats hasty guessing.",
  "You've got this! Stay focused on this problem."
];

export function AssessmentAttempt() {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const navigate = useNavigate();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [attempt, setAttempt] = useState<AssessmentAttempt | null>(null);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Selected Answers Map: questionId -> { selectedOptionId, selectedBoolean }
  const [answersMap, setAnswersMap] = useState<
    Record<string, { selectedOptionId?: string | null; selectedBoolean?: boolean | null }>
  >({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Autosave Status: 'IDLE' | 'SAVING' | 'SAVED' | 'ERROR'
  const [saveStatus, setSaveStatus] = useState<'IDLE' | 'SAVING' | 'SAVED' | 'ERROR'>('SAVED');

  // Submission Lifecycle State Machine:
  // 'READY' -> 'SUBMITTING' -> 'VERIFYING' -> 'RETRY_PENDING' -> 'SAVED' -> 'FAILED_RECOVERABLE'
  const [submissionPhase, setSubmissionPhase] = useState<
    'READY' | 'SUBMITTING' | 'VERIFYING' | 'RETRY_PENDING' | 'SAVED' | 'FAILED_RECOVERABLE'
  >('READY');
  const [submissionErrorMessage, setSubmissionErrorMessage] = useState<string | null>(null);
  const isSubmittingProcessRef = useRef(false);
  const autoSubmitTriggeredRef = useRef(false);
  const pendingDebounceTimersRef = useRef<Record<string, any>>({});
  const revisionMapRef = useRef<Record<string, number>>({});

  // Part H: Non-blocking motivational quote toast near bottom-right
  const [activeQuote, setActiveQuote] = useState<string | null>(null);
  const lastQuoteTimeRef = useRef<number>(0);
  const quoteTimeoutRef = useRef<any>(null);

  // Single Authoritative Overall Assessment Countdown Timer
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  // Part K: Optional Post-Submission Feedback State
  const [showFeedbackModal, setShowFeedbackModal] = useState<boolean>(false);
  const [feedbackRating, setFeedbackRating] = useState<number>(5);
  const [feedbackText, setFeedbackText] = useState<string>('');
  const [submittingFeedback, setSubmittingFeedback] = useState<boolean>(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  // Proctoring Violations / Strikes
  const [strikeCount, setStrikeCount] = useState(0);
  const [warningModalMessage, setWarningModalMessage] = useState<string | null>(null);
  const [isTerminated, setIsTerminated] = useState(false);

  // Submit Modal
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);


  // Fullscreen Proctored State (checked without forcing on page load)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    return Boolean(
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement
    );
  });

  // Track fullscreen changes without forcing fullscreen on page load
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      setIsFullscreen(isFs);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  // Safe helper to exit fullscreen on submission, termination, or navigation
  const exitFullscreenSafely = useCallback(() => {
    try {
      if (
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      ) {
        if (typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {});
        } else if (typeof (document as any).webkitExitFullscreen === 'function') {
          (document as any).webkitExitFullscreen();
        } else if (typeof (document as any).msExitFullscreen === 'function') {
          (document as any).msExitFullscreen();
        }
      }
    } catch {
      // Non-blocking exit
    }
  }, []);

  // User gesture handler to enter fullscreen if desired
  const handleEnterFullscreen = async () => {
    try {
      if (document.documentElement && !document.fullscreenElement) {
        if (typeof document.documentElement.requestFullscreen === 'function') {
          await document.documentElement.requestFullscreen().catch((err) => {
            console.warn('Manual fullscreen entry rejected:', err);
          });
        } else if (typeof (document.documentElement as any).webkitRequestFullscreen === 'function') {
          await (document.documentElement as any).webkitRequestFullscreen();
        } else if (typeof (document.documentElement as any).msRequestFullscreen === 'function') {
          await (document.documentElement as any).msRequestFullscreen();
        }
      }
    } catch (err) {
      console.warn('Fullscreen entry rejected or unhandled:', err);
    }
  };

  // Focus debouncer to avoid duplicate trigger
  const lastViolationTimeRef = useRef<number>(0);
  const activeQuestionIdRef = useRef<string | null>(null);
  const viewedQuestionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const currentQ = questions[currentIndex];
    activeQuestionIdRef.current = currentQ?.id || null;

    if (attempt?.id && currentQ?.id && !viewedQuestionsRef.current.has(currentQ.id)) {
      viewedQuestionsRef.current.add(currentQ.id);
      assessmentService.viewQuestion(attempt.id, currentQ.id).catch(() => {});
    }
  }, [questions, currentIndex, attempt?.id]);

  // Clean up fullscreen on component unmount
  useEffect(() => {
    return () => {
      exitFullscreenSafely();
    };
  }, [exitFullscreenSafely]);

  // Load Session Data
  useEffect(() => {
    async function loadSession() {
      if (!assessmentId) return;
      setLoading(true);
      setError(null);
      try {
        const [asmRes, attRes] = await Promise.all([
          assessmentService.getStudentAssessmentById(assessmentId),
          assessmentService.getMyAttempt(assessmentId),
        ]);

        if (!attRes.data) {
          // If no attempt exists yet, navigate back to pre-exam
          navigate(`/assessments/${assessmentId}`, { replace: true });
          return;
        }
        if (attRes.data.status !== 'IN_PROGRESS') {
          // If attempt is already finalized (SUBMITTED, TERMINATED, etc.), navigate directly to result
          navigate(`/assessments/${assessmentId}/result`, { replace: true });
          return;
        }

        // Enforce stable randomized layout by passing the attempt ID
        const qRes = await assessmentService.getCandidateQuestions(assessmentId, attRes.data.id);
        if (qRes.error) throw qRes.error;

        setAssessment(asmRes.data);
        setAttempt(attRes.data);
        setStrikeCount(attRes.data.strike_count || 0);
        setQuestions(qRes.data || []);

        const activeAttemptId = attRes.data.id;

        // Load pre-existing saved answers from server
        const savedRes = await assessmentService.getSavedAnswers(activeAttemptId);
        const map: Record<string, { selectedOptionId?: string | null; selectedBoolean?: boolean | null }> = {};
        if (savedRes.data) {
          savedRes.data.forEach((ans: AssessmentAttemptAnswer) => {
            map[ans.question_id] = {
              selectedOptionId: ans.selected_option_id,
              selectedBoolean: ans.selected_boolean,
            };
            // Seed revision map from server-persisted revision (fallback to 0 if null/legacy)
            const serverRev = ans.client_revision != null ? Number(ans.client_revision) : 0;
            revisionMapRef.current[ans.question_id] = Math.max(
              revisionMapRef.current[ans.question_id] || 0,
              serverRev
            );
          });
        }

        // Recover any local answers from IndexedDB/localStorage that may be newer or un-synced
        try {
          const localAnswers = await getLocalAnswers(activeAttemptId);
          const unacknowledged: LocalAnswerRecord[] = [];

          localAnswers.forEach((loc) => {
            const currentHighest = revisionMapRef.current[loc.questionId] || 0;
            if (loc.revision >= currentHighest) {
              revisionMapRef.current[loc.questionId] = loc.revision;

              if (loc.status === 'LOCAL_PENDING' || loc.status === 'SYNC_ERROR') {
                // Local pending answer takes precedence over server snapshot
                map[loc.questionId] = {
                  selectedOptionId: loc.selectedOptionId,
                  selectedBoolean: loc.selectedBoolean,
                };
                unacknowledged.push(loc);
              } else if (!map[loc.questionId]) {
                map[loc.questionId] = {
                  selectedOptionId: loc.selectedOptionId,
                  selectedBoolean: loc.selectedBoolean,
                };
              }
            } else {
              // Local draft is older than the server's confirmed revision.
              // Do NOT overwrite the newer server answer in map!
              if (loc.status === 'LOCAL_PENDING' || loc.status === 'SYNC_ERROR') {
                markAnswerSynced(activeAttemptId, loc.questionId, loc.revision).catch(() => {});
              }
            }
          });

          setAnswersMap(map);

          // Automatically sync recovered pending answers in the background
          if (unacknowledged.length > 0) {
            setSaveStatus('SAVING');
            Promise.allSettled(
              unacknowledged.map((item) =>
                assessmentService
                  .autosaveAnswer(
                    activeAttemptId,
                    item.questionId,
                    item.selectedOptionId,
                    item.selectedBoolean,
                    item.revision
                  )
                  .then(async ({ data: syncData, error: syncErr }) => {
                    if (!syncErr && syncData?.success && !syncData?.stale_rejected) {
                      await markAnswerSynced(activeAttemptId, item.questionId, item.revision);
                    } else if (syncData?.status === 'EXPIRED' || syncData?.expired) {
                      await markAnswerSyncError(
                        activeAttemptId,
                        item.questionId,
                        item.revision,
                        'Deadline elapsed'
                      );
                    } else if (syncData?.stale_rejected) {
                      if (syncData.current_revision) {
                        revisionMapRef.current[item.questionId] = Math.max(
                          revisionMapRef.current[item.questionId] || 0,
                          Number(syncData.current_revision)
                        );
                      }
                      await markAnswerSyncError(
                        activeAttemptId,
                        item.questionId,
                        item.revision,
                        'Server has a newer revision (stale write rejected)'
                      );
                    } else {
                      await markAnswerSyncError(
                        activeAttemptId,
                        item.questionId,
                        item.revision,
                        syncErr?.message || syncData?.message || 'Sync error'
                      );
                    }
                  })
              )
            ).then(async () => {
              const remaining = await getPendingAnswers(activeAttemptId);
              setSaveStatus(remaining.length === 0 ? 'SAVED' : 'ERROR');
            });
          }
        } catch (storageErr) {
          console.warn('[AssessmentAttempt] Local answer recovery notice:', storageErr);
          setAnswersMap(map);
        }

        // Initialize authoritative deadline timer
        const deadlineDate = new Date(attRes.data.deadline);
        const diffMs = deadlineDate.getTime() - Date.now();
        setRemainingSeconds(Math.max(0, Math.floor(diffMs / 1000)));

        // Initialize active question position (default to first unattempted question or Question 1)
        if (qRes.data && qRes.data.length > 0) {
          const firstUnattempted = qRes.data.findIndex((q: any) => !map[q.id]);
          setCurrentIndex(firstUnattempted !== -1 ? firstUnattempted : 0);
        }
      } catch (err: any) {
        console.error('Failed to initialize assessment session:', err);
        setError(err.message || 'Unable to load examination session.');
      } finally {
        setLoading(false);
      }
    }
    loadSession();
  }, [assessmentId, navigate]);

  // Flush any in-flight or pending local answers prior to submission
  // Returns true only when all pending answers are acknowledged by the server.
  const flushPendingAnswers = async (attemptId: string): Promise<boolean> => {
    // Clear in-flight debounce timers
    Object.keys(pendingDebounceTimersRef.current).forEach((qid) => {
      clearTimeout(pendingDebounceTimersRef.current[qid]);
      delete pendingDebounceTimersRef.current[qid];
    });

    try {
      const pending = await getPendingAnswers(attemptId);
      if (pending.length === 0) {
        return true;
      }

      await Promise.allSettled(
        pending.map((p) =>
          assessmentService
            .autosaveAnswer(
              attemptId,
              p.questionId,
              p.selectedOptionId,
              p.selectedBoolean,
              p.revision
            )
            .then(async ({ data: syncData, error: syncErr }) => {
              if (!syncErr && syncData?.success && !syncData?.stale_rejected) {
                await markAnswerSynced(attemptId, p.questionId, p.revision);
              } else if (syncData?.status === 'EXPIRED' || syncData?.expired) {
                await markAnswerSyncError(
                  attemptId,
                  p.questionId,
                  p.revision,
                  'Deadline elapsed'
                );
              } else if (syncData?.stale_rejected) {
                if (syncData.current_revision) {
                  revisionMapRef.current[p.questionId] = Math.max(
                    revisionMapRef.current[p.questionId] || 0,
                    Number(syncData.current_revision)
                  );
                }
                await markAnswerSyncError(
                  attemptId,
                  p.questionId,
                  p.revision,
                  'Server has a newer revision (stale write rejected)'
                );
              } else {
                await markAnswerSyncError(
                  attemptId,
                  p.questionId,
                  p.revision,
                  syncErr?.message || syncData?.message || 'Sync flush error'
                );
              }
            })
            .catch(async (netErr: any) => {
              await markAnswerSyncError(
                attemptId,
                p.questionId,
                p.revision,
                netErr.message || 'Network flush error'
              );
            })
        )
      );

      // Independently verify remaining unacknowledged answers
      const remaining = await getPendingAnswers(attemptId);
      return remaining.length === 0;
    } catch (e) {
      console.warn('[AssessmentAttempt] Pending answers pre-flush notice:', e);
      const remaining = await getPendingAnswers(attemptId);
      return remaining.length === 0;
    }
  };

  // Robust Submission Lifecycle Engine
  // 'READY' -> 'SUBMITTING' -> 'VERIFYING' -> 'RETRY_PENDING' -> 'SAVED' -> 'FAILED_RECOVERABLE'
  const executeSubmissionLifecycle = useCallback(
    async (_reason?: string, isAuto = false) => {
      if (!attempt || !assessmentId) return;
      if (isSubmittingProcessRef.current) return;

      isSubmittingProcessRef.current = true;
      setSubmitting(true);
      setSubmissionPhase('SUBMITTING');
      setSubmissionErrorMessage(null);
      exitFullscreenSafely();

      // Stable idempotency key
      getOrCreateSubmissionIdempotencyKey(attempt.id);

      // Pre-submission flush: make sure all local answers are posted to the database
      const allFlushed = await flushPendingAnswers(attempt.id);
      const unacknowledged = await getPendingAnswers(attempt.id);

      // H-01: Block manual submission if answer synchronization failed or unacknowledged answers remain.
      // Do NOT finalize a manual submission using potentially stale server data.
      if (!isAuto && (!allFlushed || unacknowledged.length > 0)) {
        isSubmittingProcessRef.current = false;
        setSubmitting(false);
        setSubmissionPhase('FAILED_RECOVERABLE');
        setIsSubmitModalOpen(false);
        setSubmissionErrorMessage(
          `Unable to finalize submission: ${unacknowledged.length} answer${
            unacknowledged.length > 1 ? 's' : ''
          } could not be confirmed by the server. Your answers are securely preserved on your device. Please verify your internet connection and click "Retry Submission".`
        );
        return;
      }

      // Jitter for deadline bursts (500ms - 2500ms)
      if (isAuto) {
        const jitterMs = Math.floor(Math.random() * 2000) + 500;
        await new Promise((resolve) => setTimeout(resolve, jitterMs));
      }

      const MAX_RETRIES = 2;
      let submitTry = 0;
      let verifiedFinal = false;
      let finalStatus: string = isAuto ? 'EXPIRED' : 'SUBMITTED';

      while (submitTry <= MAX_RETRIES) {
        submitTry++;
        try {
          const submitRes = await assessmentService.submitAttempt(attempt.id);
          if (!submitRes.error && submitRes.data?.success !== false) {
            verifiedFinal = true;
            if (submitRes.data?.status) {
              finalStatus = submitRes.data.status;
            }
            break;
          }
          console.warn(`[AssessmentAttempt] Submit attempt ${submitTry} failed:`, submitRes.error || submitRes.data);
        } catch (netErr) {
          console.warn(`[AssessmentAttempt] Submit attempt ${submitTry} network error:`, netErr);
        }

        // VERIFICATION PROBE (Never retry blindly!)
        // Enforce exact attempt ID matching to prevent matching previous finalized attempts
        setSubmissionPhase('VERIFYING');
        try {
          const verify = await assessmentService.getMyAttempt(assessmentId);
          if (verify.data && verify.data.id === attempt.id && verify.data.status !== 'IN_PROGRESS') {
            verifiedFinal = true;
            finalStatus = verify.data.status;
            break;
          }
        } catch (probeErr) {
          console.warn('[AssessmentAttempt] Verification probe failed:', probeErr);
        }

        if (submitTry <= MAX_RETRIES) {
          setSubmissionPhase('RETRY_PENDING');
          const backoff = Math.pow(2, submitTry) * 1000 + Math.floor(Math.random() * 1000);
          await new Promise((r) => setTimeout(r, backoff));
          setSubmissionPhase('SUBMITTING');
        }
      }

      if (verifiedFinal) {
        setSubmissionPhase('SAVED');
        // Safely check whether all answers are accounted for before clearing local storage
        const remainingUnsynced = await getPendingAnswers(attempt.id);
        if (remainingUnsynced.length === 0) {
          await clearAttemptLocalAnswers(attempt.id);
        } else {
          console.warn(
            `[AssessmentAttempt] Preserving ${remainingUnsynced.length} unacknowledged local answers after finalization for administrative review.`
          );
        }
        clearSubmissionIdempotencyKey(attempt.id);

        // Distinguish terminal states: Only voluntary / successful SUBMITTED attempts
        // play celebration sounds and open the feedback modal. TERMINATED or EXPIRED sessions
        // must never present misleading success celebrations.
        if (finalStatus === 'SUBMITTED') {
          playRegistrationSuccessSound({ dedupeKey: `assessment-submit-${attempt.id}` });
          setShowFeedbackModal(true);
          setIsSubmitModalOpen(false);
        } else if (finalStatus === 'TERMINATED') {
          setIsTerminated(true);
          setStrikeCount(3);
          setWarningModalMessage(
            'Your examination session has been terminated by the proctoring engine due to anti-cheat policy violations.'
          );
          setIsSubmitModalOpen(false);
        } else {
          // EXPIRED
          setIsSubmitModalOpen(false);
          navigate(`/assessments/${assessmentId}/result`);
        }
        return;
      }

      // Submission outcome remains uncertain after bounded retries:
      // CRITICAL: NEVER navigate to /result when state is unverified or IN_PROGRESS!
      setSubmissionPhase('FAILED_RECOVERABLE');
      setSubmitting(false);
      isSubmittingProcessRef.current = false;
      setIsSubmitModalOpen(false);
      setSubmissionErrorMessage(
        isAuto
          ? 'Exam deadline reached, but server confirmation was interrupted. Your answers are securely preserved on your device. Please click "Verify Status" or "Retry Submission".'
          : 'Server traffic is unusually heavy. Your answers are securely preserved on your device. Please click "Verify Status" or "Retry Submission".'
      );
    },
    [attempt, assessmentId, navigate, exitFullscreenSafely]
  );

  // Overall Countdown Interval
  useEffect(() => {
    if (!attempt || remainingSeconds <= 0) return;

    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          if (!autoSubmitTriggeredRef.current) {
            autoSubmitTriggeredRef.current = true;
            executeSubmissionLifecycle('Deadline elapsed.', true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [attempt, remainingSeconds, executeSubmissionLifecycle]);



  // Record Proctoring Violation (Tab-switch detection)
  const triggerViolation = useCallback(async () => {
    if (!attempt || isTerminated || submitting) return;

    const now = Date.now();
    // Debounce 1.5 seconds to prevent double firing on blur + visibilitychange
    if (now - lastViolationTimeRef.current < 1500) return;
    lastViolationTimeRef.current = now;

    const episodeId = crypto.randomUUID();
    const activeQId = activeQuestionIdRef.current;
    try {
      const { data, error: err } = await assessmentService.recordViolation(
        attempt.id,
        episodeId,
        'TAB_SWITCH',
        activeQId
      );
      if (err) return;

      if (data?.terminated) {
        setIsTerminated(true);
        setStrikeCount(3);
        exitFullscreenSafely();
        setWarningModalMessage(
          'Three strikes exceeded! You have repeatedly switched tabs or lost window focus. Your assessment session has been terminated and finalized.'
        );
      } else if (data?.strike_count) {
        const newStrikes = data.strike_count;
        setStrikeCount(newStrikes);
        if (newStrikes === 1) {
          setWarningModalMessage(
            'Warning: Strike 1 of 3! A tab switch or focus loss was detected. Two more violations will terminate your examination session.'
          );
        } else if (newStrikes === 2) {
          setWarningModalMessage(
            'URGENT WARNING: Strike 2 of 3! This is your final warning. The next tab switch will automatically and permanently terminate your examination.'
          );
        }
      }
    } catch (err) {
      console.error('Failed to log violation:', err);
    }
  }, [attempt, isTerminated, submitting, exitFullscreenSafely]);

  // Register Visibility & Blur Listeners with 3-second grace window for non-hidden blur
  useEffect(() => {
    if (loading || isTerminated || !attempt) return;

    let blurGraceTimeout: ReturnType<typeof setTimeout> | null = null;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (blurGraceTimeout) {
          clearTimeout(blurGraceTimeout);
          blurGraceTimeout = null;
        }
        triggerViolation();
      }
    };

    const handleBlur = () => {
      // If document is already hidden, visibilitychange handles it immediately.
      // If document is still visible (OS notification, permission modal, password manager overlay),
      // provide a 3-second recovery window before issuing an authoritative violation strike.
      if (!document.hidden) {
        if (blurGraceTimeout) clearTimeout(blurGraceTimeout);
        blurGraceTimeout = setTimeout(() => {
          blurGraceTimeout = null;
          if (typeof document !== 'undefined' && !document.hasFocus()) {
            triggerViolation();
          }
        }, 3000);
      }
    };

    const handleFocus = () => {
      if (blurGraceTimeout) {
        clearTimeout(blurGraceTimeout);
        blurGraceTimeout = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      if (blurGraceTimeout) clearTimeout(blurGraceTimeout);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [loading, isTerminated, attempt, triggerViolation]);

  // Prevent accidental tab closure if autosave or submission is in-flight or unacknowledged
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isTerminated || submissionPhase === 'SAVED') return;
      if (
        saveStatus === 'SAVING' ||
        saveStatus === 'ERROR' ||
        submissionPhase === 'SUBMITTING' ||
        submissionPhase === 'VERIFYING'
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isTerminated, submissionPhase, saveStatus]);

  // Answer Selection with Durable Local Persistence & Debounced Autosave
  const handleSelectAnswer = async (selectedOptionId?: string | null, selectedBoolean?: boolean | null) => {
    if (!attempt || questions.length === 0 || isTerminated || submissionPhase === 'SUBMITTING' || submissionPhase === 'VERIFYING') return;
    const currentQ = questions[currentIndex];
    if (!currentQ) return;

    // Strict monotonic revision generation:
    // Takes Math.max(Date.now(), (highestKnown || 0) + 1) to guarantee strict monotonicity
    // across multiple tabs, page reloads, rapid clicks, and device switches.
    const nextRevision = await getNextRevision(
      attempt.id,
      currentQ.id,
      revisionMapRef.current[currentQ.id]
    );
    revisionMapRef.current[currentQ.id] = nextRevision;

    // Part H: Trigger random motivational cheer toast near bottom-right with 8-second cooldown
    const now = Date.now();
    if (now - lastQuoteTimeRef.current >= 8000) {
      lastQuoteTimeRef.current = now;
      const quote = LOCAL_MOTIVATIONAL_QUOTES[Math.floor(Math.random() * LOCAL_MOTIVATIONAL_QUOTES.length)];
      setActiveQuote(quote);
      if (quoteTimeoutRef.current) clearTimeout(quoteTimeoutRef.current);
      quoteTimeoutRef.current = setTimeout(() => {
        setActiveQuote(null);
      }, 4000);
    }

    // 1. Optimistic UI update
    setAnswersMap((prev) => ({
      ...prev,
      [currentQ.id]: { selectedOptionId, selectedBoolean },
    }));

    // 2. Persist locally to IndexedDB/localStorage immediately as LOCAL_PENDING
    try {
      await saveLocalAnswer({
        attemptId: attempt.id,
        questionId: currentQ.id,
        selectedOptionId: selectedOptionId || null,
        selectedBoolean: selectedBoolean !== undefined ? selectedBoolean : null,
        revision: nextRevision,
        status: 'LOCAL_PENDING',
      });
    } catch (storeErr) {
      console.warn('[AssessmentAttempt] Local answer save warning:', storeErr);
    }

    setSaveStatus('SAVING');

    // 3. Debounce server autosave (300ms) to coalesce rapid option toggling
    if (pendingDebounceTimersRef.current[currentQ.id]) {
      clearTimeout(pendingDebounceTimersRef.current[currentQ.id]);
    }

    pendingDebounceTimersRef.current[currentQ.id] = setTimeout(async () => {
      delete pendingDebounceTimersRef.current[currentQ.id];
      try {
        const { data, error: err } = await assessmentService.autosaveAnswer(
          attempt.id,
          currentQ.id,
          selectedOptionId,
          selectedBoolean,
          nextRevision
        );

        if (err) throw err;

        if (data?.status === 'EXPIRED' || data?.expired) {
          // Exam deadline elapsed during autosave
          if (revisionMapRef.current[currentQ.id] === nextRevision) {
            await markAnswerSyncError(attempt.id, currentQ.id, nextRevision, 'Deadline elapsed');
            setSaveStatus('ERROR');
          }
          exitFullscreenSafely();
          executeSubmissionLifecycle('Deadline expired during autosave', true);
          return;
        }

        if (data?.stale_rejected) {
          if (data.current_revision) {
            revisionMapRef.current[currentQ.id] = Math.max(
              revisionMapRef.current[currentQ.id] || 0,
              Number(data.current_revision)
            );
          }
          if (revisionMapRef.current[currentQ.id] === nextRevision) {
            await markAnswerSyncError(
              attempt.id,
              currentQ.id,
              nextRevision,
              'Stale revision rejected by server'
            );
            setSaveStatus('ERROR');
          }
          return;
        }

        if (!data?.success) {
          throw new Error(data?.message || 'Autosave rejected by server');
        }

        // Only mark SYNCED if verified successful and no newer revision was made while request was in-flight
        if (revisionMapRef.current[currentQ.id] === nextRevision) {
          await markAnswerSynced(attempt.id, currentQ.id, nextRevision);
          const stillPending = await getPendingAnswers(attempt.id);
          setSaveStatus(stillPending.length === 0 ? 'SAVED' : 'ERROR');
        }
      } catch (err: any) {
        console.error('Autosave failed:', err);
        if (revisionMapRef.current[currentQ.id] === nextRevision) {
          await markAnswerSyncError(attempt.id, currentQ.id, nextRevision, err.message || 'Sync error');
          setSaveStatus('ERROR');
        }
      }
    }, 300);
  };

  // Manual Voluntary Submission
  const handleManualSubmit = async () => {
    await executeSubmissionLifecycle('Manual voluntary submission', false);
  };

  // Manual Verification Probe for Recoverable Failure State
  const handleManualVerifyStatus = async () => {
    if (!attempt || !assessmentId) return;
    setSubmitting(true);
    try {
      const verify = await assessmentService.getMyAttempt(assessmentId);
      if (verify.data && verify.data.id === attempt.id && verify.data.status !== 'IN_PROGRESS') {
        setSubmissionPhase('SAVED');
        const remaining = await getPendingAnswers(attempt.id);
        if (remaining.length === 0) {
          await clearAttemptLocalAnswers(attempt.id);
        } else {
          console.warn(
            `[AssessmentAttempt] Preserving ${remaining.length} unacknowledged local answers after probe verification.`
          );
        }
        clearSubmissionIdempotencyKey(attempt.id);

        if (verify.data.status === 'SUBMITTED') {
          playRegistrationSuccessSound({ dedupeKey: `assessment-submit-${attempt.id}` });
          setShowFeedbackModal(true);
          setIsSubmitModalOpen(false);
        } else if (verify.data.status === 'TERMINATED') {
          setIsTerminated(true);
          setStrikeCount(3);
          setWarningModalMessage(
            'Your examination session has been terminated by the proctoring engine due to anti-cheat policy violations.'
          );
          setIsSubmitModalOpen(false);
        } else {
          setIsSubmitModalOpen(false);
          navigate(`/assessments/${assessmentId}/result`);
        }
        return;
      }
      setSubmissionErrorMessage(
        'Your examination is still marked In Progress on the server. Please click "Retry Submission" to synchronize answers and complete submission.'
      );
    } catch (probeErr: any) {
      setSubmissionErrorMessage(`Status verification probe failed: ${probeErr.message || 'Server unreachable'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Part K: Post-submission Feedback Handlers
  const handleSendFeedback = async () => {
    if (!assessmentId || !attempt) {
      navigate(`/assessments/${assessmentId}/result`);
      return;
    }
    setSubmittingFeedback(true);
    setFeedbackError(null);
    try {
      const { error: fbErr } = await assessmentService.submitAssessmentFeedback({
        assessment_id: assessmentId,
        attempt_id: attempt.id,
        rating: feedbackRating,
        feedback_text: feedbackText.trim() || undefined,
      });
      if (fbErr) {
        console.warn('Feedback submission notice:', fbErr);
        setFeedbackError('Feedback could not be recorded. You may retry or skip to view results.');
        return;
      }
      navigate(`/assessments/${assessmentId}/result`);
    } catch (err: any) {
      setFeedbackError(err.message || 'Feedback could not be recorded. You may retry or skip.');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleSkipFeedback = () => {
    navigate(`/assessments/${assessmentId}/result`);
  };

  const formatClock = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 flex flex-col items-center justify-center p-4 text-white">
        <div className="animate-spin rounded-full h-10 w-10 border-3 border-kits-red border-t-transparent" />
        <p className="mt-4 text-xs font-semibold text-gray-400 uppercase tracking-widest">
          Loading Examination Cockpit...
        </p>
      </div>
    );
  }

  if (error || !assessment || !attempt || questions.length === 0) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <AlertCircle className="w-12 h-12 text-red-500 mb-2" />
        <h2 className="text-lg font-bold text-gray-900">Session Error</h2>
        <p className="text-xs text-gray-500 mt-1">{error || 'No questions available.'}</p>
        <button
          onClick={() => navigate('/assessments')}
          className="mt-4 px-4 py-2 bg-kits-red text-white text-xs font-semibold rounded-xl"
        >
          Return to Assessments
        </button>
      </div>
    );
  }

  const currentQuestion = questions[currentIndex];
  const currentAnswer = answersMap[currentQuestion?.id];
  const answeredCount = Object.keys(answersMap).length;

  // Timer Color Classes
  const isTimeCritical = remainingSeconds <= 60;
  const isTimeWarning = remainingSeconds <= 300 && !isTimeCritical;

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col select-none">
      {/* Top Examination Cockpit Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30 px-4 sm:px-6 py-3 flex items-center justify-between shadow-sm">
        <div className="flex items-center space-x-3 truncate">
          <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
          <h1 className="text-sm sm:text-base font-bold text-gray-900 truncate">{assessment.title}</h1>
        </div>

        {/* Center / Right Telemetry */}
        <div className="flex items-center space-x-3 sm:space-x-6">
          {/* Device & Server Answer Synchronization Telemetry */}
          <div className="hidden sm:flex items-center text-xs">
            {saveStatus === 'SAVED' && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"
                title="Your answers are stored locally on this device and acknowledged by the assessment server"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Saved on device • Confirmed by server</span>
              </span>
            )}
            {saveStatus === 'SAVING' && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200"
                title="Your answer is safely stored on this device; currently synchronizing to the cloud"
              >
                <div className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
                <span>Saved on device • Syncing to cloud...</span>
              </span>
            )}
            {saveStatus === 'ERROR' && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300"
                title="Your answer is preserved on this device. Cloud synchronization was interrupted and will retry automatically"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Saved on device • Server sync interrupted</span>
              </span>
            )}
          </div>

          {/* Fullscreen Telemetry Status */}
          {isFullscreen ? (
            <span
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
              title="Browser fullscreen is active"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fullscreen</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={handleEnterFullscreen}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100 transition cursor-pointer"
              title="Click to enter browser fullscreen"
            >
              <Minimize2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Windowed Mode</span>
            </button>
          )}

          {/* Anti-Cheat Strikes */}
          <div
            className={`flex items-center space-x-1 px-2.5 py-1 rounded-xl text-xs font-bold ${
              strikeCount >= 2
                ? 'bg-red-100 text-red-800 border border-red-300'
                : strikeCount === 1
                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                : 'bg-gray-100 text-gray-600'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{strikeCount}/3 Strikes</span>
          </div>

          {/* Synchronized Server Countdown Clocks (Part J: Overall & Per-Question Timers) */}
          {/* Synchronized Server Countdown Clock (Single Overall Assessment Timer) */}
          <div className="flex items-center space-x-2">
            <div
              className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-xl font-mono text-xs sm:text-sm font-extrabold border shadow-xs transition-colors ${
                isTimeCritical
                  ? 'bg-red-600 text-white border-red-700 animate-pulse'
                  : isTimeWarning
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-gray-900 text-white border-gray-950'
              }`}
              title="Overall Examination Time Remaining"
            >
              <Clock className="w-4 h-4 text-white" />
              <span className="text-[10px] uppercase font-sans font-black opacity-80 hidden sm:inline">Time Left:</span>
              <span>{formatClock(remainingSeconds)}</span>
            </div>
          </div>

          {/* Submit Button */}
          <button
            onClick={() => setIsSubmitModalOpen(true)}
            className="px-3.5 py-1.5 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center space-x-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Submit Exam</span>
          </button>
        </div>
      </header>

      {/* Authoritative Server Clock Low-Time Reminders */}
      {isTimeCritical ? (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-center text-xs font-bold text-red-800 flex items-center justify-center space-x-2 animate-pulse motion-reduce:animate-none">
          <Clock className="w-4 h-4 text-[#C8102E] flex-shrink-0" />
          <span>Final minute! Complete your active answer and prepare for submission.</span>
        </div>
      ) : isTimeWarning ? (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-bold text-amber-800 flex items-center justify-center space-x-2">
          <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span>Authoritative server clock: 5 minutes remaining. Review any unattempted questions.</span>
        </div>
      ) : null}

      {/* Non-Blocking Fullscreen Notice (shown when fullscreen is inactive, non-blocking) */}
      {!isFullscreen && (
        <div className="bg-amber-50/95 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between text-xs text-amber-900 shadow-2xs">
          <div className="flex items-center space-x-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="truncate">
              <strong>Notice:</strong> Fullscreen mode is not active. Your examination continues normally. For an optimal, proctored focus mode, you may enter fullscreen.
            </span>
          </div>
          <button
            type="button"
            onClick={handleEnterFullscreen}
            className="ml-3 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition shrink-0 cursor-pointer text-[11px] shadow-sm flex items-center gap-1.5"
            title="Click to enter browser fullscreen"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Enter Fullscreen</span>
          </button>
        </div>
      )}

      {/* Submission Phase Recovery / Status Banner */}
      {submissionPhase === 'FAILED_RECOVERABLE' && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-3 sm:px-6 shadow-sm">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-3">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-red-900">Submission Response Interrupted</h4>
                <p className="text-xs text-red-700 mt-0.5">{submissionErrorMessage}</p>
              </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0">
              <button
                type="button"
                onClick={handleManualVerifyStatus}
                disabled={submitting}
                className="px-3.5 py-1.5 bg-white border border-red-300 hover:bg-red-50 text-red-700 text-xs font-bold rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Verify Status'}
              </button>
              <button
                type="button"
                onClick={() => executeSubmissionLifecycle('Retry after interrupted response', false)}
                disabled={submitting}
                className="px-3.5 py-1.5 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
              >
                Retry Submission
              </button>
            </div>
          </div>
        </div>
      )}
      {(submissionPhase === 'SUBMITTING' || submissionPhase === 'VERIFYING' || submissionPhase === 'RETRY_PENDING') && (
        <div className="bg-blue-50 border-b border-blue-200 px-4 py-2.5 sm:px-6 shadow-sm">
          <div className="max-w-7xl mx-auto flex items-center justify-between text-xs text-blue-900 font-semibold">
            <div className="flex items-center space-x-2">
              <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <span>
                {submissionPhase === 'VERIFYING'
                  ? 'Verifying server submission status...'
                  : submissionPhase === 'RETRY_PENDING'
                  ? 'High concurrency detected. Backing off before safe retry...'
                  : 'Synchronizing answers and finalizing submission...'}
              </span>
            </div>
            <span className="text-[11px] text-blue-700 font-mono">Do not close window</span>
          </div>
        </div>
      )}

      {/* Main Body */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left Column: Question Card (3 columns) */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 sm:p-8 space-y-6">
            {/* Question Meta */}
            <div className="flex justify-between items-center text-xs text-gray-500 border-b border-gray-100 pb-4">
              <div className="flex items-center space-x-2.5">
                <span className="font-bold text-gray-900 text-sm">
                  Question {currentIndex + 1} of {questions.length}
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                {currentQuestion.points} Points
              </span>
            </div>

            {/* Prompt */}
            <div className="text-base sm:text-lg font-bold text-gray-900 leading-relaxed whitespace-pre-wrap">
              {currentQuestion.question_text}
            </div>


            {/* MCQ Options */}
            {currentQuestion.question_type === 'MCQ' && (
              <div className="space-y-3 pt-2">
                {currentQuestion.options?.map((opt, oIdx) => {
                  const isSelected = currentAnswer?.selectedOptionId === opt.id;
                  return (
                    <label
                      key={opt.id}
                      onClick={() => handleSelectAnswer(opt.id, null)}
                      className={`flex items-center space-x-3 p-4 rounded-2xl border-2 transition cursor-pointer ${
                        isSelected
                          ? 'bg-kits-red/5 border-kits-red text-gray-900 font-semibold shadow-sm'
                          : 'bg-white border-gray-200 hover:border-gray-300 text-gray-700'
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center font-bold text-xs ${
                          isSelected
                            ? 'border-kits-red bg-kits-red text-white'
                            : 'border-gray-300 text-gray-500'
                        }`}
                      >
                        {String.fromCharCode(65 + oIdx)}
                      </div>
                      <span className="text-sm flex-1">{opt.option_text}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* True / False Options */}
            {currentQuestion.question_type === 'TRUE_FALSE' && (
              <div className="grid grid-cols-2 gap-4 pt-4">
                <button
                  type="button"
                  onClick={() => handleSelectAnswer(null, true)}
                  className={`py-5 rounded-2xl border-2 font-bold text-sm transition ${
                    currentAnswer?.selectedBoolean === true
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-md'
                      : 'bg-white border-gray-200 hover:border-gray-300 text-gray-800'
                  }`}
                >
                  TRUE
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectAnswer(null, false)}
                  className={`py-5 rounded-2xl border-2 font-bold text-sm transition ${
                    currentAnswer?.selectedBoolean === false
                      ? 'bg-red-600 text-white border-red-700 shadow-md'
                      : 'bg-white border-gray-200 hover:border-gray-300 text-gray-800'
                  }`}
                >
                  FALSE
                </button>
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="flex justify-between items-center pt-6 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                disabled={currentIndex === 0}
                className="inline-flex items-center px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Previous
              </button>

              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))}
                disabled={currentIndex === questions.length - 1}
                className="inline-flex items-center px-5 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-xl transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next <ChevronRight className="w-4 h-4 ml-1" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Question Navigator Grid (1 column) */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-600">
                Question Palette
              </h3>
              <span className="text-xs font-bold text-kits-red">
                {answeredCount} / {questions.length} Answered
              </span>
            </div>

            {/* Grid of question buttons */}
            <div className="grid grid-cols-5 gap-2 max-h-72 overflow-y-auto p-1">
              {questions.map((q, idx) => {
                const isAnswered = Boolean(answersMap[q.id]);
                const isCurrent = currentIndex === idx;

                return (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-9 rounded-xl font-mono text-xs font-bold transition flex items-center justify-center border ${
                      isCurrent
                        ? 'border-kits-red bg-kits-red text-white shadow-sm ring-2 ring-kits-red/20'
                        : isAnswered
                        ? 'border-gray-900 bg-gray-900 text-white'
                        : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="text-[11px] text-gray-500 space-y-1.5 pt-3 border-t border-gray-100">
              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-full bg-kits-red" />
                <span>Current Question</span>
              </div>
              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-full bg-gray-900" />
                <span>Answered</span>
              </div>
              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-full bg-gray-100 border border-gray-300" />
                <span>Unattempted</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Warning Modal (Strikes 1, 2, or 3) */}
      {warningModalMessage && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <h3 className="text-lg font-extrabold text-gray-900">
              {isTerminated ? 'Assessment Session Terminated' : `Proctoring Warning (Strike ${strikeCount} of 3)`}
            </h3>

            <p className="text-xs text-gray-600 leading-relaxed">{warningModalMessage}</p>

            <div className="pt-2">
              {isTerminated ? (
                <button
                  type="button"
                  onClick={() => navigate(`/assessments/${assessmentId}/result`)}
                  className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition"
                >
                  Proceed to Finalized Results
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setWarningModalMessage(null)}
                  className="w-full py-2.5 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold rounded-xl shadow-md transition"
                >
                  I Understand — Return to Exam
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Submission Confirmation Modal */}
      {isSubmitModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-gray-900">Submit Your Examination?</h3>
            <p className="text-xs text-gray-600">
              You have answered <strong>{answeredCount}</strong> out of{' '}
              <strong>{questions.length}</strong> questions.
            </p>

            {answeredCount < questions.length && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>
                  You have {questions.length - answeredCount} unattempted questions remaining.
                </span>
              </div>
            )}

            <p className="text-xs text-gray-500">
              Once submitted, your session will be locked, scored on the server, and entered into the leaderboard.
            </p>

            <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsSubmitModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition"
              >
                Continue Working
              </button>
              <button
                type="button"
                onClick={handleManualSubmit}
                disabled={submitting}
                className="px-5 py-2 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl shadow-sm transition disabled:opacity-50"
              >
                {submitting ? 'Finalizing...' : 'Yes, Submit Final Exam'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Part H: Non-blocking motivational quote toast near bottom-right of viewport */}
      {activeQuote && (
        <div 
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 max-w-xs sm:max-w-sm bg-white/95 backdrop-blur-md border border-blue-200/90 shadow-xl rounded-2xl p-3.5 flex items-start justify-between gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:transition-none pointer-events-auto"
        >
          <div className="flex items-start gap-2.5">
            <div className="p-1.5 rounded-xl bg-blue-50 text-kits-blue shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4 text-kits-red" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-kits-blue block">
                Motivational Cheer
              </span>
              <p className="text-xs font-semibold text-gray-800 leading-snug mt-0.5">
                {activeQuote}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveQuote(null)}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition shrink-0 cursor-pointer"
            aria-label="Dismiss motivational message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Part K: Optional Post-Submission Feedback Modal */}
      {showFeedbackModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="flex items-center space-x-3">
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-gray-900">
                  Assessment Submitted!
                </h3>
                <p className="text-xs text-gray-500">
                  Your answers have been finalized and recorded securely.
                </p>
              </div>
            </div>

            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 block">
                  How was your examination experience? (Optional)
                </label>
                <div className="flex items-center space-x-2 pt-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setFeedbackRating(star)}
                      className="p-1 text-amber-400 hover:scale-110 transition cursor-pointer"
                    >
                      <Star
                        className={`w-6 h-6 ${
                          star <= feedbackRating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="text-xs font-bold text-gray-600 ml-2">
                    {feedbackRating === 5 ? 'Excellent' : feedbackRating === 4 ? 'Good' : feedbackRating === 3 ? 'Average' : 'Needs Work'}
                  </span>
                </div>
              </div>

              <div className="space-y-1 pt-2">
                <label className="text-xs font-bold text-gray-700 block">
                  Additional comments or suggestions (Optional)
                </label>
                <textarea
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Share feedback on difficulty, question clarity, or the testing platform..."
                  rows={3}
                  className="w-full p-3 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-kits-blue resize-none"
                />
              </div>
            </div>

            {feedbackError && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <p className="flex-1">{feedbackError}</p>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-between items-center gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={handleSkipFeedback}
                className="w-full sm:w-auto px-4 py-2.5 text-xs font-bold text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition cursor-pointer text-center"
              >
                Skip for Now
              </button>

              <button
                type="button"
                onClick={handleSendFeedback}
                disabled={submittingFeedback}
                className="w-full sm:w-auto px-5 py-2.5 bg-kits-red hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer text-center"
              >
                {submittingFeedback ? 'Submitting...' : 'Submit Feedback'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default AssessmentAttempt;
