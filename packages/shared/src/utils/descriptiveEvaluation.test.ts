import { describe, it, expect } from 'vitest';
import type {
  AssessmentQuestion,
  AssessmentAttemptAnswer,
  QuestionType,
  EvaluationClassification,
} from '../types/models';

/**
 * Helper: Derive evaluation classification from awarded marks and max marks
 */
export function deriveEvaluationClassification(
  awardedMarks: number,
  maxMarks: number
): EvaluationClassification {
  if (awardedMarks >= maxMarks) return 'CORRECT';
  if (awardedMarks <= 0) return 'WRONG';
  return 'PARTIALLY_CORRECT';
}

/**
 * Helper: Validate question configuration before saving
 */
export function validateQuestionPayload(payload: {
  question_type: QuestionType;
  question_text: string;
  points: number;
  options?: any[];
  correct_boolean?: boolean | null;
}): { valid: boolean; error?: string } {
  if (!payload.question_text || !payload.question_text.trim()) {
    return { valid: false, error: 'Question text cannot be empty or whitespace.' };
  }
  if (isNaN(payload.points) || payload.points <= 0) {
    return { valid: false, error: 'Points must be a positive number greater than 0.' };
  }

  if (payload.question_type === 'DESCRIPTIVE') {
    // Descriptive questions do NOT need options or correct boolean
    return { valid: true };
  }

  if (payload.question_type === 'MCQ') {
    const opts = payload.options || [];
    if (opts.length < 3 || opts.length > 5) {
      return { valid: false, error: 'MCQ questions must have between 3 and 5 options.' };
    }
    const hasCorrect = opts.some((o) => o.is_correct);
    if (!hasCorrect) {
      return { valid: false, error: 'MCQ must have at least one correct option marked.' };
    }
  }

  if (payload.question_type === 'TRUE_FALSE') {
    if (payload.correct_boolean === null || payload.correct_boolean === undefined) {
      return { valid: false, error: 'True/False requires a valid boolean answer.' };
    }
  }

  return { valid: true };
}

/**
 * Helper: Calculate total assessment score combining auto-scored and descriptive evaluated answers
 */
export function calculateAttemptTotalScore(answers: AssessmentAttemptAnswer[]): number {
  return answers.reduce((total, ans) => {
    // For descriptive questions, awarded_marks is authoritative; for objective questions, points_awarded
    const mark = ans.awarded_marks !== null && ans.awarded_marks !== undefined
      ? Number(ans.awarded_marks)
      : Number(ans.points_awarded || 0);
    return total + (isNaN(mark) ? 0 : mark);
  }, 0);
}

/**
 * Helper: Check whether an assessment is eligible for finalization
 */
export function canFinalizeAssessment(answers: AssessmentAttemptAnswer[]): {
  canFinalize: boolean;
  pendingCount: number;
  reason?: string;
} {
  const pending = answers.filter((a) => a.evaluation_status === 'PENDING_EVALUATION');
  if (pending.length > 0) {
    return {
      canFinalize: false,
      pendingCount: pending.length,
      reason: `Cannot finalize: ${pending.length} descriptive answer(s) are still pending evaluation.`,
    };
  }
  return { canFinalize: true, pendingCount: 0 };
}

/**
 * Helper: Check leaderboard visibility
 */
export function isLeaderboardEligible(questions: { question_type: QuestionType }[]): boolean {
  // Section 9: If an assessment contains at least one descriptive question, leaderboard is strictly disabled
  const hasDescriptive = questions.some((q) => q.question_type === 'DESCRIPTIVE');
  return !hasDescriptive;
}

