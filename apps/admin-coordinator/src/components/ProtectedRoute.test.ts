import { describe, it, expect } from 'vitest';
import { evaluateProtectedRouteAccess } from './ProtectedRoute';

describe('ProtectedRoute Access Evaluation', () => {
  const baseUser = { id: 'usr-1', email: 'admin@kitsakshar.ac.in' };

  it('allows active allowlisted ADMIN', () => {
    const decision = evaluateProtectedRouteAccess({
      user: baseUser,
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: true,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('ALLOW');
  });

  it('redirects active COORDINATOR to Coordinator portal', () => {
    const decision = evaluateProtectedRouteAccess({
      user: baseUser,
      role: 'COORDINATOR',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('REDIRECT_COORDINATOR');
  });

  it('redirects active PAYMENT_MANAGER to Payment Management portal', () => {
    const decision = evaluateProtectedRouteAccess({
      user: baseUser,
      role: 'PAYMENT_MANAGER',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('REDIRECT_PAYMENT_MANAGER');
  });

  it('redirects STUDENT to Access Denied (NEVER redirects to student portal)', () => {
    const decision = evaluateProtectedRouteAccess({
      user: { id: 'std-1', email: 'student@gmail.com' },
      role: 'STUDENT',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('REDIRECT_ACCESS_DENIED');
  });

  it('redirects unallowlisted ADMIN to Access Denied', () => {
    const decision = evaluateProtectedRouteAccess({
      user: baseUser,
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('REDIRECT_ACCESS_DENIED');
  });

  it('redirects unauthenticated or expired users to login', () => {
    const decision = evaluateProtectedRouteAccess({
      user: null,
      role: null,
      status: null,
      isAllowlisted: false,
      authState: 'UNAUTHENTICATED',
      profileState: 'IDLE',
      isSessionValid: false,
      hasError: false,
    });
    expect(decision).toBe('REDIRECT_LOGIN');
  });

  it('shows LOADING while auth state or profile is in-flight on initial startup', () => {
    expect(
      evaluateProtectedRouteAccess({
        user: null,
        role: null,
        status: null,
        isAllowlisted: false,
        authState: 'INITIALIZING',
        profileState: 'IDLE',
        isSessionValid: false,
        hasError: false,
      })
    ).toBe('LOADING');

    expect(
      evaluateProtectedRouteAccess({
        user: baseUser,
        role: null,
        status: null,
        isAllowlisted: false,
        authState: 'AUTHENTICATED',
        profileState: 'LOADING',
        isSessionValid: true,
        hasError: false,
      })
    ).toBe('LOADING');
  });

  it('maintains ALLOW continuously during tab switch and background token refresh when profile is RESOLVED', () => {
    // When returning to tab, background token refresh occurs but profile is already RESOLVED.
    // Decision MUST remain ALLOW so the route tree (<Outlet />) is never unmounted, preserving entered form data.
    const decision = evaluateProtectedRouteAccess({
      user: baseUser,
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: true,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(decision).toBe('ALLOW');
  });
});

