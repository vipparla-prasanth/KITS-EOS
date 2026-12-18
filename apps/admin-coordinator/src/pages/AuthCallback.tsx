import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isSessionValid } from '@kits-eos/shared/src/utils/sessionLifecycle';

/**
 * KITS-EOS Institutional OAuth Callback Handler
 * Dedicated callback resolver that recovers the incoming OAuth session,
 * verifies authoritative backend role/permission data, and routes the user
 * to the appropriate dashboard (Admin, Coordinator, Payment Manager) or Access Denied.
 *
 * Guarantees:
 * - Browser stays within the local or deployed application origin.
 * - Prevents unwanted redirect to student-facing applications.
 * - Evaluates server-verified roles rather than email-based assumptions.
 */
export interface AuthCallbackRoutingParams {
  user: any;
  role: string | null;
  status: string | null;
  isAllowlisted: boolean;
  authState: string;
  profileState: string;
  isSessionValid: boolean;
  hasError: boolean;
}

/**
 * Pure deterministic route evaluator for OAuth callback resolution.
 * Guarantees role-based destination resolution and isolates administrative flows.
 */
export function determineAuthCallbackDestination(params: AuthCallbackRoutingParams): string {
  if (params.hasError || params.profileState === 'ERROR') {
    return '/access-denied';
  }
  if (params.authState === 'UNAUTHENTICATED') {
    return '/';
  }
  if (params.authState === 'AUTHENTICATED' && params.profileState === 'RESOLVED' && params.user && params.isSessionValid) {
    if (params.role === 'ADMIN' && params.status === 'ACTIVE' && params.isAllowlisted) {
      return '/admin';
    }
    if (params.role === 'COORDINATOR' && params.status === 'ACTIVE') {
      return '/coordinator';
    }
    if (params.role === 'PAYMENT_MANAGER' && params.status === 'ACTIVE') {
      return '/payment-management';
    }
    return '/access-denied';
  }
  return '/auth/callback'; // Still in-flight
}

export function AuthCallback() {
  const { user, role, status, isAllowlisted, authState, profileState, error } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const destination = determineAuthCallbackDestination({
      user,
      role,
      status,
      isAllowlisted,
      authState,
      profileState,
      isSessionValid: isSessionValid(),
      hasError: Boolean(error),
    });

    if (destination !== '/auth/callback') {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('kits_eos_oauth_intent');
      }
      navigate(destination, { replace: true });
    }
  }, [authState, profileState, user, role, status, isAllowlisted, error, navigate]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-4">
      <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-kits-red border-t-transparent"></div>
        <div>
          <h2 className="text-base font-bold text-gray-900 tracking-tight">
            Completing Institutional Authentication
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Verifying administrative credentials and authorizations...
          </p>
        </div>
      </div>
    </div>
  );
}
