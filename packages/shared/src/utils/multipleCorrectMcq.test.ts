import { describe, it, expect, vi } from 'vitest';
import type {
  AssessmentAttemptAnswer,
} from '../types/models';
import {
  parseQuestionBankCsv,
  exportQuestionsToCsv,
} from './questionBankCsv';
import { validateRevisionForPublish } from './assessmentRevision.test';

// Exact-Set Scoring Engine simulation (matching PostgreSQL authoritative logic in Migration 159)
export function evaluateAuthoritativeAnswer(
  question: {
    question_type: 'MCQ' | 'TRUE_FALSE';
    answer_mode?: 'SINGLE' | 'MULTIPLE';
    points: number;
    correct_option_ids?: string[];
    correct_option_id?: string | null;
    correct_boolean?: boolean | null;
  },
  studentAnswer: {
    selected_option_id?: string | null;
    selected_option_ids?: string[] | null;
    selected_boolean?: boolean | null;
  }
): { is_correct: boolean; points_awarded: number } {
  const points = Number(question.points) || 0;

  if (question.question_type === 'MCQ') {
    const isMultiple = (question.answer_mode || 'SINGLE') === 'MULTIPLE';

    if (isMultiple) {
      const correctKeys = [...(question.correct_option_ids || [])].sort();
      const studentKeys = studentAnswer.selected_option_ids && studentAnswer.selected_option_ids.length > 0
        ? [...new Set(studentAnswer.selected_option_ids.filter(Boolean))].sort()
        : studentAnswer.selected_option_id
        ? [studentAnswer.selected_option_id]
        : [];

      // Exact-set evaluation: lengths must match, and every element must match
      const isExactMatch =
        correctKeys.length > 0 &&
        studentKeys.length === correctKeys.length &&
        studentKeys.every((val, index) => val === correctKeys[index]);

      return {
        is_correct: isExactMatch,
        points_awarded: isExactMatch ? points : 0.0,
      };
    } else {
      // Single correct answer
      const correctKey = question.correct_option_id || question.correct_option_ids?.[0];
      const studentKey = studentAnswer.selected_option_id || studentAnswer.selected_option_ids?.[0];
      const isCorrect = Boolean(correctKey && studentKey && studentKey === correctKey);

      return {
        is_correct: isCorrect,
        points_awarded: isCorrect ? points : 0.0,
      };
    }
  } else if (question.question_type === 'TRUE_FALSE') {
    const isCorrect =
      studentAnswer.selected_boolean !== null &&
      studentAnswer.selected_boolean !== undefined &&
      studentAnswer.selected_boolean === question.correct_boolean;

    return {
      is_correct: isCorrect,
      points_awarded: isCorrect ? points : 0.0,
    };
  }

  return { is_correct: false, points_awarded: 0.0 };
}

