-- Migration 148: Remove EOS Speed Points from Assessment Workflows
-- Purpose: Completely remove EOS Speed Points from assessment scoring, attempts,
-- and leaderboards while preserving academic question scoring, answer evaluations,
-- deadlines, attempt lifecycle, and historical attempt data.

CREATE OR REPLACE FUNCTION public.calculate_dynamic_eos_points(
    p_is_correct BOOLEAN,
    p_response_time_seconds NUMERIC,
    p_time_limit_seconds INT DEFAULT 30,
    p_config JSONB DEFAULT NULL
)
RETURNS NUMERIC(8,2)
LANGUAGE sql
IMMUTABLE
AS $$
    -- Feature removed: always return 0.00
    SELECT 0.00::NUMERIC(8,2);
$$;

COMMENT ON FUNCTION public.calculate_dynamic_eos_points(BOOLEAN, NUMERIC, INT, JSONB) IS 
'Deprecated: EOS Speed Points have been removed from assessments. Returns 0.00 to preserve function signature compatibility.';

REVOKE ALL ON FUNCTION public.calculate_dynamic_eos_points(BOOLEAN, NUMERIC, INT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_dynamic_eos_points(BOOLEAN, NUMERIC, INT, JSONB) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.calculate_eos_speed_bonus(
    p_rank INT,
    p_config JSONB DEFAULT NULL
)
RETURNS NUMERIC(8,2)
LANGUAGE sql
IMMUTABLE
AS $$
    -- Feature removed: always return 0.00
    SELECT 0.00::NUMERIC(8,2);
$$;

COMMENT ON FUNCTION public.calculate_eos_speed_bonus(INT, JSONB) IS 
'Deprecated: EOS Speed Points have been removed from assessments. Returns 0.00 to preserve function signature compatibility.';

REVOKE ALL ON FUNCTION public.calculate_eos_speed_bonus(INT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_eos_speed_bonus(INT, JSONB) TO anon, authenticated, service_role;
