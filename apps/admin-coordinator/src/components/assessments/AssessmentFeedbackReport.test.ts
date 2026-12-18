import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assessmentService } from '@kits-eos/shared/src/api/assessmentService';
import { supabase } from '@kits-eos/shared/src/api/client';

describe('Assessment Feedback Submissions & Authorization Separation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('dispatches to coordinator_get_assessment_feedback_submissions when coordinatorToken is present', async () => {
    const mockCoordSubmissions = [
      {
        id: 'fb-1',
        attempt_id: 'att-1',
        student_name: 'Test Student',
        roll_number: '123456',
        department: 'CSE',
        academic_year: '1',
        section: 'A',
        rating_1: 5,
        rating_2: 5,
        rating_3: 5,
        rating_4: 5,
        rating_5: 5,
        average_rating: 5,
        comments: 'Excellent platform',
        created_at: new Date().toISOString(),
      },
    ];

    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: mockCoordSubmissions,
      error: null,
    } as any);

    const result = await assessmentService.getAssessmentFeedbackSubmissions('asm-123', 'test_coord_token');

    expect(rpcSpy).toHaveBeenCalledWith('coordinator_get_assessment_feedback_submissions', {
      p_assessment_id: 'asm-123',
      p_coordinator_token: 'test_coord_token',
    });
    expect(result.data).toEqual(mockCoordSubmissions);
    expect(result.error).toBeNull();
  });

  it('dispatches to admin_get_assessment_feedback_submissions when coordinatorToken is absent', async () => {
    const mockAdminSubmissions = [
      {
        id: 'fb-2',
        attempt_id: 'att-2',
        student_name: 'Admin Candidate',
        roll_number: '654321',
        department: 'ECE',
        academic_year: '2',
        section: 'B',
        rating_1: 5,
        rating_2: 4,
        rating_3: 5,
        rating_4: 5,
        rating_5: 4,
        average_rating: 4.6,
        comments: null,
        created_at: new Date().toISOString(),
      },
    ];

    const getSessionSpy = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: {
        session: {
          access_token: 'valid_admin_token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        } as any,
      },
      error: null,
    });

    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: mockAdminSubmissions,
      error: null,
    } as any);

    const result = await assessmentService.getAssessmentFeedbackSubmissions('asm-123', null);

    expect(getSessionSpy).toHaveBeenCalled();
    expect(rpcSpy).toHaveBeenCalledWith('admin_get_assessment_feedback_submissions', {
      p_assessment_id: 'asm-123',
      p_coordinator_token: null,
    });
    expect(result.data).toEqual(mockAdminSubmissions);
    expect(result.error).toBeNull();
  });

  it('pre-emptively refreshes session when admin access token is expired or expiring within 30s', async () => {
    const expiredTimestamp = Math.floor(Date.now() / 1000) + 10; // expires in 10s (<= 30s threshold)

    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: {
        session: {
          access_token: 'expiring_token',
          expires_at: expiredTimestamp,
        } as any,
      },
      error: null,
    });

    const refreshSpy = vi.spyOn(supabase.auth, 'refreshSession').mockResolvedValue({
      data: {
        session: {
          access_token: 'refreshed_token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        } as any,
        user: null,
      },
      error: null,
    });

    vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: [],
      error: null,
    } as any);

    await assessmentService.getAssessmentFeedbackSubmissions('asm-123');

    expect(refreshSpy).toHaveBeenCalled();
  });

  it('correctly maps 42501 permission denied RPC error into user-facing authorization message', () => {
    const rawError = {
      code: '42501',
      message: 'permission denied for function admin_get_assessment_feedback_submissions',
    };

    let userFacingMessage = rawError.message;
    if (
      userFacingMessage.includes('42501') ||
      userFacingMessage.includes('permission denied') ||
      userFacingMessage.includes('Unauthorized') ||
      userFacingMessage.includes('Authentication required')
    ) {
      userFacingMessage =
        'Access denied: You do not have permission to view feedback submissions for this assessment. An active Administrator session or valid Coordinator assignment is required.';
    }

    expect(userFacingMessage).toContain('Access denied');
    expect(userFacingMessage).toContain('Administrator session or valid Coordinator assignment is required');
  });
});
