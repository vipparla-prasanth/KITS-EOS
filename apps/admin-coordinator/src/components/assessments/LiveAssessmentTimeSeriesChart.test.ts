import { describe, it, expect } from 'vitest';
import {
  deriveAssessmentTimeSeries,
  computeYTicks,
  type AssessmentAttemptLike,
} from './LiveAssessmentTimeSeriesChart';
import type { Assessment } from '@kits-eos/shared';

describe('LiveAssessmentTimeSeriesChart - Logic & Curve Derivation', () => {
  const dummyAssessment: Assessment = {
    id: 'test-asm-1',
    title: 'C Programming Fundamentals – Assessment 01',
    status: 'CLOSED',
    start_time: '2026-11-19T09:30:00Z',
    end_time: '2026-11-19T10:09:00Z',
    duration_minutes: 40,
    total_questions_count: 25,
    total_points: 100,
    passing_percentage: 40,
    access_mode: 'AUTHENTICATED',
    created_at: '2026-11-19T09:00:00Z',
    updated_at: '2026-11-19T10:09:00Z',
  } as unknown as Assessment;

  describe('computeYTicks', () => {
    it('computes increments of 5 up to 30 for 28 candidates matching reference layout', () => {
      const { ticks, max } = computeYTicks(28);
      expect(max).toBe(30);
      expect(ticks).toEqual([0, 5, 10, 15, 20, 25, 30]);
    });

    it('computes increments of 2 for small cohorts up to 10', () => {
      const { ticks, max } = computeYTicks(8);
      expect(max).toBe(10);
      expect(ticks).toEqual([0, 2, 4, 6, 8, 10]);
    });

    it('provides clean baseline ticks when candidate count is 0', () => {
      const { ticks, max } = computeYTicks(0);
      expect(max).toBe(10);
      expect(ticks.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('deriveAssessmentTimeSeries', () => {
    it('generates a clean 9-point baseline matching reference specification when empty', () => {
      const points = deriveAssessmentTimeSeries(dummyAssessment, [], 9);
      expect(points.length).toBe(9);
      for (const pt of points) {
        expect(pt.inProgress).toBe(0);
        expect(pt.submitted).toBe(0);
        expect(pt.expiredOrTerminated).toBe(0);
        expect(pt.totalActive).toBe(0);
        expect(typeof pt.timeLabel).toBe('string');
      }
    });

    it('accurately traces attempt lifecycle progression over time and reconciles at end', () => {
      const attempts: AssessmentAttemptLike[] = [
        {
          id: 'att-1',
          status: 'SUBMITTED',
          started_at: '2026-11-19T09:35:00Z',
          submitted_at: '2026-11-19T09:55:00Z',
        },
        {
          id: 'att-2',
          status: 'SUBMITTED',
          started_at: '2026-11-19T09:36:00Z',
          submitted_at: '2026-11-19T10:05:00Z',
        },
        {
          id: 'att-3',
          status: 'EXPIRED',
          started_at: '2026-11-19T09:32:00Z',
          submitted_at: '2026-11-19T10:09:00Z',
        },
        {
          id: 'att-4',
          status: 'IN_PROGRESS',
          started_at: '2026-11-19T09:40:00Z',
        },
      ];

      const points = deriveAssessmentTimeSeries(dummyAssessment, attempts, 9);
      expect(points.length).toBe(9);

      // Initial point before attempts start
      const firstPoint = points[0];
      expect(firstPoint.submitted).toBe(0);

      // Final point must strictly match final attempts tally
      const finalPoint = points[points.length - 1];
      expect(finalPoint.submitted).toBe(2);
      expect(finalPoint.expiredOrTerminated).toBe(1);
      expect(finalPoint.inProgress).toBe(1);
      expect(finalPoint.totalActive).toBe(4);
    });

    it('handles live ongoing examinations dynamically without collapsing bounds', () => {
      const liveAsm = {
        ...dummyAssessment,
        status: 'PUBLISHED' as const,
        end_time: '2026-11-19T23:59:59Z',
      };

      const attempts: AssessmentAttemptLike[] = [
        {
          id: 'live-1',
          status: 'IN_PROGRESS',
          started_at: new Date(Date.now() - 600000).toISOString(),
        },
        {
          id: 'live-2',
          status: 'IN_PROGRESS',
          started_at: new Date(Date.now() - 300000).toISOString(),
        },
      ];

      const points = deriveAssessmentTimeSeries(liveAsm, attempts, 9);
      expect(points.length).toBe(9);

      const finalPoint = points[points.length - 1];
      expect(finalPoint.inProgress).toBe(2);
      expect(finalPoint.submitted).toBe(0);
    });
  });
});
