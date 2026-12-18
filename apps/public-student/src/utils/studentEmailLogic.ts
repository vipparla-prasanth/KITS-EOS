/**
 * Student Registered Email & Account Replacement Logic
 * KITS-AKSHAR-EOS
 *
 * Rules:
 * 1. Email is VIEW-ONLY for students. Self-service email editing is disabled.
 * 2. If an email change is needed, students submit an Account Replacement Request.
 * 3. Validation enforces RFC 5322 syntax, length constraints, and same-email rejection.
 */

export interface EmailValidationResult {
  valid: boolean;
  cleaned: string;
  error?: string;
}

export interface ReasonValidationResult {
  valid: boolean;
  cleaned: string;
  error?: string;
}

export interface StudentAccountReplacementRequest {
  id: string;
  student_id?: string;
  current_email?: string;
  requested_new_email: string;
  confirmed_new_email?: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED';
  admin_notes?: string | null;
  created_at: string;
  reviewed_at?: string | null;
  completed_at?: string | null;
  switched_back_at?: string | null;
  terms_version?: string | null;
  terms_accepted_at?: string | null;
}

export interface StudentReplacementStatus {
  hasRequest: boolean;
  hasActiveRequest: boolean;
  canRequest: boolean;
  canSwitchBack: boolean;
  currentEmail?: string;
  previousEmail?: string | null;
  lastReplacementDate?: string | null;
  request?: StudentAccountReplacementRequest | null;
  history?: StudentAccountReplacementRequest[];
}

export const CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION = 'ACCOUNT_REPLACEMENT_TERMS_V1';

export const ACCOUNT_REPLACEMENT_TERMS = [
  {
    title: 'Authentication Identity Update',
    text: 'Account replacement updates the login email associated with your existing student identity. Your credentials and access privileges will remain active under the new address.',
  },
  {
    title: 'Permanent Student Identity Preserved',
    text: 'Your permanent student ID and institutional roll number remain strictly unchanged and cannot be transferred to another person.',
  },
  {
    title: 'Complete Academic Records Retained',
    text: 'Existing event registrations, team memberships, attendance logs, verified certificates, assessment history, performance ranks, and payment records are fully preserved.',
  },
  {
    title: 'Student Responsibility for Accuracy',
    text: 'You are solely responsible for ensuring the accuracy of the new email address. KITS-EOS does not depend on external email services or send verification links/OTPs for this workflow.',
  },
  {
    title: 'Confirmation of Intent',
    text: 'Manually re-entering and matching the approved email address confirms your intentional migration. You must ensure you have full access to this address.',
  },
  {
    title: 'Account Exclusivity',
    text: 'The new email must not be registered to or associated with any other student or staff account in the institution.',
  },
  {
    title: 'Institutional Audit Logging',
    text: 'This identity transition, timestamps, IP telemetry, and terms acceptance are recorded in the immutable institutional audit log.',
  },
  {
    title: 'Direct Switch-Back Availability',
    text: 'You can return to your previous email address at any time using the in-app Switch Back option, subject to address availability.',
  },
  {
    title: 'Subsequent Replacements',
    text: 'Any subsequent account replacement request will require a separate review and explicit approval by the institution administration.',
  },
];

/**
 * Validates email syntax according to institutional and RFC 5322 standard patterns.
 */
export function validateStudentEmail(rawEmail: string, currentEmail?: string): EmailValidationResult {
  const cleaned = (rawEmail || '').trim().toLowerCase();

  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Email address is required.' };
  }

  if (cleaned.length < 5) {
    return { valid: false, cleaned, error: 'Email address must be at least 5 characters.' };
  }

  if (cleaned.length > 255) {
    return { valid: false, cleaned, error: 'Email address must not exceed 255 characters.' };
  }

  // RFC-compliant practical email regex preventing consecutive dots and invalid domain segments
  const emailRegex = /^[A-Za-z0-9]+([._%+-][A-Za-z0-9]+)*@[A-Za-z0-9]+([.-][A-Za-z0-9]+)*\.[A-Za-z]{2,}$/;
  if (!emailRegex.test(cleaned)) {
    return { valid: false, cleaned, error: 'Please enter a valid email address (e.g., student@example.com).' };
  }

  if (currentEmail && cleaned === currentEmail.trim().toLowerCase()) {
    return { valid: false, cleaned, error: 'Requested email address cannot be the same as your current registered email.' };
  }

  return { valid: true, cleaned };
}

/**
 * Validates the justification provided for an account replacement request.
 */
export function validateAccountReplacementReason(rawReason: string): ReasonValidationResult {
  const cleaned = (rawReason || '').trim();

  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Please explain why you need to replace your registered email.' };
  }

  if (cleaned.length < 10) {
    return { valid: false, cleaned, error: 'Reason must be at least 10 characters to provide sufficient context for administrator review.' };
  }

  if (cleaned.length > 1000) {
    return { valid: false, cleaned, error: 'Reason must not exceed 1000 characters.' };
  }

  return { valid: true, cleaned };
}

/**
 * Derives badge state for the view-only registered email field.
 */
export function getRegisteredEmailBadge(isVerified: boolean): {
  badge: 'VERIFIED' | 'UNVERIFIED';
  badgeLabel: string;
  badgeClass: string;
} {
  if (isVerified) {
    return {
      badge: 'VERIFIED',
      badgeLabel: 'Verified',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }

  return {
    badge: 'UNVERIFIED',
    badgeLabel: 'Unverified',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  };
}
