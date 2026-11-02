-- ============================================================================
-- EMERGENCY PRODUCTION HOTFIX: Leaderboard Server-Side Confidentiality & Score-Only Ranking
-- Date: 2026-11-02
-- Scope: public.get_assessment_leaderboard(UUID) & public.get_global_assessment_leaderboard()
-- Target Project: jngmmjbmimxpndpoloib (Production)
-- Security: Strict Server-Side Confidentiality (CLOSED, non-null end_time, clock >= end_time)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. INDIVIDUAL ASSESSMENT LEADERBOARD
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_assessment_leaderboard(UUID);

CREATE OR REPLACE FUNCTION public.get_assessment_leaderboard(p_assessment_id UUID)
RETURNS TABLE (
    rank BIGINT,
    is_tied BOOLEAN,
    student_name TEXT,
    score NUMERIC(8,2),
    question_score NUMERIC(8,2),
    eos_points NUMERIC(8,2),
    speed_bonus_score NUMERIC(8,2),
    strike_count INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
BEGIN
    SELECT id, status, end_time INTO v_asm
    FROM public.assessments
    WHERE id = p_assessment_id;

    IF v_asm.id IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Strict server-side confidentiality guard:
    -- Results and leaderboard remain confidential until status is CLOSED, end_time is NOT NULL, and deadline has elapsed.
    -- Trusted backend (service_role) may read, but anon and authenticated callers are strictly barred.
    IF (auth.role() IS DISTINCT FROM 'service_role') THEN
        IF v_asm.status IS DISTINCT FROM 'CLOSED' OR v_asm.end_time IS NULL OR clock_timestamp() < v_asm.end_time THEN
            RAISE EXCEPTION 'Assessment leaderboard remains confidential until the assessment is closed and the official deadline has elapsed'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        RANK() OVER (
            ORDER BY COALESCE(a.score, 0.00) DESC
        ) AS rank,
        ((COUNT(*) OVER (
            PARTITION BY COALESCE(a.score, 0.00)
        )) > 1) AS is_tied,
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
    ORDER BY 
        rank ASC,
        st.full_name ASC,
        a.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_leaderboard(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_leaderboard(UUID) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_assessment_leaderboard(UUID) IS
'Authoritative single-assessment competition leaderboard. Server-enforced confidentiality: available only after CLOSED and end_time reached. Ranks valid finished attempts (SUBMITTED, EXPIRED) strictly by Total Score DESC. Tie ordering is stable alphabetical.';


-- ----------------------------------------------------------------------------
-- 2. GLOBAL ASSESSMENT LEADERBOARD
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_global_assessment_leaderboard();

CREATE OR REPLACE FUNCTION public.get_global_assessment_leaderboard()
RETURNS TABLE (
    rank BIGINT,
    student_name TEXT,
    total_score NUMERIC(8,2)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN QUERY
    WITH student_aggregates AS (
        SELECT
            a.student_id,
            COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate') AS student_name,
            SUM(a.score) AS total_score
        FROM public.assessment_attempts a
        JOIN public.assessments asm ON asm.id = a.assessment_id
        LEFT JOIN public.student_profiles st ON st.user_id = a.student_id
        WHERE asm.status = 'CLOSED'
          AND asm.end_time IS NOT NULL
          AND clock_timestamp() >= asm.end_time
          AND asm.include_in_global_leaderboard = true
          AND a.status IN ('SUBMITTED', 'EXPIRED')
        GROUP BY a.student_id, COALESCE(NULLIF(trim(st.full_name), ''), 'Anonymous Candidate')
    )
    SELECT
        RANK() OVER (ORDER BY sa.total_score DESC) AS rank,
        sa.student_name,
        sa.total_score
    FROM student_aggregates sa
    ORDER BY rank ASC, sa.student_name ASC, sa.student_id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_global_assessment_leaderboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_global_assessment_leaderboard() TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_global_assessment_leaderboard() IS
'Authoritative global assessment leaderboard. Server-enforced confidentiality: aggregates strictly CLOSED assessments with past end_time. Ranks candidates strictly via RANK() OVER (ORDER BY total_score DESC). Excludes unfinalized or disqualified attempts. Stable alphabetical tie display.';

NOTIFY pgrst, 'reload schema';

COMMIT;
