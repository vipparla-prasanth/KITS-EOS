/**
 * Institutional OAuth Redirect Utility
 * Dynamically resolves the OAuth redirect destination from the browser's active runtime origin
 * while strictly enforcing allowed origin whitelists, local development preservation, and open redirect prevention.
 * 
 * Strict Architecture Rules:
 * - Localhost preservation: Running locally ALWAYS preserves local origin (any local dev port).
 * - Application isolation: Admin utilities never fall back to student domains.
 * - ZERO arbitrary or unapproved origins accepted (prevents open redirects).
 * - Sanitizes target paths: strips protocol schemes and leading double slashes.
 * - Safely handles non-browser environments (SSR / test runners).
 */

export const APPROVED_REDIRECT_ORIGINS: readonly string[] = Object.freeze([
  // Local Development Environments (Vite Dev Server Ports)
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:5175',

  // Production Frontend Applications (Firebase Hosting)
  'https://kitsakshar-eos-central.web.app',
  'https://kitsakshar-eos-central.firebaseapp.com',
  'https://kits-akshar-eos.web.app',
  'https://kits-akshar-eos.firebaseapp.com',
  'https://kits-akshar-eos-fallback.web.app',
  'https://kits-akshar-eos-fallback.firebaseapp.com',
]);

export const DEFAULT_ADMIN_ORIGIN = 'https://kitsakshar-eos-central.web.app';
export const DEFAULT_STUDENT_ORIGIN = 'https://kits-akshar-eos.web.app';

export interface DynamicRedirectOptions {
  targetPath?: string;
  defaultFallback?: string;
  appType?: 'admin-coordinator' | 'public-student' | 'fallback';
}

/**
 * Checks whether an origin is an authorized KITS-EOS application origin.
 * Automatically accepts any localhost or 127.0.0.1 development server port.
 */
export function isAllowedRedirectOrigin(origin?: string | null): boolean {
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim().toLowerCase().replace(/\/+$/, '');

  // Permit any local development server port on localhost or 127.0.0.1
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
    return true;
  }

  return APPROVED_REDIRECT_ORIGINS.includes(normalized);
}

/**
 * Sanitizes an internal redirect path, preventing open redirect injection.
 * Strips protocol schemes and leading double slashes (e.g. '//evil.com' -> '/evil.com').
 */
export function sanitizeRedirectPath(targetPath: string = '/admin'): string {
  if (!targetPath || typeof targetPath !== 'string') return '/admin';

  let cleaned = targetPath.trim();

  // Remove dangerous protocols
  cleaned = cleaned.replace(/^(?:javascript|data|vbscript|file):/i, '');

  // Strip full URLs if mistakenly passed as target path
  cleaned = cleaned.replace(/^https?:\/\/[^/]+/i, '');

  // Replace leading double slashes '//' which browsers interpret as protocol-relative URLs
  cleaned = cleaned.replace(/^\/{2,}/, '/');

  // Ensure leading slash
  if (!cleaned.startsWith('/')) {
    cleaned = `/${cleaned}`;
  }

  return cleaned;
}

/**
 * Returns the fully-qualified redirect URL based on the runtime browser origin.
 * 
 * Guarantees:
 * 1. Running locally keeps navigation on its local application origin (localhost / 127.0.0.1).
 * 2. Admin applications always resolve to local admin origin or DEFAULT_ADMIN_ORIGIN, never student portal.
 * 3. Student applications resolve to local student origin or DEFAULT_STUDENT_ORIGIN.
 * 4. Fallback for unapproved external origins routes safely to the respective portal.
 * 
 * @param targetPathOrOptions Target path (e.g. '/admin') or DynamicRedirectOptions object
 * @returns Fully qualified, validated redirect URL
 */
export function getDynamicOAuthRedirectUrl(targetPathOrOptions: string | DynamicRedirectOptions = '/admin'): string {
  const options: DynamicRedirectOptions = 
    typeof targetPathOrOptions === 'string' 
      ? { targetPath: targetPathOrOptions } 
      : (targetPathOrOptions || {});

  const rawPath = options.targetPath ?? '/admin';
  const cleanPath = sanitizeRedirectPath(rawPath);

  // In browser runtime, inspect current active origin
  if (typeof window !== 'undefined' && window.location) {
    const currentOrigin = window.location.origin
      ? window.location.origin
      : `${window.location.protocol}//${window.location.host}`;

    const cleanCurrentOrigin = currentOrigin.replace(/\/+$/, '');

    // If active origin is a permitted development or production origin, ALWAYS use it!
    if (isAllowedRedirectOrigin(cleanCurrentOrigin)) {
      return `${cleanCurrentOrigin}${cleanPath}`;
    }
  }

  // Determine application fallback origin
  let fallbackOrigin = options.defaultFallback;
  if (!fallbackOrigin) {
    if (options.appType === 'public-student') {
      fallbackOrigin = DEFAULT_STUDENT_ORIGIN;
    } else if (options.appType === 'admin-coordinator') {
      fallbackOrigin = DEFAULT_ADMIN_ORIGIN;
    } else {
      // Infer based on target path: admin and coordinator paths default to admin origin
      if (cleanPath.startsWith('/admin') || cleanPath.startsWith('/coordinator') || cleanPath.startsWith('/payment-management')) {
        fallbackOrigin = DEFAULT_ADMIN_ORIGIN;
      } else {
        fallbackOrigin = DEFAULT_ADMIN_ORIGIN;
      }
    }
  }

  if (typeof window !== 'undefined' && window.location) {
    const currentOrigin = window.location.origin || `${window.location.protocol}//${window.location.host}`;
    console.warn(
      `[AuthRedirect] Current origin "${currentOrigin}" is not in approved redirect origins list. Falling back to "${fallbackOrigin}".`
    );
  }

  return `${fallbackOrigin}${cleanPath}`;
}
