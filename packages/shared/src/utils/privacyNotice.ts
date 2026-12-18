/**
 * KITS-EOS DPDP Privacy Notice Governance Utilities — Version 4.0
 * Standardized version tracking, non-repudiation acknowledgement checks, and mandatory enforcement.
 */

import { supabase } from '../api/client';

export const CURRENT_PRIVACY_NOTICE_VERSION = '4.0';
export const HISTORICAL_PRIVACY_NOTICE_VERSIONS = ['1.0'];

/**
 * Mandatory Reacceptance Enforcement Switch
 * Enforces mandatory version-based Privacy Notice acknowledgement for all students.
 */
export const IS_MANDATORY_REACCEPTANCE_ACTIVE = true;

export const PRIVACY_NOTICE_POSTPONED_KEY = 'kits_eos_privacy_postponed_version';

export interface PrivacyCheckableProfile {
  privacy_acknowledged_at?: string | null;
  privacy_notice_version?: string | null;
}

export interface PublishedPrivacyNoticeData {
  version: string;
  effective_date: string;
  summary: string;
  content: string;
  published_at?: string;
}

export const FALLBACK_PRIVACY_NOTICE: PublishedPrivacyNoticeData = {
  version: CURRENT_PRIVACY_NOTICE_VERSION,
  effective_date: 'Academic Year 2026–2027 (Version 4.0)',
  summary: 'Institutional regulations and student privacy notice for KITS-EOS central event operations.',
  content: `1. Institutional Data Fiduciary Identity: KITS Akshar Institute of Technology (Autonomous), managed by Krishnasai Educational Society (Reg. No: 487/2007), Guntur, Andhra Pradesh, acts as the Data Fiduciary under the Digital Personal Data Protection Act, 2023.

2. Personal Data Collected: Academic identity (full name, roll number, college, department, year of study), contact details (verified 10-digit mobile number, email address), physical venue attendance check-ins, event submissions, and assessment attempt telemetry.

3. Operational Grounds for Processing: Personal data is processed strictly for legitimate academic, competition, and operational purposes: verifying participant eligibility, venue access control, issuing digital merit certificates, and maintaining accreditation audit records (NAAC).

4. Timed MCQ Assessment Telemetry: During active assessments, the platform records question responses, speed bonus timestamps, browser blur/tab switch counts, and full-screen exits to enforce fair competition. Correct answer keys are withheld as confidential institutional property until authorized release.

5. Account Security & In-App Email Replacement: User accounts are protected by Supabase Auth with automated 15-minute sliding session timeouts. Email address updates are student-initiated and reviewed by administrators inside the platform, without relying on external verification links or email OTP delivery.

6. Role-Based Access Control & Row Level Security: PostgreSQL Row Level Security (RLS) ensures students can access only their own records, event coordinators access assigned department participants, and administrators maintain institutional oversight. Public leaderboards display only participant name and department.

7. Public Digital Certificate Verification: Digital certificates carry unique cryptographic verification codes (/verify/:code) allowing third-party employers and academic institutions to verify authenticity without exposing student phone numbers or email addresses.

8. Document Storage & Security: Project abstracts and presentation files uploaded to Supabase Storage are private and accessible exclusively through temporary 300-second cryptographically signed URLs.

9. Data Retention & Archival Schedules: Event operational drafts are cleared after event completion. Statutory accreditation records, attendance digests, and digital certificates are retained permanently in compliance with educational regulatory guidelines.

10. Data Principal Rights (DPDPA 2023): Students have the right to access their personal data inventory, request corrections to erroneous details, download a structured account data export, and submit privacy inquiries directly via the student portal.

11. Grievance Redressal: Privacy inquiries and grievance requests are submitted through Profile -> Privacy Requests, tracked through the governed administrative queue with statutory 30-day resolution tracking.`
};

let cachedPublishedNotice: { data: PublishedPrivacyNoticeData; fetchedAt: number } | null = null;
let inFlightPublishedNotice: Promise<PublishedPrivacyNoticeData> | null = null;
const PRIVACY_NOTICE_CACHE_TTL_MS = 5 * 60 * 1000;
const PRIVACY_NOTICE_SESSION_KEY = 'kits_eos_published_privacy_notice_v1';

/**
 * Returns the synchronously cached published privacy notice if fresh.
 */
