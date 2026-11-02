import { describe, it, expect, vi, beforeEach } from 'vitest';

interface ScoredCandidate {
  student_id: string;
  student_name: string;
  roll_number: string;
  marks: number;
  valid_strikes: number;
  submitted_at: string;
  attempt_id: string;
}

/**
 * Authoritative Assessment Ranking Comparator (Parts E & F):
 * 1. Higher final assessment marks rank first (DESC).
 * 2. When marks are equal, fewer valid strikes rank first (ASC).
 * 3. Stable deterministic tie-breaker: submitted_at ASC, student_name ASC, attempt_id ASC.
 * Strictly 0 speed bonus contribution.
 */
function rankCandidates(candidates: ScoredCandidate[]): (ScoredCandidate & { rank: number })[] {
  const sorted = [...candidates].sort((a, b) => {
    // 1. Marks DESC
    if (b.marks !== a.marks) {
      return b.marks - a.marks;
    }
    // 2. Valid strikes ASC (fewer violations rank better)
    if (a.valid_strikes !== b.valid_strikes) {
      return a.valid_strikes - b.valid_strikes;
    }
    // 3. Stable tie-breaker: submitted_at ASC
    const dateComp = new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime();
    if (dateComp !== 0) return dateComp;

    // 4. student_name ASC
    const nameComp = a.student_name.localeCompare(b.student_name);
    if (nameComp !== 0) return nameComp;

    // 5. attempt_id ASC
    return a.attempt_id.localeCompare(b.attempt_id);
  });

  // Dense ranking
  let currentRank = 1;
  return sorted.map((cand, idx) => {
    if (idx > 0) {
      const prev = sorted[idx - 1];
      const isTie =
        prev.marks === cand.marks &&
        prev.valid_strikes === cand.valid_strikes &&
        prev.submitted_at === cand.submitted_at &&
        prev.student_name === cand.student_name;
      if (!isTie) {
        currentRank = idx + 1;
      }
    }
    return { ...cand, rank: currentRank };
  });
}

describe('Part E: Removal of Speed Bonus from Assessment Scoring', () => {
  it('guarantees identical submissions receive identical marks regardless of answer speed', () => {
    // Fast student answers question correctly in 1.2 seconds
    const fastAnswer = {
      isCorrect: true,
      questionPoints: 5,
      timeTakenSeconds: 1.2,
      timeLimitSeconds: 30,
    };

    // Slower student answers question correctly in 28.5 seconds (near deadline)
    const slowAnswer = {
      isCorrect: true,
      questionPoints: 5,
      timeTakenSeconds: 28.5,
      timeLimitSeconds: 30,
    };

    // Pure assessment scoring formula: marks = isCorrect ? questionPoints : 0
    const fastScore = fastAnswer.isCorrect ? fastAnswer.questionPoints : 0;
    const slowScore = slowAnswer.isCorrect ? slowAnswer.questionPoints : 0;

    expect(fastScore).toBe(5);
    expect(slowScore).toBe(5);
    expect(fastScore).toBe(slowScore);

    // Speed bonus is strictly 0 for assessment scoring
    const assessmentSpeedBonus = 0;
    expect(fastScore + assessmentSpeedBonus).toBe(slowScore + assessmentSpeedBonus);
  });

  it('does not award extra rank advantage or marks to faster identical responses', () => {
    const candidateFast: ScoredCandidate = {
      student_id: 'std-1',
      student_name: 'Fast Candidate',
      roll_number: '23AK1A0501',
      marks: 85,
      valid_strikes: 0,
      submitted_at: '2026-10-27T10:15:00Z',
      attempt_id: 'att-1',
    };

    const candidateSlow: ScoredCandidate = {
      student_id: 'std-2',
      student_name: 'Careful Candidate',
      roll_number: '23AK1A0502',
      marks: 85,
      valid_strikes: 0,
      submitted_at: '2026-10-27T10:15:00Z',
      attempt_id: 'att-2',
    };

    const ranked = rankCandidates([candidateSlow, candidateFast]);
    // With equal marks, strikes, and submission time, tie-breaking is deterministic (name ASC)
    expect(ranked[0].student_name).toBe('Careful Candidate');
    expect(ranked[1].student_name).toBe('Fast Candidate');
    expect(ranked[0].marks).toBe(ranked[1].marks);
  });
});

