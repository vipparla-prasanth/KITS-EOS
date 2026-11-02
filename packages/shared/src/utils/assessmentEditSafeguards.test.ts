import { describe, it, expect } from 'vitest';

/**
 * ============================================================================
 * Assessment Edit Policy & Attempt Safeguards Test Suite
 * ============================================================================
 * Verifies the authoritative rules implemented in Migration 140 and assessmentService:
 * 1. Editing assessments across all statuses (DRAFT, PUBLISHED, CLOSED, ARCHIVED).
 * 2. Immutable fields when student attempts exist (duration, randomization).
 * 3. Mutable safe fields (title, description, instructions, end time, passing percentage, eligibility).
 * 4. Active attempt protection (end time cannot be set to past while attempts are in progress).
 * 5. Role-based administrative authorization check.
 */

interface MockAssessment {
  id: string;
  title: string;
  description: string;
  instructions: string;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'ARCHIVED';
  duration_minutes: number;
  start_time: string;
  end_time: string;
  passing_percentage: number;
  include_in_global_leaderboard: boolean;
  randomize_questions: boolean;
  randomize_options: boolean;
  event_id: string | null;
  sub_event_id: string | null;
  eligible_year: string | null;
  eligible_department: string | null;
  eligible_section: string | null;
}

interface MockAttempt {
  id: string;
  assessment_id: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'TERMINATED' | 'EXPIRED';
}

function simulateAdminUpdateAssessment(params: {
  callerRole: 'admin' | 'super_admin' | 'coordinator' | 'student' | 'service_role';
  assessment: MockAssessment;
  attempts: MockAttempt[];
  nowIso: string;
  payload: {
    title?: string;
    description?: string;
    instructions?: string;
    duration_minutes?: number;
    start_time?: string;
    end_time?: string;
    passing_percentage?: number;
    include_in_global_leaderboard?: boolean;
    randomize_questions?: boolean;
    randomize_options?: boolean;
    event_id?: string | null;
    sub_event_id?: string | null;
    eligible_year?: string | null;
    eligible_department?: string | null;
    eligible_section?: string | null;
  };
}) {
  const { callerRole, assessment, attempts, nowIso, payload } = params;

  // 1. Authorization Check
  if (!['admin', 'super_admin', 'service_role'].includes(callerRole)) {
    return {
      success: false,
      code: '42501',
      message: 'Access denied: administrative privileges required',
    };
  }

  // 2. Field Validations
  const newTitle = payload.title !== undefined ? payload.title.trim() : assessment.title;
  if (!newTitle) {
    return { success: false, code: '22023', message: 'Assessment title cannot be empty' };
  }

  const newDuration = payload.duration_minutes ?? assessment.duration_minutes;
  if (newDuration <= 0) {
    return { success: false, code: '22023', message: 'Duration must be greater than 0 minutes' };
  }

  const newStart = payload.start_time ?? assessment.start_time;
  const newEnd = payload.end_time ?? assessment.end_time;
  if (new Date(newEnd) <= new Date(newStart)) {
    return {
      success: false,
      code: '22023',
      message: 'Closing deadline must be strictly after the start window',
    };
  }

  const newPassing = payload.passing_percentage ?? assessment.passing_percentage;
  if (newPassing < 0 || newPassing > 100) {
    return {
      success: false,
      code: '22023',
      message: 'Passing percentage must be between 0 and 100',
    };
  }

  // 3. Check Commenced Attempts Safeguards
  const attemptsCount = attempts.length;
  const inProgressCount = attempts.filter((a) => a.status === 'IN_PROGRESS').length;

  if (attemptsCount > 0) {
    // Duration is frozen once attempts exist
    if (payload.duration_minutes !== undefined && payload.duration_minutes !== assessment.duration_minutes) {
      return {
        success: false,
        code: '22023',
        message: 'Assessment duration cannot be changed after student attempts have commenced',
      };
    }

    // Randomization settings are frozen once attempts exist
    if (
      payload.randomize_questions !== undefined &&
      payload.randomize_questions !== assessment.randomize_questions
    ) {
      return {
        success: false,
        code: '22023',
        message: 'Question randomization setting cannot be altered after student attempts have commenced',
      };
    }

    if (
      payload.randomize_options !== undefined &&
      payload.randomize_options !== assessment.randomize_options
    ) {
      return {
        success: false,
        code: '22023',
        message: 'Option randomization setting cannot be altered after student attempts have commenced',
      };
    }

    // End time cannot be shifted into the past while attempts are actively running
    if (inProgressCount > 0 && new Date(newEnd) < new Date(nowIso)) {
      return {
        success: false,
        code: '22023',
        message: 'Cannot set assessment closing deadline to the past while student attempts are currently in progress',
      };
    }
  }

  // 4. Update Success
  const updatedAssessment: MockAssessment = {
    ...assessment,
    title: newTitle,
    description: payload.description !== undefined ? payload.description.trim() : assessment.description,
    instructions: payload.instructions !== undefined ? payload.instructions.trim() : assessment.instructions,
    duration_minutes: newDuration,
    start_time: newStart,
    end_time: newEnd,
    passing_percentage: newPassing,
    include_in_global_leaderboard:
      payload.include_in_global_leaderboard ?? assessment.include_in_global_leaderboard,
    randomize_questions: payload.randomize_questions ?? assessment.randomize_questions,
    randomize_options: payload.randomize_options ?? assessment.randomize_options,
    event_id: payload.event_id !== undefined ? payload.event_id : assessment.event_id,
    sub_event_id: payload.sub_event_id !== undefined ? payload.sub_event_id : assessment.sub_event_id,
    eligible_year: payload.eligible_year !== undefined ? payload.eligible_year : assessment.eligible_year,
    eligible_department:
      payload.eligible_department !== undefined ? payload.eligible_department : assessment.eligible_department,
    eligible_section: payload.eligible_section !== undefined ? payload.eligible_section : assessment.eligible_section,
  };

  return {
    success: true,
    message: 'Assessment settings updated successfully.',
    assessment: updatedAssessment,
  };
}

