import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isSessionValid } from '@kits-eos/shared/src/utils/sessionLifecycle';

export type ProtectedRouteDecision = 
  | 'LOADING' 
  | 'REDIRECT_LOGIN' 
  | 'ERROR' 
  | 'REDIRECT_COORDINATOR' 
  | 'REDIRECT_PAYMENT_MANAGER' 
  | 'REDIRECT_ACCESS_DENIED' 
  | 'ALLOW';

export function evaluateProtectedRouteAccess(params: {
  user: any;
  role: string | null;
  status: string | null;
  isAllowlisted: boolean;
  authState: string;
  profileState: string;
  isSessionValid: boolean;
  hasError: boolean;
}): ProtectedRouteDecision {
  if (params.authState === 'INITIALIZING' || params.profileState === 'LOADING' || (params.authState === 'AUTHENTICATED' && params.profileState === 'IDLE')) {
    return 'LOADING';
  }
  if (params.authState === 'UNAUTHENTICATED' || !params.user || !params.isSessionValid) {
    return 'REDIRECT_LOGIN';
  }
  if (params.profileState === 'ERROR' || params.hasError) {
    return 'ERROR';
  }
  if (params.role === 'COORDINATOR' && params.status === 'ACTIVE') {
    return 'REDIRECT_COORDINATOR';
  }
  if (params.role === 'PAYMENT_MANAGER' && params.status === 'ACTIVE') {
    return 'REDIRECT_PAYMENT_MANAGER';
  }
  if (params.role !== 'ADMIN' || params.status !== 'ACTIVE' || !params.isAllowlisted) {
    return 'REDIRECT_ACCESS_DENIED';
  }
  return 'ALLOW';
}

export function ProtectedRoute() {
  const { user, role, status, isAllowlisted, authState, profileState, error } = useAuth();

  const decision = evaluateProtectedRouteAccess({
    user,
    role,
    status,
    isAllowlisted,
    authState,
    profileState,
    isSessionValid: isSessionValid(),
    hasError: Boolean(error),
  });

  if (decision === 'LOADING') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-kits-red mb-4"></div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
          Verifying Institutional Credentials...
        </p>
      </div>
    );
  }

  if (decision === 'REDIRECT_LOGIN') {
    return <Navigate to="/" replace />;
  }

  if (decision === 'ERROR') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-4">
        <div className="text-center p-8 bg-white shadow sm:rounded-lg max-w-md w-full border border-gray-200">
          <h2 className="text-2xl font-bold text-red-600 mb-4">System Error</h2>
          <p className="text-gray-600 mb-6">We encountered an error while verifying your authorization.</p>
          <p className="text-sm text-gray-500 bg-gray-100 p-3 rounded text-left overflow-hidden text-ellipsis whitespace-nowrap">
            {error?.message || 'Failed to verify administrative authorization profile.'}
          </p>
        </div>
      </div>
    );
  }

  if (decision === 'REDIRECT_COORDINATOR') {
    return <Navigate to="/coordinator" replace />;
  }

  if (decision === 'REDIRECT_PAYMENT_MANAGER') {
    return <Navigate to="/payment-management" replace />;
  }

  if (decision === 'REDIRECT_ACCESS_DENIED') {
    return <Navigate to="/access-denied" replace />;
  }

  return <Outlet />;
}
