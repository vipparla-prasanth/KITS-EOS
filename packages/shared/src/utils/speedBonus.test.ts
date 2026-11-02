import { describe, it, expect } from 'vitest';
import {
  calculateDynamicEosPoints,
  calculateEosSpeedBonus,
  DEFAULT_SPEED_BONUS_CONFIG,
} from './speedBonus';
import type { SpeedBonusConfig } from '../types/models';

describe('EOS Speed Points Removal Regression Suite', () => {
  describe('1. Dynamic EOS Points Strictly Disabled and Zeroed Out', () => {
    it('strictly returns 0 EOS points for fast correct answers (e.g. 1s or 2s in 30s limit)', () => {
      expect(calculateDynamicEosPoints(true, 1, 30)).toBe(0);
      expect(calculateDynamicEosPoints(true, 2, 30)).toBe(0);
    });

    it('strictly returns 0 EOS points for mid-timer and limit correct answers (15s, 30s)', () => {
      expect(calculateDynamicEosPoints(true, 15, 30)).toBe(0);
      expect(calculateDynamicEosPoints(true, 30, 30)).toBe(0);
    });

    it('strictly returns 0 EOS points for incorrect answers regardless of speed', () => {
      expect(calculateDynamicEosPoints(false, 0, 30)).toBe(0);
      expect(calculateDynamicEosPoints(false, 1, 30)).toBe(0);
      expect(calculateDynamicEosPoints(false, 29, 30)).toBe(0);
    });

    it('strictly returns 0 EOS points for boundary conditions (negative response time or overtime)', () => {
      expect(calculateDynamicEosPoints(true, -1, 30)).toBe(0);
      expect(calculateDynamicEosPoints(true, 0, 30)).toBe(0);
      expect(calculateDynamicEosPoints(true, 60, 30)).toBe(0);
      expect(calculateDynamicEosPoints(true, 120, 30)).toBe(0);
    });

    it('strictly returns 0 even if custom config with enabled=true is passed', () => {
      const activeConfig: SpeedBonusConfig = {
        enabled: true,
        max_eos_points: 1000,
        default_time_limit_seconds: 30,
      };
      expect(calculateDynamicEosPoints(true, 1, 30, activeConfig)).toBe(0);
      expect(calculateDynamicEosPoints(true, 10, 30, activeConfig)).toBe(0);
    });

    it('ensures legacy calculateEosSpeedBonus strictly returns 0', () => {
      expect(calculateEosSpeedBonus(1)).toBe(0);
      expect(calculateEosSpeedBonus(5)).toBe(0);
      expect(calculateEosSpeedBonus(null)).toBe(0);
      expect(calculateEosSpeedBonus(undefined)).toBe(0);
    });

    it('verifies default speed bonus configuration is disabled with 0 max points', () => {
      expect(DEFAULT_SPEED_BONUS_CONFIG.enabled).toBe(false);
      expect(DEFAULT_SPEED_BONUS_CONFIG.max_eos_points).toBe(0);
    });
  });

  describe('2. Ordinary Assessment Scoring & Marks Invariant Preservation', () => {
    it('guarantees identical correct submissions receive identical marks regardless of answer speed', () => {
      interface MockAnswer {
        studentId: string;
        isCorrect: boolean;
        questionMarks: number;
        responseSeconds: number;
      }

      const fastStudent: MockAnswer = {
        studentId: 'fast-std',
        isCorrect: true,
        questionMarks: 10,
        responseSeconds: 1.5,
      };

      const slowStudent: MockAnswer = {
        studentId: 'slow-std',
        isCorrect: true,
        questionMarks: 10,
        responseSeconds: 29.0,
      };

      // Ordinary academic marks formula:
      const evaluateMarks = (ans: MockAnswer) => (ans.isCorrect ? ans.questionMarks : 0);
      const evaluateSpeedPoints = (ans: MockAnswer) =>
        calculateDynamicEosPoints(ans.isCorrect, ans.responseSeconds, 30);

      const fastMarks = evaluateMarks(fastStudent);
      const slowMarks = evaluateMarks(slowStudent);

      const fastSpeedPoints = evaluateSpeedPoints(fastStudent);
      const slowSpeedPoints = evaluateSpeedPoints(slowStudent);

      // Marks are identical
      expect(fastMarks).toBe(10);
      expect(slowMarks).toBe(10);
      expect(fastMarks).toBe(slowMarks);

      // Speed points are strictly 0 for both
      expect(fastSpeedPoints).toBe(0);
      expect(slowSpeedPoints).toBe(0);

      // Total score is purely academic
      expect(fastMarks + fastSpeedPoints).toBe(10);
      expect(slowMarks + slowSpeedPoints).toBe(10);
    });

    it('preserves question-level points weighting across multiple question types', () => {
      const examQuestions = [
        { id: 'q1', type: 'MCQ', points: 2 },
        { id: 'q2', type: 'MCQ', points: 3 },
        { id: 'q3', type: 'TRUE_FALSE', points: 5 },
      ];

      const studentResponses = [
        { questionId: 'q1', isCorrect: true, time: 2 },
        { questionId: 'q2', isCorrect: false, time: 5 },
        { questionId: 'q3', isCorrect: true, time: 20 },
      ];

      let totalEarnedMarks = 0;
      let totalSpeedPoints = 0;

      studentResponses.forEach((res) => {
        const q = examQuestions.find((item) => item.id === res.questionId)!;
        if (res.isCorrect) {
          totalEarnedMarks += q.points;
        }
        totalSpeedPoints += calculateDynamicEosPoints(res.isCorrect, res.time, 30);
      });

      expect(totalEarnedMarks).toBe(7); // 2 (q1) + 5 (q3) = 7
      expect(totalSpeedPoints).toBe(0); // Zero speed bonus
    });
  });
});
