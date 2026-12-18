import React, { useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Mail,
  ArrowRight,
  Clock,
  X,
  FileText,
  Lock,
} from 'lucide-react';
import { supabase } from '@kits-eos/shared/src/api/client';
import {
  ACCOUNT_REPLACEMENT_TERMS,
  CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION,
  validateStudentEmail,
} from '../../utils/studentEmailLogic';
import type { StudentAccountReplacementRequest } from '../../utils/studentEmailLogic';

interface AccountReplacementWorkflowModalProps {
  isOpen: boolean;
  request: StudentAccountReplacementRequest;
  currentEmail: string;
  onClose: () => void;
  onSuccess: (newEmail: string) => Promise<void> | void;
}

type ModalStage = 'APPROVAL_NOTICE' | 'TERMS' | 'CONFIRM_EMAIL' | 'SUCCESS';

export function AccountReplacementWorkflowModal({
  isOpen,
  request,
  currentEmail,
  onClose,
  onSuccess,
}: AccountReplacementWorkflowModalProps) {
  const [stage, setStage] = useState<ModalStage>('APPROVAL_NOTICE');
  const [termsAgreed, setTermsAgreed] = useState(false);

  // Email confirmation inputs
  const [emailInput1, setEmailInput1] = useState('');
  const [emailInput2, setEmailInput2] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedNewEmail, setCompletedNewEmail] = useState('');
  const [completedOldEmail, setCompletedOldEmail] = useState('');

  if (!isOpen || !request) return null;

  const approvedEmail = (request.requested_new_email || '').trim().toLowerCase();

  const handleProceedToTerms = () => {
    setErrorMsg(null);
    setStage('TERMS');
  };

  const handleProceedToEmailConfirmation = () => {
    if (!termsAgreed) {
      setErrorMsg('You must read and agree to the account replacement terms and conditions to proceed.');
      return;
    }
    setErrorMsg(null);
    setStage('CONFIRM_EMAIL');
  };

  const handleExecuteReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const email1 = emailInput1.trim().toLowerCase();
    const email2 = emailInput2.trim().toLowerCase();

    // 1. Validation
    if (!email1 || !email2) {
      setErrorMsg('Please enter and confirm your new email address in both fields.');
      return;
    }

    if (email1 !== email2) {
      setErrorMsg('The entered email addresses do not match. Please verify both fields.');
      return;
    }

    if (email1 !== approvedEmail) {
      setErrorMsg(
        `The email address must exactly match your administrator-approved address: ${approvedEmail}`
      );
      return;
    }

    const syntaxCheck = validateStudentEmail(email1);
    if (!syntaxCheck.valid) {
      setErrorMsg(syntaxCheck.error || 'Please enter a valid email format.');
      return;
    }

    // 2. Final prompt
    const confirmed = window.confirm(
      `Are you sure you want to replace your current login email with ${approvedEmail}? You will use this new address for all future logins.`
    );
    if (!confirmed) return;

    setIsSubmitting(true);

    try {
      const { data, error } = await supabase.rpc('student_complete_account_replacement', {
        p_request_id: request.id,
        p_confirmed_email: approvedEmail,
        p_terms_version: CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION,
      });

      if (error) {
        throw new Error(error.message || 'Server error completing account replacement.');
      }

      if (data && !data.success) {
        throw new Error(data.message || 'Account replacement could not be finalized.');
      }

      setCompletedNewEmail(data?.new_email || approvedEmail);
      setCompletedOldEmail(data?.old_email || currentEmail);
      setStage('SUCCESS');

      // Notify parent to refresh user profile
      await onSuccess(data?.new_email || approvedEmail);
    } catch (err: any) {
      console.error('Account replacement failed:', err);
      setErrorMsg(err.message || 'Failed to complete replacement. Please try again or contact administrator.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header Bar */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-red-50 text-kits-red flex items-center justify-center font-bold">
              <ShieldCheck className="w-5 h-5 text-kits-red" />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-tight">
                Student Account Replacement
              </h3>
              <p className="text-[11px] text-gray-500 font-medium">
                {stage === 'APPROVAL_NOTICE' && 'Stage 1 of 3: Approval Notice'}
                {stage === 'TERMS' && 'Stage 2 of 3: Terms & Conditions'}
                {stage === 'CONFIRM_EMAIL' && 'Stage 3 of 3: Identity Confirmation'}
                {stage === 'SUCCESS' && 'Migration Completed'}
              </p>
            </div>
          </div>
          {stage !== 'SUCCESS' && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition cursor-pointer"
              title="Close for now"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2 animate-in fade-in">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STAGE 1: APPROVAL NOTICE */}
          {stage === 'APPROVAL_NOTICE' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-emerald-900 space-y-1">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-bold text-xs">Account Replacement Approved</span>
                </div>
                <p className="text-[11.5px] text-emerald-800 leading-relaxed pt-1">
                  Your account replacement request has been successfully approved by the KITS-EOS administration.
                  Please review the account replacement terms and conditions before proceeding with your new email address.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                    Current Registered Email
                  </span>
                  <div className="flex items-center gap-2 text-gray-700 font-mono text-xs">
                    <Mail className="w-3.5 h-3.5 text-gray-400" />
                    <span>{currentEmail}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/70">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-kits-blue block mb-1">
                    Approved New Email Address
                  </span>
                  <div className="flex items-center gap-2 text-blue-950 font-mono text-xs font-bold">
                    <Mail className="w-3.5 h-3.5 text-kits-blue" />
                    <span>{approvedEmail}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Status</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                    Approved — Awaiting Confirmation
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-gray-500">
                Your current email remains active until you complete the confirmation process. You can complete this workflow now or review later from your profile.
              </p>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold hover:bg-gray-50 transition cursor-pointer"
                >
                  Review Later
                </button>
                <button
                  type="button"
                  onClick={handleProceedToTerms}
                  className="px-5 py-2.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <span>Next: Review Terms</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 2: TERMS AND CONDITIONS */}
          {stage === 'TERMS' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gray-700">
                <FileText className="w-4 h-4 text-kits-blue shrink-0" />
                <span className="font-bold text-xs">Account Replacement Terms & Conditions</span>
              </div>

              <div className="max-h-60 overflow-y-auto p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 text-[11px]">
                {ACCOUNT_REPLACEMENT_TERMS.map((term, idx) => (
                  <div key={idx} className="space-y-0.5">
                    <p className="font-bold text-gray-900 flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-slate-200 text-gray-700 font-mono text-[9px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span>{term.title}</span>
                    </p>
                    <p className="text-gray-600 pl-5.5 leading-relaxed">{term.text}</p>
                  </div>
                ))}
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex items-start gap-2.5">
                <input
                  id="agree-terms-checkbox"
                  type="checkbox"
                  checked={termsAgreed}
                  onChange={(e) => setTermsAgreed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-kits-blue focus:ring-kits-blue cursor-pointer"
                />
                <label
                  htmlFor="agree-terms-checkbox"
                  className="font-bold text-blue-950 text-[11.5px] cursor-pointer select-none leading-snug"
                >
                  I have read and agree to the account replacement terms and conditions.
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setStage('APPROVAL_NOTICE')}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold hover:bg-gray-50 transition cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!termsAgreed}
                  onClick={handleProceedToEmailConfirmation}
                  className="px-5 py-2.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 3: EMAIL CONFIRMATION */}
          {stage === 'CONFIRM_EMAIL' && (
            <form onSubmit={handleExecuteReplacement} className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                  Administrator-Approved Email
                </span>
                <p className="font-mono font-bold text-blue-900 text-xs">{approvedEmail}</p>
                <p className="text-[10.5px] text-gray-500">
                  Manually re-enter this exact address in both fields below to verify and finalize your replacement.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Enter Approved New Email Address <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    required
                    autoFocus
                    value={emailInput1}
                    onChange={(e) => setEmailInput1(e.target.value)}
                    placeholder="e.g. approved.email@example.com"
                    className="w-full pl-9 pr-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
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
                    value={emailInput2}
                    onChange={(e) => setEmailInput2(e.target.value)}
                    placeholder="Re-enter approved email address"
                    className="w-full pl-9 pr-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-kits-blue/20 focus:border-kits-blue"
                  />
                </div>
              </div>

              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-[10.5px] text-amber-900 flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Confirming this action will immediately update your login email. Your permanent student ID and all academic records remain safely connected.
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setStage('TERMS')}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !emailInput1.trim() || !emailInput2.trim()}
                  className="px-5 py-2.5 rounded-xl bg-kits-red hover:bg-red-700 text-white font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      <span>Updating Identity...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>CONFIRM ACCOUNT REPLACEMENT</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STAGE 4: SUCCESS */}
          {stage === 'SUCCESS' && (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center animate-in zoom-in-75">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-gray-900 tracking-tight">
                  Account Replacement Completed!
                </h4>
                <p className="text-xs text-gray-600 max-w-sm mx-auto">
                  Your login email address has been successfully updated in KITS-EOS.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-left space-y-2 max-w-sm mx-auto font-mono text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Previous Login Email</span>
                  <span className="text-slate-500 line-through">{completedOldEmail}</span>
                </div>
                <div className="pt-2 border-t border-slate-200/70">
                  <span className="text-[10px] uppercase font-bold text-emerald-700 block">New Active Login Email</span>
                  <span className="font-bold text-emerald-800">{completedNewEmail}</span>
                </div>
              </div>

              <p className="text-[11px] text-gray-500 max-w-sm mx-auto">
                Please use your new email address for all future logins. You can switch back to your previous email at any time from your profile.
              </p>

              <div className="pt-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white font-bold transition shadow-sm cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
