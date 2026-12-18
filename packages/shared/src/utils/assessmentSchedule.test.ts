import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assessmentService } from '../api/assessmentService';
import { supabase } from '../api/client';
import {
  areScheduleInstantsEqual,
  stripScheduleFields,
  buildAssessmentScheduleDiff,
  buildAssessmentDetailsDiff,
} from './assessmentSchedule';
import { formatDateTime12h } from './date';
import type { Assessment } from '../types/models';

describe('Assessment Schedule Persistence & Isolation (Bug 1)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const baseAssessment: Assessment = {
    id: 'asm-schedule-1',
    title: 'Midterm Assessment',
    description: 'Initial description',
    instructions: 'Read every question carefully.',
    duration_minutes: 60,
    start_time: '2026-12-01T09:00:30.000Z',
    end_time: '2026-12-01T11:30:45.000Z',
    status: 'DRAFT',
    include_in_global_leaderboard: false,
    randomize_questions: false,
    randomize_options: false,
    access_mode: 'AUTHENTICATED',
    guest_validation_mode: 'OPEN_GUEST',
    guest_required_fields: ['full_name', 'roll_number'],
    eligible_year: '3rd Year',
    eligible_department: 'All Departments',
    eligible_section: 'All Sections',
    eligible_sections: [],
    conducted_by: 'Department of CSE',
    event_id: null,
    sub_event_id: null,
    passing_percentage: 40,
    total_questions_count: 10,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
  };

  describe('Pure schedule diff & sanitization helpers', () => {
    it('strips start_time, end_time, and protected fields from detail payloads', () => {
      const stripped = stripScheduleFields({
        id: 'override-id',
        title: 'Updated Title',
        description: 'New description',
        start_time: '2020-01-01T00:00:00.000Z',
        end_time: '2020-01-01T01:00:00.000Z',
        status: 'CLOSED',
        created_at: '2020-01-01T00:00:00.000Z',
        updated_at: '2020-01-01T00:00:00.000Z',
      });

      expect(stripped).toEqual({
        title: 'Updated Title',
        description: 'New description',
      });
      expect('start_time' in stripped).toBe(false);
      expect('end_time' in stripped).toBe(false);
      expect('status' in stripped).toBe(false);
    });

    it('matches equivalent ISO instants across UTC offset formats without drift', () => {
      expect(
        areScheduleInstantsEqual('2026-12-01T09:00:30.000Z', '2026-12-01T09:00:30+00:00')
      ).toBe(true);
      expect(
        areScheduleInstantsEqual('2026-12-01T14:30:30+05:30', '2026-12-01T09:00:30.000Z')
      ).toBe(true);
      expect(
        areScheduleInstantsEqual('2026-12-01T09:00:30.000Z', '2026-12-01T09:01:30.000Z')
      ).toBe(false);
    });

    it('produces empty diffs when Settings is saved with no changes', () => {
      const detailsDiff = buildAssessmentDetailsDiff(
        {
          title: baseAssessment.title,
          description: baseAssessment.description,
          instructions: baseAssessment.instructions,
          duration_minutes: baseAssessment.duration_minutes,
          total_questions_count: baseAssessment.total_questions_count,
          passing_percentage: baseAssessment.passing_percentage,
          include_in_global_leaderboard: baseAssessment.include_in_global_leaderboard,
          randomize_questions: baseAssessment.randomize_questions,
          randomize_options: baseAssessment.randomize_options,
          event_id: baseAssessment.event_id,
          sub_event_id: baseAssessment.sub_event_id,
          eligible_year: baseAssessment.eligible_year,
          eligible_department: baseAssessment.eligible_department,
          eligible_section: baseAssessment.eligible_section,
          eligible_sections: [],
          access_mode: baseAssessment.access_mode,
          guest_validation_mode: baseAssessment.guest_validation_mode,
          guest_required_fields: baseAssessment.guest_required_fields,
          conducted_by: baseAssessment.conducted_by,
        },
        baseAssessment
      );

      const scheduleDiff = buildAssessmentScheduleDiff(
        '2026-12-01T09:00:30+00:00',
        '2026-12-01T11:30:45+00:00',
        baseAssessment.start_time,
        baseAssessment.end_time
      );

      expect(detailsDiff.changed).toBe(false);
      expect(detailsDiff.patch).toEqual({});
      expect(scheduleDiff.changed).toBe(false);
      expect(scheduleDiff.patch).toEqual({});
    });

    it('produces narrowly scoped schedule patches when only start or only deadline changes', () => {
      const onlyStartDiff = buildAssessmentScheduleDiff(
        '2026-12-01T10:00:00.000Z',
        baseAssessment.end_time,
        baseAssessment.start_time,
        baseAssessment.end_time
      );
      expect(onlyStartDiff).toEqual({
        changed: true,
        startChanged: true,
        endChanged: false,
        patch: { start_time: '2026-12-01T10:00:00.000Z' },
      });

      const onlyEndDiff = buildAssessmentScheduleDiff(
        baseAssessment.start_time,
        '2026-12-01T13:00:00.000Z',
        baseAssessment.start_time,
        baseAssessment.end_time
      );
      expect(onlyEndDiff).toEqual({
        changed: true,
        startChanged: false,
        endChanged: true,
        patch: { end_time: '2026-12-01T13:00:00.000Z' },
      });
    });

    it('formats persisted UTC schedule consistently in local timezone without date/time corruption', () => {
      const iso = '2026-12-01T09:00:00.000Z';
      const formatted = formatDateTime12h(iso);
      const localDate = new Date(iso);
      expect(formatted).toContain(String(localDate.getFullYear()));
      expect(formatted).not.toBe('TBA');
    });
  });

  describe('End-to-end persistence workflow across detail edits, questions, publish & explicit schedule edits', () => {
    it('preserves start_time and end_time bit-for-bit until explicitly changed via Settings', async () => {
      // Stateful in-memory simulated DB record
      let dbRow: Assessment = { ...baseAssessment };
      const updateLog: Array<{ table: string; patch: Record<string, any> }> = [];
      const rpcLog: Array<{ fn: string; params: Record<string, any> }> = [];

      vi.spyOn(supabase, 'rpc').mockImplementation(async (fn: any, params: any) => {
        rpcLog.push({ fn, params });
        if (fn === 'admin_save_question_and_options' || fn === 'admin_reorder_assessment_questions') {
          return { data: { success: true }, error: null } as any;
        }
        if (fn === 'admin_publish_assessment') {
          dbRow = { ...dbRow, status: 'PUBLISHED' };
          return { data: { success: true, status: 'PUBLISHED' }, error: null } as any;
        }
        if (fn === 'admin_save_assessment_revision_draft') {
          return { data: { success: true, revision: { ...params.p_revision_data } }, error: null } as any;
        }
        if (fn === 'admin_publish_assessment_revision') {
          // Mirrors migration 191 where publish copies revision title/instructions/questions/schedule
          const lastDraft = [...rpcLog]
            .reverse()
            .find((r) => r.fn === 'admin_save_assessment_revision_draft')?.params.p_revision_data;
          if (lastDraft) {
            dbRow = {
              ...dbRow,
              title: lastDraft.title,
              instructions: lastDraft.instructions,
              start_time: lastDraft.start_time,
              end_time: lastDraft.end_time,
              status: 'PUBLISHED',
            };
          }
          return { data: { success: true, revision_number: 2 }, error: null } as any;
        }
        return { data: { success: true }, error: null } as any;
      });

      vi.spyOn(supabase, 'from').mockImplementation((table: any) => {
        if (table === 'assessments') {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({ data: dbRow, error: null }),
                maybeSingle: async () => ({ data: dbRow, error: null }),
              }),
            }),
            update: (patch: Record<string, any>) => {
              updateLog.push({ table, patch });
              dbRow = { ...dbRow, ...patch };
              return {
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: dbRow, error: null }),
                  }),
                }),
              };
            },
          } as any;
        }
        if (table === 'assessment_attempts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  or: async () => ({ count: 0, error: null }),
                }),
                or: async () => ({ count: 0, error: null }),
              }),
            }),
          } as any;
        }
        return {
          update: (patch: Record<string, any>) => {
            updateLog.push({ table, patch });
            return {
              eq: () => ({
                eq: async () => ({ data: null, error: null }),
              }),
            };
          },
        } as any;
      });

      const originalStart = dbRow.start_time;
      const originalEnd = dbRow.end_time;

      // Step 3-4: Edit title & save -> schedule unchanged and omitted from patch
      const titleRes = await assessmentService.updateAssessmentDetails(dbRow.id, {
        title: 'Midterm Assessment — Updated Title',
        start_time: '1999-01-01T00:00:00.000Z', // runtime injection defense check
      } as any);
      expect(titleRes.error).toBeNull();
      expect(dbRow.title).toBe('Midterm Assessment — Updated Title');
      expect(dbRow.start_time).toBe(originalStart);
      expect(dbRow.end_time).toBe(originalEnd);
      expect(updateLog[0].patch).not.toHaveProperty('start_time');
      expect(updateLog[0].patch).not.toHaveProperty('end_time');

      // Step 5-6: Modify instructions & save -> schedule unchanged
      await assessmentService.updateAssessmentDetails(dbRow.id, {
        instructions: 'Updated examination instructions.',
      });
      expect(dbRow.instructions).toBe('Updated examination instructions.');
      expect(dbRow.start_time).toBe(originalStart);
      expect(dbRow.end_time).toBe(originalEnd);

      // Step 7-8: Add / reorder questions -> schedule unchanged
      await assessmentService.saveQuestionAndOptions({
        assessment_id: dbRow.id,
        question_text: 'What is 2 + 2?',
        question_type: 'MCQ',
        points: 5,
        options: [
          { option_text: '3', is_correct: false },
          { option_text: '4', is_correct: true },
          { option_text: '5', is_correct: false },
        ],
      });
      await assessmentService.reorderAssessmentQuestions(dbRow.id, ['q-2', 'q-1']);
      expect(dbRow.start_time).toBe(originalStart);
      expect(dbRow.end_time).toBe(originalEnd);

      // Step 9-10: Publish assessment -> schedule unchanged
      await assessmentService.publishAssessment(dbRow.id);
      expect(dbRow.status).toBe('PUBLISHED');
      expect(dbRow.start_time).toBe(originalStart);
      expect(dbRow.end_time).toBe(originalEnd);

      // Step 11-12: Save draft revision & republish preserving parent schedule verbatim -> schedule unchanged
      await assessmentService.saveAssessmentRevisionDraft(dbRow.id, {
        title: 'Midterm Assessment — Revised',
        instructions: 'Revised instructions',
        start_time: dbRow.start_time,
        end_time: dbRow.end_time,
      });
      await assessmentService.publishAssessmentRevision(dbRow.id, 'Question polish');
      expect(dbRow.start_time).toBe(originalStart);
      expect(dbRow.end_time).toBe(originalEnd);

      // Step 13-14: Change ONLY start_time -> end_time & unrelated fields stay identical
      const newStart = '2026-12-01T09:30:00.000Z';
      const startPatchRes = await assessmentService.updateAssessmentSchedule(dbRow.id, {
        start_time: newStart,
      });
      expect(startPatchRes.error).toBeNull();
      expect(dbRow.start_time).toBe(newStart);
      expect(dbRow.end_time).toBe(originalEnd);
      expect(dbRow.title).toBe('Midterm Assessment — Revised');
      const startUpdateCall = updateLog.find(
        (u) => u.table === 'assessments' && u.patch.start_time === newStart
      );
      expect(startUpdateCall?.patch).not.toHaveProperty('end_time');

      // Step 15-17: Change ONLY deadline -> start_time & unrelated fields stay identical
      const newDeadline = '2026-12-01T12:45:00.000Z';
      const endPatchRes = await assessmentService.updateAssessmentSchedule(dbRow.id, {
        end_time: newDeadline,
      });
      expect(endPatchRes.error).toBeNull();
      expect(dbRow.start_time).toBe(newStart);
      expect(dbRow.end_time).toBe(newDeadline);
      expect(dbRow.instructions).toBe('Revised instructions');
      const endUpdateCall = updateLog.find(
        (u) => u.table === 'assessments' && u.patch.end_time === newDeadline
      );
      expect(endUpdateCall?.patch).not.toHaveProperty('start_time');
    });

    it('protects in-progress student attempts by rejecting a past closing deadline', async () => {
      vi.spyOn(supabase, 'from').mockImplementation((table: any) => {
        if (table === 'assessments') {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    start_time: '2020-01-01T09:00:00.000Z',
                    end_time: '2099-12-01T12:00:00.000Z',
                  },
                  error: null,
                }),
              }),
            }),
          } as any;
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                or: async () => ({ count: 2, error: null }),
              }),
            }),
          }),
        } as any;
      });

      const res = await assessmentService.updateAssessmentSchedule('asm-active-1', {
        end_time: '2021-01-01T10:00:00.000Z',
      });

      expect(res.error).toBeTruthy();
      expect(res.error.message).toContain('currently in progress');
    });
  });
});