export function getCachedPublishedPrivacyNotice(): PublishedPrivacyNoticeData | null {
  if (cachedPublishedNotice && Date.now() - cachedPublishedNotice.fetchedAt < PRIVACY_NOTICE_CACHE_TTL_MS) {
    return cachedPublishedNotice.data;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(PRIVACY_NOTICE_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.version && typeof parsed.fetchedAt === 'number' && Date.now() - parsed.fetchedAt < PRIVACY_NOTICE_CACHE_TTL_MS) {
          cachedPublishedNotice = parsed;
          return parsed.data;
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

/**
 * Fetches the currently active published Privacy Notice version and content from Supabase.
 * Uses a 5-minute in-memory cache and in-flight coalescing to prevent redundant RPC calls
 * on protected route navigation, falling back to Version 4.0 if offline.
 */
export async function fetchCurrentPublishedPrivacyNotice(forceRefresh: boolean = false): Promise<PublishedPrivacyNoticeData> {
  if (!forceRefresh) {
    const cached = getCachedPublishedPrivacyNotice();
    if (cached) return cached;
  }

  if (inFlightPublishedNotice && !forceRefresh) {
    return inFlightPublishedNotice;
  }

  inFlightPublishedNotice = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_current_privacy_notice_version');
      if (!error && data && data.version) {
        const resolved: PublishedPrivacyNoticeData = {
          version: String(data.version).trim(),
          effective_date: data.effective_date || FALLBACK_PRIVACY_NOTICE.effective_date,
          summary: data.summary || FALLBACK_PRIVACY_NOTICE.summary,
          content: data.content || FALLBACK_PRIVACY_NOTICE.content,
          published_at: data.published_at
        };
        cachedPublishedNotice = { data: resolved, fetchedAt: Date.now() };
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(PRIVACY_NOTICE_SESSION_KEY, JSON.stringify(cachedPublishedNotice));
          }
        } catch {
          // Ignore storage quota or private-browsing errors
        }
        return resolved;
      }
    } catch (err) {
      console.warn('[Privacy] Failed to load published notice from server, using local fallback:', err);
    } finally {
      inFlightPublishedNotice = null;
    }
    return FALLBACK_PRIVACY_NOTICE;
  })();

  return inFlightPublishedNotice;
}

/**
 * Checks whether the student has explicitly acknowledged the specified privacy notice version.
 * Strictly prevents older version acceptance (e.g., 1.0 or 3.0) from bypassing a newer version (e.g., 4.0 or 5.0).
 */
export function isPrivacyNoticeAcknowledged(
  profile?: PrivacyCheckableProfile | null,
  expectedVersion: string = CURRENT_PRIVACY_NOTICE_VERSION
): boolean {
  if (!profile || !profile.privacy_acknowledged_at) {
    return false;
  }
  const cleanVersion = (profile.privacy_notice_version || '').trim();
  return cleanVersion === expectedVersion.trim();
}

/**
 * Checks whether the student has acknowledged ANY valid version (including historical versions).
 */
export function hasAcknowledgedAnyPrivacyVersion(
  profile?: PrivacyCheckableProfile | null
): boolean {
  if (!profile || !profile.privacy_acknowledged_at) {
    return false;
  }
  const cleanVersion = (profile.privacy_notice_version || '').trim();
  return cleanVersion === CURRENT_PRIVACY_NOTICE_VERSION || HISTORICAL_PRIVACY_NOTICE_VERSIONS.includes(cleanVersion);
}

/**
 * Legacy postponement check: In mandatory re-acknowledgement mode, postponement is disallowed.
 */
export function isPrivacyNoticePostponed(
  _expectedVersion: string = CURRENT_PRIVACY_NOTICE_VERSION
): boolean {
  return false;
}

export function postponePrivacyNotice(
  _version: string = CURRENT_PRIVACY_NOTICE_VERSION
): void {
  // Disallowed in mandatory mode
}

export function clearPrivacyNoticePostponement(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.removeItem(PRIVACY_NOTICE_POSTPONED_KEY);
  } catch {
    // silent
  }
}

export interface ShouldPromptPrivacyNoticeParams {
  isLoading?: boolean;
  isAuthTransitioning?: boolean;
  isAuthenticated: boolean;
  profile?: PrivacyCheckableProfile | null;
  expectedVersion?: string;
  enforceMandatoryReacceptance?: boolean;
}

/**
 * Authoritative check determining whether the mandatory privacy notice modal must display.
 * Every student whose acknowledged version differs from the published version must see the modal.
 */
export function shouldPromptPrivacyNotice({
  isLoading = false,
  isAuthTransitioning = false,
  isAuthenticated,
  profile,
  expectedVersion = CURRENT_PRIVACY_NOTICE_VERSION
}: ShouldPromptPrivacyNoticeParams): boolean {
  if (isLoading || isAuthTransitioning) {
    return false;
  }

  if (!isAuthenticated || !profile) {
    return false;
  }

  // Exact version match: if student has not acknowledged the expected published version, mandatory prompt
  return !isPrivacyNoticeAcknowledged(profile, expectedVersion);
}
