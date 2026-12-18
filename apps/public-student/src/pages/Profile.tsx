import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { supabase } from '@kits-eos/shared/src/api/client';
import { 
  CURRENT_PRIVACY_NOTICE_VERSION, 
  clearPrivacyNoticePostponement,
  handleUppercaseInputChange
} from '@kits-eos/shared';
import type { PrivacyRequest, PrivacyRequestType } from '@kits-eos/shared/src/types/models';
import { useAuth } from '../context/AuthContext';
import { 
  User, 
  Save, 
  CheckCircle2, 
  AlertCircle, 
  Lock, 
  Phone as PhoneIcon, 
  GraduationCap,
  ShieldCheck,
  Download,
  Clock,
  Plus,
  FileText,
  ExternalLink,
  Trash2,
  AlertTriangle,
  Mail,
  Copy,
  Check,
  Send,
  RotateCcw,
  History,
  X
} from 'lucide-react';
import { 
  validateStudentEmail,
  validateAccountReplacementReason,
  getRegisteredEmailBadge,
  CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION,
  type StudentAccountReplacementRequest
} from '../utils/studentEmailLogic';
import { AccountReplacementWorkflowModal } from '../components/account/AccountReplacementWorkflowModal';
import { SwitchBackEmailModal } from '../components/account/SwitchBackEmailModal';

function validateIndianMobile(raw: string): { valid: boolean; cleaned: string; error?: string } {
  const digits = raw.replace(/\D/g, '');
  let tenDigits = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  }

  if (!tenDigits) {
    return { valid: false, cleaned: '', error: 'Contact number is required.' };
  }
  if (tenDigits.length !== 10) {
    return { valid: false, cleaned: tenDigits, error: 'Mobile number must be exactly 10 digits.' };
  }
  if (!/^[6-9]/.test(tenDigits)) {
    return { valid: false, cleaned: tenDigits, error: 'Mobile number must start with 6, 7, 8, or 9.' };
  }
  return { valid: true, cleaned: tenDigits };
}

