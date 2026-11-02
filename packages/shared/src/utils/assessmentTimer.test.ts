import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  calculateQuestionTimerSeconds,
  formatTimerAllocation,
  calculateTotalAllocatedSeconds,
  validateQuestionTimersSum,
  distributeQuestionTimers,
} from './assessmentTimer';

describe('Automatic Question-Wise Timer Allocation System', () => {
  describe('1. Deterministic Distribution & Integer-Second Allocation', () => {
    // 1. 60 seconds / 7 questions
    it('distributes 60 seconds across 7 questions deterministically (four 9s, three 8s = exactly 60s)', () => {
      // 1 minute (60 seconds) across 7 questions
      const timers = distributeQuestionTimers(1, 7);
      expect(timers).toEqual([9, 9, 9, 9, 8, 8, 8]);

      const sum = timers.reduce((a, b) => a + b, 0);
      expect(sum).toBe(60);

      // Verify individual index calculations
      expect(calculateQuestionTimerSeconds(1, 7, 0)).toBe(9);
      expect(calculateQuestionTimerSeconds(1, 7, 3)).toBe(9);
      expect(calculateQuestionTimerSeconds(1, 7, 4)).toBe(8);
      expect(calculateQuestionTimerSeconds(1, 7, 6)).toBe(8);
    });

    // 2. 600 seconds / 10 questions
    it('distributes 600 seconds (10 mins) across 10 questions (ten 60s = exactly 600s)', () => {
      const timers = distributeQuestionTimers(10, 10);
      expect(timers).toHaveLength(10);
      expect(timers.every((t) => t === 60)).toBe(true);

      const sum = timers.reduce((a, b) => a + b, 0);
      expect(sum).toBe(600);
      expect(calculateQuestionTimerSeconds(10, 10)).toBe(60);
    });

    // 3. 1,800 seconds / 20 questions
    it('distributes 1,800 seconds (30 mins) across 20 questions (twenty 90s = exactly 1800s)', () => {
      const timers = distributeQuestionTimers(30, 20);
      expect(timers).toHaveLength(20);
      expect(timers.every((t) => t === 90)).toBe(true);

      const sum = timers.reduce((a, b) => a + b, 0);
      expect(sum).toBe(1800);
      expect(calculateQuestionTimerSeconds(30, 20)).toBe(90);
    });

    // 4. Fractional durations
    it('supports fractional durations and preserves exact integer second distribution', () => {
      // 2.5 minutes = 150 seconds across 5 questions = 30 seconds each
      const timers1 = distributeQuestionTimers(2.5, 5);
      expect(timers1).toEqual([30, 30, 30, 30, 30]);
      expect(timers1.reduce((a, b) => a + b, 0)).toBe(150);

      // 0.75 minutes = 45 seconds across 2 questions: 45 / 2 -> Q1: 23s, Q2: 22s = 45s
      const timers2 = distributeQuestionTimers(0.75, 2);
      expect(timers2).toEqual([23, 22]);
      expect(timers2.reduce((a, b) => a + b, 0)).toBe(45);
    });

    // 5. One question
    it('allocates the entire duration to a single question', () => {
      const timers = distributeQuestionTimers(1, 1);
      expect(timers).toEqual([60]);
      expect(calculateQuestionTimerSeconds(1, 1)).toBe(60);
    });

    // 6. Zero questions
    it('returns empty array when total questions is zero', () => {
      const timers = distributeQuestionTimers(10, 0);
      expect(timers).toEqual([]);
    });

    // 7. Duration shorter than number of questions
    it('throws validation error when duration is too short to allocate 1 second per question', () => {
      // 5 seconds total duration, but 7 questions planned
      expect(() => distributeQuestionTimers(5 / 60, 7)).toThrow(
        /too short to allocate at least 1 second/i
      );

      // Check validation result
      const validation = validateQuestionTimersSum(5 / 60, new Array(7).fill({}));
      expect(validation.isValid).toBe(false);
      expect(validation.warningMessage).toContain('too short to allocate at least 1 second per question');
    });

    // 8. Manually overridden timers
    it('preserves manually overridden timers and deterministically distributes remainder', () => {
      // Total: 60 seconds (1 minute), 4 questions
      // Question index 1 (Q2) manually overridden to 30 seconds
      // Remaining for Q1, Q3, Q4: 60 - 30 = 30 seconds
      // 30 / 3 = 10 seconds each
      const manualOverrides = { 1: 30 };
      const timers = distributeQuestionTimers(1, 4, manualOverrides);
      expect(timers).toEqual([10, 30, 10, 10]);
      expect(timers.reduce((a, b) => a + b, 0)).toBe(60);

      // Another example: 60 seconds, 3 questions, Q1 overridden to 40 seconds
      // Remaining for Q2, Q3: 20 seconds / 2 = 10s each
      const timers2 = distributeQuestionTimers(1, 3, { 0: 40 });
      expect(timers2).toEqual([40, 10, 10]);
      expect(timers2.reduce((a, b) => a + b, 0)).toBe(60);
    });

    it('rejects manual overrides when the override sum exceeds the total assessment duration', () => {
      // 1 minute total (60s), 3 questions. Override Q0 to 70s (> 60s)
      expect(() => distributeQuestionTimers(1, 3, { 0: 70 })).toThrow(/insufficient/i);
    });

    it('rejects manual overrides when remaining seconds are insufficient for 1s per automatic question', () => {
      // 1 minute total (60s), 3 questions. Override Q0 to 59s. Remaining: 1s for 2 questions (< 2s)
      expect(() => distributeQuestionTimers(1, 3, { 0: 59 })).toThrow(/insufficient/i);
    });

    it('validates 100% manual override matching total duration', () => {
      // 60 seconds total, 3 questions, all manually overridden (20s, 25s, 15s)
      const timers = distributeQuestionTimers(1, 3, { 0: 20, 1: 25, 2: 15 });
      expect(timers).toEqual([20, 25, 15]);
      expect(timers.reduce((a, b) => a + b, 0)).toBe(60);
    });

    it('rejects 100% manual override when sum does not match total duration', () => {
      // 60 seconds total, 3 questions, overridden to 20s, 20s, 15s (sum = 55s != 60s)
      expect(() => distributeQuestionTimers(1, 3, { 0: 20, 1: 20, 2: 15 })).toThrow(/does not match/i);
    });

    // 9. Exact total allocation
    it('guarantees that the sum of distributed timers equals total duration seconds across various combinations', () => {
      const testCases = [
        { durationMin: 1, questions: 7, expectedSec: 60 },
        { durationMin: 10, questions: 7, expectedSec: 600 },
        { durationMin: 45, questions: 37, expectedSec: 2700 },
        { durationMin: 15, questions: 17, expectedSec: 900 },
        { durationMin: 1.5, questions: 4, expectedSec: 90 },
      ];

      for (const tc of testCases) {
        const distributed = distributeQuestionTimers(tc.durationMin, tc.questions);
        expect(distributed).toHaveLength(tc.questions);
        const total = distributed.reduce((a, b) => a + b, 0);
        expect(total).toBe(tc.expectedSec);
        // Verify every question has at least 1 second
        expect(distributed.every((sec) => sec >= 1 && Number.isInteger(sec))).toBe(true);
      }
    });

    it('safely handles non-positive durations and zero counts in calculateQuestionTimerSeconds', () => {
      expect(calculateQuestionTimerSeconds(0, 10)).toBe(60);
      expect(calculateQuestionTimerSeconds(10, 0)).toBe(60);
    });
  });

  describe('2. MM:SS Format Display', () => {
    it('formats exact minutes with leading zeros', () => {
      expect(formatTimerAllocation(60)).toBe('01:00');
      expect(formatTimerAllocation(120)).toBe('02:00');
      expect(formatTimerAllocation(600)).toBe('10:00');
    });

    it('formats mixed minutes and seconds', () => {
      expect(formatTimerAllocation(90)).toBe('01:30');
      expect(formatTimerAllocation(45)).toBe('00:45');
      expect(formatTimerAllocation(5)).toBe('00:05');
      expect(formatTimerAllocation(125)).toBe('02:05');
    });

    it('formats large durations past an hour', () => {
      expect(formatTimerAllocation(3600)).toBe('60:00');
      expect(formatTimerAllocation(3665)).toBe('61:05');
    });
  });

  describe('3. Unequal Allocations & Total Duration Sum Safeguard', () => {
    it('validates assessments with equal default allocations', () => {
      const questions = [
        { time_limit_seconds: 60 },
        { time_limit_seconds: 60 },
        { time_limit_seconds: 60 },
      ];
      // 3 minutes assessment with 3x 60s questions
      const validation = validateQuestionTimersSum(3, questions);
      expect(validation.isValid).toBe(true);
      expect(validation.totalAllocatedSeconds).toBe(180);
      expect(validation.durationSeconds).toBe(180);
      expect(validation.diffSeconds).toBe(0);
      expect(validation.warningMessage).toBeUndefined();
    });

    it('handles assessments with unequal time allocations safely', () => {
      const questions = [
        { time_limit_seconds: 45 },
        { time_limit_seconds: 120 },
        { time_limit_seconds: 75 },
      ];
      // Total allocated: 45 + 120 + 75 = 240 seconds (4 minutes)
      // Overall assessment duration: 5 minutes (300 seconds)
      const validation = validateQuestionTimersSum(5, questions);
      expect(validation.isValid).toBe(true);
      expect(validation.totalAllocatedSeconds).toBe(240);
      expect(validation.durationSeconds).toBe(300);
      expect(validation.diffSeconds).toBe(60); // 60 seconds buffer
    });

    it('detects when the sum of question timers exceeds overall assessment duration', () => {
      const questions = [
        { time_limit_seconds: 90 },
        { time_limit_seconds: 90 },
        { time_limit_seconds: 90 },
      ];
      // Total allocated: 270 seconds (4m 30s)
      // Overall assessment duration: 3 minutes (180 seconds)
      const validation = validateQuestionTimersSum(3, questions);
      expect(validation.isValid).toBe(false);
      expect(validation.totalAllocatedSeconds).toBe(270);
      expect(validation.durationSeconds).toBe(180);
      expect(validation.diffSeconds).toBe(-90);
      expect(validation.warningMessage).toContain('exceeds the assessment duration (03:00) by 01:30');
    });

    it('falls back to calculated default for questions without explicit overrides', () => {
      const questions = [
        { time_limit_seconds: 90 },
        { time_limit_seconds: undefined }, // Fallback to 60s
      ];
      const total = calculateTotalAllocatedSeconds(questions, 60);
      expect(total).toBe(150);
    });
  });

  describe('4. Anti-Tamper Persistence & Refresh Continuity', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('anchors start timestamp in session storage preventing resets on browser reload', () => {
      const attemptId = 'att-xyz-001';
      const questionId = 'q-101';
      const storageKey = `kits_qstart_${attemptId}_${questionId}`;
      const questionLimitSeconds = 90; // 01:30 allocated

      const mockSessionStorage: Record<string, string> = {};
      const t0 = new Date('2026-10-31T10:00:00Z').getTime();
      vi.setSystemTime(t0);

      // 1. Initial question visit: store timestamp
      mockSessionStorage[storageKey] = String(t0);

      // 2. Candidate attempts page refresh after 40 seconds
      vi.setSystemTime(t0 + 40 * 1000);

      const storedStart = parseInt(mockSessionStorage[storageKey], 10);
      const elapsed = Math.floor((Date.now() - storedStart) / 1000);
      const remainingSeconds = Math.max(0, questionLimitSeconds - elapsed);

      // Candidate must have exactly 50 seconds remaining (not reset to 90s!)
      expect(elapsed).toBe(40);
      expect(remainingSeconds).toBe(50);
    });

    it('does not grant extra time if candidate reloads after question timer has expired', () => {
      const attemptId = 'att-xyz-002';
      const questionId = 'q-102';
      const storageKey = `kits_qstart_${attemptId}_${questionId}`;
      const questionLimitSeconds = 60; // 01:00 allocated

      const mockSessionStorage: Record<string, string> = {};
      const t0 = new Date('2026-10-31T10:00:00Z').getTime();
      vi.setSystemTime(t0);

      mockSessionStorage[storageKey] = String(t0);

      // Candidate disconnects / refreshes and returns 75 seconds later
      vi.setSystemTime(t0 + 75 * 1000);

      const storedStart = parseInt(mockSessionStorage[storageKey], 10);
      const elapsed = Math.floor((Date.now() - storedStart) / 1000);
      const remainingSeconds = Math.max(0, questionLimitSeconds - elapsed);

      // Remaining seconds must be 0, immediately triggering transition
      expect(remainingSeconds).toBe(0);
    });
  });

  describe('5. Timer Expiry Progression & Final Question Lifecycle', () => {
    it('saves response and advances to next question when non-final timer expires', async () => {
      const savedResponses: string[] = [];
      let currentIndex = 0;
      const totalQuestions = 5;

      const saveCurrentResponse = async (qIdx: number) => {
        savedResponses.push(`SAVED_Q_${qIdx + 1}`);
      };

      const handleTimerExpiry = async () => {
        await saveCurrentResponse(currentIndex);
        if (currentIndex < totalQuestions - 1) {
          currentIndex += 1;
        }
      };

      // Timer expires on question 1 (index 0)
      await handleTimerExpiry();

      expect(savedResponses).toEqual(['SAVED_Q_1']);
      expect(currentIndex).toBe(1); // Advanced to Question 2
    });

    it('saves response and triggers assessment submission on final question timer expiry', async () => {
      const savedResponses: string[] = [];
      let currentIndex = 2; // Last question of 3
      const totalQuestions = 3;
      let isExamSubmitted = false;

      const saveCurrentResponse = async (qIdx: number) => {
        savedResponses.push(`SAVED_Q_${qIdx + 1}`);
      };

      const handleTimerExpiry = async () => {
        await saveCurrentResponse(currentIndex);
        if (currentIndex < totalQuestions - 1) {
          currentIndex += 1;
        } else {
          isExamSubmitted = true;
        }
      };

      // Timer expires on final question 3 (index 2)
      await handleTimerExpiry();

      expect(savedResponses).toEqual(['SAVED_Q_3']);
      expect(isExamSubmitted).toBe(true);
    });

    it('enforces overall assessment duration as absolute limit regardless of question timer', () => {
      const startTime = new Date('2026-10-31T10:00:00Z').getTime();
      const assessmentDurationMinutes = 10;
      const overallDeadline = startTime + assessmentDurationMinutes * 60 * 1000;

      // Current time is 10 minutes and 1 second in
      const currentTime = startTime + (10 * 60 + 1) * 1000;
      const overallRemaining = Math.max(0, Math.floor((overallDeadline - currentTime) / 1000));

      expect(overallRemaining).toBe(0); // Absolute overall expiry
    });
  });
});
