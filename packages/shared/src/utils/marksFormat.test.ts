import { describe, it, expect } from 'vitest';
import {
  formatMarks,
  formatMarksPair,
  sumMarks,
  toCleanMarksNumber,
  calculateMarksPercentage,
  formatMarksPercentage,
} from './marksFormat';

describe('marksFormat Floating-Point Safety Utilities', () => {
  it('removes IEEE-754 representation artifacts while preserving genuine decimals', () => {
    expect(formatMarks(42.400000000000006)).toBe('42.4');
    expect(formatMarks(25.000000000000004)).toBe('25');
    expect(formatMarks(25)).toBe('25');
    expect(formatMarks(0)).toBe('0');
    expect(formatMarks(-0)).toBe('0');
    expect(formatMarks(12.75)).toBe('12.75');
    expect(formatMarks(3.85)).toBe('3.85');
    expect(formatMarks(null)).toBe('0');
    expect(formatMarks(undefined, 'Pending')).toBe('Pending');
  });

  it('formats awarded / max mark pairs cleanly (e.g. 25 / 42.4)', () => {
    expect(formatMarksPair(25, 42.400000000000006)).toBe('25 / 42.4');
    expect(formatMarksPair(12.5, 20.00)).toBe('12.5 / 20');
  });

  it('computes exact decimal sums without binary float accumulation drift', () => {
    // Raw JS addition of [3.8 * 8, 4.0 * 3] produces 42.400000000000006
    const values = [3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 4.0, 4.0, 4.0];
    const total = sumMarks(values);
    expect(total).toBe(42.4);
    expect(formatMarks(total)).toBe('42.4');
    expect(formatMarksPair(25, total)).toBe('25 / 42.4');
  });

  it('cleans numbers and calculates accurate percentages', () => {
    expect(toCleanMarksNumber(42.400000000000006)).toBe(42.4);
    expect(calculateMarksPercentage(25, 42.400000000000006, 1)).toBe(59);
    expect(calculateMarksPercentage(15, 20, 1)).toBe(75);
    expect(calculateMarksPercentage(10, 0, 1)).toBe(0);
    expect(formatMarksPercentage(12.5, 25, 1)).toBe('50');
    expect(formatMarksPercentage(1, 3, 1)).toBe('33.3');
  });
});
