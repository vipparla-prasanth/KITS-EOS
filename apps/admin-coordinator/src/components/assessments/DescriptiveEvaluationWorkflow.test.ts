import { describe, it, expect } from 'vitest';
import {
  evaluateCandidateMarksState,
  getCandidateWorkflowStatus,
  type QueueStatusFilter,
} from './DescriptiveEvaluationWorkspace';
import {
  formatMarksPair,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  sumMarks,
  type CandidateDescriptiveAnswerDetail,
  type CandidateDescriptiveSummary,
} from '@kits-eos/shared';

// Helper pure functions for testing logic
export function getClassification(marks: number, maxMarks: number) {
  if (marks >= maxMarks) return { label: 'Correct', status: 'CORRECT' };
  if (marks <= 0) return { label: 'Wrong', status: 'WRONG' };
  return { label: 'Partially Correct', status: 'PARTIALLY_CORRECT' };
}

export function roundToHalf(val: number): number {
  return Math.round(val * 2) / 2;
}

export function filterCandidateQueue(
  candidates: CandidateDescriptiveSummary[],
  searchQuery: string,
  statusFilter: QueueStatusFilter
): CandidateDescriptiveSummary[] {
  const query = searchQuery.trim().toLowerCase();
  return candidates.filter((c) => {
    const matchesSearch =
      !query ||
      c.student_name.toLowerCase().includes(query) ||
      c.roll_number.toLowerCase().includes(query);

    const st = getCandidateWorkflowStatus(c);

    let matchesStatus = true;
    if (statusFilter === 'PENDING') {
      matchesStatus = st === 'PENDING';
    } else if (statusFilter === 'IN_PROGRESS') {
      matchesStatus = st === 'IN_PROGRESS' || st === 'REVISION_PENDING';
    } else if (statusFilter === 'READY_TO_PUBLISH') {
      matchesStatus = st === 'READY_TO_PUBLISH';
    } else if (statusFilter === 'PUBLISHED') {
      matchesStatus = st === 'PUBLISHED';
    }

    return matchesSearch && matchesStatus;
  });
}

export function canPublishCandidate(candidate: CandidateDescriptiveSummary): {
  allowed: boolean;
  reason?: string;
} {
  const total = candidate.total_descriptive_questions || 0;
  const evaluated = candidate.evaluated_count || 0;
  const isAlreadyPublished = candidate.is_published || candidate.evaluation_status === 'PUBLISHED';

  if (isAlreadyPublished) {
    return { allowed: false, reason: 'Candidate result is already published.' };
  }
  if (total === 0) {
    return { allowed: false, reason: 'No descriptive questions found for candidate.' };
  }
  if (evaluated < total) {
    const remaining = total - evaluated;
    return {
      allowed: false,
      reason: `Cannot publish: ${remaining} descriptive question(s) remain unevaluated.`,
    };
  }
  return { allowed: true };
}

export function simulateReopeningCandidate(
  candidate: CandidateDescriptiveSummary,
  _reopenReason: string
): CandidateDescriptiveSummary {
  return {
    ...candidate,
    is_published: false,
    evaluation_status: 'REVISION_PENDING',
    reopened_count: (candidate.reopened_count || 0) + 1,
    reopened_at: new Date().toISOString(),
  };
}

export function simulatePublishCandidate(
  candidate: CandidateDescriptiveSummary,
  finalScore: number
): CandidateDescriptiveSummary {
  const check = canPublishCandidate(candidate);
  if (!check.allowed) {
    throw new Error(check.reason);
  }
  return {
    ...candidate,
    is_published: true,
    evaluation_status: 'PUBLISHED',
    total_score: finalScore,
    published_at: new Date().toISOString(),
  };
}

export function checkHasUnsavedChanges(
  initialMarks: Record<string, number>,
  currentMarks: Record<string, number>
): boolean {
  for (const qId of Object.keys(currentMarks)) {
    if (currentMarks[qId] !== initialMarks[qId]) {
      return true;
    }
  }
  return false;
}

