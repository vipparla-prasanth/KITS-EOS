import { useState, useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isSessionValid } from '@kits-eos/shared/src/utils/sessionLifecycle';
import { isValidSection } from '@kits-eos/shared/src/constants/academic';
import {
  isPrivacyNoticeAcknowledged,
  fetchCurrentPublishedPrivacyNotice,
  getCachedPublishedPrivacyNotice,
  CURRENT_PRIVACY_NOTICE_VERSION
} from '@kits-eos/shared/src/utils/privacyNotice';
import { AccountSuspendedScreen } from './AccountSuspendedScreen';

export function ProtectedRoute() {
  const { user, profile, suspendedInfo, isLoading, isAuthTransitioning } = useAuth();
  const location = useLocation();
  const isAuthenticated = Boolean(user && isSessionValid());
  const initialCachedNotice = getCachedPublishedPrivacyNotice();
  const [publishedVersion, setPublishedVersion] = useState<string>(
    initialCachedNotice?.version || CURRENT_PRIVACY_NOTICE_VERSION
  );
  const [isVersionLoading, setIsVersionLoading] = useState(() => isAuthenticated && !initialCachedNotice);
  const [sessionTick, setSessionTick] = useState(0);

  // Revalidate session immediately when restored from browser back/forward cache (bfcache)
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || !isSessionValid()) {
        setSessionTick((t) => t + 1);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setIsVersionLoading(false);
      return;
    }

    const cached = getCachedPublishedPrivacyNotice();
    if (cached) {
      setPublishedVersion(cached.version);
      setIsVersionLoading(false);
      return;
    }

    let active = true;
    setIsVersionLoading(true);
    fetchCurrentPublishedPrivacyNotice()
      .then((notice) => {
        if (active) {
          setPublishedVersion(notice.version);
          setIsVersionLoading(false);
        }
      })
      .catch(() => {
        if (active) setIsVersionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (isLoading || isAuthTransitioning || isVersionLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-kits-red"></div>
      </div>
    );
  }

  // Synchronously enforce active session marker and 1-hour boundary (including after bfcache back-navigation)
  void sessionTick;
  if (!user || !isSessionValid()) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (suspendedInfo) {
    return <AccountSuspendedScreen />;
  }

  // If student profile has not been completed or section is missing, enforce completion before entering protected student features
  const hasValidSection = Boolean(
    profile && isValidSection(profile.section, profile.other_section)
  );

  if (!profile || !hasValidSection) {
    return <Navigate to="/complete-profile" replace />;
  }

  // Mandatory Privacy Notice check:
  // If the student has not acknowledged the exact published version,
  // do NOT mount protected content. The global PrivacyNoticeAcknowledgementModal in StudentLayout
  // displays the full-screen mandatory review flow while preserving the authenticated session.
  const isAcknowledged = isPrivacyNoticeAcknowledged(profile, publishedVersion);
  if (!isAcknowledged) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] p-8 text-center" aria-hidden="true">
        <div className="max-w-md p-6 bg-blue-50/80 border border-blue-200/80 rounded-3xl text-blue-950 shadow-sm">
          <p className="font-black text-sm uppercase tracking-wider text-blue-900">Privacy Notice Review Required</p>
          <p className="text-xs text-blue-700 mt-1.5 font-medium leading-relaxed">
            Please review and acknowledge the updated institutional Privacy Notice to access this protected area.
          </p>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
