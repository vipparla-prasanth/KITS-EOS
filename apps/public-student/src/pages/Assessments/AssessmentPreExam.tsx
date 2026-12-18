import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Play,
  RotateCcw,
  Trophy,
  Sparkles,
  GraduationCap,
  Building2,
  UserCheck,
  LogIn,
  Globe,
  ShieldCheck,
  KeyRound,
  UserPlus,
  Clock,
} from 'lucide-react';
import {
  assessmentService,
  getRotatingAssessmentMessage,
  checkAssessmentEligibility,
  formatTargetAudience,
  ALL_YEARS_OPTION,
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  ASSESSMENT_DEPARTMENTS,
  mapAssessmentDepartmentToCanonical,
  normalizeGuestValidationMode,
  resolveEffectiveGuestFields,
  handleUppercaseInputChange,
  isAssessmentClosedOrPastDeadline,
  getAuthoritativeNow,
  syncServerTimeOffset,
  type Assessment,
  type AssessmentAttempt,
} from '@kits-eos/shared';
import { useAuth } from '../../context/AuthContext';
import {
  GUEST_SECTION_OPTIONS,
  GUEST_YEAR_OPTIONS,
  getOrCreateGuestDeviceId,
  deriveInitialGuestFormDefaults,
  validateGuestPreExamInputs,
  buildGuestAttemptPayload,
  getGuestCandidateSession,
  saveGuestCandidateSession,
  getGuestActiveRollNumber,
  clearGuestCandidateSession,
} from '../../utils/guestExamHelpers';

