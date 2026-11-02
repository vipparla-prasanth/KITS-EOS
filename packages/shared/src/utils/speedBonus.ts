import type { SpeedBonusConfig } from '../types/models';

/**
 * EOS Speed-Scoring Configuration:
 * Feature completely removed from active assessment workflows.
 * Disabled by default; max_eos_points is strictly 0.
 */
export const DEFAULT_SPEED_BONUS_CONFIG: SpeedBonusConfig = {
  enabled: false,
  max_eos_points: 0,
  default_time_limit_seconds: 30,
};

/**
 * EOS Speed Points feature has been completely removed from the assessment feature.
 * Strictly returns 0 under all conditions, preserving ordinary academic scoring.
 */
export function calculateDynamicEosPoints(
  _isCorrect: boolean,
  _responseTimeSeconds: number,
  _timeLimitSeconds: number = 30,
  _config?: SpeedBonusConfig | null
): number {
  return 0;
}

/**
 * Backward-compatibility wrapper for legacy references.
 * Strictly returns 0 as speed bonus points are discontinued.
 */
export function calculateEosSpeedBonus(
  _rankOrResponseTime?: number | null,
  _config?: SpeedBonusConfig | null
): number {
  return 0;
}
