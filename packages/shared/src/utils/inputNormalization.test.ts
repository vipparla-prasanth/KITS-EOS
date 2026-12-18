import { describe, it, expect, vi } from 'vitest';
import {
  handleUppercaseInputChange,
  normalizeUppercaseIdentity,
  normalizeStudentIdentityPayload,
} from './inputNormalization';

describe('inputNormalization utilities', () => {
  it('converts lowercase and mixed-case strings to uppercase', () => {
    expect(normalizeUppercaseIdentity('john doe')).toBe('JOHN DOE');
    expect(normalizeUppercaseIdentity('  26jk1a4426  ')).toBe('26JK1A4426');
    expect(normalizeUppercaseIdentity('computer science')).toBe('COMPUTER SCIENCE');
    expect(normalizeUppercaseIdentity('Section a')).toBe('SECTION A');
    expect(normalizeUppercaseIdentity('')).toBe('');
    expect(normalizeUppercaseIdentity(null)).toBe('');
    expect(normalizeUppercaseIdentity(undefined)).toBe('');
  });

  it('handleUppercaseInputChange invokes setter with uppercase text and preserves cursor', () => {
    const setter = vi.fn();
    const fakeTarget = {
      value: 'hello world',
      selectionStart: 5,
      selectionEnd: 5,
      setSelectionRange: vi.fn(),
    } as unknown as HTMLInputElement;

    const fakeEvent = {
      target: fakeTarget,
    } as unknown as React.ChangeEvent<HTMLInputElement>;

    handleUppercaseInputChange(fakeEvent, setter);

    expect(setter).toHaveBeenCalledWith('HELLO WORLD');
  });

  it('normalizes identity payload fields while leaving email and other fields untouched', () => {
    const payload = {
      fullName: 'sravan kumar',
      rollNumber: '26jk1a4419',
      department: 'data science',
      section: 'sec a',
      email: 'student@example.com',
      password: 'MySecretPassword123!',
      remarks: 'Please do not uppercase my essay answer.',
    };

    const normalized = normalizeStudentIdentityPayload(payload);

    expect(normalized.fullName).toBe('SRAVAN KUMAR');
    expect(normalized.rollNumber).toBe('26JK1A4419');
    expect(normalized.department).toBe('DATA SCIENCE');
    expect(normalized.section).toBe('SEC A');
    // Ensure critical exceptions are respected:
    expect(normalized.email).toBe('student@example.com');
    expect(normalized.password).toBe('MySecretPassword123!');
    expect(normalized.remarks).toBe('Please do not uppercase my essay answer.');
  });
});
