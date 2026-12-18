/**
 * Automatic Uppercase Input Normalization Utilities for EVALIX Platform
 * Handles uppercase transformations for student identity fields (Name, Roll Number,
 * Department, Section) while strictly preserving cursor positioning during user typing.
 *
 * NOTE: Email addresses, passwords, and numeric fields must NEVER be transformed.
 */

import React from 'react';

/**
 * Handles typing events in text-based student identity inputs:
 * 1. Converts input string to uppercase.
 * 2. Invokes the state setter with the normalized uppercase string.
 * 3. Preserves cursor position in the input field.
 */
export function handleUppercaseInputChange(
  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  setter: (val: string) => void
): void {
  const target = e.target;
  const start = target.selectionStart;
  const end = target.selectionEnd;
  const upperVal = target.value.toUpperCase();

  setter(upperVal);

  if (start !== null && end !== null && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      try {
        target.setSelectionRange(start, end);
      } catch {
        // Safe fallback for input types that don't support text selection ranges
      }
    });
  }
}

/**
 * Trims and normalizes an identity string to uppercase.
 * Returns empty string for falsy/whitespace inputs.
 */
export function normalizeUppercaseIdentity(val?: string | null): string {
  if (!val) return '';
  return val.trim().toUpperCase();
}

/**
 * Normalizes text-based candidate identity fields before payload submission.
 * Keeps non-identity fields intact.
 */
export function normalizeStudentIdentityPayload<T extends Record<string, any>>(payload: T): T {
  const normalized: Record<string, any> = { ...payload };

  if (typeof normalized.full_name === 'string') {
    normalized.full_name = normalizeUppercaseIdentity(normalized.full_name);
  }
  if (typeof normalized.fullName === 'string') {
    normalized.fullName = normalizeUppercaseIdentity(normalized.fullName);
  }
  if (typeof normalized.guest_full_name === 'string') {
    normalized.guest_full_name = normalizeUppercaseIdentity(normalized.guest_full_name);
  }
  if (typeof normalized.roll_number === 'string') {
    normalized.roll_number = normalizeUppercaseIdentity(normalized.roll_number);
  }
  if (typeof normalized.rollNumber === 'string') {
    normalized.rollNumber = normalizeUppercaseIdentity(normalized.rollNumber);
  }
  if (typeof normalized.guest_roll_number === 'string') {
    normalized.guest_roll_number = normalizeUppercaseIdentity(normalized.guest_roll_number);
  }
  if (typeof normalized.department === 'string') {
    normalized.department = normalizeUppercaseIdentity(normalized.department);
  }
  if (typeof normalized.guest_department === 'string') {
    normalized.guest_department = normalizeUppercaseIdentity(normalized.guest_department);
  }
  if (typeof normalized.section === 'string') {
    normalized.section = normalizeUppercaseIdentity(normalized.section);
  }
  if (typeof normalized.guest_section === 'string') {
    normalized.guest_section = normalizeUppercaseIdentity(normalized.guest_section);
  }

  return normalized as T;
}
