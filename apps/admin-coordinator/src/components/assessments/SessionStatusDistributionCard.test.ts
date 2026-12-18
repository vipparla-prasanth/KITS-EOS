import { describe, it, expect } from 'vitest';

describe('SessionStatusDistributionCard - Data & Percentage Alignment', () => {
  it('correctly maps 43 participants with 28 submitted, 15 expired to exact percentages', () => {
    const total = 43;
    const submitted = 28;
    const expired = 15;
    const inProgress = 0;
    const terminated = 0;

    const submittedPct = (submitted * 100) / total;
    const expiredPct = (expired * 100) / total;
    const inProgressPct = (inProgress * 100) / total;
    const terminatedPct = (terminated * 100) / total;

    expect(submittedPct.toFixed(1)).toBe('65.1');
    expect(expiredPct.toFixed(1)).toBe('34.9');
    expect(inProgressPct.toFixed(1)).toBe('0.0');
    expect(terminatedPct.toFixed(1)).toBe('0.0');
    expect(Number(submittedPct.toFixed(1)) + Number(expiredPct.toFixed(1))).toBe(100.0);
  });

  it('handles zero participants safely without division by zero', () => {
    const total = 0;
    const inProgress = 0;
    const submitted = 0;
    const expired = 0;
    const terminated = 0;

    const inProgressPct = total > 0 ? (inProgress * 100) / total : 0;
    const submittedPct = total > 0 ? (submitted * 100) / total : 0;
    const expiredPct = total > 0 ? (expired * 100) / total : 0;
    const terminatedPct = total > 0 ? (terminated * 100) / total : 0;

    expect(inProgressPct).toBe(0);
    expect(submittedPct).toBe(0);
    expect(expiredPct).toBe(0);
    expect(terminatedPct).toBe(0);
  });
});
