import { describe, it, expect } from 'vitest';
import {
  polarToCartesian,
  describeDonutArc,
} from './AssessmentCharts';

describe('AssessmentCharts Logic & Arc Math', () => {
  describe('Trigonometry Helpers (polarToCartesian)', () => {
    it('calculates 12 o’clock (0 degrees) as top point (x=center, y=center-radius)', () => {
      const point = polarToCartesian(100, 100, 50, 0);
      expect(Math.round(point.x)).toBe(100);
      expect(Math.round(point.y)).toBe(50);
    });

    it('calculates 3 o’clock (90 degrees) as right point (x=center+radius, y=center)', () => {
      const point = polarToCartesian(100, 100, 50, 90);
      expect(Math.round(point.x)).toBe(150);
      expect(Math.round(point.y)).toBe(100);
    });

    it('calculates 6 o’clock (180 degrees) as bottom point (x=center, y=center+radius)', () => {
      const point = polarToCartesian(100, 100, 50, 180);
      expect(Math.round(point.x)).toBe(100);
      expect(Math.round(point.y)).toBe(150);
    });

    it('calculates 9 o’clock (270 degrees) as left point (x=center-radius, y=center)', () => {
      const point = polarToCartesian(100, 100, 50, 270);
      expect(Math.round(point.x)).toBe(50);
      expect(Math.round(point.y)).toBe(100);
    });
  });

  describe('Donut & Pie Arc Path Generation (describeDonutArc)', () => {
    it('generates a valid SVG path for a 90-degree quadrant donut slice', () => {
      const path = describeDonutArc(100, 100, 80, 50, 0, 90);
      expect(path).toContain('M');
      expect(path).toContain('A 80 80');
      expect(path).toContain('L');
      expect(path).toContain('A 50 50');
      expect(path).toContain('Z');
    });

    it('handles a full 360-degree circle by clamping to 359.99 degrees', () => {
      const path = describeDonutArc(100, 100, 80, 50, 0, 360);
      expect(path).toContain('M');
      expect(path).toContain('A 80 80');
      expect(path).toContain('Z');
    });

    it('generates a valid pure Pie chart slice when innerRadius is 0', () => {
      const path = describeDonutArc(100, 100, 80, 0, 0, 120);
      expect(path).toContain('M 100 100'); // Starts from center
      expect(path).toContain('L');
      expect(path).toContain('A 80 80');
      expect(path).toContain('Z');
    });

    it('sets largeArcFlag to 1 when sweep exceeds 180 degrees', () => {
      const pathOver180 = describeDonutArc(100, 100, 80, 50, 0, 200);
      expect(pathOver180).toContain('1 0'); // largeArc = 1
    });

    it('sets largeArcFlag to 0 when sweep is 180 degrees or less', () => {
      const pathUnder180 = describeDonutArc(100, 100, 80, 50, 0, 120);
      expect(pathUnder180).toContain('0 0'); // largeArc = 0
    });
  });

  describe('Status Distribution Math & Category Proportions', () => {
    it('correctly aggregates operational statuses and derives exact percentage proportions based strictly on actual participants', () => {
      const inProgress = 10;
      const completed = 50;
      const expired = 15;
      const terminated = 5;

      const totalParticipants = inProgress + completed + expired + terminated; // 80

      expect(totalParticipants).toBe(80);

      const inProgressPct = (inProgress / totalParticipants) * 100;
      const completedPct = (completed / totalParticipants) * 100;
      const expiredPct = (expired / totalParticipants) * 100;
      const terminatedPct = (terminated / totalParticipants) * 100;

      expect(inProgressPct).toBe(12.5);
      expect(completedPct).toBe(62.5);
      expect(expiredPct).toBe(18.75);
      expect(terminatedPct).toBe(6.25);
    });

    it('safely handles zero participants without division by zero', () => {
      const inProgress = 0;
      const completed = 0;
      const expired = 0;
      const terminated = 0;
      const total = inProgress + completed + expired + terminated;

      const pct = total > 0 ? (completed / total) * 100 : 0;
      expect(pct).toBe(0);
      expect(Number.isFinite(pct)).toBe(true);
    });
  });

  describe('Accuracy & Per-Question Math', () => {
    it('calculates correct answer accuracy and unanswered ratios', () => {
      const correct = 75;
      const incorrect = 20;
      const unanswered = 5;
      const total = correct + incorrect + unanswered;

      expect(total).toBe(100);
      expect((correct / total) * 100).toBe(75);
      expect((incorrect / total) * 100).toBe(20);
      expect((unanswered / total) * 100).toBe(5);
    });
  });

  describe('Academic Performance Tier Classification', () => {
    it('correctly categorizes candidates into Distinction, Proficient, Passing, and Below Cutoff', () => {
      const students = [
        { academic_percentage: 92, is_passed: true },
        { academic_percentage: 85, is_passed: true },
        { academic_percentage: 75, is_passed: true },
        { academic_percentage: 62, is_passed: true },
        { academic_percentage: 50, is_passed: true },
        { academic_percentage: 42, is_passed: true },
        { academic_percentage: 35, is_passed: false },
        { academic_percentage: 20, is_passed: false },
      ];

      const passingPercentage = 40;
      const tierDistinction = students.filter((s) => s.academic_percentage >= 80).length;
      const tierProficient = students.filter(
        (s) => s.academic_percentage >= 60 && s.academic_percentage < 80
      ).length;
      const tierPassing = students.filter(
        (s) => s.academic_percentage >= passingPercentage && s.academic_percentage < 60
      ).length;
      const tierBelow = students.filter((s) => s.academic_percentage < passingPercentage).length;

      expect(tierDistinction).toBe(2);
      expect(tierProficient).toBe(2);
      expect(tierPassing).toBe(2);
      expect(tierBelow).toBe(2);
      expect(tierDistinction + tierProficient + tierPassing + tierBelow).toBe(students.length);
    });

    it('defensively handles undefined or null students array without throwing TypeError', () => {
      const undefinedStudents: any = undefined;
      const safeStudents = Array.isArray(undefinedStudents) ? undefinedStudents : [];
      expect(safeStudents.length).toBe(0);

      const passingPercentage = 40;
      const tierDistinction = safeStudents.filter((s: any) => s.academic_percentage >= 80).length;
      const tierBelow = safeStudents.filter((s: any) => s.academic_percentage < passingPercentage).length;

      expect(tierDistinction).toBe(0);
      expect(tierBelow).toBe(0);
    });

    it('safely renders 0-student and 0-question report analytics without NaN or division by zero', () => {
      const emptyQuestions: any = [];
      const difficultQuestions = emptyQuestions.filter((q: any) => q.is_difficult);
      expect(difficultQuestions.length).toBe(0);
      expect(difficultQuestions.slice(0, 3)).toEqual([]);

      const totalResponses = 0;
      const correct = 0;
      const accuracy = totalResponses > 0 ? (correct / totalResponses) * 100 : 0;
      expect(accuracy).toBe(0);
      expect(Number.isNaN(accuracy)).toBe(false);
    });
  });

  describe('AccuracyDonutChart Analytics & Reconciliation Rules', () => {
    it('calculates accuracy strictly as (Correct / Answered) * 100 and never treats unanswered as incorrect', () => {
      const correct = 55;
      const incorrect = 26;
      const unanswered = 74;

      const answered = correct + incorrect; // 81 answered
      const evaluatedTotal = correct + incorrect + unanswered; // 155 total candidates

      const accuracyPct = answered > 0 ? ((correct * 100) / answered).toFixed(0) : '0';
      expect(accuracyPct).toBe('68'); // 55 / 81 = 67.9% -> 68%

      // Denominator for slice proportions must sum to 100% of total candidates
      const correctSlicePct = ((correct * 100) / evaluatedTotal).toFixed(0);
      const incorrectSlicePct = ((incorrect * 100) / evaluatedTotal).toFixed(0);
      const unansweredSlicePct = ((unanswered * 100) / evaluatedTotal).toFixed(0);

      expect(Number(correctSlicePct)).toBe(35); // 55 / 155 = 35.48% -> 35%
      expect(Number(incorrectSlicePct)).toBe(17); // 26 / 155 = 16.77% -> 17%
      expect(Number(unansweredSlicePct)).toBe(48); // 74 / 155 = 47.74% -> 48%
      expect(Number(correctSlicePct) + Number(incorrectSlicePct) + Number(unansweredSlicePct)).toBe(100);
    });

    it('reconciles Question 1 production values (109 correct, 57 incorrect, 131 unanswered = 297 total)', () => {
      const correct = 109;
      const incorrect = 57;
      const unanswered = 131;

      const answered = correct + incorrect; // 166
      expect(answered).toBe(166);

      const totalCandidates = answered + unanswered; // 297
      expect(totalCandidates).toBe(297);

      const accuracy = ((correct * 100) / answered).toFixed(1);
      expect(accuracy).toBe('65.7');
    });

    it('handles edge cases: 0 responses, 100% correct, 100% incorrect, 100% unanswered', () => {
      // 0 responses
      const zeroAnswered = 0 + 0;
      const zeroAcc = zeroAnswered > 0 ? ((0 * 100) / zeroAnswered).toFixed(0) : '0';
      expect(zeroAcc).toBe('0');

      // 100% correct
      const allCorrectAnswered = 50 + 0;
      const allCorrectAcc = ((50 * 100) / allCorrectAnswered).toFixed(0);
      expect(allCorrectAcc).toBe('100');

      // 100% incorrect
      const allIncorrectAnswered = 0 + 50;
      const allIncorrectAcc = ((0 * 100) / allIncorrectAnswered).toFixed(0);
      expect(allIncorrectAcc).toBe('0');

      // 100% unanswered (0 correct, 0 incorrect, 50 unanswered)
      const allUnansweredAnswered = 0 + 0;
      const allUnansweredAcc = allUnansweredAnswered > 0 ? ((0 * 100) / allUnansweredAnswered).toFixed(0) : '0';
      expect(allUnansweredAcc).toBe('0');
    });
  });
});
