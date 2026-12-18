import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { assessmentService, supabase, type CandidateDescriptiveSummary } from '@kits-eos/shared';
import { findNextEligibleCandidate } from './DescriptiveEvaluationWorkspace';

function makeCandidate(
  id: string,
  status: 'PENDING' | 'IN_PROGRESS' | 'READY_TO_PUBLISH' | 'PUBLISHED' | 'REVISION_PENDING',
  overrides?: Partial<CandidateDescriptiveSummary>
): CandidateDescriptiveSummary {
  return {
    attempt_id: id,
    student_id: `stu-${id}`,
    student_name: `Student ${id}`,
    roll_number: `22KD1A05${id}`,
    department: 'COMPUTER SCIENCE ENGINEERING',
    academic_year: '3',
    section: 'Section A',
    attempt_status: 'SUBMITTED',
    total_score: 0,
    total_descriptive_questions: 2,
    evaluated_count: status === 'READY_TO_PUBLISH' || status === 'PUBLISHED' ? 2 : status === 'IN_PROGRESS' ? 1 : 0,
    pending_count: status === 'READY_TO_PUBLISH' || status === 'PUBLISHED' ? 0 : status === 'IN_PROGRESS' ? 1 : 2,
    progress_percentage: status === 'READY_TO_PUBLISH' || status === 'PUBLISHED' ? 100 : status === 'IN_PROGRESS' ? 50 : 0,
    is_fully_evaluated: status === 'READY_TO_PUBLISH' || status === 'PUBLISHED',
    is_published: status === 'PUBLISHED',
    evaluation_status: status,
    ...overrides,
  };
}