describe('EVALIX Descriptive Questions & Manual Evaluation System', () => {
  describe('1. Question Authoring Validation', () => {
    it('accepts valid DESCRIPTIVE question with positive marks without requiring options or answer keys', () => {
      const result = validateQuestionPayload({
        question_type: 'DESCRIPTIVE',
        question_text: 'Explain the difference between a compiler and an interpreter.',
        points: 10,
      });
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('rejects DESCRIPTIVE question with zero or negative maximum marks', () => {
      const zeroMarks = validateQuestionPayload({
        question_type: 'DESCRIPTIVE',
        question_text: 'Explain OOP polymorphism.',
        points: 0,
      });
      expect(zeroMarks.valid).toBe(false);
      expect(zeroMarks.error).toContain('positive number');

      const negativeMarks = validateQuestionPayload({
        question_type: 'DESCRIPTIVE',
        question_text: 'Explain OOP polymorphism.',
        points: -5,
      });
      expect(negativeMarks.valid).toBe(false);
    });

    it('rejects DESCRIPTIVE question with empty question text', () => {
      const result = validateQuestionPayload({
        question_type: 'DESCRIPTIVE',
        question_text: '    ',
        points: 5,
      });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('cannot be empty');
    });

    it('preserves existing MCQ and True/False validation rules alongside DESCRIPTIVE', () => {
      const invalidMcq = validateQuestionPayload({
        question_type: 'MCQ',
        question_text: 'What is 2+2?',
        points: 2,
        options: [{ option_text: '4', is_correct: true }], // only 1 option
      });
      expect(invalidMcq.valid).toBe(false);
      expect(invalidMcq.error).toContain('between 3 and 5 options');

      const invalidTf = validateQuestionPayload({
        question_type: 'TRUE_FALSE',
        question_text: 'Water boils at 100C.',
        points: 1,
        correct_boolean: null,
      });
      expect(invalidTf.valid).toBe(false);
      expect(invalidTf.error).toContain('requires a valid boolean answer');
    });
  });

  describe('2. Evaluation Classification & Marks Derivation', () => {
    it('classifies full marks as CORRECT', () => {
      expect(deriveEvaluationClassification(10, 10)).toBe('CORRECT');
      expect(deriveEvaluationClassification(5, 5)).toBe('CORRECT');
    });

    it('classifies zero marks as WRONG', () => {
      expect(deriveEvaluationClassification(0, 10)).toBe('WRONG');
      expect(deriveEvaluationClassification(-1, 5)).toBe('WRONG');
    });

    it('classifies fractional and intermediate marks as PARTIALLY_CORRECT', () => {
      expect(deriveEvaluationClassification(7.5, 10)).toBe('PARTIALLY_CORRECT');
      expect(deriveEvaluationClassification(0.5, 10)).toBe('PARTIALLY_CORRECT');
      expect(deriveEvaluationClassification(9.9, 10)).toBe('PARTIALLY_CORRECT');
    });
  });

  describe('3. Scoring Engine Integration (Mixed Assessments)', () => {
    it('accurately sums auto-scored MCQ/TF points and manually awarded descriptive marks', () => {
      const mixedAnswers: AssessmentAttemptAnswer[] = [
        {
          id: 'ans-1',
          attempt_id: 'att-1',
          question_id: 'q-mcq-1',
          selected_option_id: 'opt-1',
          points_awarded: 2,
          is_correct: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'ans-2',
          attempt_id: 'att-1',
          question_id: 'q-tf-1',
          selected_boolean: true,
          points_awarded: 1,
          is_correct: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'ans-3',
          attempt_id: 'att-1',
          question_id: 'q-desc-1',
          text_answer: 'A compiler translates entire source code to machine code at once...',
          evaluation_status: 'EVALUATED',
          awarded_marks: 8.5,
          points_awarded: 8.5,
          is_correct: false, // partial
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      const totalScore = calculateAttemptTotalScore(mixedAnswers);
      // 2 (MCQ) + 1 (TF) + 8.5 (Descriptive) = 11.5
      expect(totalScore).toBe(11.5);
    });

    it('correctly handles zero marks and missing answers without throwing', () => {
      const answers: AssessmentAttemptAnswer[] = [
        {
          id: 'ans-1',
          attempt_id: 'att-1',
          question_id: 'q-desc-1',
          text_answer: '',
          evaluation_status: 'EVALUATED',
          awarded_marks: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];
      expect(calculateAttemptTotalScore(answers)).toBe(0);
    });
  });

  describe('4. Assessment Finalization Guards', () => {
    it('blocks finalization if any descriptive answer is pending evaluation', () => {
      const answers: AssessmentAttemptAnswer[] = [
        {
          id: 'ans-1',
          attempt_id: 'att-1',
          question_id: 'q-desc-1',
          text_answer: 'Student answer text...',
          evaluation_status: 'PENDING_EVALUATION',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'ans-2',
          attempt_id: 'att-2',
          question_id: 'q-desc-1',
          text_answer: 'Another answer text...',
          evaluation_status: 'EVALUATED',
          awarded_marks: 7,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      const check = canFinalizeAssessment(answers);
      expect(check.canFinalize).toBe(false);
      expect(check.pendingCount).toBe(1);
      expect(check.reason).toContain('1 descriptive answer(s) are still pending evaluation');
    });

    it('permits finalization when all descriptive answers are evaluated', () => {
      const answers: AssessmentAttemptAnswer[] = [
        {
          id: 'ans-1',
          attempt_id: 'att-1',
          question_id: 'q-desc-1',
          text_answer: 'Student answer text...',
          evaluation_status: 'EVALUATED',
          awarded_marks: 9,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'ans-2',
          attempt_id: 'att-2',
          question_id: 'q-desc-1',
          text_answer: 'Another answer text...',
          evaluation_status: 'EVALUATED',
          awarded_marks: 5,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      const check = canFinalizeAssessment(answers);
      expect(check.canFinalize).toBe(true);
      expect(check.pendingCount).toBe(0);
    });
  });

  describe('5. Leaderboard & Results Visibility Rules', () => {
    it('strictly disables leaderboard when assessment contains any DESCRIPTIVE question', () => {
      const descriptiveAssessmentQuestions = [
        { question_type: 'MCQ' as QuestionType },
        { question_type: 'TRUE_FALSE' as QuestionType },
        { question_type: 'DESCRIPTIVE' as QuestionType },
      ];
      expect(isLeaderboardEligible(descriptiveAssessmentQuestions)).toBe(false);
    });

    it('enables leaderboard for purely objective MCQ/TF assessments', () => {
      const objectiveQuestions = [
        { question_type: 'MCQ' as QuestionType },
        { question_type: 'TRUE_FALSE' as QuestionType },
      ];
      expect(isLeaderboardEligible(objectiveQuestions)).toBe(true);
    });
  });
});