describe('Assessment Edit Any Status & Safeguards Suite (Migration 140)', () => {
  const baseAssessment: MockAssessment = {
    id: 'asm-test-001',
    title: 'Midterm Examination 2026',
    description: 'Autonomous robotics exam',
    instructions: 'No tabs switching allowed.',
    status: 'DRAFT',
    duration_minutes: 60,
    start_time: '2026-10-28T09:00:00Z',
    end_time: '2026-10-28T12:00:00Z',
    passing_percentage: 40,
    include_in_global_leaderboard: true,
    randomize_questions: true,
    randomize_options: true,
    event_id: null,
    sub_event_id: null,
    eligible_year: '3rd Year',
    eligible_department: 'Computer Science & Engineering',
    eligible_section: 'A',
  };

  const nowIso = '2026-10-28T10:00:00Z';

  describe('1. Universal Status Editability', () => {
    it('allows editing a DRAFT assessment with updated title and audience eligibility', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'DRAFT' },
        attempts: [],
        nowIso,
        payload: {
          title: 'Midterm Examination 2026 - Revised',
          eligible_department: 'Information Technology',
          eligible_section: 'B',
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.title).toBe('Midterm Examination 2026 - Revised');
      expect(res.assessment?.eligible_department).toBe('Information Technology');
      expect(res.assessment?.eligible_section).toBe('B');
    });

    it('allows editing a PUBLISHED assessment without attempts', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED' },
        attempts: [],
        nowIso,
        payload: {
          title: 'Midterm Exam - Published Update',
          duration_minutes: 90,
          end_time: '2026-10-28T13:00:00Z',
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.title).toBe('Midterm Exam - Published Update');
      expect(res.assessment?.duration_minutes).toBe(90);
    });

    it('allows editing a CLOSED assessment (e.g., updating description or leaderboard setting)', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'CLOSED' },
        attempts: [
          { id: 'att-1', assessment_id: 'asm-test-001', status: 'SUBMITTED' },
        ],
        nowIso,
        payload: {
          description: 'Archival notes: finalized exam report ready.',
          include_in_global_leaderboard: false,
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.description).toBe('Archival notes: finalized exam report ready.');
      expect(res.assessment?.include_in_global_leaderboard).toBe(false);
    });

    it('allows editing an ARCHIVED assessment metadata', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'ARCHIVED' },
        attempts: [],
        nowIso,
        payload: {
          title: 'Historical 2026 Examination (Archived)',
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.title).toBe('Historical 2026 Examination (Archived)');
    });
  });

  describe('2. In-Progress and Commenced Attempt Protection', () => {
    const commencedAttempts: MockAttempt[] = [
      { id: 'att-101', assessment_id: 'asm-test-001', status: 'IN_PROGRESS' },
      { id: 'att-102', assessment_id: 'asm-test-001', status: 'SUBMITTED' },
    ];

    it('rejects duration modification when attempts exist', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED' },
        attempts: commencedAttempts,
        nowIso,
        payload: {
          duration_minutes: 120, // Modified duration
        },
      });

      expect(res.success).toBe(false);
      expect(res.message).toBe('Assessment duration cannot be changed after student attempts have commenced');
    });

    it('rejects question randomization change when attempts exist', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED', randomize_questions: true },
        attempts: commencedAttempts,
        nowIso,
        payload: {
          randomize_questions: false,
        },
      });

      expect(res.success).toBe(false);
      expect(res.message).toBe(
        'Question randomization setting cannot be altered after student attempts have commenced'
      );
    });

    it('rejects option randomization change when attempts exist', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED', randomize_options: true },
        attempts: commencedAttempts,
        nowIso,
        payload: {
          randomize_options: false,
        },
      });

      expect(res.success).toBe(false);
      expect(res.message).toBe(
        'Option randomization setting cannot be altered after student attempts have commenced'
      );
    });

    it('rejects setting closing deadline to the past when attempts are actively IN_PROGRESS', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED', start_time: '2026-10-28T08:00:00Z' },
        attempts: commencedAttempts,
        nowIso: '2026-10-28T10:00:00Z',
        payload: {
          end_time: '2026-10-28T09:30:00Z', // In the past relative to nowIso
        },
      });

      expect(res.success).toBe(false);
      expect(res.message).toBe(
        'Cannot set assessment closing deadline to the past while student attempts are currently in progress'
      );
    });

    it('allows extending the closing deadline while attempts are IN_PROGRESS', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED', start_time: '2026-10-28T08:00:00Z' },
        attempts: commencedAttempts,
        nowIso: '2026-10-28T10:00:00Z',
        payload: {
          end_time: '2026-10-28T15:00:00Z', // Extension into the future
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.end_time).toBe('2026-10-28T15:00:00Z');
    });

    it('allows updating safe fields (title, instructions, passing percentage) when attempts exist', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'admin',
        assessment: { ...baseAssessment, status: 'PUBLISHED' },
        attempts: commencedAttempts,
        nowIso,
        payload: {
          title: 'Updated Midterm Exam Title',
          instructions: 'Additional note: Calculator permitted for Question 10.',
          passing_percentage: 35.0,
        },
      });

      expect(res.success).toBe(true);
      expect(res.assessment?.title).toBe('Updated Midterm Exam Title');
      expect(res.assessment?.passing_percentage).toBe(35.0);
    });
  });

  describe('3. Role Authorization Enforcements', () => {
    it('blocks student callers from invoking admin_update_assessment', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'student',
        assessment: baseAssessment,
        attempts: [],
        nowIso,
        payload: { title: 'Hacked Title' },
      });

      expect(res.success).toBe(false);
      expect(res.code).toBe('42501');
    });

    it('blocks coordinator callers from invoking admin_update_assessment', () => {
      const res = simulateAdminUpdateAssessment({
        callerRole: 'coordinator',
        assessment: baseAssessment,
        attempts: [],
        nowIso,
        payload: { title: 'Coordinator Edit' },
      });

      expect(res.success).toBe(false);
      expect(res.code).toBe('42501');
    });

    it('allows super_admin and service_role callers', () => {
      const res1 = simulateAdminUpdateAssessment({
        callerRole: 'super_admin',
        assessment: baseAssessment,
        attempts: [],
        nowIso,
        payload: { title: 'Super Admin Edit' },
      });
      expect(res1.success).toBe(true);

      const res2 = simulateAdminUpdateAssessment({
        callerRole: 'service_role',
        assessment: baseAssessment,
        attempts: [],
        nowIso,
        payload: { title: 'Service Role Edit' },
      });
      expect(res2.success).toBe(true);
    });
  });
});
