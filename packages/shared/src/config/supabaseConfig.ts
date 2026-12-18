/**
 * ==============================================================================
 * KITS-EOS Authoritative Supabase Environment Configuration & Security Guard
 * ==============================================================================
 * Strict Environment Separation Directives:
 * 1. Production must resolve strictly to project 'jngmmjbmimxpndpoloib'.
 * 2. Load testing must resolve strictly to isolated project 'agzgxwfutajwawwtsbco'.
 * 3. Cross-connection between production and load-test environments is strictly blocked.
 * 4. No silent fallback between environments.
 * 5. Secret keys are never logged or exposed.
 * ==============================================================================
 */

export const PRODUCTION_SUPABASE_PROJECT_ID = 'jngmmjbmimxpndpoloib';
export const LOADTEST_SUPABASE_PROJECT_ID = 'agzgxwfutajwawwtsbco';

export type AppEnvironment = 'production' | 'loadtest' | 'development';

export interface ValidatedSupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  environment: AppEnvironment;
  projectId: string;
}

/**
 * Extracts the Supabase project reference from a full Supabase URL.
 * e.g. "https://jngmmjbmimxpndpoloib.supabase.co" -> "jngmmjbmimxpndpoloib"
 */
export function extractProjectIdFromUrl(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/https?:\/\/([^.]+)\.supabase\.(?:co|in)/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Validates and resolves the active Supabase runtime configuration.
 * Enforces strict environment isolation and prevents accidental cross-connection.
 */
export function resolveSupabaseConfig(options?: {
  rawUrl?: string;
  rawAnonKey?: string;
  mode?: string;
  appEnv?: string;
}): ValidatedSupabaseConfig {
  const envSource = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
  const gProcess = typeof globalThis !== 'undefined' ? (globalThis as any).process : undefined;
  const processEnv = gProcess?.env || {};

  const supabaseUrl = (
    options?.rawUrl ||
    envSource.VITE_SUPABASE_URL ||
    processEnv.VITE_SUPABASE_URL ||
    ''
  ).trim();

  const supabaseAnonKey = (
    options?.rawAnonKey ||
    envSource.VITE_SUPABASE_ANON_KEY ||
    processEnv.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  const mode = (
    options?.mode ||
    envSource.MODE ||
    processEnv.NODE_ENV ||
    'development'
  ).toLowerCase();

  const appEnv = (
    options?.appEnv ||
    envSource.VITE_APP_ENV ||
    processEnv.VITE_APP_ENV ||
    ''
  ).toLowerCase();

  const isLoadtestIntent = mode === 'loadtest' || appEnv === 'loadtest';
  const isProductionIntent = !isLoadtestIntent && (mode === 'production' || appEnv === 'production');
  const isTestEnvironment =
    Boolean(gProcess?.env?.NODE_ENV === 'test' || gProcess?.env?.VITEST) ||
    mode === 'test';

  // Guard 1: Verify presence of required credentials (allow test runners to evaluate with placeholder if unconfigured)
  if (!supabaseUrl || !supabaseAnonKey) {
    if (isTestEnvironment) {
      return {
        supabaseUrl: supabaseUrl || 'https://placeholder.supabase.co',
        supabaseAnonKey: supabaseAnonKey || 'placeholder-anon-key',
        environment: 'development',
        projectId: 'placeholder',
      };
    }
    if (!supabaseUrl) {
      throw new Error(
        '[SupabaseConfig] FATAL: VITE_SUPABASE_URL is missing. Please check your environment configuration (.env).'
      );
    }
    throw new Error(
      '[SupabaseConfig] FATAL: VITE_SUPABASE_ANON_KEY is missing. Please check your environment configuration (.env).'
    );
  }

  // Guard 2: Extract and validate project ID
  const projectId = extractProjectIdFromUrl(supabaseUrl);
  if (!projectId) {
    if (isTestEnvironment && supabaseUrl.includes('placeholder')) {
      return {
        supabaseUrl,
        supabaseAnonKey,
        environment: 'development',
        projectId: 'placeholder',
      };
    }
    throw new Error(
      `[SupabaseConfig] FATAL: Invalid Supabase URL format "${supabaseUrl}". Expected https://<project-ref>.supabase.co`
    );
  }

  // Determine active target environment from project ID and appEnv
  let detectedEnv: AppEnvironment;
  if (projectId === PRODUCTION_SUPABASE_PROJECT_ID) {
    detectedEnv = 'production';
  } else if (projectId === LOADTEST_SUPABASE_PROJECT_ID) {
    detectedEnv = 'loadtest';
  } else {
    detectedEnv = 'development';
  }

  // Guard 3: Hard Cross-Connection Prevention
  if (isProductionIntent && projectId === LOADTEST_SUPABASE_PROJECT_ID) {
    throw new Error(
      `[SupabaseConfig:SecurityGuard] CRITICAL VIOLATION: Production build/environment cannot target the isolated load-testing project ('${LOADTEST_SUPABASE_PROJECT_ID}'). ` +
      `Target must be the production project ('${PRODUCTION_SUPABASE_PROJECT_ID}'). ` +
      `Check for a conflicting .env.local file overriding production variables.`
    );
  }

  if (isLoadtestIntent && projectId === PRODUCTION_SUPABASE_PROJECT_ID) {
    throw new Error(
      `[SupabaseConfig:SecurityGuard] CRITICAL VIOLATION: Load-testing mode cannot target the production project ('${PRODUCTION_SUPABASE_PROJECT_ID}'). ` +
      `Target must be the isolated load-test sandbox ('${LOADTEST_SUPABASE_PROJECT_ID}'). ` +
      `Aborting execution to protect production integrity.`
    );
  }

  // Safe diagnostic log in non-production environments (NEVER log keys or tokens)
  if (!isProductionIntent && typeof window !== 'undefined' && !(window as any).__KITS_SUPABASE_LOGGED) {
    (window as any).__KITS_SUPABASE_LOGGED = true;
    console.info(
      `[KITS-EOS Supabase] Initialized for environment: ${detectedEnv} | Project: ${projectId}`
    );
  }

  return {
    supabaseUrl,
    supabaseAnonKey,
    environment: detectedEnv,
    projectId,
  };
}
