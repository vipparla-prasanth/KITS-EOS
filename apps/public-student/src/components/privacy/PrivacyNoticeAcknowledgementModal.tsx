import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '@kits-eos/shared/src/api/client';
import { isSessionValid } from '@kits-eos/shared/src/utils/sessionLifecycle';
import {
  CURRENT_PRIVACY_NOTICE_VERSION,
  isPrivacyNoticeAcknowledged,
  fetchCurrentPublishedPrivacyNotice,
  FALLBACK_PRIVACY_NOTICE,
  type PublishedPrivacyNoticeData
} from '@kits-eos/shared/src/utils/privacyNotice';
import { ShieldCheck, ExternalLink, Loader2, AlertCircle, FileText } from 'lucide-react';

interface PrivacyNoticeModalProps {
  forceOpen?: boolean;
  targetVersion?: string;
}

export function PrivacyNoticeAcknowledgementModal({ forceOpen = false, targetVersion }: PrivacyNoticeModalProps) {
  const { user, profile, isLoading, isAuthTransitioning, refreshProfile } = useAuth();
  const [isOpen, setIsOpen] = useState(forceOpen);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasConfirmedCheckbox, setHasConfirmedCheckbox] = useState(false);
  const [noticeData, setNoticeData] = useState<PublishedPrivacyNoticeData>(FALLBACK_PRIVACY_NOTICE);
  const [hasLoadedNotice, setHasLoadedNotice] = useState(false);

  const isAuthenticatedUser = Boolean(user && isSessionValid());

  // 1. Fetch the authoritative current published notice version and content from Supabase
  // Only invoked for authenticated users (or explicit forceOpen) to avoid anonymous RPC overhead on public routes
  useEffect(() => {
    if (!forceOpen && (isLoading || isAuthTransitioning || !isAuthenticatedUser)) {
      if (!forceOpen) {
        setHasLoadedNotice(false);
        setIsOpen(false);
      }
      return;
    }

    let active = true;
    async function loadPublishedNotice() {
      try {
        const data = await fetchCurrentPublishedPrivacyNotice();
        if (active) {
          setNoticeData(data);
          setHasLoadedNotice(true);
        }
      } catch {
        if (active) {
          setNoticeData(FALLBACK_PRIVACY_NOTICE);
          setHasLoadedNotice(true);
        }
      }
    }
    loadPublishedNotice();
    return () => {
      active = false;
    };
  }, [forceOpen, isLoading, isAuthTransitioning, isAuthenticatedUser, user?.id]);

  // 2. Determine modal visibility based on exact version matching
  useEffect(() => {
    if (isLoading || isAuthTransitioning || !hasLoadedNotice) {
      return;
    }

    const activePublishedVersion = targetVersion || noticeData.version || CURRENT_PRIVACY_NOTICE_VERSION;
    const isAuthenticated = Boolean(user && isSessionValid());

    if (!isAuthenticated || !profile) {
      setIsOpen(false);
      return;
    }

    // Mandatory version check:
    // If student has NOT acknowledged the exact published version, immediately display mandatory modal
    const isAcknowledged = isPrivacyNoticeAcknowledged(profile, activePublishedVersion);
    setIsOpen(!isAcknowledged || forceOpen);
  }, [isLoading, isAuthTransitioning, hasLoadedNotice, user, profile, targetVersion, noticeData.version, forceOpen]);

  // 3. Authoritative acknowledgement submission
  const handleAcknowledge = async () => {
    if (isAcknowledging || !hasConfirmedCheckbox) return;

    try {
      setIsAcknowledging(true);
      setErrorMessage(null);

      const versionToAcknowledge = noticeData.version || targetVersion || CURRENT_PRIVACY_NOTICE_VERSION;

      // Invoke server-authoritative SECURITY DEFINER RPC
      const { data, error: ackErr } = await supabase.rpc('acknowledge_privacy_notice', {
        p_version: versionToAcknowledge
      });

      if (ackErr) {
        throw new Error(ackErr.message || 'Network error recording privacy acknowledgement.');
      }

      if (!data?.success) {
        throw new Error(data?.error || 'Failed to record privacy acknowledgement.');
      }

      // Refresh in-memory student profile to update privacy status immediately
      await refreshProfile();
      setIsOpen(false);
    } catch (err: any) {
      console.error('[Privacy] Failed to acknowledge privacy notice:', err);
      setErrorMessage(err.message || 'Unable to record privacy acknowledgement. Please try again.');
    } finally {
      setIsAcknowledging(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  const activeVersion = noticeData.version || targetVersion || CURRENT_PRIVACY_NOTICE_VERSION;

  return (
    <div 
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-notice-modal-title"
    >
      <div className="relative max-w-xl w-full bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-gray-200/90 flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
        
        {/* Header: Title, Version Badge, Effective Date */}
        <div className="flex items-start gap-3.5 pb-2 border-b border-gray-100">
          <div className="h-12 w-12 rounded-2xl bg-blue-50 text-kits-blue border border-blue-200/60 flex items-center justify-center shrink-0 shadow-2xs">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="privacy-notice-modal-title" className="text-base sm:text-lg font-black text-gray-900 tracking-tight">
                Privacy Notice — Review Required
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-kits-blue border border-blue-200/60 font-mono">
                Version {activeVersion}
              </span>
            </div>
            <p className="text-xs text-gray-500 font-medium mt-0.5">
              Effective Date: <span className="font-semibold text-gray-700">{noticeData.effective_date}</span>
            </p>
          </div>
        </div>

        {/* Required Welcome / Instructional Notice */}
        <div className="space-y-2 text-xs text-gray-600 leading-relaxed">
          <p className="font-semibold text-gray-800">
            Welcome to KITS-EOS. Our Privacy Notice explains how your personal information is collected, used, stored and protected while using the platform.
          </p>
          <p className="text-gray-500">
            Please review the latest Privacy Notice and acknowledge that you have read and understood it before continuing.
          </p>
        </div>

        {/* Complete Privacy Notice Content — Scrollable Document Area */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold text-gray-500 px-1">
            <span className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-gray-400" />
              <span>Complete Privacy Notice Document</span>
            </span>
            <span className="text-[10px] text-gray-400 uppercase font-mono">Scroll to inspect</span>
          </div>

          <div 
            tabIndex={0}
            className="max-h-64 sm:max-h-72 overflow-y-auto p-4 bg-slate-50 border border-slate-200/90 rounded-2xl text-xs text-slate-700 leading-relaxed font-sans whitespace-pre-line space-y-3 shadow-inner focus:outline-hidden focus:ring-1 focus:ring-kits-blue"
            aria-label="Scrollable Privacy Notice Document Content"
          >
            {noticeData.content}
          </div>
        </div>

        {/* Link to Full Privacy Policy and Terms & Conditions Separately */}
        <div className="p-3 bg-gray-50 border border-gray-200/70 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-gray-500 text-[11px]">Separate institutional agreements:</span>
          <div className="flex items-center gap-3 font-bold">
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-kits-blue hover:underline"
            >
              <span>Complete Privacy Policy</span>
              <ExternalLink className="h-3 w-3 text-kits-blue" />
            </a>
            <span className="text-gray-300">•</span>
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-kits-red hover:underline"
            >
              <span>Terms & Conditions</span>
              <ExternalLink className="h-3 w-3 text-kits-red" />
            </a>
          </div>
        </div>

        {/* Mandatory Acknowledgement Checkbox */}
        <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-2xl flex items-start gap-3">
          <input
            id="mandatory-privacy-ack-checkbox"
            type="checkbox"
            checked={hasConfirmedCheckbox}
            onChange={(e) => setHasConfirmedCheckbox(e.target.checked)}
            disabled={isAcknowledging}
            className="mt-0.5 w-4 h-4 rounded text-kits-blue focus:ring-kits-blue cursor-pointer shrink-0 disabled:opacity-50"
          />
          <label
            htmlFor="mandatory-privacy-ack-checkbox"
            className="text-xs font-semibold text-blue-950 cursor-pointer select-none leading-snug"
          >
            I have reviewed and acknowledge the KITS-EOS Privacy Notice, including how my personal information is collected and processed.
          </label>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Primary Action Button (Disabled until checkbox is selected; strictly no dismiss/postpone) */}
        <div className="pt-1">
          <button
            type="button"
            onClick={handleAcknowledge}
            disabled={isAcknowledging || !hasConfirmedCheckbox}
            className="w-full btn-liquid btn-primary-blue inline-flex items-center justify-center gap-2 py-3 px-5 rounded-2xl text-xs font-black uppercase tracking-wider text-white shadow-md hover:shadow-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isAcknowledging ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Recording Acknowledgement...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                <span>ACKNOWLEDGE & CONTINUE</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