export function Profile() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [college, setCollege] = useState('');
  const [department, setDepartment] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState(3);
  const [phone, setPhone] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRequest[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState(false);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [requestType, setRequestType] = useState<PrivacyRequestType>('DATA_ACCESS');
  const [requestDescription, setRequestDescription] = useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [requestSubmitError, setRequestSubmitError] = useState<string | null>(null);
  const [requestSubmitSuccess, setRequestSubmitSuccess] = useState<string | null>(null);

  const [isExportingData, setIsExportingData] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState(false);

  const [isAcknowledgeModalOpen, setIsAcknowledgeModalOpen] = useState(false);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [acknowledgeError, setAcknowledgeError] = useState<string | null>(null);

  // Account Deactivation Modal State
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState(false);
  const [deactivatePhrase, setDeactivatePhrase] = useState('');
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  // Registered Email & Account Replacement State
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [replacementRequest, setReplacementRequest] = useState<StudentAccountReplacementRequest | null>(null);
  const [canSubmitReplacement, setCanSubmitReplacement] = useState(true);
  const [canSwitchBack, setCanSwitchBack] = useState(false);
  const [previousEmail, setPreviousEmail] = useState<string | null>(null);
  const [lastReplacementDate, setLastReplacementDate] = useState<string | null>(null);
  const [replacementHistory, setReplacementHistory] = useState<StudentAccountReplacementRequest[]>([]);
  const [isReplacementModalOpen, setIsReplacementModalOpen] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [confirmNewEmailInput, setConfirmNewEmailInput] = useState('');
  const [replacementReason, setReplacementReason] = useState('');
  const [requestTermsAccepted, setRequestTermsAccepted] = useState(false);
  const [replacementError, setReplacementError] = useState<string | null>(null);
  const [replacementSuccess, setReplacementSuccess] = useState<string | null>(null);
  const [isSubmittingReplacement, setIsSubmittingReplacement] = useState(false);
  const [isCancellingReplacement, setIsCancellingReplacement] = useState(false);

  // Dedicated workflow & switch-back modals
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);
  const [isSwitchBackModalOpen, setIsSwitchBackModalOpen] = useState(false);

  const isNameLocked = Boolean(profile?.name_change_used);

  const loadReplacementStatus = async () => {
    if (!user) return;
    try {
      const { data, error: rpcErr } = await supabase.rpc('student_get_account_replacement_status');
      if (rpcErr) {
        console.warn('RPC student_get_account_replacement_status unavailable:', rpcErr.message || rpcErr);
        return;
      }
      if (data && data.success) {
        setReplacementRequest(data.request || null);
        setCanSubmitReplacement(Boolean(data.can_request));
        setCanSwitchBack(Boolean(data.can_switch_back));
        setPreviousEmail(data.previous_email || null);
        setLastReplacementDate(data.last_replacement_date || null);
        setReplacementHistory(Array.isArray(data.history) ? data.history : []);
      }
    } catch (err) {
      console.warn('RPC student_get_account_replacement_status unavailable:', err);
    }
  };

  useEffect(() => {
    loadReplacementStatus();
  }, [user]);

  const handleCopyEmail = async () => {
    const textToCopy = user?.email || '';
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch (err) {
      console.error('Failed to copy email:', err);
    }
  };

  const handleInitiateReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setReplacementError(null);
    setReplacementSuccess(null);

    const email1 = newEmailInput.trim().toLowerCase();
    const email2 = confirmNewEmailInput.trim().toLowerCase();

    if (!email1 || !email2) {
      setReplacementError('Please enter and confirm your requested new email address.');
      return;
    }

    if (email1 !== email2) {
      setReplacementError('The two email addresses do not match. Please verify your input.');
      return;
    }

    const emailValidation = validateStudentEmail(email1, user.email);
    if (!emailValidation.valid) {
      setReplacementError(emailValidation.error || 'Please enter a valid email address.');
      return;
    }

    const reasonValidation = validateAccountReplacementReason(replacementReason);
    if (!reasonValidation.valid) {
      setReplacementError(reasonValidation.error || 'Please provide a clear reason.');
      return;
    }

    if (!requestTermsAccepted) {
      setReplacementError('Please accept the initial account replacement acknowledgment to proceed.');
      return;
    }

    setIsSubmittingReplacement(true);

    try {
      const { data, error: rpcErr } = await supabase.rpc('student_request_account_replacement', {
        p_requested_email: emailValidation.cleaned,
        p_reason: reasonValidation.cleaned,
        p_terms_version: CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION,
      });

      if (rpcErr) {
        throw new Error(rpcErr.message || 'Failed to submit account replacement request.');
      }

      if (data && !data.success) {
        throw new Error(data.message || 'Account replacement request rejected.');
      }

      setReplacementSuccess(
        data?.message || 'Your account replacement request has been submitted for administrator review.'
      );
      await loadReplacementStatus();

      setTimeout(() => {
        setIsReplacementModalOpen(false);
        setReplacementSuccess(null);
        setNewEmailInput('');
        setConfirmNewEmailInput('');
        setReplacementReason('');
        setRequestTermsAccepted(false);
      }, 3000);
    } catch (err: any) {
      console.error('Account replacement submission failed:', err);
      setReplacementError(err.message || 'Failed to request account replacement.');
    } finally {
      setIsSubmittingReplacement(false);
    }
  };

  const handleCancelReplacement = async (requestId: string) => {
    if (!requestId || isCancellingReplacement) return;
    setIsCancellingReplacement(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('student_cancel_account_replacement_request', {
        p_request_id: requestId,
      });

      if (rpcErr) throw rpcErr;
      if (data && !data.success) throw new Error(data.message);

      await loadReplacementStatus();
    } catch (err: any) {
      console.error('Failed to cancel replacement request:', err);
      alert(err.message || 'Failed to cancel request.');
    } finally {
      setIsCancellingReplacement(false);
    }
  };

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setRollNumber(profile.roll_number || '');
      setCollege(profile.college || '');
      setDepartment(profile.other_department ? `${profile.department} (${profile.other_department})` : (profile.department || ''));
      setYearOfStudy(profile.year_of_study || 3);
      setPhone(profile.phone || '');
    }
  }, [profile]);

  const loadPrivacyRequests = async () => {
    if (!user) return;
    try {
      setIsLoadingRequests(true);
      const { data, error: fetchErr } = await supabase
        .from('privacy_requests')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchErr) throw fetchErr;
      setPrivacyRequests((data || []) as PrivacyRequest[]);
    } catch (err) {
      console.error('Failed to load privacy requests:', err);
    } finally {
      setIsLoadingRequests(false);
    }
  };

  useEffect(() => {
    loadPrivacyRequests();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setError(null);
    setSuccess(false);

    const phoneVal = validateIndianMobile(phone);
    if (!phoneVal.valid) {
      setError(phoneVal.error || 'Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    const updatePayload: {
      year_of_study: number;
      phone: string;
      full_name?: string;
    } = {
      year_of_study: Number(yearOfStudy),
      phone: phoneVal.cleaned,
    };

    const trimmedName = fullName.trim().toUpperCase();
    const nameModified = !isNameLocked && trimmedName !== (profile?.full_name || '').trim().toUpperCase();

    if (nameModified) {
      if (!trimmedName) {
        setError('Full legal name cannot be empty.');
        return;
      }
      updatePayload.full_name = trimmedName;
    }

    setIsSaving(true);

    try {
      const { error: err } = await supabase
        .from('student_profiles')
        .update(updatePayload)
        .eq('user_id', user.id);

      if (err) throw err;

      setSuccess(true);
      await refreshProfile();
      setTimeout(() => setSuccess(false), 4000);
    } catch (err: any) {
      console.error('Failed to update profile:', err);
      setError(err.message || 'Failed to update student profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadMyData = async () => {
    try {
      setIsExportingData(true);
      setExportError(null);
      setExportSuccess(false);

      const { data, error: exportErr } = await supabase.rpc('get_student_personal_data_export');
      if (exportErr) throw exportErr;

      if (!data?.success) {
        throw new Error(data?.error || 'Failed to generate personal data export.');
      }

      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fileRoll = profile?.roll_number || 'student';
      a.download = `kits_eos_personal_data_export_${fileRoll}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportSuccess(true);
      setTimeout(() => setExportSuccess(false), 5000);
    } catch (err: any) {
      console.error('Failed to export student personal data:', err);
      setExportError(err.message || 'Failed to generate personal data export.');
    } finally {
      setIsExportingData(false);
    }
  };

  const handleAcknowledgePrivacyNotice = async () => {
    try {
      setIsAcknowledging(true);
      setAcknowledgeError(null);

      const { data, error: ackErr } = await supabase.rpc('acknowledge_privacy_notice', {
        p_version: CURRENT_PRIVACY_NOTICE_VERSION
      });

      if (ackErr) throw ackErr;
      if (!data?.success) throw new Error(data?.error || 'Failed to record acknowledgement.');

      clearPrivacyNoticePostponement();
      await refreshProfile();
      setIsAcknowledgeModalOpen(false);
    } catch (err: any) {
      console.error('Failed to acknowledge privacy notice:', err);
      setAcknowledgeError(err.message || 'Failed to record acknowledgement.');
    } finally {
      setIsAcknowledging(false);
    }
  };

  const handleSubmitPrivacyRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!requestDescription.trim()) {
      setRequestSubmitError('Please enter a description for your request.');
      return;
    }

    try {
      setIsSubmittingRequest(true);
      setRequestSubmitError(null);
      setRequestSubmitSuccess(null);

      const { data, error: insertErr } = await supabase
        .from('privacy_requests')
        .insert({
          user_id: user.id,
          request_type: requestType,
          description: requestDescription.trim(),
          status: 'PENDING'
        })
        .select()
        .single();

      if (insertErr) throw insertErr;

      setRequestSubmitSuccess('Your privacy request has been submitted for institutional review.');
      setRequestDescription('');
      if (data) {
        setPrivacyRequests(prev => [data as PrivacyRequest, ...prev]);
      }
      setTimeout(() => {
        setIsRequestModalOpen(false);
        setRequestSubmitSuccess(null);
      }, 2000);
    } catch (err: any) {
      console.error('Failed to submit privacy request:', err);
      setRequestSubmitError(err.message || 'Failed to submit privacy request.');
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleDeactivateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deactivatePhrase.trim() !== 'DELETE MY ACCOUNT') {
      setDeactivateError('Please type exactly "DELETE MY ACCOUNT" to confirm.');
      return;
    }

    try {
      setIsDeactivating(true);
      setDeactivateError(null);

      const { data, error: rpcErr } = await supabase.rpc('student_deactivate_account', {
        p_confirmation_phrase: 'DELETE MY ACCOUNT',
      });

      if (rpcErr) throw rpcErr;
      if (data && !data.success) {
        throw new Error(data.message || 'Failed to deactivate account.');
      }

      await signOut();
      navigate('/login', {
        replace: true,
        state: {
          deactivatedNotice:
            'Your account has been deactivated. You have 15 days to log in and reactivate your account before permanent deletion.',
        },
      });
    } catch (err: any) {
      console.error('Account deactivation failed:', err);
      setDeactivateError(err.message || 'Failed to deactivate account.');
    } finally {
      setIsDeactivating(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-16">
      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-2xs space-y-3">
        <div className="flex items-center space-x-3">
          <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-2xl bg-red-50 text-kits-red flex items-center justify-center font-black text-lg border border-red-100">
            <User className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Student Profile
            </h1>
            <p className="text-xs text-gray-500 font-medium">
              Verified institutional profile and participation identity
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-2xs space-y-6">
        <div className="border-b border-gray-100 pb-4">
          <h2 className="text-base font-black text-gray-900 tracking-tight">
            Academic & Contact Details
          </h2>
          <p className="text-xs text-gray-500 font-medium mt-0.5">
            Personal information stored securely and managed under institutional data governance.
          </p>
        </div>

        {success && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Student profile changes saved successfully.</span>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 text-xs font-semibold text-gray-700">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                Full Legal Name <span className="text-red-500">*</span>
              </label>
              {isNameLocked ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                  <Lock className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                  <span>Verified / Locked</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                  One-time change available
                </span>
              )}
            </div>
            {isNameLocked ? (
              <input type="text" readOnly value={fullName} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 text-slate-800 font-semibold uppercase rounded-xl text-sm cursor-not-allowed select-none focus:outline-none" />
            ) : (
              <input type="text" required value={fullName} onChange={(e) => handleUppercaseInputChange(e, setFullName)} className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm uppercase text-gray-900 focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition" />
            )}
          </div>

          {/* Registered Email Address Section (View-Only & Account Replacement) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                Registered Email Address <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center gap-2">
                {(() => {
                  const badgeInfo = getRegisteredEmailBadge(Boolean(user?.email_confirmed_at));
                  return (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${badgeInfo.badgeClass}`}>
                      {badgeInfo.badge === 'VERIFIED' ? (
                        <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Clock className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                      )}
                      <span>{badgeInfo.badgeLabel}</span>
                    </span>
                  );
                })()}
                <span className="text-[10px] font-extrabold text-gray-500 bg-gray-50 px-2 py-0.5 rounded-md border border-gray-200">
                  Permanent Identity
                </span>
              </div>
            </div>

            <div className="relative flex items-center">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                <Mail className="w-4 h-4" />
              </div>
              <input
                type="email"
                readOnly
                value={user?.email || ''}
                className="w-full pl-10 pr-24 py-2.5 bg-slate-50 border border-slate-200 text-slate-800 font-medium rounded-xl text-sm select-all focus:outline-none"
              />
              <div className="absolute inset-y-0 right-0 pr-1.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-600 hover:text-gray-900 hover:bg-gray-200/70 transition cursor-pointer"
                  title="Copy email to clipboard"
                >
                  {copiedEmail ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700 text-[11px]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span className="text-[11px] hidden sm:inline">Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Account Replacement Status Banner */}
            {replacementRequest?.status === 'PENDING' && (
              <div className="p-3.5 bg-amber-50/90 border border-amber-200 rounded-2xl text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in shadow-2xs">
                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-amber-950">Pending Admin Review</p>
                    <p className="text-[11.5px] text-amber-800">
                      Your replacement request has been submitted and is awaiting institutional approval.
                    </p>
                    <p className="text-[11px] text-amber-900/90 font-mono">
                      Requested: <strong className="font-bold">{replacementRequest.requested_new_email}</strong>
                    </p>
                    <p className="text-[10px] text-amber-700/80">
                      Your current email ({user?.email}) remains active and authoritative during review.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isCancellingReplacement}
                  onClick={() => handleCancelReplacement(replacementRequest.id)}
                  className="shrink-0 text-xs font-bold text-amber-900 hover:text-red-700 underline cursor-pointer disabled:opacity-50"
                >
                  {isCancellingReplacement ? 'Cancelling...' : 'Cancel Request'}
                </button>
              </div>
            )}

            {replacementRequest?.status === 'APPROVED' && (
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl text-xs text-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in shadow-2xs">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-blue-950 text-sm">Approved — Awaiting Student Confirmation</p>
                    <p className="text-[11.5px] text-blue-800 leading-relaxed">
                      Your account replacement request has been approved. Complete the confirmation process to activate your new email.
                    </p>
                    <p className="text-[11px] text-blue-950 font-mono">
                      Approved Email: <strong className="font-bold">{replacementRequest.requested_new_email}</strong>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsWorkflowModalOpen(true)}
                  className="shrink-0 px-4 py-2 bg-kits-blue hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Complete Replacement</span>
                </button>
              </div>
            )}

            {replacementRequest?.status === 'COMPLETED' && (
              <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-xs text-emerald-950 space-y-3 shadow-2xs animate-in fade-in">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-emerald-950 text-sm">Account Replacement Completed</p>
                      <p className="text-[11.5px] text-emerald-800">
                        Your account replacement was completed successfully. All academic records and event registrations remain preserved.
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Active
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 bg-white/80 border border-emerald-100 rounded-xl text-[11px] font-mono">
                  <div>
                    <span className="text-[9.5px] font-bold font-sans uppercase text-gray-400 block">Active Email</span>
                    <span className="font-bold text-gray-900">{user?.email}</span>
                  </div>
                  <div>
                    <span className="text-[9.5px] font-bold font-sans uppercase text-gray-400 block">Previous Email</span>
                    <span className="text-gray-600">{previousEmail || replacementRequest.current_email || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[9.5px] font-bold font-sans uppercase text-gray-400 block">Replacement Date</span>
                    <span className="text-gray-600">
                      {lastReplacementDate || replacementRequest.completed_at
                        ? new Date(lastReplacementDate || replacementRequest.completed_at!).toLocaleDateString('en-IN')
                        : '—'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {canSwitchBack && previousEmail && (
                    <button
                      type="button"
                      onClick={() => setIsSwitchBackModalOpen(true)}
                      className="px-3.5 py-1.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-gray-500" />
                      <span>Switch Back to Previous Email</span>
                    </button>
                  )}
                  {canSubmitReplacement && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewEmailInput('');
                        setConfirmNewEmailInput('');
                        setReplacementReason('');
                        setRequestTermsAccepted(false);
                        setReplacementError(null);
                        setReplacementSuccess(null);
                        setIsReplacementModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Request Another Email Replacement</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {replacementRequest?.status === 'REJECTED' && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-slate-900">Previous Replacement Request Declined</p>
                    <p className="text-[11.5px] text-slate-600">
                      {replacementRequest.admin_notes || 'Declined during institutional administrator review.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewEmailInput('');
                    setConfirmNewEmailInput('');
                    setReplacementReason('');
                    setRequestTermsAccepted(false);
                    setReplacementError(null);
                    setReplacementSuccess(null);
                    setIsReplacementModalOpen(true);
                  }}
                  className="shrink-0 px-3.5 py-1.5 bg-kits-red hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs"
                >
                  Submit New Request
                </button>
              </div>
            )}

            {(!replacementRequest || replacementRequest.status === 'CANCELLED') && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-[11px] text-gray-500 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span>Email editing is disabled to protect event registrations and certificates.</span>
                </div>
                {canSubmitReplacement && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewEmailInput('');
                      setConfirmNewEmailInput('');
                      setReplacementReason('');
                      setRequestTermsAccepted(false);
                      setReplacementError(null);
                      setReplacementSuccess(null);
                      setIsReplacementModalOpen(true);
                    }}
                    className="text-xs font-bold text-kits-red hover:text-red-700 hover:underline cursor-pointer shrink-0"
                  >
                    Request Account Replacement
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                  Roll Number
                </label>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-400">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Locked</span>
                </span>
              </div>
              <input type="text" readOnly value={rollNumber} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 text-slate-800 font-mono font-semibold rounded-xl text-sm cursor-not-allowed select-none focus:outline-none" />
              <p className="text-[11px] text-gray-400 mt-1 font-normal">Permanently assigned student identity.</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                  Year of Study <span className="text-red-500">*</span>
                </label>
                <GraduationCap className="w-3.5 h-3.5 text-gray-400" />
              </div>
              <select
                value={yearOfStudy}
                onChange={(e) => setYearOfStudy(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm text-gray-900 focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition bg-white"
              >
                <option value={1}>1st Year</option>
                <option value={2}>2nd Year</option>
                <option value={3}>3rd Year</option>
                <option value={4}>4th Year</option>
              </select>
              <p className="text-[11px] text-gray-500 mt-1 font-normal">Academic standing for eligibility criteria.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                  Department
                </label>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-400">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Locked</span>
                </span>
              </div>
              <input type="text" readOnly value={department} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 text-slate-800 font-semibold rounded-xl text-sm cursor-not-allowed select-none focus:outline-none" />
              <p className="text-[11px] text-gray-400 mt-1 font-normal">Assigned academic branch.</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                  College / Institution
                </label>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-400">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Locked</span>
                </span>
              </div>
              <input type="text" readOnly value={college} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 text-slate-800 font-semibold rounded-xl text-sm cursor-not-allowed select-none focus:outline-none" />
              <p className="text-[11px] text-gray-400 mt-1 font-normal">Verified host institution.</p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600">
                Contact Number <span className="text-red-500">*</span>
              </label>
              <PhoneIcon className="w-3.5 h-3.5 text-gray-400" />
            </div>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={15}
              placeholder="e.g. 9876543210"
              className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm text-gray-900 font-mono focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-kits-red text-white text-xs font-bold hover:bg-red-700 transition disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{isSaving ? 'Saving Changes...' : 'Save Profile Changes'}</span>
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-2xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-blue-50 text-kits-blue flex items-center justify-center font-black border border-blue-100">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-gray-900 tracking-tight">
                Privacy & Data Governance
              </h2>
              <p className="text-xs text-gray-500 font-medium">
                Personal data rights, transparency notices, and export controls.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-kits-red hover:underline">
              <span>Terms (v4.0)</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
            <span className="text-gray-300">•</span>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-kits-blue hover:underline">
              <span>Privacy (v4.0)</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black text-gray-900">
                  Published Institutional Version: 4.0
                </span>
                {profile?.privacy_notice_version === CURRENT_PRIVACY_NOTICE_VERSION ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    <span>v4.0 Acknowledged</span>
                  </span>
                ) : profile?.privacy_notice_version ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800">
                    <CheckCircle2 className="h-3 w-3 text-blue-600" />
                    <span>v{profile.privacy_notice_version} (Historical)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800">
                    <Clock className="h-3 w-3 text-amber-600" />
                    <span>Pending Acknowledgement</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-500">
                {profile?.privacy_acknowledged_at
                  ? `Last acknowledged on ${new Date(profile.privacy_acknowledged_at).toLocaleDateString('en-IN')} (Version ${profile.privacy_notice_version || '1.0'}).`
                  : 'Please review and explicitly acknowledge the KITS-EOS Privacy Notice & Institutional Terms.'}
              </p>
            </div>
            {profile?.privacy_notice_version !== CURRENT_PRIVACY_NOTICE_VERSION && (
              <button
                type="button"
                onClick={() => setIsAcknowledgeModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-kits-blue text-white text-xs font-bold hover:bg-blue-800 transition cursor-pointer shrink-0 shadow-2xs"
              >
                {profile?.privacy_notice_version ? 'Review & Acknowledge v4.0' : 'Acknowledge Notice v4.0'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl border border-gray-200 bg-white space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-xs">
                <Download className="h-4 w-4 text-kits-blue" />
                <span>Download My Data (Portability)</span>
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">Download a machine-readable JSON archive of all personal data.</p>
            </div>
            {exportSuccess && (
              <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[10.5px] text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Personal data archive exported!</span>
              </div>
            )}
            {exportError && (
              <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-[10.5px] text-red-700 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                <span>{exportError}</span>
              </div>
            )}
            <button type="button" disabled={isExportingData} onClick={handleDownloadMyData} className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 transition disabled:opacity-50">
              <Download className="h-3.5 w-3.5" />
              <span>{isExportingData ? 'Generating Archive...' : 'Download My Data (JSON)'}</span>
            </button>
          </div>

          <div className="p-4 rounded-2xl border border-gray-200 bg-white space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-xs">
                <FileText className="h-4 w-4 text-kits-red" />
                <span>Privacy & Data Requests</span>
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">Submit an institutional request to correct fields or inquire regarding privacy.</p>
            </div>
            <button type="button" onClick={() => setIsRequestModalOpen(true)} className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gray-900 text-white text-xs font-bold hover:bg-black transition">
              <Plus className="h-3.5 w-3.5" />
              <span>Submit Privacy Request</span>
            </button>
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-gray-700">My Submitted Privacy Requests</h3>
          {isLoadingRequests ? (
            <div className="space-y-2 p-1 motion-safe:animate-pulse">
              <div className="h-16 bg-gray-50 rounded-2xl border border-gray-100 p-4 space-y-2">
                <div className="h-3 w-28 bg-gray-200 rounded" />
                <div className="h-3 w-48 bg-gray-100 rounded" />
              </div>
              <div className="h-16 bg-gray-50 rounded-2xl border border-gray-100 p-4 space-y-2">
                <div className="h-3 w-28 bg-gray-200 rounded" />
                <div className="h-3 w-48 bg-gray-100 rounded" />
              </div>
            </div>
          ) : privacyRequests.length === 0 ? (
            <div className="p-6 text-center rounded-2xl border border-dashed border-gray-200 text-xs text-gray-400">No requests submitted.</div>
          ) : (
            <div className="divide-y divide-gray-100 border border-gray-200 rounded-2xl overflow-hidden bg-white">
              {privacyRequests.map((req) => (
                <div key={req.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-gray-100 text-gray-800">{req.request_type.replace('_', ' ')}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${req.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{req.status}</span>
                  </div>
                  <p className="text-xs text-gray-700">{req.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Danger Zone: Account Deactivation */}
      <div className="bg-red-50/60 rounded-3xl border border-red-200 p-6 sm:p-8 shadow-2xs space-y-4">
        <div className="flex items-center space-x-3">
          <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-2xl bg-red-100 text-kits-red flex items-center justify-center font-black text-lg border border-red-200">
            <Trash2 className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight">
              Danger Zone: Account Deactivation
            </h2>
            <p className="text-xs text-gray-600 font-medium">
              15-day recoverable deactivation followed by automated personal data cleanup
            </p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-red-100 space-y-2 text-xs text-gray-600 leading-relaxed">
          <p>
            Deactivating your account will immediately end your session and schedule your account for permanent deletion after a <strong>15-day recovery period</strong>.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-[11px] text-gray-500">
            <li>Within 15 days: You may sign in with your email at any time to reactivate your account.</li>
            <li>After 15 days: Your profile data and login credentials will be permanently erased.</li>
            <li>Institutional records (event registrations, team history, attendance, and certificates) are preserved for official compliance.</li>
          </ul>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={() => {
              setIsDeactivateModalOpen(true);
              setDeactivatePhrase('');
              setDeactivateError(null);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-red-600 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-red-700 active:scale-95 transition shadow-2xs cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>Deactivate Account</span>
          </button>
        </div>
      </div>

      {isRequestModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-black text-gray-900">Submit Privacy Request</h3>
            {requestSubmitSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{requestSubmitSuccess}</span>
              </div>
            )}
            {requestSubmitError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{requestSubmitError}</span>
              </div>
            )}
            <form onSubmit={handleSubmitPrivacyRequest} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">Request Type</label>
                <select value={requestType} onChange={(e) => setRequestType(e.target.value as PrivacyRequestType)} className="w-full px-3 py-2 border rounded-xl text-xs">
                  <option value="DATA_CORRECTION">Data Correction (Roll No, Dept, Name)</option>
                  <option value="DATA_ACCESS">Data Access Inquiry</option>
                  <option value="DATA_DELETION">Data Deletion / Erasure Evaluation</option>
                  <option value="OTHER">Other Privacy Inquiry</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">Description & Details</label>
                <textarea rows={4} value={requestDescription} onChange={(e) => setRequestDescription(e.target.value)} className="w-full px-3 py-2 border rounded-xl text-xs" placeholder="Please provide specific details regarding your privacy request..." />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setIsRequestModalOpen(false); setRequestSubmitError(null); }} className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900">Cancel</button>
                <button type="submit" disabled={isSubmittingRequest} className="px-4 py-2 bg-kits-blue text-white rounded-xl text-xs font-bold hover:bg-blue-800 transition disabled:opacity-50">
                  {isSubmittingRequest ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isAcknowledgeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-black text-gray-900">Acknowledge Privacy Notice (v1.0)</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              I have read the KITS-EOS Privacy Notice (Version 1.0) and understand how my personal data (academic profile, registrations, payment records, attendance, and certificates) will be processed for event participation and institutional operations under the Digital Personal Data Protection Act, 2023.
            </p>
            {acknowledgeError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{acknowledgeError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => { setIsAcknowledgeModalOpen(false); setAcknowledgeError(null); }} className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900">Close</button>
              <button type="button" onClick={handleAcknowledgePrivacyNotice} disabled={isAcknowledging} className="px-4 py-2 bg-kits-blue text-white rounded-xl text-xs font-bold hover:bg-blue-800 transition disabled:opacity-50">
                {isAcknowledging ? 'Recording...' : 'I Acknowledge'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Account Deactivation Modal */}
      {isDeactivateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-red-200">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-gray-900">Confirm Account Deactivation</h3>
                <p className="text-xs text-gray-500">This action will begin the 15-day recovery period</p>
              </div>
            </div>

            <div className="p-3.5 bg-red-50/70 rounded-2xl border border-red-100 text-xs text-red-800 space-y-2 leading-relaxed">
              <p className="font-bold">Important Notice:</p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-red-700">
                <li>You will be signed out immediately.</li>
                <li>You will have <strong>15 days</strong> to log in and cancel this deactivation.</li>
                <li>After 15 days, your personal profile and login will be permanently deleted.</li>
              </ul>
            </div>

            {deactivateError && (
              <div className="p-3 bg-red-100 border border-red-200 rounded-xl text-xs text-red-800 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{deactivateError}</span>
              </div>
            )}

            <form onSubmit={handleDeactivateAccount} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Type <span className="font-mono font-black text-red-600 select-all">DELETE MY ACCOUNT</span> to confirm:
                </label>
                <input
                  type="text"
                  value={deactivatePhrase}
                  onChange={(e) => setDeactivatePhrase(e.target.value)}
                  placeholder="DELETE MY ACCOUNT"
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500"
                  autoFocus
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDeactivating}
                  onClick={() => {
                    setIsDeactivateModalOpen(false);
                    setDeactivatePhrase('');
                    setDeactivateError(null);
                  }}
                  className="px-4 py-2.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeactivating || deactivatePhrase.trim() !== 'DELETE MY ACCOUNT'}
                  className="px-4 py-2.5 bg-red-600 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-red-700 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isDeactivating ? 'Deactivating...' : 'Confirm Deactivation'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Replacement Request Modal */}
      {isReplacementModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-gray-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-red-50 text-kits-red flex items-center justify-center font-black border border-red-100">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900 tracking-tight">
                    {replacementHistory.length > 0 ? 'Request Another Email Replacement' : 'Request Account Replacement'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">Institutional Administrator Review</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsReplacementModalOpen(false);
                  setReplacementError(null);
                  setReplacementSuccess(null);
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-700 space-y-1">
              <p className="text-[11px] text-gray-500 font-bold uppercase tracking-wider">Current Active Email</p>
              <p className="font-semibold text-gray-900 font-mono text-xs">{user?.email}</p>
            </div>

            {/* Previous Replacement History Summary (if any) */}
            {replacementHistory.length > 0 && (
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-gray-700 text-[11px]">
                  <History className="w-3.5 h-3.5 text-gray-500" />
                  <span>Previous Replacement History ({replacementHistory.length})</span>
                </div>
                <div className="space-y-1 text-[10.5px] text-gray-600 font-mono max-h-24 overflow-y-auto">
                  {replacementHistory.slice(0, 3).map((h) => (
                    <div key={h.id} className="flex items-center justify-between py-0.5 border-b border-gray-100 last:border-none">
                      <span className="truncate max-w-[180px]">{h.requested_new_email}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                        h.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700' :
                        h.status === 'APPROVED' ? 'bg-blue-50 text-blue-700' :
                        h.status === 'REJECTED' ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {h.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-2xl text-xs text-blue-900 space-y-1">
              <p className="font-bold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                <span>Account Protection Policy</span>
              </p>
              <p className="text-[11px] text-blue-800 leading-relaxed">
                Direct self-service email modification is disabled to ensure academic integrity and valid certificate issuance. Upon administrator review and approval, you will confirm the replacement in your portal.
              </p>
            </div>

            {replacementSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <span>{replacementSuccess}</span>
              </div>
            )}

            {replacementError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>{replacementError}</span>
              </div>
            )}

            <form onSubmit={handleInitiateReplacement} className="space-y-3 pt-1">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Requested New Email Address <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    required
                    autoFocus
                    value={newEmailInput}
                    onChange={(e) => {
                      setNewEmailInput(e.target.value);
                      if (replacementError) setReplacementError(null);
                    }}
                    placeholder="e.g. new.email@example.com"
                    className="w-full pl-9 pr-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Confirm New Email Address <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    required
                    value={confirmNewEmailInput}
                    onChange={(e) => {
                      setConfirmNewEmailInput(e.target.value);
                      if (replacementError) setReplacementError(null);
                    }}
                    placeholder="Re-enter requested new email"
                    className="w-full pl-9 pr-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Reason for Replacement <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={replacementReason}
                  onChange={(e) => {
                    setReplacementReason(e.target.value);
                    if (replacementError) setReplacementError(null);
                  }}
                  placeholder="Explain why you need to replace your registered email (e.g., college email changed, typo in original email)..."
                  className="w-full p-2.5 border border-gray-300 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red resize-none"
                />
                <p className="text-[10px] text-gray-400 mt-0.5">Minimum 10 characters.</p>
              </div>

              <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl flex items-start gap-2">
                <input
                  id="request-terms-check"
                  type="checkbox"
                  checked={requestTermsAccepted}
                  onChange={(e) => setRequestTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-kits-red focus:ring-kits-red cursor-pointer"
                />
                <label htmlFor="request-terms-check" className="text-[11px] text-gray-700 cursor-pointer select-none leading-snug">
                  I understand this request will be reviewed by the institution administration and my current email remains active until approved and confirmed.
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={isSubmittingReplacement}
                  onClick={() => {
                    setIsReplacementModalOpen(false);
                    setReplacementError(null);
                    setReplacementSuccess(null);
                  }}
                  className="px-4 py-2 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingReplacement ||
                    !newEmailInput.trim() ||
                    !confirmNewEmailInput.trim() ||
                    replacementReason.trim().length < 10 ||
                    !requestTermsAccepted
                  }
                  className="px-4 py-2 bg-kits-red text-white rounded-xl text-xs font-bold hover:bg-red-700 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  {isSubmittingReplacement ? (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      <span>Submitting Request...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit Replacement Request</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Replacement Approval & Confirmation Workflow Modal */}
      {replacementRequest && replacementRequest.status === 'APPROVED' && user?.email && (
        <AccountReplacementWorkflowModal
          isOpen={isWorkflowModalOpen}
          request={replacementRequest}
          currentEmail={user.email}
          onClose={() => setIsWorkflowModalOpen(false)}
          onSuccess={async () => {
            setIsWorkflowModalOpen(false);
            await loadReplacementStatus();
            await refreshProfile();
          }}
        />
      )}

      {/* Switch Back to Previous Email Modal */}
      {previousEmail && user?.email && (
        <SwitchBackEmailModal
          isOpen={isSwitchBackModalOpen}
          currentEmail={user.email}
          previousEmail={previousEmail}
          requestId={replacementRequest?.id}
          onClose={() => setIsSwitchBackModalOpen(false)}
          onSuccess={async () => {
            setIsSwitchBackModalOpen(false);
            await loadReplacementStatus();
            await refreshProfile();
          }}
        />
      )}
    </div>
  );
}
