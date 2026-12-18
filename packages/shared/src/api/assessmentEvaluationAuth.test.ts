import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRpc = vi.fn();
const mockInvoke = vi.fn();
const mockGetSession = vi.fn();
const mockRefreshSession = vi.fn();
const mockSignOut = vi.fn();

vi.mock('./client', () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    auth: {
      getSession: (...args: any[]) => mockGetSession(...args),
      refreshSession: (...args: any[]) => mockRefreshSession(...args),
      signOut: (...args: any[]) => mockSignOut(...args),
    },
  },
}));

import { assessmentService } from './assessmentService';

describe('assessmentService Coordinator Auth & Descriptive Evaluation Resilience', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockRefreshSession.mockResolvedValue({ data: { session: null }, error: null });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it('clears expired local auth token before coordinatorAssessmentLogin and skips duplicate Edge call on 42501', async () => {
    mockGetSession.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) - 120 } },
    });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Invalid coordinator username or password' },
    });

    const res = await assessmentService.coordinatorAssessmentLogin(' TechCoord ', ' wrong ');

    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(mockRpc).toHaveBeenCalledWith('coordinator_assessment_login', {
      p_username: 'TechCoord',
      p_password: 'wrong',
    });
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(res.error?.code).toBe('42501');
  });

  it('honors skipEdgeFallback flag during Login fallback so coordinator-login is never called twice', async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Temporary RPC timeout' },
    });

    const res = await assessmentService.coordinatorAssessmentLogin('tech', 'pass', {
      skipEdgeFallback: true,
    });

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(res.error?.message).toBe('Temporary RPC timeout');
  });

  it('retries Admin descriptive answer fetch once after refreshing expired JWT', async () => {
    mockGetSession.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 500 } },
    });
    mockRpc
      .mockResolvedValueOnce({
        data: null,
        error: { code: 'PGRST303', status: 401, message: 'JWT expired' },
      })
      .mockResolvedValueOnce({
        data: { success: true, attempt_id: 'att-1', answers: [{ question_id: 'q-1', text_answer: 'hello' }] },
        error: null,
      });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: { access_token: 'fresh-jwt' } },
      error: null,
    });

    const res = await assessmentService.getCandidateDescriptiveAnswers('att-1');

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(res.error).toBeNull();
    expect(res.data?.answers[0].text_answer).toBe('hello');
  });

  it('clears unrefreshable stale Admin JWT when running as Coordinator and retries with coordinatorToken', async () => {
    mockGetSession.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 10 } },
    });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'Refresh token missing' },
    });
    mockRpc.mockResolvedValueOnce({
      data: { success: true, attempt_id: 'att-2', answers: [{ question_id: 'q-2', text_answer: 'ans text' }] },
      error: null,
    });

    const res = await assessmentService.getCandidateDescriptiveAnswers('att-2', 'ctk_valid_coord_token');

    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(mockRpc).toHaveBeenCalledWith('coordinator_get_candidate_descriptive_answers', {
      p_attempt_id: 'att-2',
      p_coordinator_token: 'ctk_valid_coord_token',
    });
    expect(res.error).toBeNull();
    expect(res.data?.answers[0].text_answer).toBe('ans text');
  });
});
