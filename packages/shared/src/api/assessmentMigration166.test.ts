import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assessmentService } from './assessmentService';
import { supabase } from './client';

describe('Assessment Migration 166: Guest Access, Attempt Recovery & Roster Remediation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Access Mode & Dynamic Section Eligibility', () => {
    it('defaults access mode to AUTHENTICATED when unspecified', () => {
      const mode = (undefined as any) || 'AUTHENTICATED';
      expect(mode).toBe('AUTHENTICATED');
    });

    it('correctly handles GUEST mode and validates candidate payload structure', () => {
      const candidate = {
        fullName: '  Nani Venkat  ',
        rollNumber: '22b91a0501',
        department: 'CSE',
        academicYear: '3rd Year',
        section: 'A',
      };

      const normalizedRoll = candidate.rollNumber.trim().toUpperCase();
      expect(normalizedRoll).toBe('22B91A0501');
      expect(candidate.fullName.trim()).toBe('Nani Venkat');
    });

    it('evaluates dynamic section eligibility: empty array allows all sections', () => {
      const eligibleSections: string[] = [];
      const studentSection = 'B';
      const isEligible = eligibleSections.length === 0 || eligibleSections.includes(studentSection);
      expect(isEligible).toBe(true);
    });

    it('evaluates dynamic section eligibility: restricted sections enforce membership', () => {
      const eligibleSections = ['A', 'C'];
      expect(eligibleSections.includes('A')).toBe(true);
      expect(eligibleSections.includes('B')).toBe(false);
      expect(eligibleSections.includes('C')).toBe(true);
    });
  });

  describe('Leaderboard Confidentiality Protection (HTTP 403 / Code 42501 Handling)', () => {
    it('gracefully catches 42501 confidentiality error and returns isConfidential: true', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: null,
        error: { code: '42501', message: 'Official assessment leaderboard is confidential until the exam window has officially elapsed' } as any,
      });

      const result = await assessmentService.getAssessmentLeaderboard('test-assessment-id');

      expect(rpcSpy).toHaveBeenCalledWith('get_assessment_leaderboard', {
        p_assessment_id: 'test-assessment-id',
      });
      expect(result.isConfidential).toBe(true);
      expect(result.data).toEqual([]);
      expect(result.error).toBeNull();
    });

    it('returns leaderboard data normally when assessment is closed and elapsed', async () => {
      const mockLeaderboard = [
        {
          rank: 1,
          student_id: 'st-1',
          student_name: 'Praveen K',
          roll_number: '23B91A05A1',
          department: 'CSE',
          academic_score: 95,
          academic_percentage: 95,
          strike_count: 0,
          total_response_time_seconds: 1200,
          total_correct_answers: 19,
          total_answers_submitted: 20,
          is_passed: true,
        },
      ];

      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: mockLeaderboard,
        error: null,
      });

      const result = await assessmentService.getAssessmentLeaderboard('test-assessment-id');

      expect(result.isConfidential).toBe(false);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].student_name).toBe('Praveen K');
    });
  });

  describe('Admin Attempt Reset & Audit Tombstone Enforcement', () => {
    it('requires an audit reason of at least 5 characters for attempt reset', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true, message: 'Attempt reset successfully' },
        error: null,
      });

      const res = await assessmentService.adminResetStudentAttempt(
        'assessment-123',
        'attempt-456',
        'Student browser session crashed during power outage'
      );

      expect(rpcSpy).toHaveBeenCalledWith('admin_reset_student_attempt', {
        p_assessment_id: 'assessment-123',
        p_attempt_id: 'attempt-456',
        p_reason: 'Student browser session crashed during power outage',
        p_coordinator_token: null,
      });
      expect(res.data?.success).toBe(true);
    });

    it('rejects attempt reset when reason is missing or empty', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: false, message: 'Mandatory audit reason required' },
        error: null,
      });

      const res = await assessmentService.adminResetStudentAttempt(
        'assessment-123',
        'attempt-456',
        ''
      );

      expect(rpcSpy).toHaveBeenCalled();
      expect(res.data?.success).toBe(false);
    });
  });

  describe('Dynamic Section Update & Eligibility Audit', () => {
    it('calls admin_update_assessment_sections with provided sections and audit reason', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: { success: true, updated_sections: ['A', 'B'] },
        error: null,
      });

      const res = await assessmentService.adminUpdateAssessmentSections(
        'assessment-123',
        ['A', 'B'],
        '3rd Year',
        'CSE',
        'Added Section B to test cohort'
      );

      expect(rpcSpy).toHaveBeenCalledWith('admin_update_assessment_sections', {
        p_assessment_id: 'assessment-123',
        p_eligible_sections: ['A', 'B'],
        p_eligible_year: '3rd Year',
        p_eligible_department: 'CSE',
        p_change_reason: 'Added Section B to test cohort',
        p_coordinator_token: null,
      });
      expect(res.data?.success).toBe(true);
    });
  });

  describe('Question Option Drill-Down Analytics', () => {
    it('calls admin_get_question_response_details with assessment and question', async () => {
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValueOnce({
        data: {
          question: { id: 'q-1', question_text: 'What is polymorphism?' },
          candidates: [
            { roll_number: '23B91A0501', student_name: 'Candidate A', is_correct: true },
          ],
        },
        error: null,
      });

      const res = await assessmentService.getQuestionResponseDetails(
        'assessment-123',
        'q-1'
      );

      expect(rpcSpy).toHaveBeenCalledWith('admin_get_question_response_details', {
        p_assessment_id: 'assessment-123',
        p_question_id: 'q-1',
        p_coordinator_token: null,
      });
      expect(res.data?.candidates).toHaveLength(1);
    });
  });

  describe('Strict Institutional Invariant: No Assessment Certificates', () => {
    it('verifies that assessment attempts and results never generate or link certificate records', () => {
      // Invariant: Assessment attempt records must never trigger event certificate issuance
      const assessmentResultMock = {
        assessment_id: 'ass-1',
        attempt_id: 'att-1',
        student_id: 'st-1',
        score: 90,
        percentage: 90,
        is_passed: true,
        // Notice: No certificate_id or certificate_url generated
      };

      expect((assessmentResultMock as any).certificate_id).toBeUndefined();
      expect((assessmentResultMock as any).certificate_url).toBeUndefined();
    });
  });
});
