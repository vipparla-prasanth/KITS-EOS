/**
 * ==============================================================================
 * KITS-EOS Multi-Portal Routing and Environment Configuration
 * ==============================================================================
 * Centralizes cross-portal URL resolution between:
 * 1. Admin & Coordinator Portal (default local: port 5173, prod: https://kitsakshar-eos-central.web.app)
 * 2. Public Student Portal (default local: port 5174, prod: https://kits-akshar-eos.web.app)
 * 
 * Strict Architecture Rules:
 * - Never assume Admin and Student share the same origin, domain, or route tree.
 * - Always read and validate VITE_PUBLIC_PORTAL_URL from environment.
 * - Localhost preservation: In dev mode, targets local student port (5174).
 * - Production: Targets authoritative public student domain (https://kits-akshar-eos.web.app).
 * - Meaningful error on missing/invalid configuration. Never silently navigate to wrong portal.
 * ==============================================================================
 */

export const DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL = 'https://kits-akshar-eos.web.app';
export const DEFAULT_PRODUCTION_ADMIN_PORTAL_URL = 'https://kitsakshar-eos-central.web.app';
export const DEFAULT_DEV_PUBLIC_PORTAL_URL = 'http://localhost:5174';
export const DEFAULT_DEV_ADMIN_PORTAL_URL = 'http://localhost:5173';

/**
 * Checks whether a string represents a valid HTTP or HTTPS URL.
 */
export function isValidUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Resolves the base URL of the Student/Public Portal.
 * 
 * Resolution Priority:
 * 1. Environment variable: VITE_PUBLIC_PORTAL_URL (via import.meta.env or process.env)
 * 2. Active browser origin ONLY IF verified to be a known public student origin (e.g. port 5174 or kits-akshar-eos)
 * 3. Environment mode fallback:
 *    - In production mode (VITE_APP_ENV='production' or MODE='production'): DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL
 *    - In development mode: DEFAULT_DEV_PUBLIC_PORTAL_URL
 * 
 * Throws a descriptive error if resolution fails or URL format is invalid.
 */
export function resolvePublicPortalUrl(options?: {
  rawUrl?: string;
  strict?: boolean;
  mode?: string;
  appEnv?: string;
}): string {
  const envSource = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
  const gProcess = typeof globalThis !== 'undefined' ? (globalThis as any).process : undefined;
  const processEnv = gProcess?.env || {};

  const raw = (
    options?.rawUrl ||
    envSource.VITE_PUBLIC_PORTAL_URL ||
    processEnv.VITE_PUBLIC_PORTAL_URL ||
    ''
  ).trim();

  if (raw) {
    const cleaned = raw.replace(/\/+$/, '');
    if (!isValidUrl(cleaned)) {
      throw new Error(
        `[PortalConfig] FATAL: Invalid VITE_PUBLIC_PORTAL_URL format: "${raw}". Expected format: http://localhost:5174 or https://kits-akshar-eos.web.app`
      );
    }
    return cleaned;
  }

  // If in browser and current origin is verified as student portal origin, use it
  if (typeof window !== 'undefined' && window.location) {
    const currentOrigin = (window.location.origin || '').replace(/\/+$/, '');
    const isStudentOrigin = 
      currentOrigin.includes(':5174') || 
      currentOrigin.includes('kits-akshar-eos.web.app') || 
      currentOrigin.includes('kits-akshar-eos.firebaseapp.com');

    if (isStudentOrigin) {
      return currentOrigin;
    }
  }

  // Fallback based on application mode
  const mode = (
    options?.mode ||
    processEnv.NODE_ENV ||
    envSource.MODE ||
    'development'
  ).toLowerCase();

  const appEnv = (
    options?.appEnv ||
    processEnv.VITE_APP_ENV ||
    envSource.VITE_APP_ENV ||
    ''
  ).toLowerCase();

  const isProd = mode === 'production' || appEnv === 'production';

  if (options?.strict) {
    throw new Error(
      `[PortalConfig] FATAL: VITE_PUBLIC_PORTAL_URL is missing. Please configure VITE_PUBLIC_PORTAL_URL in your .env or .env.production file.`
    );
  }

  return isProd ? DEFAULT_PRODUCTION_PUBLIC_PORTAL_URL : DEFAULT_DEV_PUBLIC_PORTAL_URL;
}

/**
 * Builds the full direct URL to an event gallery in the Public Student Portal.
 * e.g. "http://localhost:5174/gallery/5f542fd8-af2c-49f4-b540-fd53ff04d4ef"
 * 
 * Validates that galleryId is provided.
 */
export function getPublicGalleryUrl(
  galleryId: string,
  options?: { rawBaseUrl?: string; mode?: string; appEnv?: string }
): string {
  if (!galleryId || typeof galleryId !== 'string') {
    throw new Error('[PortalConfig] getPublicGalleryUrl requires a valid galleryId string.');
  }

  const base = resolvePublicPortalUrl({
    rawUrl: options?.rawBaseUrl,
    mode: options?.mode,
    appEnv: options?.appEnv
  });
  const cleanId = galleryId.trim();
  return `${base}/gallery/${encodeURIComponent(cleanId)}`;
}
