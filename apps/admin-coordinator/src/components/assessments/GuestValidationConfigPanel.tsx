import { ShieldCheck, Users, Lock, CheckCircle2 } from 'lucide-react';
import {
  CANONICAL_GUEST_IDENTITY_FIELDS,
  GUEST_IDENTITY_FIELD_OPTIONS,
  normalizeGuestValidationMode,
  type GuestIdentityField,
  type GuestValidationMode,
} from '@kits-eos/shared';

interface GuestValidationConfigPanelProps {
  guestValidationMode: GuestValidationMode;
  onChangeGuestValidationMode: (mode: GuestValidationMode) => void;
  guestRequiredFields?: GuestIdentityField[];
  onChangeGuestRequiredFields?: (fields: GuestIdentityField[]) => void;
  eligibleYear?: string | null;
  eligibleDepartment?: string | null;
  eligibleSection?: string | null;
  eligibleSections?: readonly string[] | null;
  radioGroupName?: string;
  compact?: boolean;
}

/**
 * Formats a concise institutional label for an assessment's active access policy.
 */
export function getAdminAccessModeLabel(
  accessMode?: string | null,
  guestValidationMode?: GuestValidationMode | string | null
): string {
  if (accessMode !== 'GUEST') {
    return 'Authenticated';
  }
  return normalizeGuestValidationMode(guestValidationMode) === 'ROSTER_VALIDATED'
    ? 'Guest / Public • Roster-Validated'
    : 'Guest / Public • Open';
}

/**
 * Reusable Admin configuration panel for Guest / Public candidate validation
 * (Open Guest Access vs Roster-Validated Guest Access). Enforces the canonical 5
 * passwordless candidate identity fields (Full Name, Roll Number, Department,
 * Year, Section) and never requests email, password, phone, or account ID.
 */
export function GuestValidationConfigPanel({
  guestValidationMode,
  onChangeGuestValidationMode,
  onChangeGuestRequiredFields,
  radioGroupName = 'guestValidationMode',
  compact = false,
}: GuestValidationConfigPanelProps) {
  const normalizedMode = normalizeGuestValidationMode(guestValidationMode);

  const handleSelectMode = (mode: GuestValidationMode) => {
    onChangeGuestValidationMode(mode);
    onChangeGuestRequiredFields?.([...CANONICAL_GUEST_IDENTITY_FIELDS]);
  };

  return (
    <div
      className={`rounded-2xl border border-blue-200 bg-blue-50/40 ${
        compact ? 'p-3.5 space-y-3' : 'p-4 space-y-4'
      }`}
    >
      <div className="space-y-1">
        <div className="flex items-center space-x-2">
          <Users className="w-4 h-4 text-[#003366]" />
          <h3 className="text-xs font-bold text-[#003366] uppercase tracking-wider">
            Guest Candidate Validation Policy
          </h3>
        </div>
        <p className="text-[11px] text-gray-600 leading-relaxed">
          Guest / Public assessments never require student login, email, password, or account registration. Choose whether participation is open to any eligible entrant or passwordlessly matched against the institutional student roster.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label
          className={`p-3 rounded-xl border-2 transition cursor-pointer flex flex-col justify-between space-y-1.5 ${
            normalizedMode === 'OPEN_GUEST'
              ? 'border-[#003366] bg-white shadow-xs'
              : 'border-gray-200 bg-white/70 hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-gray-900 inline-flex items-center space-x-1.5">
              <Users className="w-3.5 h-3.5 text-[#003366]" />
              <span>Open Guest Access</span>
            </span>
            <input
              type="radio"
              name={radioGroupName}
              value="OPEN_GUEST"
              checked={normalizedMode === 'OPEN_GUEST'}
              onChange={() => handleSelectMode('OPEN_GUEST')}
              className="h-4 w-4 text-[#003366] border-gray-300 focus:ring-[#003366]"
            />
          </div>
          <p className="text-[11px] text-gray-600 leading-relaxed">
            Completely account-free public participation with zero student roster verification. Enforces Roll-Number deduplication, attempt recovery, and configured cohort eligibility filters.
          </p>
          <span className="text-[10px] font-semibold text-[#003366]">
            Recommended for open drives, public quizzes & rapid campus assessments
          </span>
        </label>

        <label
          className={`p-3 rounded-xl border-2 transition cursor-pointer flex flex-col justify-between space-y-1.5 ${
            normalizedMode === 'ROSTER_VALIDATED'
              ? 'border-kits-red bg-white shadow-xs'
              : 'border-gray-200 bg-white/70 hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-gray-900 inline-flex items-center space-x-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-kits-red" />
              <span>Roster-Validated Guest Access</span>
            </span>
            <input
              type="radio"
              name={radioGroupName}
              value="ROSTER_VALIDATED"
              checked={normalizedMode === 'ROSTER_VALIDATED'}
              onChange={() => handleSelectMode('ROSTER_VALIDATED')}
              className="h-4 w-4 text-kits-red border-gray-300 focus:ring-kits-red"
            />
          </div>
          <p className="text-[11px] text-gray-600 leading-relaxed">
            Passwordless (no login), but strictly verifies Full Name, Roll Number, Department, Year, and Section against the official institutional roster before starting.
          </p>
          <span className="text-[10px] font-semibold text-kits-red">
            Best for internal roster-checked exams without student login passwords
          </span>
        </label>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 p-3 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <p className="text-xs font-bold text-gray-900">
              Standardized Mandatory Guest Entry Form (5 Fields)
            </p>
            <p className="text-[11px] text-gray-500">
              Candidates supply these 5 details for cohort eligibility, Roll-Number duplicate protection, and login-free View Results. No email, password, or phone is ever collected.
            </p>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            5 mandatory fields • Account-free
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {GUEST_IDENTITY_FIELD_OPTIONS.map((opt) => (
            <div
              key={opt.key}
              className="flex items-start space-x-2 p-2.5 rounded-xl border border-[#003366]/30 bg-blue-50/30"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#003366] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-xs font-semibold text-gray-900 block">{opt.label}</span>
                <p className="text-[10px] text-gray-500 leading-snug mt-0.5">{opt.description}</p>
              </div>
            </div>
          ))}
        </div>

        {normalizedMode === 'ROSTER_VALIDATED' && (
          <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-2.5 flex items-start space-x-2">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-900 leading-relaxed">
              <strong>Roster Validation Active:</strong> Submitted details must match an active record in the institutional roster without requiring a login or student password.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
