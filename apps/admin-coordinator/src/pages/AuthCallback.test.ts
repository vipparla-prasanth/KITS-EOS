import { describe, it, expect } from 'vitest';
import { determineAuthCallbackDestination } from './AuthCallback';

describe('AuthCallback Destination Routing', () => {
  const baseUser = { id: 'usr-123', email: 'test@kitsakshar.ac.in' };

  it('routes authorized active allowlisted ADMIN to /admin', () => {
    const dest = determineAuthCallbackDestination({
      user: baseUser,
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: true,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/admin');
  });

  it('routes authorized active COORDINATOR to /coordinator', () => {
    const dest = determineAuthCallbackDestination({
      user: baseUser,
      role: 'COORDINATOR',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/coordinator');
  });

  it('routes authorized active PAYMENT_MANAGER to /payment-management', () => {
    const dest = determineAuthCallbackDestination({
      user: baseUser,
      role: 'PAYMENT_MANAGER',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/payment-management');
  });

  it('rejects STUDENT user and routes to /access-denied (NEVER redirects to student portal)', () => {
    const dest = determineAuthCallbackDestination({
      user: { id: 'std-999', email: 'student@gmail.com' },
      role: 'STUDENT',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/access-denied');
  });

  it('rejects unallowlisted ADMIN and routes to /access-denied', () => {
    const dest = determineAuthCallbackDestination({
      user: { id: 'adm-000', email: 'unallowlisted@gmail.com' },
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/access-denied');
  });

  it('rejects inactive or suspended ADMIN and routes to /access-denied', () => {
    const dest = determineAuthCallbackDestination({
      user: baseUser,
      role: 'ADMIN',
      status: 'DEACTIVATED',
      isAllowlisted: true,
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/access-denied');
  });

  it('routes to /access-denied if auth resolution has an error', () => {
    const dest = determineAuthCallbackDestination({
      user: null,
      role: null,
      status: null,
      isAllowlisted: false,
      authState: 'UNAUTHENTICATED',
      profileState: 'ERROR',
      isSessionValid: false,
      hasError: true,
    });
    expect(dest).toBe('/access-denied');
  });

  it('routes unauthenticated users back to login /', () => {
    const dest = determineAuthCallbackDestination({
      user: null,
      role: null,
      status: null,
      isAllowlisted: false,
      authState: 'UNAUTHENTICATED',
      profileState: 'IDLE',
      isSessionValid: false,
      hasError: false,
    });
    expect(dest).toBe('/');
  });

  it('remains on /auth/callback while auth state is resolving', () => {
    const dest = determineAuthCallbackDestination({
      user: baseUser,
      role: null,
      status: null,
      isAllowlisted: false,
      authState: 'AUTHENTICATED',
      profileState: 'LOADING',
      isSessionValid: true,
      hasError: false,
    });
    expect(dest).toBe('/auth/callback');
  });
});

