import { describe, it, expect } from 'vitest';
import {
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  ALL_YEARS_OPTION,
  CANONICAL_GUEST_IDENTITY_FIELDS,
  normalizeGuestRequiredFields,
  normalizeGuestValidationMode,
  resolveEffectiveGuestFields,
  validateMandatorySectionSelection,
} from './academic';

describe('Guest Access Validation & Dynamic Identity Field Helpers', () => {
  it('normalizes guest validation modes safely and defaults to OPEN_GUEST', () => {
    expect(normalizeGuestValidationMode(undefined)).toBe('OPEN_GUEST');
    expect(normalizeGuestValidationMode(null)).toBe('OPEN_GUEST');
    expect(normalizeGuestValidationMode('')).toBe('OPEN_GUEST');
    expect(normalizeGuestValidationMode('open_guest')).toBe('OPEN_GUEST');
    expect(normalizeGuestValidationMode('roster_validated')).toBe('ROSTER_VALIDATED');
    expect(normalizeGuestValidationMode('ROSTER_VALIDATED')).toBe('ROSTER_VALIDATED');
  });

  it('standardizes required fields to all 5 canonical fields in both OPEN_GUEST and ROSTER_VALIDATED', () => {
    expect(normalizeGuestRequiredFields(undefined, 'OPEN_GUEST')).toEqual([
      ...CANONICAL_GUEST_IDENTITY_FIELDS,
    ]);
    expect(normalizeGuestRequiredFields([], 'OPEN_GUEST')).toEqual([
      ...CANONICAL_GUEST_IDENTITY_FIELDS,
    ]);
    expect(
      normalizeGuestRequiredFields(['section', 'unknown_field', 'roll_number'], 'OPEN_GUEST')
    ).toEqual([...CANONICAL_GUEST_IDENTITY_FIELDS]);
    expect(normalizeGuestRequiredFields(['full_name'], 'ROSTER_VALIDATED')).toEqual([
      ...CANONICAL_GUEST_IDENTITY_FIELDS,
    ]);
  });

  it('always resolves all 5 canonical identity fields for guest assessments', () => {
    expect(
      resolveEffectiveGuestFields({
        guest_validation_mode: 'OPEN_GUEST',
        guest_required_fields: ['full_name'],
        eligible_year: ALL_YEARS_OPTION,
        eligible_department: ALL_DEPARTMENTS_OPTION,
        eligible_section: ALL_SECTIONS_OPTION,
        eligible_sections: [],
      })
    ).toEqual([...CANONICAL_GUEST_IDENTITY_FIELDS]);

    expect(
      resolveEffectiveGuestFields({
        guest_validation_mode: 'ROSTER_VALIDATED',
        guest_required_fields: ['full_name'],
        eligible_year: ALL_YEARS_OPTION,
        eligible_department: ALL_DEPARTMENTS_OPTION,
        eligible_section: ALL_SECTIONS_OPTION,
      })
    ).toEqual([...CANONICAL_GUEST_IDENTITY_FIELDS]);
  });

  it('validates mandatory section selection strictly', () => {
    // Blank or unassigned is invalid
    expect(validateMandatorySectionSelection([], '')).toEqual({
      valid: false,
      error: 'Section eligibility is required: choose "All Sections" or select at least one section (Section A–F).',
      normalizedSections: [],
      eligibleSectionLabel: '',
    });
    expect(validateMandatorySectionSelection(null, null).valid).toBe(false);

    // "All Sections" is valid and returns empty array + 'All Sections' label
    const allSecRes = validateMandatorySectionSelection(['All Sections'], null);
    expect(allSecRes.valid).toBe(true);
    expect(allSecRes.eligibleSectionLabel).toBe(ALL_SECTIONS_OPTION);
    expect(allSecRes.normalizedSections).toEqual([]);

    // Specific section letters are normalized to 'Section X'
    const specificRes = validateMandatorySectionSelection(['A', 'B'], null);
    expect(specificRes.valid).toBe(true);
    expect(specificRes.normalizedSections).toEqual(['Section A', 'Section B']);
    expect(specificRes.eligibleSectionLabel).toBe('Section A, Section B');
  });
});