describe('Publish Result & Next + Bulk Result Publishing (Frontend & Service)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('findNextEligibleCandidate', () => {
    it('advances to the next unpublished candidate and skips already published ones', () => {
      const queue = [
        makeCandidate('1', 'READY_TO_PUBLISH'),
        makeCandidate('2', 'PUBLISHED'),
        makeCandidate('3', 'PENDING'),
        makeCandidate('4', 'READY_TO_PUBLISH'),
      ];
      const refreshed = [
        makeCandidate('1', 'PUBLISHED'),
        makeCandidate('2', 'PUBLISHED'),
        makeCandidate('3', 'PENDING'),
        makeCandidate('4', 'READY_TO_PUBLISH'),
      ];

      const next = findNextEligibleCandidate(queue, refreshed, '1');
      expect(next?.attempt_id).toBe('3');
    });

    it('wraps around to earlier unpublished candidates when publishing near end of queue', () => {
      const queue = [
        makeCandidate('1', 'IN_PROGRESS'),
        makeCandidate('2', 'PUBLISHED'),
        makeCandidate('3', 'READY_TO_PUBLISH'),
      ];
      const refreshed = [
        makeCandidate('1', 'IN_PROGRESS'),
        makeCandidate('2', 'PUBLISHED'),
        makeCandidate('3', 'PUBLISHED'),
      ];

      const next = findNextEligibleCandidate(queue, refreshed, '3');
      expect(next?.attempt_id).toBe('1');
    });

    it('returns null when no unpublished candidates remain', () => {
      const queue = [
        makeCandidate('1', 'PUBLISHED'),
        makeCandidate('2', 'READY_TO_PUBLISH'),
      ];
      const refreshed = [
        makeCandidate('1', 'PUBLISHED'),
        makeCandidate('2', 'PUBLISHED'),
      ];

      expect(findNextEligibleCandidate(queue, refreshed, '2')).toBeNull();
    });
  });

  describe('assessmentService Bulk Publish RPC wrappers', () => {
    it('calls coordinator_get_bulk_publish_summary with Admin and Coordinator contexts', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null } as any);
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
        data: {
          success: true,
          assessment_id: 'asm-1',
          assessment_title: 'CS Midterm',
          total_candidates: 17,
          eligible_count: 10,
          already_published_count: 3,
          excluded_incomplete_count: 4,
          unsaved_or_incomplete_count: 4,
          invalid_count: 0,
          revision_pending_count: 0,
          no_descriptive_count: 0,
          eligible_attempt_ids: [],
        },
        error: null,
      } as any);

      const adminRes = await assessmentService.getBulkPublishSummary('asm-1');
      expect(adminRes.error).toBeNull();
      expect(adminRes.data?.eligible_count).toBe(10);
      expect(rpcSpy).toHaveBeenCalledWith('coordinator_get_bulk_publish_summary', {
        p_assessment_id: 'asm-1',
        p_coordinator_token: null,
      });

      await assessmentService.getBulkPublishSummary('asm-1', 'coord-tok-123');
      expect(rpcSpy).toHaveBeenCalledWith('coordinator_get_bulk_publish_summary', {
        p_assessment_id: 'asm-1',
        p_coordinator_token: 'coord-tok-123',
      });
    });

    it('calls single server-side coordinator_bulk_publish_candidate_evaluations RPC (with optional retry attempt IDs)', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null } as any);
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
        data: {
          success: true,
          assessment_id: 'asm-1',
          published_count: 10,
          skipped_already_published_count: 3,
          excluded_incomplete_count: 4,
          failed_count: 0,
          published_attempt_ids: [],
          failed_candidates: [],
          published_at: '2026-11-29T12:00:00Z',
          partial_failure: false,
        },
        error: null,
      } as any);

      const res = await assessmentService.bulkPublishCandidateEvaluations('asm-1', 'coord-tok-123');
      expect(res.data?.published_count).toBe(10);
      expect(rpcSpy).toHaveBeenCalledTimes(1);
      expect(rpcSpy).toHaveBeenCalledWith('coordinator_bulk_publish_candidate_evaluations', {
        p_assessment_id: 'asm-1',
        p_coordinator_token: 'coord-tok-123',
        p_attempt_ids: null,
      });

      await assessmentService.bulkPublishCandidateEvaluations('asm-1', null, ['att-failed-1']);
      expect(rpcSpy).toHaveBeenLastCalledWith('coordinator_bulk_publish_candidate_evaluations', {
        p_assessment_id: 'asm-1',
        p_coordinator_token: null,
        p_attempt_ids: ['att-failed-1'],
      });
    });
  });

  describe('Admin & Coordinator UI Integration Verification', () => {
    const workspaceSource = fs.readFileSync(
      path.resolve(__dirname, './DescriptiveEvaluationWorkspace.tsx'),
      'utf8'
    );
    const adminPageSource = fs.readFileSync(
      path.resolve(__dirname, '../../pages/Assessments/AssessmentDetails.tsx'),
      'utf8'
    );
    const coordPageSource = fs.readFileSync(
      path.resolve(__dirname, '../../pages/Coordinator/CoordinatorAssessmentDashboard.tsx'),
      'utf8'
    );

    it('mounts DescriptiveEvaluationWorkspace in both Admin and Coordinator evaluation panels', () => {
      expect(adminPageSource).toContain('<DescriptiveEvaluationWorkspace');
      expect(coordPageSource).toContain('<DescriptiveEvaluationWorkspace');
    });

    it('provides Save All Questions, Save & Next Student, Publish Result & Next, and Publish All actions', () => {
      expect(workspaceSource).toContain('Save All Questions');
      expect(workspaceSource).toContain('Save & Next Student');
      expect(workspaceSource).toContain('Publish Result & Next');
      expect(workspaceSource).not.toContain("'Publish Candidate Result'");
      expect(workspaceSource).toContain('Publish All');
    });

    it('displays server-backed Publish All Results confirmation and Publishing Completed summary with retry', () => {
      expect(workspaceSource).toContain('Publish All Results?');
      expect(workspaceSource).toContain('Confirm & Publish All');
      expect(workspaceSource).toContain('Publishing Completed');
      expect(workspaceSource).toContain('Successfully published');
      expect(workspaceSource).toContain('Already published / skipped');
      expect(workspaceSource).toContain('Retry Failed');
      expect(workspaceSource).toContain('bulkPublishInFlightRef');
      expect(workspaceSource).toContain('publishInFlightRef');
      expect(workspaceSource).toContain('assessmentService.getBulkPublishSummary');
      expect(workspaceSource).toContain('assessmentService.bulkPublishCandidateEvaluations');
    });
  });
});