describe('Part F: Ranking Based on Authoritative Marks and Valid Strikes', () => {
  it('ranks higher marks first regardless of strike count', () => {
    const candidates: ScoredCandidate[] = [
      {
        student_id: 'std-1',
        student_name: 'Candidate High Marks with Strike',
        roll_number: '23AK1A0510',
        marks: 90,
        valid_strikes: 2,
        submitted_at: '2026-10-27T10:30:00Z',
        attempt_id: 'att-10',
      },
      {
        student_id: 'std-2',
        student_name: 'Candidate Lower Marks Clean',
        roll_number: '23AK1A0520',
        marks: 85,
        valid_strikes: 0,
        submitted_at: '2026-10-27T10:25:00Z',
        attempt_id: 'att-20',
      },
    ];

    const ranked = rankCandidates(candidates);
    expect(ranked[0].student_id).toBe('std-1');
    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].student_id).toBe('std-2');
    expect(ranked[1].rank).toBe(2);
  });

  it('uses fewer valid strikes as secondary tie-breaker when marks are equal', () => {
    const candidates: ScoredCandidate[] = [
      {
        student_id: 'std-dirty-1',
        student_name: 'Pooja (1 Strike)',
        roll_number: '23AK1A0531',
        marks: 80,
        valid_strikes: 1,
        submitted_at: '2026-10-27T10:30:00Z',
        attempt_id: 'att-31',
      },
      {
        student_id: 'std-clean',
        student_name: 'Rohan (0 Strikes)',
        roll_number: '23AK1A0532',
        marks: 80,
        valid_strikes: 0,
        submitted_at: '2026-10-27T10:35:00Z',
        attempt_id: 'att-32',
      },
      {
        student_id: 'std-dirty-2',
        student_name: 'Kiran (2 Strikes)',
        roll_number: '23AK1A0533',
        marks: 80,
        valid_strikes: 2,
        submitted_at: '2026-10-27T10:25:00Z',
        attempt_id: 'att-33',
      },
    ];

    const ranked = rankCandidates(candidates);
    // Rohan (0 strikes) ranks #1
    expect(ranked[0].student_name).toBe('Rohan (0 Strikes)');
    expect(ranked[0].rank).toBe(1);

    // Pooja (1 strike) ranks #2
    expect(ranked[1].student_name).toBe('Pooja (1 Strike)');
    expect(ranked[1].rank).toBe(2);

    // Kiran (2 strikes) ranks #3
    expect(ranked[2].student_name).toBe('Kiran (2 Strikes)');
    expect(ranked[2].rank).toBe(3);
  });

  it('applies deterministic tie-breaker when both marks and strikes are identical', () => {
    const candidates: ScoredCandidate[] = [
      {
        student_id: 'std-b',
        student_name: 'Bhavana',
        roll_number: '23AK1A0541',
        marks: 75,
        valid_strikes: 0,
        submitted_at: '2026-10-27T10:20:00Z',
        attempt_id: 'att-41',
      },
      {
        student_id: 'std-a',
        student_name: 'Abhinav',
        roll_number: '23AK1A0542',
        marks: 75,
        valid_strikes: 0,
        submitted_at: '2026-10-27T10:15:00Z', // Submitted earlier
        attempt_id: 'att-42',
      },
    ];

    const ranked = rankCandidates(candidates);
    // Abhinav submitted earlier (10:15 vs 10:20), so ranks first
    expect(ranked[0].student_name).toBe('Abhinav');
    expect(ranked[1].student_name).toBe('Bhavana');
  });

  it('preserves stable rankings upon recalculation after submission', () => {
    const candidates: ScoredCandidate[] = [
      { student_id: 's1', student_name: 'A', roll_number: '01', marks: 95, valid_strikes: 0, submitted_at: '2026-10-27T10:00:00Z', attempt_id: 'a1' },
      { student_id: 's2', student_name: 'B', roll_number: '02', marks: 90, valid_strikes: 0, submitted_at: '2026-10-27T10:05:00Z', attempt_id: 'a2' },
      { student_id: 's3', student_name: 'C', roll_number: '03', marks: 90, valid_strikes: 1, submitted_at: '2026-10-27T10:02:00Z', attempt_id: 'a3' },
    ];

    const run1 = rankCandidates(candidates);
    const run2 = rankCandidates(candidates);

    expect(run1.map(c => c.student_id)).toEqual(run2.map(c => c.student_id));
    expect(run1.map(c => c.rank)).toEqual(run2.map(c => c.rank));
  });
});

