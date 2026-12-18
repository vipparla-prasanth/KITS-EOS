import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { CookieConsentBanner } from '@kits-eos/shared/src/components/CookieConsentBanner';
import { isSessionValid } from '@kits-eos/shared/src/utils/sessionLifecycle';
import { supabase } from '@kits-eos/shared/src/api/client';
import { StudentNavbar } from './StudentNavbar';
import { StudentFooter } from './StudentFooter';
import { ScrollProgressBar } from '../ui/ScrollProgressBar';
import { LoadingState } from '../ui/LoadingState';
import { StudentPageLoadingFallback } from '../ui/StudentPageLoadingFallback';
import { AppUpdateNotification } from '../ui/AppUpdateNotification';
import { initializeAppUpdateService } from '../../services/appUpdateService';
const AccountReplacementWorkflowModal = safeLazy(
  () => import('../account/AccountReplacementWorkflowModal').then((m) => ({ default: m.AccountReplacementWorkflowModal })),
  'AccountReplacementWorkflowModal',
  { silentFallback: true }
);
const PrivacyNoticeAcknowledgementModal = safeLazy(
  () => import('../privacy/PrivacyNoticeAcknowledgementModal').then((m) => ({ default: m.PrivacyNoticeAcknowledgementModal })),
  'PrivacyNoticeAcknowledgementModal',
  { silentFallback: true }
);
import { ErrorBoundary } from '../ErrorBoundary';
import { safeLazy } from '../../utils/safeLazy';
import { scheduleChunkRecoveryHealthReset } from '../../utils/chunkRecovery';
import type { StudentAccountReplacementRequest } from '../../utils/studentEmailLogic';

const KeosAssistant = safeLazy(() => import('../assistant/KeosAssistant'), 'KeosAssistant', {
  silentFallback: true,
});

export function StudentLayout() {
  const { user, isLoading, isAuthTransitioning, refreshProfile } = useAuth();
  const location = useLocation();
  const [mountSecondaryWidgets, setMountSecondaryWidgets] = useState(false);
  const [approvalModalState, setApprovalModalState] = useState<{
    isOpen: boolean;
    request: StudentAccountReplacementRequest | null;
  }>({ isOpen: false, request: null });

  // Check for approved account replacement requests that require student in-app confirmation
  useEffect(() => {
    if (!user?.id || !isSessionValid()) return;

    let active = true;
    async function checkApprovedReplacement() {
      try {
        const { data, error } = await supabase.rpc('student_get_account_replacement_status');
        if (!active || error || !data) return;

        const activeReq = data.active_request as StudentAccountReplacementRequest | null;
        if (activeReq && activeReq.status === 'APPROVED') {
          const dismissKey = `dismissed_replacement_popup_${activeReq.id}`;
          if (!sessionStorage.getItem(dismissKey)) {
            setApprovalModalState({
              isOpen: true,
              request: activeReq,
            });
          }
        }
      } catch {
        // Non-blocking
      }
    }

    checkApprovedReplacement();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleDismissApprovalModal = () => {
    if (approvalModalState.request) {
      try {
        sessionStorage.setItem(`dismissed_replacement_popup_${approvalModalState.request.id}`, 'true');
      } catch {
        // silent
      }
    }
    setApprovalModalState({ isOpen: false, request: null });
  };

  const handleSuccessApprovalModal = async (_newEmail: string) => {
    if (approvalModalState.request) {
      try {
        sessionStorage.removeItem(`dismissed_replacement_popup_${approvalModalState.request.id}`);
      } catch {
        // silent
      }
    }
    await refreshProfile();
  };

  useEffect(() => {
    const cancelStabilityReset = scheduleChunkRecoveryHealthReset();
    let cleanup: (() => void) | undefined;
    const timer = setTimeout(() => {
      cleanup = initializeAppUpdateService();
    }, 2500);
    return () => {
      cancelStabilityReset();
      clearTimeout(timer);
      cleanup?.();
    };
  }, []);

  // Defer non-critical floating widgets (KeosAssistant, CookieConsent) past initial LCP window
  useEffect(() => {
    let timer: any;
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const handle = (window as any).requestIdleCallback(() => setMountSecondaryWidgets(true), { timeout: 2000 });
      return () => (window as any).cancelIdleCallback(handle);
    } else {
      timer = setTimeout(() => setMountSecondaryWidgets(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  const isProtectedPath = [
    '/dashboard',
    '/my-registrations',
    '/registrations',
    '/attendance',
    '/certificates',
    '/achievements',
    '/results',
    '/feedback',
    '/complaints',
    '/notifications',
    '/profile',
    '/complete-profile'
  ].some(p => location.pathname.startsWith(p));

  const isAuthRoute = location.pathname === '/login' || location.pathname === '/signup';
  const isPolicyRoute = [
    '/terms',
    '/privacy',
    '/cookies',
    '/cookie-policy'
  ].some(p => location.pathname === p);

  // Intermediate authenticated loading occurs during active session bootstrap ONLY for protected paths
  // or when an authenticated session transitions into protected routes.
  // Public pages (/, /events, etc.) and auth routes (/login, /signup) must NEVER be blocked by the full-screen spinner.
  const isIntermediateLoading = (!isAuthRoute && isAuthTransitioning) || (isLoading && isProtectedPath && isSessionValid());

  if (isIntermediateLoading) {
    return <StudentPageLoadingFallback message={isAuthTransitioning ? 'Authenticating student session...' : 'Loading KITS Student Portal...'} />;
  }

  // Dedicated full-screen examination viewport for active assessment attempts
  const isExamAttempt = Boolean(location.pathname.match(/\/assessments\/[^/]+\/attempt/));
  if (isExamAttempt) {
    return (
      <div className="min-h-screen bg-gray-100 flex flex-col font-sans select-none overflow-x-clip">
        <Suspense fallback={<StudentPageLoadingFallback message="Initializing Examination Cockpit..." />}>
          <Outlet />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans selection:bg-red-100 selection:text-kits-red overflow-x-clip">
      <ScrollProgressBar />
      <StudentNavbar />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <ErrorBoundary>
          <Suspense fallback={<LoadingState message="Loading page..." />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <StudentFooter />
      {mountSecondaryWidgets && (
        <>
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <KeosAssistant />
            </Suspense>
          </ErrorBoundary>
          <ErrorBoundary fallback={null}>
            <CookieConsentBanner />
          </ErrorBoundary>
        </>
      )}
      <AppUpdateNotification />

      {Boolean(user && !isPolicyRoute && !isExamAttempt) && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <PrivacyNoticeAcknowledgementModal />
          </Suspense>
        </ErrorBoundary>
      )}

      {approvalModalState.isOpen && approvalModalState.request && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <AccountReplacementWorkflowModal
              isOpen={approvalModalState.isOpen}
              request={approvalModalState.request}
              currentEmail={user?.email || ''}
              onClose={handleDismissApprovalModal}
              onSuccess={handleSuccessApprovalModal}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}