export function AssessmentPreExam() {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const navigate = useNavigate();
  const { profile, user } = useAuth();

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [existingAttempt, setExistingAttempt] = useState<AssessmentAttempt | null>(null);
  const [devicePreviousAttempt, setDevicePreviousAttempt] = useState<AssessmentAttempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Private Benchmark Access Key Isolation (Strict In-Memory State Only; Never persisted in localStorage or URL)
  const [accessKey, setAccessKey] = useState<string>('');
  const [isLockedBenchmark, setIsLockedBenchmark] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  // Guest Identity Form State (dynamically required per Admin configuration)
  const [guestFullName, setGuestFullName] = useState('');
  const [guestRollNumber, setGuestRollNumber] = useState('');
  const [guestDepartment, setGuestDepartment] = useState('');
  const [guestAcademicYear, setGuestAcademicYear] = useState('');
  const [guestSection, setGuestSection] = useState('');
  const [guestRecoveryToken, setGuestRecoveryToken] = useState('');

  // Mandatory 2-minute (120 seconds) rules countdown anchored in sessionStorage
  const [countdownSeconds, setCountdownSeconds] = useState(120);
  const [hasAgreed, setHasAgreed] = useState(false);

  async function loadAssessmentData(keyOverride?: string) {
    if (!assessmentId) return;
    const effectiveKey = (keyOverride !== undefined ? keyOverride : accessKey).trim();
    if (keyOverride !== undefined) {
      setUnlocking(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [asmRes, serverTimeRes] = await Promise.all([
        assessmentService.getStudentAssessmentById(assessmentId, effectiveKey || undefined),
        assessmentService.getServerTime(),
      ]);

      if (serverTimeRes?.data) {
        syncServerTimeOffset(serverTimeRes.data);
      }

      if (asmRes.error) {
        if (!effectiveKey) {
          setIsLockedBenchmark(true);
          setLoading(false);
          setUnlocking(false);
          return;
        }
        throw asmRes.error;
      }

      setIsLockedBenchmark(false);
      setAssessment(asmRes.data);
      if (keyOverride) {
        setAccessKey(keyOverride.trim());
      }

      // Pre-fill ONLY explicitly restricted cohort defaults (unrestricted stays blank until chosen)
      const defaults = deriveInitialGuestFormDefaults(asmRes.data);
      setGuestAcademicYear(defaults.academicYear);
      setGuestDepartment(defaults.department);
      setGuestSection(defaults.section);

      if (asmRes.data?.access_mode === 'GUEST') {
        const activeRoll = getGuestActiveRollNumber(assessmentId);
        const activeToken = getGuestCandidateSession(assessmentId, activeRoll);
        if (activeToken) {
          const guestState = await assessmentService.guestGetAttemptState(assessmentId, activeToken);
          if (guestState.data) {
            setDevicePreviousAttempt(guestState.data);
            // If attempt is currently IN_PROGRESS, allow immediate resumption (Case B)
            if (guestState.data.status === 'IN_PROGRESS') {
              setExistingAttempt(guestState.data);
              setGuestFullName(guestState.data.guest_full_name || '');
              setGuestRollNumber(guestState.data.guest_roll_number || activeRoll || '');
            }
          } else if (!guestState.error) {
            clearGuestCandidateSession(assessmentId);
          }
        }
      } else {
        // AUTHENTICATED mode: only check attempt if logged in
        if (user) {
          const attRes = await assessmentService.getMyAttempt(assessmentId);
          if (attRes.data) {
            setExistingAttempt(attRes.data);
          }
        }
      }
    } catch (err: any) {
      console.error('Failed to load assessment pre-exam room:', err);
      setError(err.message || 'Unable to load examination details.');
    } finally {
      setLoading(false);
      setUnlocking(false);
    }
  }

  useEffect(() => {
    loadAssessmentData();
  }, [assessmentId, user]);

  // 120-second countdown timer effect anchored to sessionStorage
  useEffect(() => {
    if (existingAttempt || !assessmentId) return; // If attempt already exists, countdown not needed

    const storageKey = `kits_eos_preexam_countdown_${assessmentId}`;
    let startTimeStr = sessionStorage.getItem(storageKey);
    let startTimestamp = startTimeStr ? parseInt(startTimeStr, 10) : null;
    if (!startTimestamp || isNaN(startTimestamp)) {
      startTimestamp = Date.now();
      sessionStorage.setItem(storageKey, startTimestamp.toString());
    }

    const computeRemaining = () => {
      const elapsedSec = Math.floor((Date.now() - (startTimestamp as number)) / 1000);
      return Math.max(0, 120 - elapsedSec);
    };

    const initialSec = computeRemaining();
    setCountdownSeconds(initialSec);

    if (initialSec <= 0) return;

    const interval = setInterval(() => {
      const remaining = computeRemaining();
      setCountdownSeconds(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [existingAttempt, assessmentId]);

  const requestFullscreen = async () => {
    try {
      if (document.documentElement && !document.fullscreenElement) {
        if (typeof document.documentElement.requestFullscreen === 'function') {
          await document.documentElement.requestFullscreen().catch((fsErr) => {
            console.warn('Browser fullscreen request rejected or not permitted:', fsErr);
          });
        } else if (typeof (document.documentElement as any).webkitRequestFullscreen === 'function') {
          await (document.documentElement as any).webkitRequestFullscreen();
        } else if (typeof (document.documentElement as any).msRequestFullscreen === 'function') {
          await (document.documentElement as any).msRequestFullscreen();
        }
      }
    } catch (fsErr) {
      console.warn('Fullscreen entry unhandled or unavailable:', fsErr);
    }
  };

  const handleRollNumberChange = (rawRoll: string) => {
    const clean = rawRoll.toUpperCase();
    setGuestRollNumber(clean);
    // If entered roll matches the completed attempt on this device, activate Case C completion view
    if (devicePreviousAttempt && devicePreviousAttempt.guest_roll_number?.toUpperCase() === clean) {
      setExistingAttempt(devicePreviousAttempt);
      if (!guestFullName && devicePreviousAttempt.guest_full_name) {
        setGuestFullName(devicePreviousAttempt.guest_full_name);
      }
    } else if (existingAttempt && existingAttempt.guest_roll_number?.toUpperCase() !== clean) {
      // Switched away to a new roll number (Case A or Case D)
      setExistingAttempt(null);
    }
  };

  const handleStartOrResume = async () => {
    if (!assessmentId || !assessment) return;

    // Check Authenticated Eligibility if in AUTHENTICATED mode
    if (assessment.access_mode !== 'GUEST') {
      const eligibility = checkAssessmentEligibility(profile, assessment);
      if (!existingAttempt && !eligibility.eligible) {
        setError(eligibility.reason || 'You are not eligible to attempt this assessment.');
        return;
      }
    }

    setStarting(true);
    setError(null);

    // 1. Request browser fullscreen directly as part of this user click interaction
    await requestFullscreen();

    // 2. Start or resume attempt based on access mode
    try {
      if (assessment.access_mode === 'GUEST') {
        const cleanRoll = guestRollNumber.trim().toUpperCase();
        const candidateToken = cleanRoll ? getGuestCandidateSession(assessmentId, cleanRoll) : null;

        if (existingAttempt && existingAttempt.status === 'IN_PROGRESS' && candidateToken) {
          saveGuestCandidateSession(assessmentId, cleanRoll, candidateToken);
          navigate(`/assessments/${assessmentId}/attempt`);
          return;
        }

        const guestValues = {
          fullName: guestFullName,
          rollNumber: guestRollNumber,
          academicYear: guestAcademicYear,
          department: guestDepartment,
          section: guestSection,
          recoveryToken: guestRecoveryToken,
        };
        const validation = validateGuestPreExamInputs(assessment, guestValues);
        if (!validation.valid) {
          setError(validation.message || 'Please provide the required participant details to proceed.');
          setStarting(false);
          return;
        }

        const deviceId = getOrCreateGuestDeviceId();
        const payload = buildGuestAttemptPayload({
          assessmentId,
          assessment,
          values: guestValues,
          existingSessionToken: candidateToken,
          candidateRollForExistingToken: cleanRoll,
          deviceId,
          accessKey: accessKey || undefined,
        });

        const { data, error: err } = await assessmentService.guestValidateAndStartOrResumeAttempt(payload);

        if (err) {
          // If already finalized, show Case C completion panel
          if (err.message && (err.message.includes('already finalized') || err.message.includes('Multiple submissions'))) {
            setError(err.message);
            if (candidateToken) {
              const st = await assessmentService.guestGetAttemptState(assessmentId, candidateToken);
              if (st.data) setExistingAttempt(st.data);
            }
            setStarting(false);
            return;
          }
          throw err;
        }

        if (data?.success && data?.session_token) {
          saveGuestCandidateSession(assessmentId, cleanRoll, data.session_token);
          setAccessKey(''); // Zero out memory
          navigate(`/assessments/${assessmentId}/attempt`);
        } else {
          throw new Error('Unable to initialize guest examination session.');
        }
      } else {
        // Authenticated Mode
        const { data, error: err } = await assessmentService.startOrResumeAttempt(assessmentId);
        if (err) throw err;
        if (data?.success) {
          navigate(`/assessments/${assessmentId}/attempt`);
        } else {
          throw new Error('Unable to initialize examination session.');
        }
      }
    } catch (err: any) {
      console.error('Start failed:', err);
      setError(err.message || 'Failed to start examination.');
      setStarting(false);
    }
  };

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleStartNewCandidateSession = () => {
    if (assessmentId) {
      clearGuestCandidateSession(assessmentId, guestRollNumber);
    }
    setExistingAttempt(null);
    setDevicePreviousAttempt(null);
    setGuestRecoveryToken('');
    setGuestFullName('');
    setGuestRollNumber('');
    const defaults = deriveInitialGuestFormDefaults(assessment);
    setGuestAcademicYear(defaults.academicYear);
    setGuestDepartment(defaults.department);
    setGuestSection(defaults.section);
    setHasAgreed(false);
    setCountdownSeconds(120);
    setError(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4 font-sans" role="status" aria-busy="true">
        <div className="max-w-xl w-full bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-md space-y-6 motion-safe:animate-pulse">
          <div className="flex items-center gap-3 border-b border-gray-100 pb-4">
            <div className="h-10 w-10 rounded-xl bg-gray-200" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3 w-24 bg-red-100 rounded" />
              <div className="h-5 w-48 bg-gray-200 rounded-md" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 bg-gray-50 rounded-2xl space-y-1">
              <div className="h-2.5 w-12 bg-gray-200 rounded" />
              <div className="h-5 w-16 bg-gray-300 rounded" />
            </div>
            <div className="p-3 bg-gray-50 rounded-2xl space-y-1">
              <div className="h-2.5 w-12 bg-gray-200 rounded" />
              <div className="h-5 w-16 bg-gray-300 rounded" />
            </div>
            <div className="p-3 bg-gray-50 rounded-2xl space-y-1">
              <div className="h-2.5 w-12 bg-gray-200 rounded" />
              <div className="h-5 w-16 bg-gray-300 rounded" />
            </div>
          </div>

          <div className="p-4 bg-gray-50 rounded-2xl space-y-2">
            <div className="h-3.5 w-32 bg-gray-200 rounded" />
            <div className="h-3 w-full bg-gray-100 rounded" />
            <div className="h-3 w-4/5 bg-gray-100 rounded" />
          </div>

          <div className="space-y-3 pt-2">
            <div className="h-11 w-full bg-gray-100 rounded-xl" />
            <div className="h-11 w-full bg-red-100 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (isLockedBenchmark || !assessment) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl shadow-sm p-6 sm:p-8">
          <div className="flex items-center space-x-3 mb-4">
            <div className="p-2.5 bg-amber-50 rounded-lg text-amber-600">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Restricted Examination Access</h2>
              <p className="text-xs text-gray-500">Benchmark Security Isolation Active</p>
            </div>
          </div>
          <p className="text-xs text-gray-600 mb-4 leading-relaxed">
            This examination is isolated for verified performance testing. Please enter the authorized access credential to unlock this session.
          </p>
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadAssessmentData(accessKey);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Access Credential Key
              </label>
              <input
                type="text"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                placeholder="Enter private access key"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-kits-red focus:border-transparent outline-none font-mono"
                required
              />
            </div>
            <button
              type="submit"
              disabled={unlocking || !accessKey.trim()}
              className="w-full py-2.5 px-4 bg-kits-red hover:bg-red-700 disabled:bg-gray-300 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center space-x-2"
            >
              {unlocking ? (
                <span>Unlocking...</span>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Unlock Examination</span>
                </>
              )}
            </button>
          </form>
          <div className="mt-4 pt-4 border-t border-gray-100 text-center">
            <Link
              to="/assessments"
              className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-gray-700"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Return to Assessments
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // If already completed/submitted
  const isFinalized = existingAttempt && existingAttempt.status !== 'IN_PROGRESS';
  const isClosedOrPast = isAssessmentClosedOrPastDeadline(assessment, getAuthoritativeNow());
  const eligibility = checkAssessmentEligibility(profile, assessment);
  const guestValidationMode = normalizeGuestValidationMode(assessment.guest_validation_mode);
  const isOpenGuest = guestValidationMode === 'OPEN_GUEST';
  const effectiveGuestFields =
    assessment.access_mode === 'GUEST' ? resolveEffectiveGuestFields(assessment) : [];
  const needGuestFullName = effectiveGuestFields.includes('full_name');
  const needGuestRollNumber = effectiveGuestFields.includes('roll_number');
  const needGuestAcademicYear = effectiveGuestFields.includes('academic_year');
  const needGuestDepartment = effectiveGuestFields.includes('department');
  const needGuestSection = effectiveGuestFields.includes('section');
  const guestFormValues = {
    fullName: guestFullName,
    rollNumber: guestRollNumber,
    academicYear: guestAcademicYear,
    department: guestDepartment,
    section: guestSection,
    recoveryToken: guestRecoveryToken,
  };
  const guestValidation =
    assessment.access_mode === 'GUEST'
      ? validateGuestPreExamInputs(assessment, guestFormValues)
      : { valid: true, missingFields: [], message: null };
  const restrictedSectionsList =
    Array.isArray(assessment.eligible_sections) && assessment.eligible_sections.length > 0
      ? assessment.eligible_sections
      : assessment.eligible_section && assessment.eligible_section !== ALL_SECTIONS_OPTION
        ? assessment.eligible_section.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
  const targetAudience = formatTargetAudience(assessment);

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Back Link */}
        <Link
          to="/assessments"
          className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-gray-800 transition"
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to Assessment Directory
        </Link>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Card */}
        <div className="bg-white rounded-3xl border border-gray-200/90 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                Official Evaluation
              </span>
              {assessment.access_mode === 'GUEST' ? (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                  <Globe className="w-3 h-3" />{' '}
                  {isOpenGuest ? 'Guest / Public • Open Access' : 'Guest / Public • Roster-Validated'}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> Authenticated
                </span>
              )}
              {assessment.include_in_global_leaderboard && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 flex items-center">
                  <Trophy className="w-3 h-3 mr-1" /> Global Leaderboard
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
              {assessment.title}
            </h1>
            <p className="text-xs text-gray-500">{assessment.description || 'Institutional examination.'}</p>
          </div>

          {/* Organizing Authority Card */}
          {assessment.conducted_by && (
            <div className="flex items-center gap-3.5 p-3.5 sm:p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
              <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/90 flex items-center justify-center flex-shrink-0 text-slate-700 shadow-2xs">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Organizing Authority
                </span>
                <p className="text-sm font-bold text-gray-900 break-words leading-tight mt-0.5">
                  {assessment.conducted_by}
                </p>
              </div>
            </div>
          )}

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-gray-50 p-4 rounded-2xl border border-gray-100 text-xs">
            <div>
              <span className="text-gray-400 font-medium">Allocated Duration:</span>
              <p className="font-bold text-gray-900 text-sm">{assessment.duration_minutes} Mins</p>
            </div>
            <div>
              <span className="text-gray-400 font-medium">Questions:</span>
              <p className="font-bold text-gray-900 text-sm">{assessment.total_questions_count} Total</p>
            </div>
            <div>
              <span className="text-gray-400 font-medium">Passing Score:</span>
              <p className="font-bold text-gray-900 text-sm">{assessment.passing_percentage}%</p>
            </div>
            <div>
              <span className="text-gray-400 font-medium">Scheduled Start:</span>
              <p className="font-bold text-gray-900 text-sm">
                {assessment.start_time
                  ? new Date(assessment.start_time).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Immediate'}
              </p>
            </div>
            <div>
              <span className="text-gray-400 font-medium">Closing Deadline:</span>
              <p className="font-bold text-gray-900 text-sm">
                {assessment.end_time
                  ? new Date(assessment.end_time).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Open'}
              </p>
            </div>
          </div>

          {/* Dedicated Target Audience & Eligibility Card */}
          <div className="p-4 sm:p-5 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2 text-slate-700">
                <GraduationCap className="w-4 h-4 text-[#003366]" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Target Audience & Cohort Eligibility
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-full border border-slate-200">
                {targetAudience.fullLabel}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Academic Year
                </span>
                <p className="text-sm font-bold text-gray-900 mt-1">
                  {targetAudience.yearText}
                </p>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Department
                </span>
                <p className="text-sm font-bold text-gray-900 mt-1">
                  {targetAudience.departmentText}
                </p>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Eligible Section
                </span>
                <p className="text-sm font-bold text-gray-900 mt-1">
                  {targetAudience.sectionText}
                </p>
              </div>
            </div>
          </div>

          {/* Ineligibility Alert for Authenticated Students */}
          {!existingAttempt && assessment.access_mode !== 'GUEST' && user && !eligibility.eligible && (
            <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl space-y-3">
              <div className="flex items-center space-x-2 text-amber-900">
                <AlertCircle className="w-5 h-5 flex-shrink-0 text-amber-600" />
                <h4 className="text-sm font-bold">
                  {eligibility.incompleteProfile ? 'Student Profile Incomplete' : 'Cohort Eligibility Restriction'}
                </h4>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                {eligibility.reason}
              </p>
              <div className="bg-white/80 p-3 rounded-xl border border-amber-100 text-xs space-y-1">
                <div>
                  <strong>Required Cohort:</strong> {formatTargetAudience(assessment).fullLabel}
                </div>
                <div><strong>Your Profile:</strong> {eligibility.studentYear || 'Year not set'} • {eligibility.studentDept || 'Dept not set'} • Section {eligibility.studentSection || 'Not set'}</div>
              </div>
              {eligibility.incompleteProfile && (
                <div className="pt-1">
                  <Link
                    to="/profile"
                    className="inline-flex items-center px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-xl shadow-xs transition"
                  >
                    Complete Profile Information
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Student Sign-In Prompt for Authenticated Assessments */}
          {assessment.access_mode !== 'GUEST' && !user && (
            <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-4">
              <div className="w-12 h-12 bg-white rounded-2xl border border-slate-200 flex items-center justify-center mx-auto text-[#003366] shadow-2xs">
                <LogIn className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-gray-900">Student Sign-In Required</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  This examination is configured in Authenticated Mode. You must sign in with your student credentials to verify cohort eligibility and record your attempt.
                </p>
              </div>
              <Link
                to={`/auth?redirect=${encodeURIComponent(`/assessments/${assessmentId}`)}`}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#C8102E] hover:bg-[#A00D24] text-white text-xs font-bold rounded-xl shadow-md transition"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In to Continue</span>
              </Link>
            </div>
          )}

          {/* Previous Device Session Banner (Informative, non-blocking for subsequent candidates) */}
          {devicePreviousAttempt && !isFinalized && assessment.access_mode === 'GUEST' && (
            <div className="p-3.5 bg-blue-50/80 border border-blue-200/90 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900 shadow-2xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  Previous candidate on this device: <strong>{devicePreviousAttempt.guest_full_name || 'Candidate'}</strong> ({devicePreviousAttempt.guest_roll_number || 'Roll N/A'}) — <span className="uppercase font-semibold">{devicePreviousAttempt.status}</span> ({devicePreviousAttempt.score} pts).
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => navigate(`/assessments/${assessment.id}/result`)}
                  className="font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  View Previous Result
                </button>
                <span className="text-gray-300">•</span>
                <button
                  type="button"
                  onClick={() => setDevicePreviousAttempt(null)}
                  className="text-gray-500 hover:text-gray-700 font-medium cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Guest Candidate Details Card (Account-Free) */}
          {assessment.access_mode === 'GUEST' && !isFinalized && !isClosedOrPast && (
            <div className="p-5 sm:p-6 bg-white border border-gray-200 rounded-2xl shadow-2xs space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex items-center space-x-2.5 text-gray-900">
                  <div className="p-2 bg-red-50 text-[#C8102E] rounded-xl">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">
                      {isOpenGuest ? 'Participant Details' : 'Candidate Identity Verification'}
                    </h3>
                    <p className="text-[11px] text-gray-500">
                      {isOpenGuest
                        ? 'Open Guest Access • No institutional student account, registration, or roster verification required.'
                        : 'Guest / Public • Validated against the official institutional student roster (no login required).'}
                    </p>
                  </div>
                </div>
                {(guestFullName || guestRollNumber || guestDepartment || guestSection) && (
                  <button
                    type="button"
                    onClick={handleStartNewCandidateSession}
                    className="text-[11px] font-semibold text-gray-500 hover:text-[#C8102E] transition underline cursor-pointer"
                    title="Clear entered details"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {needGuestFullName && (
                  <div className={!needGuestRollNumber ? 'sm:col-span-2' : ''}>
                    <label className="block font-bold text-gray-700 mb-1">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isOpenGuest ? 'Enter your full name' : 'As registered in college roster'}
                      value={guestFullName}
                      onChange={(e) => handleUppercaseInputChange(e, setGuestFullName)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl uppercase focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden text-xs font-medium"
                    />
                  </div>
                )}

                {needGuestRollNumber && (
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isOpenGuest ? 'Roll Number / Participant ID' : 'Institutional Roll Number'}{' '}
                      <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isOpenGuest ? 'e.g. 22KD1A0501 or participant code' : 'e.g. 22KD1A0501'}
                      value={guestRollNumber}
                      onChange={(e) => handleUppercaseInputChange(e, handleRollNumberChange)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden text-xs font-semibold"
                    />
                  </div>
                )}

                {needGuestDepartment && (
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      Department / Branch <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={guestDepartment}
                      onChange={(e) => setGuestDepartment(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden text-xs font-medium"
                    >
                      <option value="">Select Department...</option>
                      {ASSESSMENT_DEPARTMENTS.map((dept) => (
                        <option key={dept} value={mapAssessmentDepartmentToCanonical(dept) || dept}>
                          {dept}
                        </option>
                      ))}
                    </select>
                    {assessment.eligible_department &&
                      assessment.eligible_department !== ALL_DEPARTMENTS_OPTION && (
                        <p className="text-[10px] text-gray-400 mt-1">
                          Eligible department: {assessment.eligible_department}
                        </p>
                      )}
                  </div>
                )}

                {(needGuestAcademicYear || needGuestSection) && (
                  <div className={`grid gap-3 ${needGuestAcademicYear && needGuestSection ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {needGuestAcademicYear && (
                      <div>
                        <label className="block font-bold text-gray-700 mb-1">
                          Year <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={guestAcademicYear}
                          onChange={(e) => setGuestAcademicYear(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden text-xs font-medium"
                        >
                          <option value="">Select Year...</option>
                          {GUEST_YEAR_OPTIONS.map((y) => (
                            <option key={y} value={y}>{y}{y === '1' ? 'st' : y === '2' ? 'nd' : y === '3' ? 'rd' : 'th'} Year</option>
                          ))}
                        </select>
                        {assessment.eligible_year &&
                          assessment.eligible_year !== ALL_YEARS_OPTION && (
                            <p className="text-[10px] text-gray-400 mt-1">
                              Eligible year: {assessment.eligible_year}
                            </p>
                          )}
                      </div>
                    )}
                    {needGuestSection && (
                      <div>
                        <label className="block font-bold text-gray-700 mb-1">
                          Section <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={guestSection}
                          onChange={(e) => setGuestSection(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden text-xs font-medium"
                        >
                          <option value="">Select Section...</option>
                          {GUEST_SECTION_OPTIONS.map((sec) => (
                            <option key={sec} value={sec}>Sec {sec}</option>
                          ))}
                        </select>
                        {restrictedSectionsList.length > 0 && (
                          <p className="text-[10px] text-gray-400 mt-1">
                            Allowed: {restrictedSectionsList.join(', ')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-gray-100">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600 mb-1">
                  <KeyRound className="w-3.5 h-3.5 text-gray-400" />
                  <span>Session Recovery Code <span className="font-normal text-gray-400">(only if resuming an active attempt from another browser/device)</span></span>
                </label>
                <input
                  type="text"
                  placeholder="Optional — leave blank for first attempt or same browser"
                  value={guestRecoveryToken}
                  onChange={(e) => handleUppercaseInputChange(e, setGuestRecoveryToken)}
                  className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase text-[11px] focus:bg-white focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] outline-hidden"
                />
              </div>

              <p className="text-[11px] text-gray-400">
                Your examination session is bound to a cryptographically signed device recovery token. Same-browser reloads resume automatically; switching browsers requires your recovery code.
              </p>
            </div>
          )}

          {/* If already finalized */}
          {isFinalized ? (
            <div className="p-6 bg-blue-50/70 border border-blue-200 rounded-3xl space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-blue-600 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-gray-900">Assessment Completed for This Candidate</h3>
                <p className="text-xs text-gray-600 max-w-md mx-auto">
                  Attempt for{' '}
                  <span className="font-bold text-gray-900">
                    {existingAttempt.guest_full_name || (existingAttempt as any).identity_snapshot?.full_name || 'Candidate'}
                  </span>{' '}
                  ({existingAttempt.guest_roll_number || (existingAttempt as any).identity_snapshot?.roll_number || 'Roll N/A'}) is{' '}
                  <strong>{existingAttempt.status}</strong> with an earned score of{' '}
                  <strong>{existingAttempt.score} points</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  onClick={() => navigate(`/assessments/${assessment.id}/result`)}
                  className="inline-flex items-center px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl shadow-sm transition cursor-pointer"
                >
                  View Finalized Result & Review
                </button>
                {assessment.access_mode === 'GUEST' && !isClosedOrPast && (
                  <button
                    type="button"
                    onClick={handleStartNewCandidateSession}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 text-xs font-bold rounded-xl shadow-2xs transition cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-blue-600" />
                    <span>Take Assessment as Another Candidate</span>
                  </button>
                )}
              </div>
            </div>
          ) : isClosedOrPast ? (
            /* Assessment is Closed or Deadline has passed (No active attempt) */
            <div className="p-8 bg-slate-50 border border-slate-200 rounded-3xl space-y-5 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-200/80 text-slate-700 flex items-center justify-center mx-auto">
                <Clock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <span className="inline-flex items-center text-[10px] font-black px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800 tracking-wider uppercase">
                  {assessment.status === 'CLOSED' ? 'CLOSED' : 'DEADLINE REACHED'}
                </span>
                <h3 className="text-base font-bold text-slate-900">
                  Examination Window Closed
                </h3>
                <p className="text-xs text-slate-600">
                  This assessment concluded on{' '}
                  <strong className="text-slate-800">
                    {new Date(assessment.end_time).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </strong>
                  . New candidate registrations and examination attempts are no longer accepted.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {assessment.include_in_global_leaderboard && (
                  <button
                    type="button"
                    onClick={() => navigate(`/assessments/leaderboard?tab=ASSESSMENT&assessmentId=${assessment.id}`)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                  >
                    <Trophy className="w-4 h-4" />
                    <span>View Assessment Leaderboard</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/assessments')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-xl shadow-2xs transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Return to Assessments Schedule</span>
                </button>
              </div>
            </div>
          ) : existingAttempt && existingAttempt.status === 'IN_PROGRESS' ? (
            /* If already in progress */
            <div className="p-6 bg-amber-50/70 border border-amber-200 rounded-3xl space-y-4 text-center">
              <RotateCcw className="w-10 h-10 text-amber-600 mx-auto animate-spin" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-gray-900">Active Examination In Progress</h3>
                <p className="text-xs text-gray-600 max-w-md mx-auto">
                  Active attempt for{' '}
                  <span className="font-bold text-gray-900">
                    {existingAttempt.guest_full_name || (existingAttempt as any).identity_snapshot?.full_name || 'Candidate'}
                  </span>{' '}
                  ({existingAttempt.guest_roll_number || (existingAttempt as any).identity_snapshot?.roll_number || 'Roll N/A'}).
                  Server deadline: <strong>{new Date(existingAttempt.deadline).toLocaleTimeString()}</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  onClick={handleStartOrResume}
                  disabled={starting}
                  className="inline-flex items-center px-6 py-2.5 bg-kits-red hover:bg-kits-red/90 text-white text-xs font-bold rounded-xl shadow-md transition space-x-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Resume Examination</span>
                </button>
                {assessment.access_mode === 'GUEST' && (
                  <button
                    type="button"
                    onClick={handleStartNewCandidateSession}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 text-xs font-bold rounded-xl shadow-2xs transition cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-gray-600" />
                    <span>Not you? Start New Attempt</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* First-time Candidate: Rules & 2-Minute Mandatory Countdown */
            <div className="space-y-6">
              {/* Instructions */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                  Examination Instructions
                </h3>
                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-xs text-gray-700 font-mono whitespace-pre-wrap leading-relaxed">
                  {assessment.instructions || 'Answer all questions to the best of your ability.'}
                </div>
              </div>

              {/* Anti-Cheating & Honor Code */}
              <div className="p-5 bg-red-50/60 border border-red-200/80 rounded-2xl space-y-3">
                <div className="flex items-center space-x-2 text-red-800">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <h4 className="text-xs font-bold uppercase tracking-wider">
                    Strict Proctoring & 3-Strike Tab-Switch Policy
                  </h4>
                </div>
                <ul className="text-xs text-red-900/80 space-y-1.5 list-disc list-inside">
                  <li>
                    <strong>Single Attempt:</strong> Each student is permitted exactly one examination session.
                  </li>
                  <li>
                    <strong>Server Timer:</strong> Once started, your authoritative exam clock cannot be paused or reset.
                  </li>
                  <li>
                    <strong>Focus Detection:</strong> Navigating away from this tab, minimizing the browser, or switching
                    applications triggers an automated anti-cheat telemetry strike.
                  </li>
                  <li>
                    <strong>Immediate Termination on 3 Strikes:</strong> The third strike terminates your examination
                    immediately and finalizes your current earned score.
                  </li>
                  <li>
                    <strong>Cloud Autosave:</strong> Each answer is committed to the database in real-time.
                  </li>
                </ul>
              </div>

              {/* Dynamic Kahoot-Style Assessment Motivation Banner */}
              {(() => {
                const msg = countdownSeconds > 0
                  ? getRotatingAssessmentMessage('PRE_EXAM_COUNTDOWN', Math.floor((120 - countdownSeconds) / 20))
                  : getRotatingAssessmentMessage('PRE_EXAM_READY', 0);
                if (!msg) return null;
                return (
                  <div className="p-4 bg-blue-50/80 border border-blue-200/90 rounded-2xl flex items-center space-x-3 text-xs text-[#003366] shadow-xs animate-in fade-in duration-200">
                    <div className="p-2 bg-white rounded-xl text-[#C8102E] border border-red-100 shadow-2xs flex-shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-bold uppercase tracking-wider text-[10px] text-gray-500 block">
                        {msg.category === 'FUNNY' ? 'Campus Warmup' : 'Examination Focus'}
                      </span>
                      <span className="font-bold text-xs">{msg.text}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Countdown Clock Box */}
              <div className="bg-gray-900 text-white p-5 rounded-2xl text-center space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                  Mandatory Rules Reading Period
                </span>
                <div className="text-4xl font-extrabold tracking-wider font-mono text-kits-red">
                  {countdownSeconds > 0 ? formatCountdown(countdownSeconds) : '00:00 (Rules Completed)'}
                </div>
                <p className="text-xs text-gray-400 max-w-sm mx-auto">
                  {countdownSeconds > 0
                    ? 'Please review the rules thoroughly. The Start button will unlock after this countdown.'
                    : 'You may now accept the honor code and begin.'}
                </p>
              </div>

              {/* Agreement Checkbox */}
              <label className="flex items-start space-x-3 cursor-pointer p-2">
                <input
                  type="checkbox"
                  checked={hasAgreed}
                  onChange={(e) => setHasAgreed(e.target.checked)}
                  disabled={countdownSeconds > 0}
                  className="mt-0.5 h-4 w-4 text-kits-red rounded border-gray-300 focus:ring-kits-red/20 disabled:opacity-50"
                />
                <span className="text-xs text-gray-700">
                  {assessment.access_mode === 'GUEST'
                    ? 'I confirm that the details entered above are accurate, I have reviewed the exam instructions, and I agree to uphold the KITSA-EVALIX academic integrity code without unauthorized assistance.'
                    : 'I confirm that I am the registered candidate, have reviewed the exam instructions, and agree to uphold the KITSA-EVALIX academic integrity code without unauthorized assistance.'}
                </span>
              </label>

              {/* Start Button */}
              <div className="pt-2">
                <button
                  onClick={handleStartOrResume}
                  disabled={
                    countdownSeconds > 0 ||
                    !hasAgreed ||
                    starting ||
                    (assessment.access_mode !== 'GUEST' && (!user || (!existingAttempt && !eligibility.eligible))) ||
                    (assessment.access_mode === 'GUEST' && !existingAttempt && !guestValidation.valid)
                  }
                  className="w-full py-3.5 bg-kits-red hover:bg-kits-red/90 text-white text-sm font-bold rounded-2xl shadow-lg transition flex items-center justify-center space-x-2 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {starting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Initializing Session...</span>
                    </>
                  ) : assessment.access_mode !== 'GUEST' && !user ? (
                    <>
                      <LogIn className="w-4 h-4" />
                      <span>Sign In Required</span>
                    </>
                  ) : assessment.access_mode !== 'GUEST' && !existingAttempt && !eligibility.eligible ? (
                    <>
                      <AlertCircle className="w-4 h-4" />
                      <span>Cohort Restricted (Ineligible)</span>
                    </>
                  ) : assessment.access_mode === 'GUEST' && !existingAttempt && !guestValidation.valid ? (
                    <>
                      <UserCheck className="w-4 h-4" />
                      <span>Enter Required Details Above</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-white" />
                      <span>
                        {countdownSeconds > 0
                          ? `Rules Lock (${countdownSeconds}s)`
                          : 'Start Assessment Now'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export default AssessmentPreExam;