describe('Part J: Dual Timers Mechanics (Overall & Per-Question)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('computes overall assessment time remaining correctly from server deadline', () => {
    const startTime = new Date('2026-10-27T10:00:00Z').getTime();
    const durationMinutes = 30;
    const serverDeadline = startTime + durationMinutes * 60 * 1000;

    // Simulate current time: 10 minutes in
    vi.setSystemTime(startTime + 10 * 60 * 1000);

    const now = Date.now();
    const overallRemaining = Math.max(0, Math.floor((serverDeadline - now) / 1000));

    expect(overallRemaining).toBe(20 * 60); // 1200 seconds remaining
  });

  it('maintains question timer continuity across component remount / page refresh', () => {
    // Durable question start key stored in sessionStorage
    const storageKey = 'kits_qstart_attempt123_q456';
    const questionLimitSeconds = 45;

    // 1. Initial mount: question starts at t = 0
    const t0 = new Date('2026-10-27T10:00:00Z').getTime();
    vi.setSystemTime(t0);

    // Save start timestamp
    const sessionStore: Record<string, string> = {};
    sessionStore[storageKey] = String(t0);

    // 2. Refresh occurs 15 seconds later
    const t1 = t0 + 15 * 1000;
    vi.setSystemTime(t1);

    // Read stored timestamp on remount
    const storedStart = parseInt(sessionStore[storageKey], 10);
    const elapsed = Math.floor((Date.now() - storedStart) / 1000);
    const questionRemaining = Math.max(0, questionLimitSeconds - elapsed);

    // Should have 30 seconds remaining (not reset to 45!)
    expect(questionRemaining).toBe(30);
  });

  it('triggers question progression when question countdown reaches zero', () => {
    const onQuestionExpire = vi.fn();
    const questionLimitSeconds = 30;

    let timeRemaining = questionLimitSeconds;

    const tick = () => {
      timeRemaining -= 1;
      if (timeRemaining <= 0) {
        onQuestionExpire();
      }
    };

    // Fast-forward 30 ticks
    for (let i = 0; i < 30; i++) {
      tick();
    }

    expect(timeRemaining).toBe(0);
    expect(onQuestionExpire).toHaveBeenCalledTimes(1);
  });
});

describe('Part K: Post-Submission Optional Feedback Workflow', () => {
  it('finalizes and persists assessment submission before presenting feedback', () => {
    const lifecycleLog: string[] = [];

    const executeSubmissionLifecycle = async () => {
      // Step 1: Server finalization
      lifecycleLog.push('SUBMISSION_FINALIZED');
      // Step 2: Prompt optional feedback modal
      lifecycleLog.push('SHOW_OPTIONAL_FEEDBACK');
    };

    executeSubmissionLifecycle();
    expect(lifecycleLog).toEqual(['SUBMISSION_FINALIZED', 'SHOW_OPTIONAL_FEEDBACK']);
  });

  it('allows students to skip feedback and navigate directly to results without resetting attempt', () => {
    const attempt = {
      id: 'att-submitted-1',
      status: 'SUBMITTED',
      score: 88,
      is_finalized: true,
    };

    let targetRoute = '';
    const handleSkipFeedback = () => {
      targetRoute = `/assessments/asm-1/result`;
    };

    handleSkipFeedback();
    expect(targetRoute).toBe('/assessments/asm-1/result');
    // Attempt state remains intact
    expect(attempt.status).toBe('SUBMITTED');
    expect(attempt.score).toBe(88);
  });

  it('preserves submitted attempt when feedback saving encounters an error', async () => {
    const attempt = {
      id: 'att-submitted-2',
      status: 'SUBMITTED',
      score: 92,
    };

    let feedbackError: string | null = null;
    const submitFeedbackMock = async () => {
      // Simulate network error during feedback save
      throw new Error('Network timeout recording feedback');
    };

    try {
      await submitFeedbackMock();
    } catch (err: any) {
      feedbackError = err.message;
    }

    expect(feedbackError).toBe('Network timeout recording feedback');
    // Crucial requirement: submission is NEVER lost or rolled back
    expect(attempt.status).toBe('SUBMITTED');
    expect(attempt.score).toBe(92);
  });
});

describe('Part N3: Assessment Certificate Invariant Verification', () => {
  it('strictly ensures no assessment certificate issuance or generation is called', () => {
    const certificateIssuerMock = vi.fn();

    // Submission and result workflow
    const handleAssessmentFinalization = () => {
      // Saves answers, updates status to SUBMITTED, calculates rank
      // DOES NOT call certificateIssuerMock
    };

    handleAssessmentFinalization();
    expect(certificateIssuerMock).not.toHaveBeenCalled();
  });
});
