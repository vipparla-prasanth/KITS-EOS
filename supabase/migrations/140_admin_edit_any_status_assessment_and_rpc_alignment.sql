-- ============================================================================
-- Migration: 140_admin_edit_any_status_assessment_and_rpc_alignment.sql
-- Description:
--   1. Replaces rigid DRAFT-only admin_update_assessment with an authoritative
--      function allowing administrators to edit assessments in ANY status
--      (DRAFT, PUBLISHED, CLOSED, ARCHIVED).
--   2. Protects candidate attempts already in progress or completed:
--      - Rejects modification of duration_minutes once attempts have commenced.
--      - Rejects modification of question/option randomization once attempts have commenced.
--      - Prevents setting closing deadline to the past while student attempts are currently in progress.
--      - Safely allows updating title, description, instructions, extended deadlines,
--        passing percentage, linked events, and audience eligibility.
--   3. Adds audience eligibility arguments (p_eligible_year, p_eligible_department,
--      p_eligible_section) directly to the authoritative RPC to eliminate duplicate
--      REST PATCH writes.
--   4. Refreshes the PostgREST schema cache.
-- ============================================================================

-- 1. Safely drop obsolete 13-argument signature from Migration 117
DROP FUNCTION IF EXISTS public.admin_update_assessment(
    UUID, TEXT, TEXT, TEXT, INT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, UUID, UUID
);

-- 2. Define authoritative 16-argument admin_update_assessment supporting all statuses
CREATE OR REPLACE FUNCTION public.admin_update_assessment(
    p_assessment_id UUID,
    p_title TEXT,
    p_description TEXT,
    p_instructions TEXT,
    p_duration_minutes INT,
    p_start_time TIMESTAMPTZ,
    p_end_time TIMESTAMPTZ,
    p_passing_percentage NUMERIC,
    p_include_in_global_leaderboard BOOLEAN,
    p_randomize_questions BOOLEAN,
    p_randomize_options BOOLEAN,
    p_event_id UUID DEFAULT NULL,
    p_sub_event_id UUID DEFAULT NULL,
    p_eligible_year TEXT DEFAULT NULL,
    p_eligible_department TEXT DEFAULT NULL,
    p_eligible_section TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
    v_attempts_count INT := 0;
    v_in_progress_count INT := 0;
    v_clean_title TEXT;
BEGIN
    -- 1. Administrative Authorization Check
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Access denied: administrative privileges required' USING ERRCODE = '42501';
    END IF;

    -- 2. Validate Assessment Existence
    SELECT * INTO v_asm 
    FROM public.assessments 
    WHERE id = p_assessment_id 
    FOR UPDATE;

    IF v_asm.id IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Core Field Validations
    v_clean_title := trim(COALESCE(p_title, ''));
    IF length(v_clean_title) = 0 THEN
        RAISE EXCEPTION 'Assessment title cannot be empty' USING ERRCODE = '22023';
    END IF;

    IF p_duration_minutes <= 0 THEN
        RAISE EXCEPTION 'Duration must be greater than 0 minutes' USING ERRCODE = '22023';
    END IF;

    IF p_end_time <= p_start_time THEN
        RAISE EXCEPTION 'Closing deadline must be strictly after the start window' USING ERRCODE = '22023';
    END IF;

    IF p_passing_percentage < 0 OR p_passing_percentage > 100 THEN
        RAISE EXCEPTION 'Passing percentage must be between 0 and 100' USING ERRCODE = '22023';
    END IF;

    -- 4. Check Existing Student Attempts
    SELECT 
        count(*),
        count(*) FILTER (WHERE status = 'IN_PROGRESS')
    INTO v_attempts_count, v_in_progress_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id;

    -- 5. Safeguard In-Progress and Completed Attempts
    IF v_attempts_count > 0 THEN
        -- Duration is immutable once attempts exist to prevent disrupting active attempt deadlines
        IF p_duration_minutes != v_asm.duration_minutes THEN
            RAISE EXCEPTION 'Assessment duration cannot be changed after student attempts have commenced' USING ERRCODE = '22023';
        END IF;

        -- Randomization layout is frozen once attempts exist to prevent option/question tearing
        IF p_randomize_questions != v_asm.randomize_questions THEN
            RAISE EXCEPTION 'Question randomization setting cannot be altered after student attempts have commenced' USING ERRCODE = '22023';
        END IF;

        IF p_randomize_options != v_asm.randomize_options THEN
            RAISE EXCEPTION 'Option randomization setting cannot be altered after student attempts have commenced' USING ERRCODE = '22023';
        END IF;

        -- End time cannot be set to the past while student attempts are currently active
        IF v_in_progress_count > 0 AND p_end_time < clock_timestamp() THEN
            RAISE EXCEPTION 'Cannot set assessment closing deadline to the past while student attempts are currently in progress' USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 6. Perform Authoritative Atomic Update
    UPDATE public.assessments
    SET title = v_clean_title,
        description = COALESCE(trim(p_description), ''),
        instructions = COALESCE(trim(p_instructions), ''),
        duration_minutes = p_duration_minutes,
        start_time = p_start_time,
        end_time = p_end_time,
        passing_percentage = p_passing_percentage,
        include_in_global_leaderboard = COALESCE(p_include_in_global_leaderboard, false),
        randomize_questions = COALESCE(p_randomize_questions, false),
        randomize_options = COALESCE(p_randomize_options, false),
        event_id = p_event_id,
        sub_event_id = p_sub_event_id,
        eligible_year = NULLIF(trim(p_eligible_year), ''),
        eligible_department = NULLIF(trim(p_eligible_department), ''),
        eligible_section = NULLIF(trim(p_eligible_section), ''),
        updated_at = clock_timestamp()
    WHERE id = p_assessment_id;

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Assessment settings updated successfully.',
        'assessment_id', p_assessment_id,
        'status', v_asm.status
    );
END;
$$;

-- 3. Explicit RBAC Grants
REVOKE ALL ON FUNCTION public.admin_update_assessment(
    UUID, TEXT, TEXT, TEXT, INT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, UUID, UUID, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_assessment(
    UUID, TEXT, TEXT, TEXT, INT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, UUID, UUID, TEXT, TEXT, TEXT
) TO authenticated, service_role;

-- 4. Reload PostgREST Schema Cache
NOTIFY pgrst, 'reload schema';