describe('Descriptive Evaluation: Individual Finalization & Recovery Workflow', () => {
  const mockQueue: CandidateDescriptiveSummary[] = [
    {
      attempt_id: 'att-1',
      student_id: 'user-1',
      student_name: 'Alice Johnson',
      roll_number: '26CS001',
      department: 'CSE',
      academic_year: 'IV',
      section: 'A',
      attempt_status: 'SUBMITTED',
      total_score: 18,
      total_descriptive_questions: 2,
      evaluated_count: 2,
      pending_count: 0,
      progress_percentage: 100,
      is_fully_evaluated: true,
      is_published: true,
      evaluation_status: 'PUBLISHED',
    },
    {
      attempt_id: 'att-2',
      student_id: 'user-2',
      student_name: 'Bob Smith',
      roll_number: '26CS002',
      department: 'ECE',
      academic_year: 'IV',
      section: 'B',
      attempt_status: 'SUBMITTED',
      total_score: 0,
      total_descriptive_questions: 2,
      evaluated_count: 0,
      pending_count: 2,
      progress_percentage: 0,
      is_fully_evaluated: false,
      is_published: false,
      evaluation_status: 'PENDING',
    },
    {
      attempt_id: 'att-3',
      student_id: 'user-3',
      student_name: 'Charlie Davis',
      roll_number: '26ME015',
      department: 'MECH',
      academic_year: 'III',
      section: 'A',
      attempt_status: 'SUBMITTED',
      total_score: 5,
      total_descriptive_questions: 2,
      evaluated_count: 1,
      pending_count: 1,
      progress_percentage: 50,
      is_fully_evaluated: false,
      is_published: false,
      evaluation_status: 'IN_PROGRESS',
    },
    {
      attempt_id: 'att-4',
      student_id: 'user-4',
      student_name: 'Diana Prince',
      roll_number: '26IT042',
      department: 'IT',
      academic_year: 'IV',
      section: 'C',
      attempt_status: 'SUBMITTED',
      total_score: 15,
      total_descriptive_questions: 2,
      evaluated_count: 2,
      pending_count: 0,
      progress_percentage: 100,
      is_fully_evaluated: true,
      is_published: false,
      evaluation_status: 'READY_TO_PUBLISH',
    },
  ];

  it('1. Correctly derives all candidate workflow statuses', () => {
    expect(getCandidateWorkflowStatus(mockQueue[0])).toBe('PUBLISHED');
    expect(getCandidateWorkflowStatus(mockQueue[1])).toBe('PENDING');
    expect(getCandidateWorkflowStatus(mockQueue[2])).toBe('IN_PROGRESS');
    expect(getCandidateWorkflowStatus(mockQueue[3])).toBe('READY_TO_PUBLISH');
  });

  it('2. Filters candidate queue by status independently', () => {
    const published = filterCandidateQueue(mockQueue, '', 'PUBLISHED');
    expect(published).toHaveLength(1);
    expect(published[0].student_name).toBe('Alice Johnson');

    const ready = filterCandidateQueue(mockQueue, '', 'READY_TO_PUBLISH');
    expect(ready).toHaveLength(1);
    expect(ready[0].student_name).toBe('Diana Prince');

    const pending = filterCandidateQueue(mockQueue, '', 'PENDING');
    expect(pending).toHaveLength(1);
    expect(pending[0].student_name).toBe('Bob Smith');

    const inProgress = filterCandidateQueue(mockQueue, '', 'IN_PROGRESS');
    expect(inProgress).toHaveLength(1);
    expect(inProgress[0].student_name).toBe('Charlie Davis');
  });

  it('3. Searches candidates by name and roll number regardless of status', () => {
    const searchName = filterCandidateQueue(mockQueue, 'char', 'ALL');
    expect(searchName).toHaveLength(1);
    expect(searchName[0].student_name).toBe('Charlie Davis');

    const searchRoll = filterCandidateQueue(mockQueue, '26CS002', 'ALL');
    expect(searchRoll).toHaveLength(1);
    expect(searchRoll[0].student_name).toBe('Bob Smith');
  });

  it('4. Candidate A can be published immediately when all answers evaluated', () => {
    const candA = mockQueue[3]; // Diana Prince: 2/2 evaluated, not published
    const check = canPublishCandidate(candA);
    expect(check.allowed).toBe(true);

    const publishedA = simulatePublishCandidate(candA, 17.5);
    expect(publishedA.is_published).toBe(true);
    expect(publishedA.evaluation_status).toBe('PUBLISHED');
    expect(publishedA.total_score).toBe(17.5);
  });

  it('5. Candidate B cannot be published while answers remain pending', () => {
    const candB = mockQueue[1]; // Bob Smith: 0/2 evaluated
    const check = canPublishCandidate(candB);
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('remain unevaluated');

    expect(() => simulatePublishCandidate(candB, 0)).toThrow();
  });

  it('6. Candidate A publication is completely unaffected by Candidate B being pending', () => {
    // Assessment has Candidate B (pending) and Candidate D (ready to publish)
    // Publishing Candidate D must succeed and not require Candidate B to be evaluated
    const candD = mockQueue[3];
    const candB = mockQueue[1];

    expect(canPublishCandidate(candD).allowed).toBe(true);
    expect(canPublishCandidate(candB).allowed).toBe(false);

    // Diana is published
    const updatedD = simulatePublishCandidate(candD, 15);
    expect(updatedD.is_published).toBe(true);

    // Bob remains pending and unaffected
    expect(candB.is_published).toBe(false);
    expect(candB.evaluated_count).toBe(0);
  });

  it('7. Controlled Reopening: Reopens published candidate without affecting others', () => {
    const publishedCand = mockQueue[0]; // Alice Johnson (PUBLISHED)
    expect(publishedCand.is_published).toBe(true);

    const reopenedAlice = simulateReopeningCandidate(publishedCand, 'Marks revision request');
    expect(reopenedAlice.is_published).toBe(false);
    expect(reopenedAlice.evaluation_status).toBe('REVISION_PENDING');
    expect(reopenedAlice.reopened_count).toBe(1);
    expect(reopenedAlice.reopened_at).toBeDefined();

    // Other candidates in the queue remain unchanged
    const candD = mockQueue[3];
    expect(candD.evaluation_status).toBe('READY_TO_PUBLISH');
    expect(candD.is_published).toBe(false);
  });

  it('8. Reopening allows marks correction and then republication', () => {
    const reopenedAlice = simulateReopeningCandidate(mockQueue[0], 'Marks correction');
    expect(reopenedAlice.evaluation_status).toBe('REVISION_PENDING');

    // Candidate can now be evaluated / published again
    expect(canPublishCandidate(reopenedAlice).allowed).toBe(true);
    const republishedAlice = simulatePublishCandidate(reopenedAlice, 20);
    expect(republishedAlice.is_published).toBe(true);
    expect(republishedAlice.evaluation_status).toBe('PUBLISHED');
    expect(republishedAlice.total_score).toBe(20);
  });

  it('9. Partial and decimal marks: accurate classification and quick presets', () => {
    expect(roundToHalf(5.24)).toBe(5.0);
    expect(roundToHalf(5.26)).toBe(5.5);
    expect(roundToHalf(9.75)).toBe(10.0);

    expect(getClassification(10, 10).status).toBe('CORRECT');
    expect(getClassification(6.5, 10).status).toBe('PARTIALLY_CORRECT');
    expect(getClassification(0, 10).status).toBe('WRONG');
  });

  it('10. Unsaved changes guard modal triggers when marks are edited', () => {
    const initialMarks = { 'q-1': 5, 'q-2': 8 };
    expect(checkHasUnsavedChanges(initialMarks, { 'q-1': 5, 'q-2': 8 })).toBe(false);
    expect(checkHasUnsavedChanges(initialMarks, { 'q-1': 7, 'q-2': 8 })).toBe(true);
  });

  it('11. Leaderboard isolation: only published candidates are eligible for rankings', () => {
    const mockLeaderboardPool = mockQueue.filter(
      (c) => c.is_published && c.evaluation_status === 'PUBLISHED'
    );
    expect(mockLeaderboardPool).toHaveLength(1);
    expect(mockLeaderboardPool[0].student_name).toBe('Alice Johnson');

    // Bob, Charlie, and Diana Prince (unpublished) are excluded
    const unpublishedNames = mockQueue
      .filter((c) => !c.is_published || c.evaluation_status !== 'PUBLISHED')
      .map((c) => c.student_name);
    expect(unpublishedNames).toEqual(['Bob Smith', 'Charlie Davis', 'Diana Prince']);
  });

  it('12. Repeated publication requests are idempotent or guarded', () => {
    const candA = mockQueue[0]; // Already published
    const check = canPublishCandidate(candA);
    expect(check.allowed).toBe(false);
    expect(check.reason).toBe('Candidate result is already published.');
  });

  it('13. Floating-point marks formatting displays clean sums (25 / 42.4)', () => {
    const decimalMaxMarks = [3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 3.8, 4.0, 4.0, 4.0];
    const totalMax = sumMarks(decimalMaxMarks);
    expect(totalMax).toBe(42.4);
    expect(formatMarksPair(25, totalMax)).toBe('25 / 42.4');
  });

  it('14. evaluateCandidateMarksState validates bounds, pending questions, and dirty valid entries before publication', () => {
    const answers: CandidateDescriptiveAnswerDetail[] = [
      {
        question_id: 'q1',
        question_number: 1,
        question_text: 'Explain ACID',
        max_marks: 10,
        awarded_marks: 8,
        evaluation_status: 'EVALUATED',
        classification: 'PARTIALLY_CORRECT',
      },
      {
        question_id: 'q2',
        question_number: 2,
        question_text: 'Explain B-Tree',
        max_marks: 4.4,
        awarded_marks: null,
        evaluation_status: 'PENDING_EVALUATION',
        classification: 'PENDING',
      },
    ];

    // Q2 still empty -> blocked with clear reason
    const pendingRes = evaluateCandidateMarksState(
      answers,
      { q1: 8, q2: '' },
      { q1: 8, q2: '' },
      2
    );
    expect(pendingRes.allValidAndComplete).toBe(false);
    expect(pendingRes.missingQuestionIds).toEqual(['q2']);
    expect(pendingRes.unavailableReason).toContain('1 descriptive question remains unevaluated');

    // Q2 entered locally (pending save before publish) -> valid and ready to auto-save & publish
    const dirtyValidRes = evaluateCandidateMarksState(
      answers,
      { q1: 8, q2: 4.4 },
      { q1: 8, q2: '' },
      2
    );
    expect(dirtyValidRes.allValidAndComplete).toBe(true);
    expect(dirtyValidRes.unavailableReason).toBeNull();

    // Q2 explicitly entered out-of-range -> rejected
    const outOfRangeRes = evaluateCandidateMarksState(
      answers,
      { q1: 8, q2: 5 },
      { q1: 8, q2: '' },
      2
    );
    expect(outOfRangeRes.allValidAndComplete).toBe(false);
    expect(outOfRangeRes.invalidQuestionIds).toEqual(['q2']);
  });

  it('15. Cohort filters combine department, year, and section accurately across canonical aliases', () => {
    const candidates: CandidateDescriptiveSummary[] = [
      ...mockQueue,
      {
        attempt_id: 'att-aiml-2b',
        student_name: 'Kiran AIML',
        roll_number: '22KD1A4205',
        department: 'Artificial Intelligence & Machine Learning',
        academic_year: '2',
        section: 'B',
        attempt_status: 'SUBMITTED',
        total_score: 0,
        total_descriptive_questions: 2,
        evaluated_count: 2,
        pending_count: 0,
        progress_percentage: 100,
        is_fully_evaluated: true,
        is_published: false,
        evaluation_status: 'READY_TO_PUBLISH',
      },
      {
        attempt_id: 'att-cse-2b',
        student_name: 'Sita CSE',
        roll_number: '22KD1A0505',
        department: 'COMPUTER SCIENCE AND ENGINEERING',
        academic_year: '2',
        section: 'Section B',
        attempt_status: 'SUBMITTED',
        total_score: 0,
        total_descriptive_questions: 2,
        evaluated_count: 1,
        pending_count: 1,
        progress_percentage: 50,
        is_fully_evaluated: false,
        is_published: false,
        evaluation_status: 'IN_PROGRESS',
      },
    ];

    const filtered = candidates.filter(
      (c) =>
        matchesCohortDepartment(c.department, 'Artificial Intelligence and Machine Learning') &&
        matchesCohortYear(c.academic_year, '2nd Year') &&
        matchesCohortSection(c.section, 'Section B')
    );

    expect(filtered.map((c) => c.attempt_id)).toEqual(['att-aiml-2b']);

    // CSE alias matching
    const cseFiltered = candidates.filter((c) =>
      matchesCohortDepartment(c.department, 'Computer Science Engineering')
    );
    expect(cseFiltered.map((c) => c.attempt_id)).toContain('att-cse-2b');
  });

  it('16. Preserves multiline candidate text answers and hides misleading timestamp when unanswered', () => {
    const answered: CandidateDescriptiveAnswerDetail = {
      question_id: 'q-rev2-24',
      question_number: 24,
      question_text: 'Write a program to find sum of digits.',
      max_marks: 4,
      answer_id: 'ans-1',
      text_answer: 'while (n > 0) {\n  digit = n % 10;\n  sum = sum + digit;\n  n = n / 10;\n}',
      submitted_at: '2026-11-28T01:56:30.696Z',
      awarded_marks: null,
      evaluation_status: 'PENDING_EVALUATION',
      classification: 'PENDING',
    };
    const unanswered: CandidateDescriptiveAnswerDetail = {
      question_id: 'q-rev2-26',
      question_number: 26,
      question_text: 'Explain pointers.',
      max_marks: 4,
      answer_id: 'ans-2',
      text_answer: null,
      submitted_at: null,
      awarded_marks: null,
      evaluation_status: 'PENDING_EVALUATION',
      classification: 'PENDING',
    };

    const hasText = (item: CandidateDescriptiveAnswerDetail) =>
      item.text_answer !== null &&
      item.text_answer !== undefined &&
      String(item.text_answer).trim() !== '';

    expect(hasText(answered)).toBe(true);
    expect(answered.text_answer).toContain('\n');
    expect(Boolean(hasText(answered) && answered.submitted_at)).toBe(true);
    expect(hasText(unanswered)).toBe(false);
    expect(Boolean(hasText(unanswered) && unanswered.submitted_at)).toBe(false);
  });
});
