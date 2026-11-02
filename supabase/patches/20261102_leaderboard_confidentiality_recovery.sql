-- ============================================================================
-- RECOVERY ROLLBACK: Restore Pre-Hotfix Leaderboard Definitions
-- Target Project: jngmmjbmimxpndpoloib (Production)
-- Scope: Restore public.get_assessment_leaderboard & public.get_global_assessment_leaderboard
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RESTORE PRE-HOTFIX GET_ASSESSMENT_LEADERBOARD
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_assessment_leaderboard(UUID);

CREATE OR REPLACE FUNCTION public.get_assessment_leaderboard(p_assessment_id uuid)
RETURNS TABLE(
    rank bigint,
    student_name text,
    score numeric,
    question_score numeric,
    eos_points numeric,
    speed_bonus_score numeric,
    strike_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_status TEXT;
BEGIN
    SELECT status INTO v_status FROM public.assessments WHERE id = p_assessment_id;
    IF v_status IS NULL OR v_status NOT IN ('PUBLISHED', 'CLOSED') THEN
        IF NOT public.is_admin() THEN
            RAISE EXCEPTION 'Assessment not found or not active' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        DENSE_RANK() OVER (
            ORDER BY 
                COALESCE(a.score, 0.00) DESC,
                COALESCE(a.strike_count, 0) ASC,
                a.submitted_at ASC NULLS LAST,
                COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate') ASC,
                a.id ASC
        ) AS rank,
        COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate') AS student_name,
        a.score,
        COALESCE(a.question_score, a.score) AS question_score,
        0.00::NUMERIC(8,2) AS eos_points,
        0.00::NUMERIC(8,2) AS speed_bonus_score,
        COALESCE(a.strike_count, 0) AS strike_count
    FROM public.assessment_attempts a
    LEFT JOIN public.student_profiles st ON st.user_id = a.student_id
    WHERE a.assessment_id = p_assessment_id
      AND a.status IN ('SUBMITTED', 'EXPIRED')
    ORDER BY rank ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_assessment_leaderboard(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_leaderboard(UUID) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 2. RESTORE PRE-HOTFIX GET_GLOBAL_ASSESSMENT_LEADERBOARD
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_global_assessment_leaderboard();

CREATE OR REPLACE FUNCTION public.get_global_assessment_leaderboard()
RETURNS TABLE(
    rank bigint,
    student_name text,
    total_score numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    RETURN QUERY
    WITH student_aggregates AS (
        SELECT
            a.student_id,
            COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate') AS student_name,
            SUM(a.score) AS total_score,
            COUNT(DISTINCT a.assessment_id) AS assessments_completed_count,
            SUM(a.correct_answers_count) AS total_correct_answers,
            SUM(EXTRACT(EPOCH FROM (a.submitted_at - a.started_at)))::BIGINT AS cumulative_time_seconds,
            MAX(a.submitted_at) AS latest_attempt_completed_at
        FROM public.assessment_attempts a
        JOIN public.assessments asm ON asm.id = a.assessment_id
        LEFT JOIN public.student_profiles st ON st.user_id = a.student_id
        WHERE asm.status IN ('PUBLISHED', 'CLOSED')
          AND asm.include_in_global_leaderboard = true
          AND a.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
        GROUP BY a.student_id, COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate')
    )
    SELECT
        DENSE_RANK() OVER (
            ORDER BY
                sa.total_score DESC,
                sa.assessments_completed_count DESC,
                sa.total_correct_answers DESC,
                sa.cumulative_time_seconds ASC,
                sa.latest_attempt_completed_at ASC,
                sa.student_name ASC,
                sa.student_id ASC
        ) AS rank,
        sa.student_name,
        sa.total_score
    FROM student_aggregates sa
    ORDER BY rank ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_global_assessment_leaderboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_global_assessment_leaderboard() TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