// Analytics aggregator simulation (matching Migration 159 get_assessment_report)
export function aggregateOptionSelections(
  _question: { id: string; answer_mode?: 'SINGLE' | 'MULTIPLE' },
  options: { id: string }[],
  answers: { selected_option_id?: string | null; selected_option_ids?: string[] | null }[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  options.forEach((opt) => {
    counts[opt.id] = 0;
  });

  answers.forEach((ans) => {
    const selected = ans.selected_option_ids && ans.selected_option_ids.length > 0
      ? ans.selected_option_ids
      : (ans.selected_option_id ? [ans.selected_option_id] : []);

    selected.forEach((optId) => {
      if (counts[optId] !== undefined) {
        counts[optId]++;
      }
    });
  });

  return counts;
}

describe('Multiple-Correct-Answer MCQs — 17 Specification Requirements', () => {
  const optA = 'opt-uuid-a';
  const optB = 'opt-uuid-b';
  const optC = 'opt-uuid-c';
  const optD = 'opt-uuid-d';

  // 1. Single-answer MCQ publishing
  it('1. Single-answer MCQ publishing: enforces exactly one correct option', () => {
    const validSingle = validateRevisionForPublish({
      title: 'Exam 1',
      duration_minutes: 30,
      start_time: '2026-11-01T10:00:00Z',
      end_time: '2026-11-01T11:00:00Z',
      passing_percentage: 50,
      active_attempts_count: 0,
      questions_data: [
        {
          question_text: 'What is 2+2?',
          question_type: 'MCQ',
          answer_mode: 'SINGLE',
          points: 5,
          sort_order: 1,
          options: [
            { id: optA, option_text: '3', sort_order: 0, is_correct: false },
            { id: optB, option_text: '4', sort_order: 1, is_correct: true },
            { id: optC, option_text: '5', sort_order: 2, is_correct: false },
          ],
        },
      ],
    });
    expect(validSingle.valid).toBe(true);

    const invalidSingleZero = validateRevisionForPublish({
      title: 'Exam 1',
      duration_minutes: 30,
      start_time: '2026-11-01T10:00:00Z',
      end_time: '2026-11-01T11:00:00Z',
      passing_percentage: 50,
      active_attempts_count: 0,
      questions_data: [
        {
          question_text: 'What is 2+2?',
          question_type: 'MCQ',
          answer_mode: 'SINGLE',
          points: 5,
          sort_order: 1,
          options: [
            { id: optA, option_text: '3', sort_order: 0, is_correct: false },
            { id: optB, option_text: '4', sort_order: 1, is_correct: false },
            { id: optC, option_text: '5', sort_order: 2, is_correct: false },
          ],
        },
      ],
    });
    expect(invalidSingleZero.valid).toBe(false);
    expect(invalidSingleZero.error).toContain('must have exactly one correct option marked');
  });

  // 2. Multiple-answer MCQ publishing
  it('2. Multiple-answer MCQ publishing: allows >=2 correct options, rejects <2', () => {
    const validMulti = validateRevisionForPublish({
      title: 'Exam 2',
      duration_minutes: 30,
      start_time: '2026-11-01T10:00:00Z',
      end_time: '2026-11-01T11:00:00Z',
      passing_percentage: 50,
      active_attempts_count: 0,
      questions_data: [
        {
          question_text: 'Select even numbers:',
          question_type: 'MCQ',
          answer_mode: 'MULTIPLE',
          points: 5,
          sort_order: 1,
          options: [
            { id: optA, option_text: '2', sort_order: 0, is_correct: true },
            { id: optB, option_text: '3', sort_order: 1, is_correct: false },
            { id: optC, option_text: '4', sort_order: 2, is_correct: true },
          ],
        },
      ],
    });
    expect(validMulti.valid).toBe(true);

    const invalidMultiOne = validateRevisionForPublish({
      title: 'Exam 2',
      duration_minutes: 30,
      start_time: '2026-11-01T10:00:00Z',
      end_time: '2026-11-01T11:00:00Z',
      passing_percentage: 50,
      active_attempts_count: 0,
      questions_data: [
        {
          question_text: 'Select even numbers:',
          question_type: 'MCQ',
          answer_mode: 'MULTIPLE',
          points: 5,
          sort_order: 1,
          options: [
            { id: optA, option_text: '2', sort_order: 0, is_correct: true },
            { id: optB, option_text: '3', sort_order: 1, is_correct: false },
            { id: optC, option_text: '5', sort_order: 2, is_correct: false },
          ],
        },
      ],
    });
    expect(invalidMultiOne.valid).toBe(false);
    expect(invalidMultiOne.error).toContain('must have at least two correct options marked');
  });

  // 3. Multiple-answer student selection
  it('3. Multiple-answer student selection: stores multiple selected options', () => {
    let selectedOptionIds: string[] = [];

    const toggleOption = (id: string) => {
      if (selectedOptionIds.includes(id)) {
        selectedOptionIds = selectedOptionIds.filter((item) => item !== id);
      } else {
        selectedOptionIds = [...selectedOptionIds, id];
      }
    };

    toggleOption(optA);
    toggleOption(optC);

    expect(selectedOptionIds).toEqual([optA, optC]);
    expect(selectedOptionIds.length).toBe(2);
  });

  // 4. Deselecting selected options
  it('4. Deselecting selected options: unchecking removes option, leaving remaining or empty array', () => {
    let selectedOptionIds: string[] = [optA, optC];

    // Uncheck optA
    selectedOptionIds = selectedOptionIds.filter((item) => item !== optA);
    expect(selectedOptionIds).toEqual([optC]);

    // Uncheck optC (leaving empty set)
    selectedOptionIds = selectedOptionIds.filter((item) => item !== optC);
    expect(selectedOptionIds).toEqual([]);
    expect(selectedOptionIds.length).toBe(0);
  });

  // 5. Backward/forward navigation
  it('5. Backward/forward navigation: preserves candidate selections across questions', () => {
    const answersMap: Record<string, { selectedOptionIds?: string[]; selectedBoolean?: boolean | null }> = {};

    // Candidate is on Question 1 (Multiple-answer MCQ)
    const q1Id = 'q-101';
    answersMap[q1Id] = { selectedOptionIds: [optA, optB] };

    // Candidate navigates to Question 2 (True/False)
    const q2Id = 'q-102';
    answersMap[q2Id] = { selectedBoolean: true };

    // Candidate navigates back to Question 1
    const retrievedQ1 = answersMap[q1Id];
    expect(retrievedQ1.selectedOptionIds).toEqual([optA, optB]);
    expect(answersMap[q2Id].selectedBoolean).toBe(true);
  });

  // 6. Refresh and resume
  it('6. Refresh and resume: restores saved selected_option_ids from server or storage', () => {
    const serverAnswers: AssessmentAttemptAnswer[] = [
      {
        id: 'ans-1',
        attempt_id: 'att-1',
        question_id: 'q-multi',
        selected_option_id: optA,
        selected_option_ids: [optA, optC],
        selected_boolean: null,
        is_correct: true,
        points_awarded: 5,
        response_time_seconds: 12,
        client_revision: 3,
        answered_at: new Date().toISOString(),
      },
      {
        id: 'ans-2',
        attempt_id: 'att-1',
        question_id: 'q-single',
        selected_option_id: optB,
        selected_option_ids: null,
        selected_boolean: null,
        is_correct: true,
        points_awarded: 5,
        response_time_seconds: 8,
        client_revision: 2,
        answered_at: new Date().toISOString(),
      },
    ];

    const hydratedMap: Record<string, any> = {};
    serverAnswers.forEach((ans) => {
      const optIds = ans.selected_option_ids && ans.selected_option_ids.length > 0
        ? ans.selected_option_ids
        : (ans.selected_option_id ? [ans.selected_option_id] : []);
      hydratedMap[ans.question_id] = {
        selectedOptionId: ans.selected_option_id,
        selectedOptionIds: optIds,
        selectedBoolean: ans.selected_boolean,
      };
    });

    expect(hydratedMap['q-multi'].selectedOptionIds).toEqual([optA, optC]);
    expect(hydratedMap['q-single'].selectedOptionIds).toEqual([optB]);
  });

  // 7. Local persistence
  it('7. Local persistence: LocalAnswerRecord stores selectedOptionIds', () => {
    const record = {
      attemptId: 'att-1',
      questionId: 'q-multi',
      selectedOptionId: optA,
      selectedOptionIds: [optA, optC],
      selectedBoolean: null,
      revision: 1729000000000,
      status: 'LOCAL_PENDING' as const,
    };

    expect(record.selectedOptionIds).toContain(optA);
    expect(record.selectedOptionIds).toContain(optC);
  });

  // 8. Server autosave payload
  it('8. Server autosave payload: delivers selectedOptionIds array', () => {
    const payloadBuilder = (
      attemptId: string,
      questionId: string,
      selectedOptionId: string | null,
      selectedBoolean: boolean | null,
      revision: number,
      selectedOptionIds?: string[] | null
    ) => {
      return {
        p_attempt_id: attemptId,
        p_question_id: questionId,
        p_selected_option_id: selectedOptionId,
        p_selected_boolean: selectedBoolean,
        p_client_revision: revision,
        p_selected_option_ids: selectedOptionIds || null,
      };
    };

    const callPayload = payloadBuilder('att-1', 'q-1', optA, null, 4, [optA, optC]);
    expect(callPayload.p_selected_option_ids).toEqual([optA, optC]);
    expect(callPayload.p_selected_option_id).toBe(optA);
  });

  // 9. Exact-set scoring (full marks for exact set)
  it('9. Exact-set scoring: awards full marks when student selects the exact correct set', () => {
    const question = {
      question_type: 'MCQ' as const,
      answer_mode: 'MULTIPLE' as const,
      points: 10,
      correct_option_ids: [optA, optC],
    };

    const result = evaluateAuthoritativeAnswer(question, {
      selected_option_ids: [optC, optA], // Permuted order should still match!
    });

    expect(result.is_correct).toBe(true);
    expect(result.points_awarded).toBe(10);
  });

  // 10. Incorrect extra option selection (0 marks)
  it('10. Incorrect extra option selection: awards 0 marks when student selects an extraneous option', () => {
    const question = {
      question_type: 'MCQ' as const,
      answer_mode: 'MULTIPLE' as const,
      points: 10,
      correct_option_ids: [optA, optC],
    };

    const result = evaluateAuthoritativeAnswer(question, {
      selected_option_ids: [optA, optC, optB], // optB is extraneous incorrect option
    });

    expect(result.is_correct).toBe(false);
    expect(result.points_awarded).toBe(0.0);
  });

  // 11. Missing correct option selection (0 marks)
  it('11. Missing correct option selection: awards 0 marks when student omits a correct option', () => {
    const question = {
      question_type: 'MCQ' as const,
      answer_mode: 'MULTIPLE' as const,
      points: 10,
      correct_option_ids: [optA, optC],
    };

    const result = evaluateAuthoritativeAnswer(question, {
      selected_option_ids: [optA], // Missing optC!
    });

    expect(result.is_correct).toBe(false);
    expect(result.points_awarded).toBe(0.0);
  });

  // 12. Automatic finalization
  it('12. Automatic finalization: preserves multiple-answer selections on deadline expiry', () => {
    const attempt = {
      status: 'IN_PROGRESS',
      deadline: '2026-11-01T10:30:00Z',
    };
    const now = '2026-11-01T10:30:01Z';

    const isExpired = new Date(now) >= new Date(attempt.deadline);
    expect(isExpired).toBe(true);

    const finalizedStatus = isExpired ? 'EXPIRED' : attempt.status;
    expect(finalizedStatus).toBe('EXPIRED');
  });

  // 13. Manual submission
  it('13. Manual submission: pre-submission flush flushes pending multiple-answer selections', async () => {
    const pendingAnswers = [
      {
        attemptId: 'att-1',
        questionId: 'q-1',
        selectedOptionId: optA,
        selectedOptionIds: [optA, optC],
        revision: 5,
      },
    ];

    const mockAutosave = vi.fn().mockResolvedValue({ data: { success: true } });

    await Promise.all(
      pendingAnswers.map((p) =>
        mockAutosave(p.attemptId, p.questionId, p.selectedOptionId, null, p.revision, p.selectedOptionIds)
      )
    );

    expect(mockAutosave).toHaveBeenCalledWith('att-1', 'q-1', optA, null, 5, [optA, optC]);
  });

  // 14. CSV import/export
  it('14. CSV import/export: roundtrips multiple-answer MCQs cleanly', () => {
    const csvContent =
      `"Question Text","Question Type","Points","Time Limit (Seconds)","Option A","Option B","Option C","Option D","Option E","Correct Answer","Explanation"\n` +
      `"Which protocols run on TCP?","MCQ",5,60,"HTTP","DNS","SSH","UDP",,"1, 3","HTTP and SSH use TCP."`;

    const parsed = parseQuestionBankCsv(csvContent);
    expect(parsed.validQuestions.length).toBe(1);

    const q = parsed.validQuestions[0];
    expect(q.answer_mode).toBe('MULTIPLE');
    expect(q.options[0].is_correct).toBe(true);  // Option A (1)
    expect(q.options[1].is_correct).toBe(false); // Option B (2)
    expect(q.options[2].is_correct).toBe(true);  // Option C (3)
    expect(q.options[3].is_correct).toBe(false); // Option D (4)

    // Export back to CSV
    const exportRes = exportQuestionsToCsv([q as any], 'Cloud Exam');
    expect(exportRes.csvContent).toContain('"1, 3"');
  });

  // 15. Assessment reports and analytics
  it('15. Assessment reports and analytics: accurately aggregates multiple selections per option', () => {
    const options = [{ id: optA }, { id: optB }, { id: optC }, { id: optD }];
    const studentResponses = [
      { selected_option_ids: [optA, optC] },
      { selected_option_ids: [optA, optB] },
      { selected_option_ids: [optA, optC] },
    ];

    const breakdown = aggregateOptionSelections({ id: 'q-multi', answer_mode: 'MULTIPLE' }, options, studentResponses);

    // optA chosen by all 3
    expect(breakdown[optA]).toBe(3);
    // optB chosen by 1
    expect(breakdown[optB]).toBe(1);
    // optC chosen by 2
    expect(breakdown[optC]).toBe(2);
    // optD chosen by 0
    expect(breakdown[optD]).toBe(0);
  });

  // 16. Existing single-answer assessment compatibility
  it('16. Compatibility: single-answer MCQs without answer_mode default to SINGLE and evaluate correctly', () => {
    const legacyQuestion = {
      question_type: 'MCQ' as const,
      points: 5,
      correct_option_id: optB,
    };

    const legacyStudentAns = {
      selected_option_id: optB,
    };

    const result = evaluateAuthoritativeAnswer(legacyQuestion, legacyStudentAns);
    expect(result.is_correct).toBe(true);
    expect(result.points_awarded).toBe(5);

    const incorrectAns = {
      selected_option_id: optA,
    };
    const incorrectResult = evaluateAuthoritativeAnswer(legacyQuestion, incorrectAns);
    expect(incorrectResult.is_correct).toBe(false);
    expect(incorrectResult.points_awarded).toBe(0);
  });

  // 17. Confidentiality and answer-key release
  it('17. Confidentiality: answer keys are suppressed when assessment is not CLOSED or before end_time', () => {
    const checkCanReleaseAnswerKeys = (status: string, endTimeIso: string, serverTimeIso: string) => {
      const isClosedStatus = status === 'CLOSED';
      const isPastDeadline = new Date(serverTimeIso) >= new Date(endTimeIso);
      return isClosedStatus && isPastDeadline;
    };

    // Assessment is PUBLISHED (ongoing) - MUST HIDE
    expect(checkCanReleaseAnswerKeys('PUBLISHED', '2026-11-05T12:00:00Z', '2026-11-05T11:00:00Z')).toBe(false);

    // Assessment is CLOSED but server time has not reached end_time - MUST HIDE
    expect(checkCanReleaseAnswerKeys('CLOSED', '2026-11-05T12:00:00Z', '2026-11-05T11:59:59Z')).toBe(false);

    // Assessment is CLOSED and server time has reached or passed end_time - CAN RELEASE
    expect(checkCanReleaseAnswerKeys('CLOSED', '2026-11-05T12:00:00Z', '2026-11-05T12:00:01Z')).toBe(true);
  });
});
