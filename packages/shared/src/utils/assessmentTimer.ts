/**
 * KITS-EOS Assessment Automatic Question-Wise Timer Allocation
 *
 * Implements deterministic integer-second timer distribution, MM:SS formatting,
 * manual override preservation, and sum-validation safeguards.
 *
 * Formula:
 *   Question Timer = Total Assessment Duration / Total Number of Questions
 */

export interface TimerAllocationResult {
  secondsPerQuestion: number;
  formatted: string;
  isUniform?: boolean;
  minSeconds?: number;
  maxSeconds?: number;
  timers?: number[];
}

export interface QuestionTimerValidationResult {
  isValid: boolean;
  totalAllocatedSeconds: number;
  durationSeconds: number;
  diffSeconds: number;
  warningMessage?: string;
}

/**
 * Deterministically distributes total assessment duration into integer seconds per question.
 *
 * Requirements:
 * 1. Converts total duration to integer seconds.
 * 2. Divides total duration among planned questions.
 * 3. Distributes leftover seconds across questions in index order.
 * 4. Ensures every question receives an integer number of seconds >= 1.
 * 5. Ensures the sum of all question timers equals total duration exactly.
 * 6. Avoids zero-second question timers.
 * 7. Supports fractional assessment durations (e.g. 2.5 minutes).
 * 8. Preserves manually overridden question timers.
 * 9. Validates combined allocation and rejects durations shorter than question count.
 */
export function distributeQuestionTimers(
  totalDurationMinutes: number,
  totalQuestions: number,
  manualOverrides?: Record<number, number> | Map<number, number>
): number[] {
  const sanitizedDuration = Number(totalDurationMinutes);
  const count = Math.max(0, Math.floor(Number(totalQuestions) || 0));

  if (count === 0) {
    return [];
  }

  if (isNaN(sanitizedDuration) || sanitizedDuration <= 0) {
    throw new Error('Assessment duration must be greater than 0.');
  }

  const durationSeconds = Math.round(sanitizedDuration * 60);

  if (durationSeconds < count) {
    throw new Error(
      `Assessment duration (${durationSeconds}s) is too short to allocate at least 1 second to each of the ${count} planned questions.`
    );
  }

  // Parse manual overrides (indexed 0 to count - 1)
  const overrideEntries: Record<number, number> = {};
  if (manualOverrides) {
    if (manualOverrides instanceof Map) {
      manualOverrides.forEach((sec, idx) => {
        if (idx >= 0 && idx < count && sec > 0) {
          overrideEntries[idx] = Math.round(sec);
        }
      });
    } else {
      Object.entries(manualOverrides).forEach(([idxStr, sec]) => {
        const idx = parseInt(idxStr, 10);
        if (idx >= 0 && idx < count && Number(sec) > 0) {
          overrideEntries[idx] = Math.round(Number(sec));
        }
      });
    }
  }

  const manualIndices = new Set(Object.keys(overrideEntries).map(Number));
  let manualSum = 0;
  manualIndices.forEach((idx) => {
    manualSum += overrideEntries[idx];
  });

  const autoCount = count - manualIndices.size;
  const remainingSeconds = durationSeconds - manualSum;

  if (autoCount > 0) {
    if (remainingSeconds < autoCount) {
      throw new Error(
        `Remaining assessment duration (${remainingSeconds}s) is insufficient to allocate at least 1 second to each of the ${autoCount} automatic questions.`
      );
    }

    const baseSec = Math.floor(remainingSeconds / autoCount);
    const remainder = remainingSeconds % autoCount;

    const result: number[] = new Array(count);
    let autoSeen = 0;

    for (let i = 0; i < count; i++) {
      if (manualIndices.has(i)) {
        result[i] = overrideEntries[i];
      } else {
        result[i] = autoSeen < remainder ? baseSec + 1 : baseSec;
        autoSeen++;
      }
    }
    return result;
  } else {
    // All questions manually overridden
    if (manualSum !== durationSeconds) {
      throw new Error(
        `Sum of manually overridden question timers (${manualSum}s) does not match total assessment duration (${durationSeconds}s).`
      );
    }
    const result: number[] = new Array(count);
    for (let i = 0; i < count; i++) {
      result[i] = overrideEntries[i];
    }
    return result;
  }
}

/**
 * Calculates the per-question timer in seconds from total duration and question count.
 * Formula: Question Timer = Total Assessment Duration / Total Number of Questions
 *
 * Uses deterministic distribution to ensure the sum of all questions equals the assessment duration.
 */
export function calculateQuestionTimerSeconds(
  totalDurationMinutes: number,
  totalQuestions: number,
  questionIndex: number = 0
): number {
  const sanitizedDuration = Math.max(0, Number(totalDurationMinutes) || 0);
  const sanitizedCount = Math.max(0, Math.floor(Number(totalQuestions) || 0));

  if (sanitizedDuration <= 0 || sanitizedCount <= 0) {
    return 60; // Safe default 1 minute
  }

  try {
    const distributed = distributeQuestionTimers(sanitizedDuration, sanitizedCount);
    if (questionIndex >= 0 && questionIndex < distributed.length) {
      return distributed[questionIndex];
    }
    return distributed[0] || 60;
  } catch {
    const raw = Math.round((sanitizedDuration * 60) / sanitizedCount);
    return Math.max(1, raw);
  }
}

