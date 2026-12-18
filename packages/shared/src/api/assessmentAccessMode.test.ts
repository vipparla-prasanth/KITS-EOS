import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assessmentService } from './assessmentService';
import { supabase } from './client';
import { checkAssessmentEligibility } from '../constants/academic';
import { createAssessmentResultsWorkbook } from '../utils/assessmentResultsExcelExport';
import type { AssessmentReportData } from '../types/models';

describe('Assessment Access Mode & Multi-Section Persistence', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('assessmentService.updateAssessment & createAssessment', () => {
    it('passes p_access_mode and p_eligible_sections to admin_update_assessment RPC', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true, id: 'asm-1', access_mode: 'GUEST' },
        error: null,
      } as any);

      const updateSpy = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: null, error: null }),
      });
      vi.spyOn(supabase, 'from').mockReturnValue({
        update: updateSpy,
      } as any);

      const res = await assessmentService.updateAssessment('asm-1', {
        title: 'Guest Exam',
        description: 'Open mode',
        instructions: 'Read carefully',
        duration_minutes: 45,
        start_time: '2026-11-11T09:00:00Z',
        end_time: '2026-11-11T10:00:00Z',
        passing_percentage: 40,
        include_in_global_leaderboard: false,
        randomize_questions: true,
        randomize_options: true,
        eligible_year: '2nd Year',
        eligible_department: 'All Departments',
        eligible_section: 'Section A, Section B',
        eligible_sections: ['Section A', 'Section B'],
        access_mode: 'GUEST',
        conducted_by: 'Department of CSE',
        total_questions_count: 15,
      });

      expect(res.error).toBeNull();
      expect(rpcSpy).toHaveBeenCalledWith(
        'admin_update_assessment',
        expect.objectContaining({
          p_assessment_id: 'asm-1',
          p_access_mode: 'GUEST',
          p_eligible_sections: ['Section A', 'Section B'],
          p_eligible_section: 'Section A, Section B',
          p_conducted_by: 'Department of CSE',
        })
      );
      expect(updateSpy).toHaveBeenCalledWith({ total_questions_count: 15 });
    });

    it('returns error immediately and avoids side updates when admin_update_assessment fails', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: null,
        error: { message: 'Permission denied', code: '42501' },
      } as any);

      const fromSpy = vi.spyOn(supabase, 'from');

      const res = await assessmentService.updateAssessment('asm-1', {
        title: 'Blocked Update',
        start_time: '2026-11-11T09:00:00Z',
        end_time: '2026-11-11T10:00:00Z',
        access_mode: 'GUEST',
        total_questions_count: 20,
      });

      expect(res.error).toBeTruthy();
      expect(fromSpy).not.toHaveBeenCalled();
    });

    it('includes access_mode and eligible_sections when inserting a new assessment', async () => {
      vi.spyOn(supabase.auth, 'getUser').mockResolvedValueOnce({
        data: { user: { id: 'admin-1' } as any },
        error: null,
      });

      const singleSpy = vi.fn().mockResolvedValue({
        data: { id: 'asm-new', access_mode: 'GUEST', eligible_sections: ['Section B', 'Section D'] },
        error: null,
      });
      const selectSpy = vi.fn().mockReturnValue({ single: singleSpy });
      const insertSpy = vi.fn().mockReturnValue({ select: selectSpy });
      vi.spyOn(supabase, 'from').mockReturnValue({ insert: insertSpy } as any);

      const res = await assessmentService.createAssessment({
        title: 'Fresh Guest Assessment',
        start_time: '2026-11-11T09:00:00Z',
        end_time: '2026-11-11T11:00:00Z',
        access_mode: 'GUEST',
        eligible_sections: ['Section B', 'Section D'],
      });

      expect(res.error).toBeNull();
      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          access_mode: 'GUEST',
          eligible_sections: ['Section B', 'Section D'],
        })
      );
    });
  });

  describe('Reset-Attempt Filtering in Student Queries', () => {
    it('filters out reset attempts in getMyAttempt and getMyAttempts', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { user: { id: 'student-1' } } as any },
        error: null,
      });

      const maybeSingleSpy = vi.fn().mockResolvedValue({ data: null, error: null });
      const orSingleSpy = vi.fn().mockReturnValue({ maybeSingle: maybeSingleSpy });
      const orListSpy = vi.fn().mockResolvedValue({ data: [], error: null });

      vi.spyOn(supabase, 'from').mockImplementation(() => {
        const chain: any = {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockImplementation((col: string) => {
            if (col === 'student_id') {
              return {
                or: (expr: string) => {
                  if (chain._isSingle) return orSingleSpy(expr);
                  return orListSpy(expr);
                },
              };
            }
            if (col === 'assessment_id') {
              chain._isSingle = true;
            }
            return chain;
          }),
        };
        return chain;
      });

      await assessmentService.getMyAttempt('asm-1');
      expect(orSingleSpy).toHaveBeenCalledWith('is_reset.is.null,is_reset.eq.false');

      await assessmentService.getMyAttempts();
      expect(orListSpy).toHaveBeenCalledWith('is_reset.is.null,is_reset.eq.false');
    });
  });

  describe('checkAssessmentEligibility multi-section handling', () => {
    const baseProfile = {
      year_of_study: 2,
      department: 'Computer Science and Engineering',
      section: 'C',
    };

    it('permits sections listed in eligible_sections array and rejects unlisted sections', () => {
      const allowed = checkAssessmentEligibility(baseProfile, {
        eligible_year: '2nd Year',
        eligible_department: 'All Departments',
        eligible_sections: ['Section A', 'Section C'],
      });
      expect(allowed.eligible).toBe(true);

      const denied = checkAssessmentEligibility(
        { ...baseProfile, section: 'B' },
        {
          eligible_year: '2nd Year',
          eligible_department: 'All Departments',
          eligible_sections: ['Section A', 'Section C'],
        }
      );
      expect(denied.eligible).toBe(false);
    });

    it('falls back cleanly to comma-separated eligible_section strings and All Sections', () => {
      const allowedCsv = checkAssessmentEligibility(baseProfile, {
        eligible_year: '2nd Year',
        eligible_department: 'CSE',
        eligible_section: 'Section A, Section C',
      });
      expect(allowedCsv.eligible).toBe(true);

      const allowedAll = checkAssessmentEligibility(
        { ...baseProfile, section: 'F' },
        {
          eligible_year: '2nd Year',
          eligible_department: 'CSE',
          eligible_section: 'All Sections',
          eligible_sections: [],
        }
      );
      expect(allowedAll.eligible).toBe(true);
    });
  });

  describe('Report Normalization & Excel Metadata Row 2', () => {
    it('preserves access_mode and eligible_sections in getAssessmentReport', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          success: true,
          assessment: {
            id: 'asm-guest',
            title: 'Guest Report',
            status: 'CLOSED',
            access_mode: 'GUEST',
            eligible_sections: ['Section A', 'Section B'],
            eligible_section: 'Section A, Section B',
            eligible_department: 'CSE',
            eligible_year: '2nd Year',
            conducted_by: 'Department of CSE',
            end_time: '2026-11-10T10:00:00Z',
          },
          summary: {
            total_participants: 1,
            completed_attempts: 1,
          },
          questions: [],
          students: [],
        },
        error: null,
      } as any);

      const res = await assessmentService.getAssessmentReport('asm-guest');
      expect(res.error).toBeNull();
      expect(res.data?.assessment.access_mode).toBe('GUEST');
      expect(res.data?.assessment.eligible_sections).toEqual(['Section A', 'Section B']);
      expect(res.data?.assessment.conducted_by).toBe('Department of CSE');
    });

    it('renders Access Mode: Guest / Public vs Authenticated in Excel Row 2 metadata', async () => {
      const makeReport = (accessMode: 'GUEST' | 'AUTHENTICATED'): AssessmentReportData => ({
        assessment: {
          id: `asm-${accessMode.toLowerCase()}`,
          title: `Export ${accessMode}`,
          description: '',
          instructions: '',
          status: 'CLOSED',
          duration_minutes: 30,
          start_time: '2026-11-01T09:00:00Z',
          end_time: '2026-11-01T10:00:00Z',
          actual_start_time: '2026-11-01T09:00:00Z',
          actual_end_time: '2026-11-01T10:00:00Z',
          passing_percentage: 40,
          total_questions_count: 1,
          total_points: 10,
          report_finalized_at: '2026-11-01T10:05:00Z',
          closed_at: '2026-11-01T10:05:00Z',
          is_closed: true,
          access_mode: accessMode,
        },
        summary: {
          total_eligible: 1,
          total_participants: 1,
          completed_attempts: 1,
          expired_attempts: 0,
          terminated_attempts: 0,
          in_progress_attempts: 0,
          completion_rate: 100,
          avg_academic_score: 8,
          avg_academic_percentage: 80,
          highest_academic_score: 8,
          lowest_academic_score: 8,
          avg_eos_points: 0,
          highest_eos_points: 0,
          avg_response_time_seconds: 15,
          total_answers_submitted: 1,
          total_correct_answers: 1,
          avg_accuracy_percentage: 100,
        },
        questions: [],
        students: [
          {
            rank: 1,
            attempt_id: 'att-1',
            student_id: accessMode === 'GUEST' ? '' : 'st-1',
            student_name: 'Candidate One',
            roll_number: '24JR1A0501',
            college_name: 'KITS',
            department: 'Computer Science and Engineering',
            section: 'A',
            year_of_study: 2,
            attempt_status: 'SUBMITTED',
            academic_score: 8,
            max_score: 10,
            academic_percentage: 80,
            eos_points: 0,
            is_passed: true,
            strike_count: 0,
            correct_count: 1,
            incorrect_count: 0,
            unanswered_count: 0,
            total_response_time_seconds: 15,
            started_at: '2026-11-01T09:05:00Z',
            submitted_at: '2026-11-01T09:10:00Z',
          },
        ],
        feedback: null,
        generated_at: '2026-11-01T10:05:00Z',
      });

      const guestBook = await createAssessmentResultsWorkbook(makeReport('GUEST'), {
        currentTime: new Date('2026-11-02T00:00:00Z'),
      });
      const guestRow2 = String(guestBook.workbook.worksheets[0].getCell(2, 1).value || '');
      expect(guestRow2).toContain('Access Mode: Guest / Public');

      const authBook = await createAssessmentResultsWorkbook(makeReport('AUTHENTICATED'), {
        currentTime: new Date('2026-11-02T00:00:00Z'),
      });
      const authRow2 = String(authBook.workbook.worksheets[0].getCell(2, 1).value || '');
      expect(authRow2).toContain('Access Mode: Authenticated');
    });

    it('distinguishes Open Access vs Roster-Validated Guest labels in Excel Row 2 metadata', async () => {
      const makeGuestReport = (
        guestValidationMode: 'OPEN_GUEST' | 'ROSTER_VALIDATED'
      ): AssessmentReportData => ({
        assessment: {
          id: `asm-${guestValidationMode.toLowerCase()}`,
          title: `Export ${guestValidationMode}`,
          description: '',
          instructions: '',
          status: 'CLOSED',
          duration_minutes: 30,
          start_time: '2026-11-01T09:00:00Z',
          end_time: '2026-11-01T10:00:00Z',
          actual_start_time: '2026-11-01T09:00:00Z',
          actual_end_time: '2026-11-01T10:00:00Z',
          passing_percentage: 40,
          total_questions_count: 1,
          total_points: 10,
          report_finalized_at: '2026-11-01T10:05:00Z',
          closed_at: '2026-11-01T10:05:00Z',
          is_closed: true,
          access_mode: 'GUEST',
          guest_validation_mode: guestValidationMode,
        },
        summary: {
          total_eligible: 1,
          total_participants: 1,
          completed_attempts: 1,
          expired_attempts: 0,
          terminated_attempts: 0,
          in_progress_attempts: 0,
          completion_rate: 100,
          avg_academic_score: 9,
          avg_academic_percentage: 90,
          highest_academic_score: 9,
          lowest_academic_score: 9,
          avg_eos_points: 0,
          highest_eos_points: 0,
          avg_response_time_seconds: 12,
          total_answers_submitted: 1,
          total_correct_answers: 1,
          avg_accuracy_percentage: 100,
        },
        questions: [],
        students: [],
        feedback: null,
        generated_at: '2026-11-01T10:05:00Z',
      });

      const openBook = await createAssessmentResultsWorkbook(makeGuestReport('OPEN_GUEST'), {
        currentTime: new Date('2026-11-02T00:00:00Z'),
      });
      expect(String(openBook.workbook.worksheets[0].getCell(2, 1).value || '')).toContain(
        'Access Mode: Guest / Public (Open Access)'
      );

      const rosterBook = await createAssessmentResultsWorkbook(makeGuestReport('ROSTER_VALIDATED'), {
        currentTime: new Date('2026-11-02T00:00:00Z'),
      });
      expect(String(rosterBook.workbook.worksheets[0].getCell(2, 1).value || '')).toContain(
        'Access Mode: Guest / Public (Roster-Validated)'
      );
    });
  });

  describe('Open Guest vs Roster-Validated RPC Payloads & Anonymous Feedback', () => {
    it('passes guest_validation_mode and normalized guest_required_fields in updateAssessment', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true },
        error: null,
      } as any);

      await assessmentService.updateAssessment('asm-open-1', {
        access_mode: 'GUEST',
        guest_validation_mode: 'OPEN_GUEST',
        guest_required_fields: ['full_name', 'roll_number'],
      });

      expect(rpcSpy).toHaveBeenCalledWith(
        'admin_update_assessment',
        expect.objectContaining({
          p_access_mode: 'GUEST',
          p_guest_validation_mode: 'OPEN_GUEST',
          p_guest_required_fields: [
            'full_name',
            'roll_number',
            'academic_year',
            'department',
            'section',
          ],
        })
      );
    });

    it('starts Open Guest attempt with only Full Name + deviceId and zero roll number required', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          success: true,
          attempt_id: 'att-open-1',
          session_token: 'tok-abc',
          guest_validation_mode: 'OPEN_GUEST',
        },
        error: null,
      } as any);

      const res = await assessmentService.guestValidateAndStartOrResumeAttempt({
        assessmentId: 'asm-open-1',
        fullName: 'External Participant',
        rollNumber: null,
        academicYear: null,
        department: null,
        section: null,
        sessionToken: null,
        deviceId: 'browser-device-uuid-999',
      });

      expect(res.error).toBeNull();
      expect(rpcSpy).toHaveBeenCalledWith(
        'guest_validate_and_start_or_resume_attempt',
        expect.objectContaining({
          p_assessment_id: 'asm-open-1',
          p_full_name: 'External Participant',
          p_roll_number: null,
          p_department: null,
          p_academic_year: null,
          p_section: null,
          p_device_id: 'browser-device-uuid-999',
        })
      );
    });

    it('submits guest feedback via session_token without calling supabase.auth.getUser()', async () => {
      const getUserSpy = vi.spyOn(supabase.auth, 'getUser');
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true },
        error: null,
      } as any);

      const res = await assessmentService.submitAssessmentFeedback({
        assessment_id: 'asm-open-1',
        attempt_id: 'att-open-1',
        rating: 5,
        feedback_text: 'Smooth account-free experience',
        session_token: 'guest-tok-123',
      });

      expect(res.error).toBeNull();
      expect(getUserSpy).not.toHaveBeenCalled();
      expect(rpcSpy).toHaveBeenCalledWith(
        'student_submit_assessment_feedback',
        expect.objectContaining({
          p_assessment_id: 'asm-open-1',
          p_attempt_id: 'att-open-1',
          p_rating_1: 5,
          p_comments: 'Smooth account-free experience',
          p_session_token: 'guest-tok-123',
        })
      );
    });
  });
});