/**
 * Formats a duration in seconds into MM:SS format.
 * Examples:
 *   60  -> "01:00"
 *   90  -> "01:30"
 *   45  -> "00:45"
 *   3600 -> "60:00"
 */
export function formatTimerAllocation(seconds: number): string {
  const sanitized = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(sanitized / 60);
  const secs = sanitized % 60;

  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Convenience helper to calculate and format allocation in one call.
 */
export function calculateAndFormatTimerAllocation(
  totalDurationMinutes: number,
  totalQuestions: number
): TimerAllocationResult {
  const count = Math.max(0, Math.floor(Number(totalQuestions) || 0));
  if (count <= 0) {
    return {
      secondsPerQuestion: 60,
      formatted: '01:00',
      isUniform: true,
      minSeconds: 60,
      maxSeconds: 60,
      timers: [],
    };
  }

  try {
    const timers = distributeQuestionTimers(totalDurationMinutes, count);
    const minSec = Math.min(...timers);
    const maxSec = Math.max(...timers);
    const isUniform = minSec === maxSec;

    return {
      secondsPerQuestion: timers[0] || 60,
      formatted: isUniform
        ? formatTimerAllocation(timers[0])
        : `${formatTimerAllocation(minSec)} - ${formatTimerAllocation(maxSec)}`,
      isUniform,
      minSeconds: minSec,
      maxSeconds: maxSec,
      timers,
    };
  } catch {
    const fallbackSec = calculateQuestionTimerSeconds(totalDurationMinutes, count);
    return {
      secondsPerQuestion: fallbackSec,
      formatted: formatTimerAllocation(fallbackSec),
      isUniform: true,
      minSeconds: fallbackSec,
      maxSeconds: fallbackSec,
      timers: new Array(count).fill(fallbackSec),
    };
  }
}

/**
 * Calculates the sum of timers across questions (in seconds).
 * If a question does not have an explicit `time_limit_seconds`, it uses defaultSeconds.
 */
export function calculateTotalAllocatedSeconds(
  questions: Array<{ time_limit_seconds?: number | null }>,
  defaultSeconds: number = 60
): number {
  if (!questions || questions.length === 0) return 0;

  return questions.reduce((sum, q) => {
    const qSec = q.time_limit_seconds && q.time_limit_seconds > 0
      ? Number(q.time_limit_seconds)
      : defaultSeconds;
    return sum + qSec;
  }, 0);
}

/**
 * Validates that the sum of question timers does not exceed the overall assessment duration.
 * Supports unequal time allocations and validates duration sufficiency.
 */
export function validateQuestionTimersSum(
  totalDurationMinutes: number,
  questions: Array<{ time_limit_seconds?: number | null; is_manual_timer?: boolean }>,
  defaultSeconds?: number
): QuestionTimerValidationResult {
  const durationSeconds = Math.max(0, Math.round((Number(totalDurationMinutes) || 0) * 60));
  const count = questions.length;

  if (count > 0 && durationSeconds < count) {
    return {
      isValid: false,
      totalAllocatedSeconds: 0,
      durationSeconds,
      diffSeconds: durationSeconds - count,
      warningMessage: `Assessment duration (${formatTimerAllocation(durationSeconds)}) is too short to allocate at least 1 second per question (${count} questions planned).`,
    };
  }

  // Calculate fallback using deterministic allocation if defaultSeconds not explicitly provided
  let fallbackTimers: number[] = [];
  if (defaultSeconds == null && count > 0 && durationSeconds >= count) {
    try {
      fallbackTimers = distributeQuestionTimers(totalDurationMinutes, count);
    } catch {
      fallbackTimers = [];
    }
  }

  let totalAllocatedSeconds = 0;
  for (let i = 0; i < count; i++) {
    const q = questions[i];
    if (q.time_limit_seconds && q.time_limit_seconds > 0) {
      totalAllocatedSeconds += Number(q.time_limit_seconds);
    } else if (defaultSeconds != null) {
      totalAllocatedSeconds += defaultSeconds;
    } else if (fallbackTimers[i] != null) {
      totalAllocatedSeconds += fallbackTimers[i];
    } else {
      totalAllocatedSeconds += 60;
    }
  }

  const diffSeconds = durationSeconds - totalAllocatedSeconds;
  const isValid = totalAllocatedSeconds <= durationSeconds;

  let warningMessage: string | undefined;
  if (!isValid) {
    const excess = Math.abs(diffSeconds);
    warningMessage = `Total allocated question time (${formatTimerAllocation(totalAllocatedSeconds)}) exceeds the assessment duration (${formatTimerAllocation(durationSeconds)}) by ${formatTimerAllocation(excess)}.`;
  }

  return {
    isValid,
    totalAllocatedSeconds,
    durationSeconds,
    diffSeconds,
    warningMessage,
  };
}
