-- ============================================================================
-- Migration: 156_assessment_remediation_worker_permissions_and_deadlines.sql
-- Description: Targeted Remediation for Assessment Worker, Permissions, and Deadlines
--
-- Core Remediations:
-- 1. COORDINATOR RPC PERMISSIONS:
--    Restores EXECUTE grant to 'anon' on functions supporting coordinator session token
--    authorization (get_assessment_live_host_snapshot, admin_get_question_response_details,
--    admin_get_student_assessment_report, get_assessment_report).
--    Internal cryptographic token verification via verify_assessment_coordinator_access
--    is strictly preserved; unauthenticated anonymous requests lacking valid tokens
--    are immediately rejected with error 42501. Answer confidentiality is strictly enforced.
--
-- 2. EXPIRY WORKER EXECUTION PATH & SECURITY:
--    Secures sweep_expired_assessment_attempts against unauthorized ordinary student
--    invocation by requiring postgres (SESSION_USER/CURRENT_USER), service_role, or allowlisted
--    administrator privileges.
--    Hooks the sweep into:
--      a) Scheduled worker via pg_cron (if available, running every minute).
--      b) Active live host telemetry polling in get_assessment_live_host_snapshot (5s fallback).
--      c) Pre-analytics generation in get_assessment_report.
--      d) Unified background execution in assessment_scheduled_expiry_worker.
--
-- 3. STANDARDIZED DEADLINE ENFORCEMENT:
--    Aligns all deadline comparisons across student_submit_attempt, student_autosave_answer,
--    student_start_or_resume_attempt, and sweep_expired_assessment_attempts to consistently
--    enforce the server-authoritative rule:
--      (server_time >= attempt.deadline) OR (server_time >= asm.end_time) OR (asm.status = 'CLOSED')
--
-- 4. SWEEP PERFORMANCE INDEX:
--    Adds targeted partial composite index on assessment_attempts(assessment_id, deadline ASC)
--    WHERE status = 'IN_PROGRESS' to eliminate table scans on large attempt volumes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TARGETED PARTIAL COMPOSITE INDEX FOR IN-PROGRESS ATTEMPTS SWEEP
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_assessment_attempts_in_progress_sweep
ON public.assessment_attempts (deadline ASC, assessment_id)
WHERE status = 'IN_PROGRESS';

-- ----------------------------------------------------------------------------
-- 2. SECURE & STANDARDIZE sweep_expired_assessment_attempts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sweep_expired_assessment_attempts(p_assessment_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_attempt RECORD;
    v_processed INT := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_role TEXT := COALESCE(auth.role(), '');
BEGIN
    -- Security verification: Only internal postgres session (pg_cron/internal caller),
    -- service_role, or active allowlisted administrator may invoke the sweep.
    -- Ordinary students are strictly forbidden.
    IF CURRENT_USER != 'postgres' AND SESSION_USER != 'postgres' AND v_role != 'service_role' THEN
        IF NOT public.is_admin() THEN
            RAISE EXCEPTION 'Access denied: sweep_expired_assessment_attempts requires administrator privileges or service_role execution.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Controlled non-blocking batch sweep (ordered by earliest deadline)
    FOR v_attempt IN
        SELECT a.id
        FROM public.assessment_attempts a
        JOIN public.assessments asm ON asm.id = a.assessment_id
        WHERE a.status = 'IN_PROGRESS'
          AND (p_assessment_id IS NULL OR a.assessment_id = p_assessment_id)
          AND (
              (a.deadline IS NOT NULL AND v_now >= a.deadline)
              OR (asm.end_time IS NOT NULL AND v_now >= asm.end_time)
              OR (asm.status = 'CLOSED')
          )
        ORDER BY a.deadline ASC
        LIMIT 100
        FOR UPDATE OF a SKIP LOCKED
    LOOP
        PERFORM public.internal_finalize_attempt(v_attempt.id, 'EXPIRED', 'Server-authoritative sweep of expired attempt');
        v_processed := v_processed + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'expired_count', v_processed,
        'swept_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.sweep_expired_assessment_attempts(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_expired_assessment_attempts(UUID) TO service_role, postgres;

COMMENT ON FUNCTION public.sweep_expired_assessment_attempts(UUID) IS
'Server-authoritative batch sweep of expired assessment attempts. Secured against ordinary student invocation. Uses non-blocking FOR UPDATE SKIP LOCKED.';

-- ----------------------------------------------------------------------------
-- 3. STANDARDIZE student_submit_attempt WITH >= DEADLINE ENFORCEMENT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_submit_attempt(p_attempt_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_attempt RECORD;
    v_asm RECORD;
    v_student_name TEXT := 'Candidate';
    v_finalize_res JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_target_status TEXT;
    v_reason TEXT;
BEGIN
    -- 1. Lock attempt row for serial submission
    SELECT * INTO v_attempt FROM public.assessment_attempts WHERE id = p_attempt_id FOR UPDATE;
    IF v_attempt IS NULL THEN
        RAISE EXCEPTION 'Attempt not found' USING ERRCODE = 'P0002';
    END IF;

    -- 2. Authorization check
    IF v_attempt.student_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Access denied: attempt does not belong to the calling student' USING ERRCODE = '42501';
    END IF;

    -- 3. Idempotent early-return for already finalized attempts
    IF v_attempt.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_submitted', true,
            'status', v_attempt.status,
            'score', v_attempt.score,
            'question_score', v_attempt.question_score,
            'eos_points', 0.00,
            'speed_bonus_score', 0.00,
            'finalized_at', v_attempt.updated_at
        );
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 4. Server-authoritative deadline evaluation (Consistent >= boundary)
    IF (v_attempt.deadline IS NOT NULL AND v_now >= v_attempt.deadline)
       OR (v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
       OR (v_asm.status = 'CLOSED') THEN
        v_target_status := 'EXPIRED';
        v_reason := 'Assessment deadline elapsed prior to submission';
    ELSE
        v_target_status := 'SUBMITTED';
        v_reason := 'Student submitted assessment manually';
    END IF;

    -- 5. Atomic finalization
    v_finalize_res := public.internal_finalize_attempt(v_attempt.id, v_target_status, v_reason);

    SELECT full_name INTO v_student_name FROM public.student_profiles WHERE user_id = v_attempt.student_id;

    -- 6. Live Telemetry Event
    INSERT INTO public.assessment_live_events (
        assessment_id,
        event_type,
        payload
    ) VALUES (
        v_attempt.assessment_id,
        CASE WHEN v_target_status = 'EXPIRED' THEN 'ATTEMPT_EXPIRED' ELSE 'ATTEMPT_SUBMITTED' END,
        jsonb_build_object(
            'attempt_id', v_attempt.id,
            'student_id', v_attempt.student_id,
            'student_name', COALESCE(v_student_name, 'Candidate'),
            'score', COALESCE((v_finalize_res->>'final_score')::numeric, 0.00),
            'status', v_target_status,
            'submitted_at', v_now
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'status', v_target_status,
        'score', COALESCE((v_finalize_res->>'final_score')::numeric, 0.00),
        'question_score', COALESCE((v_finalize_res->>'final_score')::numeric, 0.00),
        'correct_count', COALESCE((v_finalize_res->>'correct_count')::int, 0),
        'finalized_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_submit_attempt(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_submit_attempt(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. STANDARDIZE student_autosave_answer WITH >= DEADLINE ENFORCEMENT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_autosave_answer(
    p_attempt_id UUID,
    p_question_id UUID,
    p_selected_option_id UUID DEFAULT NULL,
    p_selected_boolean BOOLEAN DEFAULT NULL,
    p_client_revision BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_attempt RECORD;
    v_asm RECORD;
    v_q RECORD;
    v_existing RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_correct BOOLEAN := false;
    v_points_awarded NUMERIC(8,2) := 0.00;
    v_response_time_seconds NUMERIC(8,2) := 0.00;
    v_target_revision BIGINT;
    v_finalize_res JSONB;
    v_total_q_score NUMERIC(8,2) := 0.00;
    v_total_resp_time NUMERIC(8,2) := 0.00;
    v_correct_count INT := 0;
    v_answered_count INT := 0;
BEGIN
    -- 1. Validate & Lock Attempt Record
    SELECT * INTO v_attempt
    FROM public.assessment_attempts
    WHERE id = p_attempt_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Attempt not found' USING ERRCODE = 'P0002';
    END IF;

    -- Student ownership or service role check
    IF auth.role() != 'service_role' AND v_attempt.student_id != auth.uid() THEN
        RAISE EXCEPTION 'Access denied: attempt does not belong to the current authenticated student'
            USING ERRCODE = '42501';
    END IF;

    IF v_attempt.status != 'IN_PROGRESS' THEN
        RETURN jsonb_build_object(
            'success', false,
            'status', v_attempt.status,
            'message', 'Attempt is not in progress (current status: ' || v_attempt.status || ')'
        );
    END IF;

    -- 2. Enforce Hard Overall Assessment Expiry Boundary (Consistent >= boundary)
    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    IF (v_attempt.deadline IS NOT NULL AND v_now >= v_attempt.deadline)
       OR (v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
       OR (v_asm.status = 'CLOSED') THEN
        v_finalize_res := public.internal_finalize_attempt(v_attempt.id, 'EXPIRED', 'Autosave at or after overall deadline elapsed');
        RETURN jsonb_build_object('success', false, 'status', 'EXPIRED', 'message', 'Assessment deadline elapsed');
    END IF;

    -- 3. Validate Question Belongs to Assessment
    SELECT * INTO v_q
    FROM public.assessment_questions
    WHERE id = p_question_id AND assessment_id = v_attempt.assessment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Question not found or does not belong to this assessment'
            USING ERRCODE = 'P0002';
    END IF;

    -- 4. Evaluate Answer Correctness
    IF v_q.question_type = 'MCQ' THEN
        IF p_selected_option_id IS NOT NULL THEN
            SELECT EXISTS (
                SELECT 1 FROM public.assessment_question_keys
                WHERE question_id = p_question_id AND option_id = p_selected_option_id
            ) INTO v_is_correct;
        END IF;
    ELSIF v_q.question_type = 'TRUE_FALSE' THEN
        IF p_selected_boolean IS NOT NULL THEN
            SELECT EXISTS (
                SELECT 1 FROM public.assessment_question_keys
                WHERE question_id = p_question_id AND correct_boolean = p_selected_boolean
            ) INTO v_is_correct;
        END IF;
    END IF;

    IF v_is_correct IS TRUE THEN
        v_points_awarded := v_q.points;
    ELSE
        v_points_awarded := 0.00;
    END IF;

    -- Calculate response time elapsed since attempt start
    IF v_attempt.started_at IS NOT NULL THEN
        v_response_time_seconds := GREATEST(0.00, round(EXTRACT(EPOCH FROM (v_now - v_attempt.started_at))::numeric, 2));
    END IF;

    -- 5. Atomic Upsert with Revision Tracking
    SELECT * INTO v_existing
    FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id AND question_id = p_question_id
    FOR UPDATE;

    IF FOUND THEN
        IF p_client_revision IS NOT NULL THEN
            IF p_client_revision <= COALESCE(v_existing.client_revision, 0) THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'status', 'REVISION_CONFLICT',
                    'message', 'Stale revision rejected',
                    'server_revision', v_existing.client_revision
                );
            END IF;
            v_target_revision := p_client_revision;
        ELSE
            IF v_existing.selected_option_id IS NOT DISTINCT FROM p_selected_option_id
               AND v_existing.selected_boolean IS NOT DISTINCT FROM p_selected_boolean THEN
                RETURN jsonb_build_object(
                    'success', true,
                    'status', 'NO_OP',
                    'message', 'Answer identical to current state',
                    'revision', v_existing.client_revision
                );
            END IF;
            v_target_revision := COALESCE(v_existing.client_revision, 0) + 1;
        END IF;

        UPDATE public.assessment_attempt_answers
        SET selected_option_id = p_selected_option_id,
            selected_boolean = p_selected_boolean,
            is_correct = v_is_correct,
            points_awarded = v_points_awarded,
            eos_points = 0.00,
            response_time_seconds = v_response_time_seconds,
            answered_at = v_now,
            client_revision = v_target_revision
        WHERE id = v_existing.id;
    ELSE
        v_target_revision := COALESCE(p_client_revision, 1);
        INSERT INTO public.assessment_attempt_answers (
            attempt_id, question_id, selected_option_id, selected_boolean,
            is_correct, points_awarded, eos_points, response_time_seconds, answered_at, client_revision
        ) VALUES (
            p_attempt_id, p_question_id, p_selected_option_id, p_selected_boolean,
            v_is_correct, v_points_awarded, 0.00, v_response_time_seconds, v_now, v_target_revision
        );
    END IF;

    -- 6. Update Aggregates on Assessment Attempt
    SELECT 
        COALESCE(SUM(points_awarded), 0.00),
        COALESCE(SUM(response_time_seconds), 0.00),
        COUNT(*) FILTER (WHERE is_correct = true),
        COUNT(*)
    INTO v_total_q_score, v_total_resp_time, v_correct_count, v_answered_count
    FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id;

    UPDATE public.assessment_attempts
    SET score = v_total_q_score,
        question_score = v_total_q_score,
        eos_points = 0.00,
        speed_bonus_score = 0.00,
        total_response_time_seconds = v_total_resp_time,
        correct_answers_count = v_correct_count,
        updated_at = v_now
    WHERE id = p_attempt_id;

    RETURN jsonb_build_object(
        'success', true,
        'revision', v_target_revision,
        'status', 'IN_PROGRESS',
        'is_correct', v_is_correct,
        'points_awarded', v_points_awarded,
        'total_score', v_total_q_score,
        'answered_count', v_answered_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. STANDARDIZE student_start_or_resume_attempt WITH >= DEADLINE ENFORCEMENT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_start_or_resume_attempt(p_assessment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_asm RECORD;
    v_existing RECORD;
    v_user_rec RECORD;
    v_profile RECORD;
    v_student_name TEXT := 'Candidate';
    v_calculated_deadline TIMESTAMPTZ;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_new_id UUID;
    v_q_order UUID[];
    v_opt_orders JSONB;
    v_normalized_profile_year TEXT;
    v_normalized_asm_year TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    -- Verify student active
    SELECT status, role INTO v_user_rec FROM public.users WHERE id = v_uid;
    IF v_user_rec IS NULL OR v_user_rec.status != 'ACTIVE' THEN
        RAISE EXCEPTION 'Account is not active or eligible to take assessments' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_profile
    FROM public.student_profiles 
    WHERE user_id = v_uid;

    IF v_profile IS NOT NULL AND v_profile.account_status IS NOT NULL AND v_profile.account_status != 'ACTIVE' THEN
        RAISE EXCEPTION 'Student account is suspended and cannot take assessments' USING ERRCODE = '42501';
    END IF;

    v_student_name := COALESCE(NULLIF(trim(v_profile.full_name), ''), 'Candidate');

    -- Verify Assessment Exists
    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_asm.is_deleted OR v_asm.status = 'ARCHIVED' OR v_asm.status = 'DRAFT' THEN
        RAISE EXCEPTION 'Assessment is not currently published or available' USING ERRCODE = '22023';
    END IF;

    -- Check existing attempt: If attempt already exists, RESUME regardless of future eligibility changes!
    SELECT * INTO v_existing 
    FROM public.assessment_attempts 
    WHERE assessment_id = p_assessment_id AND student_id = v_uid;

    IF v_existing IS NOT NULL THEN
        IF v_existing.status = 'IN_PROGRESS' AND (
            (v_existing.deadline IS NOT NULL AND v_now >= v_existing.deadline)
            OR (v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
            OR (v_asm.status = 'CLOSED')
        ) THEN
            PERFORM public.internal_finalize_attempt(v_existing.id, 'EXPIRED', 'Deadline elapsed during resume check');
            SELECT * INTO v_existing FROM public.assessment_attempts WHERE id = v_existing.id;
        ELSIF v_existing.status = 'IN_PROGRESS' THEN
            INSERT INTO public.assessment_live_events (
                assessment_id, student_id, student_name, event_type, question_context
            ) VALUES (
                p_assessment_id, v_uid, COALESCE(v_student_name, 'Candidate'), 'ATTEMPT_RESUMED', 'Candidate resumed session'
            );
        END IF;

        RETURN jsonb_build_object(
            'success', true,
            'is_resumed', true,
            'attempt_id', v_existing.id,
            'status', v_existing.status,
            'deadline', v_existing.deadline,
            'score', v_existing.score,
            'strike_count', v_existing.strike_count,
            'question_order', v_existing.question_order,
            'option_orders', v_existing.option_orders,
            'revision_number', COALESCE(v_existing.revision_number, 1)
        );
    END IF;

    -- NEW ATTEMPT CREATION: STRICT AUDIENCE ELIGIBILITY ENFORCEMENT
    IF v_asm.status != 'PUBLISHED' THEN
        RAISE EXCEPTION 'Assessment is not currently published or available' USING ERRCODE = '22023';
    END IF;

    IF v_now < v_asm.start_time THEN
        RAISE EXCEPTION 'Assessment window has not opened yet' USING ERRCODE = '22023';
    END IF;

    IF v_now >= v_asm.end_time THEN
        RAISE EXCEPTION 'Assessment window has already closed' USING ERRCODE = '22023';
    END IF;

    -- 1. Year Eligibility Check
    IF v_asm.eligible_year IS NOT NULL AND length(trim(v_asm.eligible_year)) > 0 THEN
        IF v_profile IS NULL OR v_profile.year_of_study IS NULL THEN
            RAISE EXCEPTION 'Ineligible: Student profile missing academic year.' USING ERRCODE = '42501';
        END IF;

        v_normalized_asm_year := CASE 
            WHEN v_asm.eligible_year IN ('1', '1st Year') THEN '1'
            WHEN v_asm.eligible_year IN ('2', '2nd Year') THEN '2'
            WHEN v_asm.eligible_year IN ('3', '3rd Year') THEN '3'
            WHEN v_asm.eligible_year IN ('4', '4th Year') THEN '4'
            ELSE trim(v_asm.eligible_year)
        END;

        v_normalized_profile_year := v_profile.year_of_study::text;

        IF v_normalized_asm_year != v_normalized_profile_year THEN
            RAISE EXCEPTION 'Ineligible: This assessment is restricted to % students (your profile indicates Year %).',
                v_asm.eligible_year, v_profile.year_of_study USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 2. Department Eligibility Check
    IF v_asm.eligible_department IS NOT NULL 
       AND length(trim(v_asm.eligible_department)) > 0 
       AND upper(trim(v_asm.eligible_department)) NOT IN ('ALL', 'ALL DEPARTMENTS') 
    THEN
        IF v_profile IS NULL OR v_profile.department IS NULL OR length(trim(v_profile.department)) = 0 THEN
            RAISE EXCEPTION 'Ineligible: Student profile missing department.' USING ERRCODE = '42501';
        END IF;

        IF lower(trim(v_profile.department)) != lower(trim(v_asm.eligible_department)) THEN
            RAISE EXCEPTION 'Ineligible: This assessment is restricted to the % department.',
                v_asm.eligible_department USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 3. Section Eligibility Check
    IF v_asm.eligible_section IS NOT NULL 
       AND length(trim(v_asm.eligible_section)) > 0 
       AND upper(trim(v_asm.eligible_section)) NOT IN ('ALL', 'ALL SECTIONS') 
    THEN
        IF v_profile IS NULL OR v_profile.section IS NULL OR length(trim(v_profile.section)) = 0 THEN
            RAISE EXCEPTION 'Ineligible: Student profile missing assigned section.' USING ERRCODE = '42501';
        END IF;

        IF upper(trim(v_profile.section)) != upper(trim(v_asm.eligible_section)) 
           AND upper(trim(v_profile.section)) != upper(replace(trim(v_asm.eligible_section), 'Section ', '')) 
        THEN
            RAISE EXCEPTION 'Ineligible: This assessment is restricted to %.',
                v_asm.eligible_section USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Calculate deadline: LEAST(now + duration, end_time)
    v_calculated_deadline := LEAST(v_now + (v_asm.duration_minutes * interval '1 minute'), v_asm.end_time);

    -- Question randomization selecting strictly ACTIVE questions
    IF v_asm.randomize_questions THEN
        SELECT array_agg(id ORDER BY random()) INTO v_q_order
        FROM public.assessment_questions
        WHERE assessment_id = p_assessment_id AND is_active_for_assessment = true;
    ELSE
        SELECT array_agg(id ORDER BY sort_order ASC, created_at ASC) INTO v_q_order
        FROM public.assessment_questions
        WHERE assessment_id = p_assessment_id AND is_active_for_assessment = true;
    END IF;

    IF v_q_order IS NULL OR array_length(v_q_order, 1) = 0 THEN
        RAISE EXCEPTION 'Assessment has no published questions available' USING ERRCODE = '22023';
    END IF;

    IF v_asm.randomize_options THEN
        SELECT jsonb_object_agg(q_id, opt_arr) INTO v_opt_orders
        FROM (
            SELECT question_id AS q_id, jsonb_agg(id ORDER BY random()) AS opt_arr
            FROM public.assessment_question_options
            WHERE question_id = ANY(v_q_order)
            GROUP BY question_id
        ) sub;
    ELSE
        v_opt_orders := '{}'::jsonb;
    END IF;

    v_new_id := gen_random_uuid();

    INSERT INTO public.assessment_attempts (
        id, assessment_id, student_id, status, started_at, deadline,
        strike_count, score, question_score, eos_points, speed_bonus_score,
        question_order, option_orders, revision_number
    ) VALUES (
        v_new_id, p_assessment_id, v_uid, 'IN_PROGRESS', v_now, v_calculated_deadline,
        0, 0.00, 0.00, 0.00, 0.00,
        v_q_order, v_opt_orders, COALESCE(v_asm.current_revision_number, 1)
    );

    INSERT INTO public.assessment_live_events (
        assessment_id, student_id, student_name, event_type, question_context
    ) VALUES (
        p_assessment_id, v_uid, v_student_name, 'ATTEMPT_STARTED', 'Candidate started examination'
    );

    RETURN jsonb_build_object(
        'success', true,
        'is_resumed', false,
        'attempt_id', v_new_id,
        'status', 'IN_PROGRESS',
        'deadline', v_calculated_deadline,
        'score', 0.00,
        'strike_count', 0,
        'question_order', v_q_order,
        'option_orders', v_opt_orders,
        'revision_number', COALESCE(v_asm.current_revision_number, 1)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_start_or_resume_attempt(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_start_or_resume_attempt(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. RESTORE COORDINATOR PERMISSIONS ON get_assessment_live_host_snapshot
--    Includes automatic sweep trigger on live host polling.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_assessment_live_host_snapshot(
    p_assessment_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_started_count INT;
    v_in_progress_count INT;
    v_submitted_count INT;
    v_expired_count INT;
    v_terminated_count INT;
    v_eligible_count INT := 0;
    v_completion_rate NUMERIC(5,2) := 0.00;
    v_participants JSONB;
    v_question_progress JSONB;
    v_scoreboard JSONB := '[]'::jsonb;
    v_recent_events JSONB;
BEGIN
    -- 1. Authorization: Coordinator token or active admin / service_role
    v_caller_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    -- 2. Assessment Master Record
    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Auto-sweep expired attempts for this assessment (non-blocking fallback for abandoned attempts)
    PERFORM public.sweep_expired_assessment_attempts(p_assessment_id);

    -- 4. Strict Answer-Release & Confidentiality Evaluation (DEF-03: No admin bypass)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 5. Overview Counts
    SELECT count(*) INTO v_started_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id;

    SELECT count(*) INTO v_in_progress_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status = 'IN_PROGRESS';

    SELECT count(*) INTO v_submitted_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status = 'SUBMITTED';

    SELECT count(*) INTO v_expired_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status = 'EXPIRED';

    SELECT count(*) INTO v_terminated_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status = 'TERMINATED';

    -- Eligible candidate count
    IF v_asm.sub_event_id IS NOT NULL THEN
        SELECT count(*) INTO v_eligible_count
        FROM public.registrations
        WHERE sub_event_id = v_asm.sub_event_id AND status = 'CONFIRMED';
    ELSE
        SELECT count(*) INTO v_eligible_count
        FROM public.student_profiles sp
        JOIN public.users u ON u.id = sp.user_id
        WHERE u.role = 'STUDENT' 
          AND u.status = 'ACTIVE'
          AND (v_asm.eligible_year IS NULL OR sp.year_of_study::text = CASE 
                WHEN v_asm.eligible_year IN ('1', '1st Year') THEN '1'
                WHEN v_asm.eligible_year IN ('2', '2nd Year') THEN '2'
                WHEN v_asm.eligible_year IN ('3', '3rd Year') THEN '3'
                WHEN v_asm.eligible_year IN ('4', '4th Year') THEN '4'
                ELSE trim(v_asm.eligible_year)
              END)
          AND (v_asm.eligible_department IS NULL OR upper(trim(v_asm.eligible_department)) IN ('ALL', 'ALL DEPARTMENTS') OR lower(trim(sp.department)) = lower(trim(v_asm.eligible_department)))
          AND (v_asm.eligible_section IS NULL OR upper(trim(v_asm.eligible_section)) IN ('ALL', 'ALL SECTIONS') OR upper(trim(COALESCE(sp.section, ''))) = upper(trim(v_asm.eligible_section)));
    END IF;

    IF v_started_count > 0 THEN
        v_completion_rate := round((v_submitted_count * 100.0 / v_started_count), 1);
    ELSE
        v_completion_rate := 0.0;
    END IF;

    -- 6. Live Participants Telemetry (Operational data preserved; confidential scores/ranks withheld before release)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', att.id,
            'student_id', att.student_id,
            'student_name', COALESCE(sp.full_name, 'Candidate ' || substr(att.student_id::text, 1, 8)),
            'roll_number', sp.roll_number,
            'department', sp.department,
            'college', sp.college,
            'status', att.status,
            'started_at', att.started_at,
            'deadline', att.deadline,
            'submitted_at', att.submitted_at,
            'elapsed_seconds', CASE 
                WHEN att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') AND att.submitted_at IS NOT NULL
                    THEN GREATEST(0, round(extract(epoch from (att.submitted_at - att.started_at))))
                ELSE GREATEST(0, round(extract(epoch from (v_now - att.started_at))))
            END,
            'strike_count', COALESCE(att.strike_count, 0),
            'answered_count', (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                WHERE ans.attempt_id = att.id 
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ),
            'total_questions', v_asm.total_questions_count,
            'score', CASE WHEN v_is_released AND att.status IN ('SUBMITTED', 'EXPIRED') THEN att.score ELSE NULL END,
            'question_score', CASE WHEN v_is_released AND att.status IN ('SUBMITTED', 'EXPIRED') THEN att.question_score ELSE NULL END,
            'rank', CASE 
                WHEN v_is_released AND att.status IN ('SUBMITTED', 'EXPIRED') 
                THEN RANK() OVER (
                    PARTITION BY CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END 
                    ORDER BY COALESCE(att.score, 0.00) DESC
                ) 
                ELSE NULL 
            END
        ) ORDER BY att.started_at DESC
    ), '[]'::jsonb)
    INTO v_participants
    FROM public.assessment_attempts att
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    WHERE att.assessment_id = p_assessment_id;

    -- 7. Question-Level Progress & Difficulty Analytics (Confidential until release)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q_stat.id,
            'question_text', q_stat.question_text,
            'question_type', q_stat.question_type,
            'sort_order', q_stat.sort_order,
            'points', q_stat.points,
            'answered_count', q_stat.answered_count,
            'total_attempts', v_started_count,
            'participation_pct', CASE WHEN v_started_count > 0 THEN round((q_stat.answered_count * 100.0) / v_started_count, 1) ELSE 0 END,
            'correct_count', CASE WHEN v_is_released THEN q_stat.correct_count ELSE NULL END,
            'accuracy_pct', CASE WHEN v_is_released AND q_stat.answered_count > 0 THEN round((q_stat.correct_count * 100.0) / q_stat.answered_count, 1) ELSE NULL END,
            'difficulty', CASE 
                WHEN NOT v_is_released THEN NULL
                WHEN q_stat.answered_count = 0 THEN 'PENDING'
                WHEN (q_stat.correct_count * 100.0 / q_stat.answered_count) < 30.0 THEN 'HARD'
                WHEN (q_stat.correct_count * 100.0 / q_stat.answered_count) < 70.0 THEN 'MEDIUM'
                ELSE 'EASY'
            END,
            'options_distribution', CASE WHEN v_is_released THEN (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'option_id', opt.id,
                        'option_text', opt.option_text,
                        'selection_count', count(ans.id),
                        'is_correct', EXISTS (
                            SELECT 1 FROM public.assessment_question_keys k
                            WHERE k.question_id = q_stat.id AND k.option_id = opt.id
                        )
                    ) ORDER BY opt.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options opt
                LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q_stat.id AND ans.selected_option_id = opt.id
                WHERE opt.question_id = q_stat.id
            ) ELSE '[]'::jsonb END
        ) ORDER BY q_stat.sort_order ASC
    ), '[]'::jsonb)
    INTO v_question_progress
    FROM (
        SELECT 
            q.id,
            q.question_text,
            q.question_type,
            q.sort_order,
            q.points,
            count(ans.id) as answered_count,
            count(ans.id) FILTER (WHERE ans.is_correct = true) as correct_count
        FROM public.assessment_questions q
        LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q.id 
             AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
        WHERE q.assessment_id = p_assessment_id AND q.is_active_for_assessment = true
        GROUP BY q.id, q.question_text, q.question_type, q.sort_order, q.points
    ) q_stat;

    -- 8. Scoreboard: Competition Ranking by Total Score (Only when released)
    IF v_is_released THEN
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'attempt_id', sb.attempt_id,
                'rank', sb.computed_rank,
                'is_tied', sb.is_tied,
                'student_name', sb.student_name,
                'score', sb.score,
                'question_score', sb.question_score,
                'eos_points', 0.00,
                'status', sb.status,
                'submitted_at', sb.submitted_at
            ) ORDER BY sb.computed_rank ASC, sb.student_name ASC, sb.attempt_id ASC
        ), '[]'::jsonb)
        INTO v_scoreboard
        FROM (
            SELECT 
                att.id as attempt_id,
                RANK() OVER (
                    ORDER BY COALESCE(att.score, 0.00) DESC
                ) as computed_rank,
                ((count(*) over (
                    partition by COALESCE(att.score, 0.00)
                )) > 1) as is_tied,
                COALESCE(sp.full_name, 'Candidate ' || substr(att.student_id::text, 1, 8)) as student_name,
                att.score,
                att.question_score,
                att.status,
                att.submitted_at
            FROM public.assessment_attempts att
            LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
            WHERE att.assessment_id = p_assessment_id
              AND att.status IN ('SUBMITTED', 'EXPIRED')
        ) sb;
    END IF;

    -- 9. Recent Live Events
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', l.id,
            'event_type', l.event_type,
            'payload', l.payload,
            'created_at', l.created_at
        ) ORDER BY l.created_at DESC
    ), '[]'::jsonb)
    INTO v_recent_events
    FROM (
        SELECT id, event_type, payload, created_at
        FROM public.assessment_live_events
        WHERE assessment_id = p_assessment_id
        ORDER BY created_at DESC
        LIMIT 25
    ) l;

    RETURN jsonb_build_object(
        'success', true,
        'assessment', jsonb_build_object(
            'id', v_asm.id,
            'title', v_asm.title,
            'status', v_asm.status,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'duration_minutes', v_asm.duration_minutes,
            'total_questions_count', v_asm.total_questions_count
        ),
        'overview', jsonb_build_object(
            'eligible_count', v_eligible_count,
            'started_count', v_started_count,
            'in_progress_count', v_in_progress_count,
            'submitted_count', v_submitted_count,
            'expired_count', v_expired_count,
            'terminated_count', v_terminated_count,
            'completion_rate', v_completion_rate,
            'answers_released', v_is_released
        ),
        'participants', v_participants,
        'question_progress', v_question_progress,
        'scoreboard', v_scoreboard,
        'recent_events', v_recent_events
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. RESTORE COORDINATOR PERMISSIONS ON admin_get_question_response_details
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_question_response_details(
    p_assessment_id UUID,
    p_question_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_asm RECORD;
    v_q RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_correct_answer_text TEXT := '';
    v_correct_responses JSONB := '[]'::jsonb;
    v_wrong_responses JSONB := '[]'::jsonb;
    v_skipped_responses JSONB := '[]'::jsonb;
BEGIN
    v_caller_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Strict Answer-Release & Confidentiality (DEF-03: No admin bypass)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    IF NOT v_is_released THEN
        RAISE EXCEPTION 'Question response details remain confidential until the assessment is closed and the official deadline has elapsed'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_q FROM public.assessment_questions WHERE id = p_question_id AND assessment_id = p_assessment_id;
    IF v_q IS NULL THEN
        RAISE EXCEPTION 'Question not found' USING ERRCODE = 'P0002';
    END IF;

    -- Correct answer preview string
    IF v_q.question_type = 'TRUE_FALSE' THEN
        SELECT CASE WHEN correct_boolean IS TRUE THEN 'True' ELSE 'False' END
        INTO v_correct_answer_text
        FROM public.assessment_question_keys
        WHERE question_id = p_question_id;
    ELSE
        SELECT string_agg(opt.option_text, ', ' ORDER BY opt.sort_order ASC)
        INTO v_correct_answer_text
        FROM public.assessment_question_options opt
        JOIN public.assessment_question_keys k ON k.option_id = opt.id
        WHERE opt.question_id = p_question_id;
    END IF;

    -- Correct Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', CASE 
                WHEN v_q.question_type = 'TRUE_FALSE' THEN (CASE WHEN ans.selected_boolean IS TRUE THEN 'True' ELSE 'False' END)
                ELSE COALESCE(opt.option_text, 'Selected')
            END,
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', ans.points_awarded
        ) ORDER BY sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_correct_responses
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id 
      AND att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND ans.is_correct = true;

    -- Wrong Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', CASE 
                WHEN v_q.question_type = 'TRUE_FALSE' THEN (CASE WHEN ans.selected_boolean IS TRUE THEN 'True' ELSE 'False' END)
                ELSE COALESCE(opt.option_text, 'Selected')
            END,
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', ans.points_awarded
        ) ORDER BY sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_wrong_responses
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id 
      AND att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND ans.is_correct = false;

    -- Skipped Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', 'Skipped / Unanswered',
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', 0.00
        ) ORDER BY sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_skipped_responses
    FROM public.assessment_attempts att
    JOIN public.student_profiles sp ON sp.user_id = att.student_id
    WHERE att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND NOT EXISTS (
          SELECT 1 FROM public.assessment_attempt_answers ans 
          WHERE ans.attempt_id = att.id 
            AND ans.question_id = p_question_id 
            AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
      );

    RETURN jsonb_build_object(
        'success', true,
        'question_id', p_question_id,
        'question_text', v_q.question_text,
        'question_type', v_q.question_type,
        'points', v_q.points,
        'correct_answer_text', v_correct_answer_text,
        'correct_responses', v_correct_responses,
        'wrong_responses', v_wrong_responses,
        'skipped_responses', v_skipped_responses
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. RESTORE COORDINATOR PERMISSIONS ON admin_get_student_assessment_report
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_student_assessment_report(
    p_attempt_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_att RECORD;
    v_asm RECORD;
    v_sp RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_total_points NUMERIC(8,2) := 0.00;
    v_rank BIGINT := NULL;
    v_is_tied BOOLEAN := false;
    v_breakdown JSONB;
BEGIN
    SELECT * INTO v_att FROM public.assessment_attempts WHERE id = p_attempt_id;
    IF v_att IS NULL THEN
        RAISE EXCEPTION 'Attempt not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = v_att.assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    v_caller_id := public.verify_assessment_coordinator_access(v_asm.id, p_coordinator_token);

    -- Strict Confidentiality: Apply release condition consistently to all human roles (DEF-03)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    IF NOT v_is_released THEN
        RAISE EXCEPTION 'Student assessment reports remain confidential until the assessment is closed and the official deadline has elapsed'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_sp FROM public.student_profiles WHERE user_id = v_att.student_id;
    SELECT COALESCE(sum(points), 0.00) INTO v_total_points FROM public.assessment_questions WHERE assessment_id = v_asm.id;

    -- Only rank valid competitors (SUBMITTED, EXPIRED). TERMINATED attempts remain unranked.
    IF v_att.status IN ('SUBMITTED', 'EXPIRED') THEN
        SELECT 
            r.computed_rank,
            r.is_tied
        INTO v_rank, v_is_tied
        FROM (
            SELECT 
                a.id,
                RANK() OVER (ORDER BY COALESCE(a.score, 0.00) DESC) as computed_rank,
                ((count(*) over (partition by COALESCE(a.score, 0.00))) > 1) as is_tied
            FROM public.assessment_attempts a
            WHERE a.assessment_id = v_asm.id
              AND a.status IN ('SUBMITTED', 'EXPIRED')
        ) r
        WHERE r.id = p_attempt_id;
    END IF;

    -- Per-question detailed responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q.id,
            'question_text', q.question_text,
            'question_type', q.question_type,
            'points', q.points,
            'marks_awarded', COALESCE(ans.points_awarded, 0.00),
            'is_correct', COALESCE(ans.is_correct, false),
            'is_skipped', (ans.id IS NULL OR (ans.selected_option_id IS NULL AND ans.selected_boolean IS NULL)),
            'selected_answer_text', CASE 
                WHEN ans.selected_boolean IS NOT NULL THEN (CASE WHEN ans.selected_boolean IS TRUE THEN 'True' ELSE 'False' END)
                WHEN opt.option_text IS NOT NULL THEN opt.option_text
                ELSE 'Not Answered'
            END,
            'correct_answer_text', CASE
                WHEN q.question_type = 'TRUE_FALSE' THEN (
                    SELECT CASE WHEN correct_boolean IS TRUE THEN 'True' ELSE 'False' END
                    FROM public.assessment_question_keys WHERE question_id = q.id
                )
                ELSE (
                    SELECT string_agg(k_opt.option_text, ', ' ORDER BY k_opt.sort_order ASC)
                    FROM public.assessment_question_options k_opt
                    JOIN public.assessment_question_keys k ON k.option_id = k_opt.id
                    WHERE k_opt.question_id = q.id
                )
            END,
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'option_text', o.option_text,
                        'is_correct', EXISTS (
                            SELECT 1 FROM public.assessment_question_keys k
                            WHERE k.question_id = q.id AND k.option_id = o.id
                        )
                    ) ORDER BY o.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY q.sort_order ASC
    ), '[]'::jsonb)
    INTO v_breakdown
    FROM public.assessment_questions q
    LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q.id AND ans.attempt_id = p_attempt_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE q.assessment_id = v_asm.id AND q.is_active_for_assessment = true;

    RETURN jsonb_build_object(
        'success', true,
        'attempt', jsonb_build_object(
            'id', v_att.id,
            'assessment_id', v_asm.id,
            'assessment_title', v_asm.title,
            'student_id', v_att.student_id,
            'status', v_att.status,
            'started_at', v_att.started_at,
            'submitted_at', v_att.submitted_at,
            'total_time_taken_seconds', CASE 
                WHEN v_att.submitted_at IS NOT NULL AND v_att.started_at IS NOT NULL 
                    THEN GREATEST(0, round(extract(epoch from (v_att.submitted_at - v_att.started_at))))
                ELSE 0 
            END,
            'score', v_att.score,
            'total_points', v_total_points,
            'percentage', CASE WHEN v_total_points > 0 THEN round((v_att.score / v_total_points) * 100.0, 2) ELSE 0.00 END,
            'is_passed', CASE WHEN v_total_points > 0 THEN ((v_att.score / v_total_points) * 100.0) >= v_asm.passing_percentage ELSE false END,
            'strike_count', COALESCE(v_att.strike_count, 0),
            'rank', v_rank,
            'is_tied', v_is_tied
        ),
        'student', jsonb_build_object(
            'full_name', COALESCE(v_sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(v_sp.roll_number, 'N/A'),
            'department', COALESCE(v_sp.department, 'N/A'),
            'college', COALESCE(v_sp.college, 'N/A')
        ),
        'breakdown', v_breakdown
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. RESTORE COORDINATOR PERMISSIONS ON get_assessment_report
--    Includes automatic sweep trigger before summary statistics generation.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_assessment_report(
    p_assessment_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_total_points NUMERIC(8,2) := 0.00;
    v_eligible_count INT := 0;
    v_participants_count INT := 0;
    v_completed_count INT := 0;
    v_expired_count INT := 0;
    v_terminated_count INT := 0;
    v_in_progress_count INT := 0;
    v_avg_academic_score NUMERIC(8,2) := 0.00;
    v_highest_academic_score NUMERIC(8,2) := 0.00;
    v_lowest_academic_score NUMERIC(8,2) := 0.00;
    v_avg_academic_percentage NUMERIC(5,2) := 0.00;
    v_avg_response_time_seconds NUMERIC(8,2) := 0.00;
    v_total_answers_submitted INT := 0;
    v_total_correct_answers INT := 0;
    v_avg_accuracy_percentage NUMERIC(5,2) := 0.00;
    v_completion_rate NUMERIC(5,2) := 0.00;
    v_pass_count INT := 0;
    v_pass_percentage NUMERIC(5,2) := 0.00;
    v_students_json JSONB := '[]'::jsonb;
    v_questions_json JSONB := '[]'::jsonb;
BEGIN
    -- 1. Authorization: Coordinator token or active admin / service_role
    v_caller_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    -- 2. Fetch assessment details
    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Auto-sweep expired attempts for this assessment before computing statistics
    PERFORM public.sweep_expired_assessment_attempts(p_assessment_id);

    -- 4. Strict Answer-Release Evaluation (DEF-03: No admin bypass)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 5. Calculate Total Points for Assessment
    SELECT COALESCE(SUM(points), 0.00) INTO v_total_points
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id AND is_active_for_assessment = true;

    -- Calculate eligible count
    IF v_asm.sub_event_id IS NOT NULL THEN
        SELECT count(*) INTO v_eligible_count
        FROM public.registrations
        WHERE sub_event_id = v_asm.sub_event_id AND status = 'CONFIRMED';
    ELSE
        SELECT count(*) INTO v_eligible_count
        FROM public.student_profiles sp
        JOIN public.users u ON u.id = sp.user_id
        WHERE u.role = 'STUDENT' 
          AND u.status = 'ACTIVE'
          AND (v_asm.eligible_year IS NULL OR sp.year_of_study::text = CASE 
                WHEN v_asm.eligible_year IN ('1', '1st Year') THEN '1'
                WHEN v_asm.eligible_year IN ('2', '2nd Year') THEN '2'
                WHEN v_asm.eligible_year IN ('3', '3rd Year') THEN '3'
                WHEN v_asm.eligible_year IN ('4', '4th Year') THEN '4'
                ELSE trim(v_asm.eligible_year)
              END)
          AND (v_asm.eligible_department IS NULL OR upper(trim(v_asm.eligible_department)) IN ('ALL', 'ALL DEPARTMENTS') OR lower(trim(sp.department)) = lower(trim(v_asm.eligible_department)))
          AND (v_asm.eligible_section IS NULL OR upper(trim(v_asm.eligible_section)) IN ('ALL', 'ALL SECTIONS') OR upper(trim(COALESCE(sp.section, ''))) = upper(trim(v_asm.eligible_section)));
    END IF;

    -- 6. Participant & Attempt Status Breakdown
    SELECT count(DISTINCT student_id) INTO v_participants_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id;

    SELECT count(*) INTO v_completed_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'SUBMITTED';
    SELECT count(*) INTO v_expired_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'EXPIRED';
    SELECT count(*) INTO v_terminated_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'TERMINATED';
    SELECT count(*) INTO v_in_progress_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'IN_PROGRESS';

    IF v_participants_count > 0 THEN
        v_completion_rate := round((v_completed_count * 100.0 / v_participants_count), 2);
    ELSE
        v_completion_rate := 0.00;
    END IF;

    -- 7. Academic Aggregates (Across valid completed attempts SUBMITTED/EXPIRED)
    IF v_is_released THEN
        SELECT 
            COALESCE(round(AVG(score), 2), 0.00),
            COALESCE(MAX(score), 0.00),
            COALESCE(MIN(score), 0.00),
            CASE WHEN v_total_points > 0 THEN COALESCE(round((AVG(score) / v_total_points) * 100.0, 2), 0.00) ELSE 0.00 END
        INTO 
            v_avg_academic_score,
            v_highest_academic_score,
            v_lowest_academic_score,
            v_avg_academic_percentage
        FROM public.assessment_attempts
        WHERE assessment_id = p_assessment_id
          AND status IN ('SUBMITTED', 'EXPIRED');

        -- Response Time Average
        SELECT COALESCE(round(AVG(EXTRACT(EPOCH FROM (submitted_at - started_at)))::numeric, 1), 0.0)
        INTO v_avg_response_time_seconds
        FROM public.assessment_attempts
        WHERE assessment_id = p_assessment_id
          AND status IN ('SUBMITTED', 'EXPIRED')
          AND submitted_at IS NOT NULL AND started_at IS NOT NULL;

        -- Accuracy Aggregates
        SELECT 
            count(*),
            count(*) FILTER (WHERE is_correct = true)
        INTO 
            v_total_answers_submitted,
            v_total_correct_answers
        FROM public.assessment_attempt_answers ans
        JOIN public.assessment_attempts att ON att.id = ans.attempt_id
        WHERE att.assessment_id = p_assessment_id
          AND att.status IN ('SUBMITTED', 'EXPIRED')
          AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL);

        IF v_total_answers_submitted > 0 THEN
            v_avg_accuracy_percentage := round((v_total_correct_answers * 100.0 / v_total_answers_submitted), 2);
        ELSE
            v_avg_accuracy_percentage := 0.00;
        END IF;

        IF v_total_points > 0 THEN
            SELECT count(*) INTO v_pass_count
            FROM public.assessment_attempts
            WHERE assessment_id = p_assessment_id
              AND status IN ('SUBMITTED', 'EXPIRED')
              AND ((score / v_total_points) * 100.0) >= v_asm.passing_percentage;

            v_pass_percentage := round((v_pass_count::numeric / GREATEST((v_completed_count + v_expired_count), 1)) * 100.0, 2);
        END IF;
    END IF;

    -- 8. Student Roster with Standard Competition Ranking
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', CASE WHEN v_is_released AND r.status IN ('SUBMITTED', 'EXPIRED') THEN r.rank ELSE NULL END,
            'is_tied', CASE WHEN v_is_released AND r.status IN ('SUBMITTED', 'EXPIRED') THEN r.is_tied ELSE false END,
            'attempt_id', r.id,
            'student_id', r.student_id,
            'student_name', r.full_name,
            'roll_number', r.roll_number,
            'department', r.department,
            'year_of_study', r.year_of_study,
            'college', r.college,
            'college_name', r.college,
            'attempt_status', r.status,
            'status', r.status,
            'academic_score', CASE WHEN v_is_released THEN r.score ELSE NULL END,
            'score', CASE WHEN v_is_released THEN r.score ELSE NULL END,
            'max_score', v_total_points,
            'academic_percentage', CASE WHEN v_is_released AND v_total_points > 0 THEN round((r.score / v_total_points) * 100.0, 2) ELSE NULL END,
            'percentage', CASE WHEN v_is_released AND v_total_points > 0 THEN round((r.score / v_total_points) * 100.0, 2) ELSE NULL END,
            'eos_points', 0,
            'strike_count', r.strike_count,
            'started_at', r.started_at,
            'submitted_at', r.submitted_at,
            'time_taken_seconds', r.time_taken_seconds,
            'is_passed', CASE WHEN v_is_released AND v_total_points > 0 THEN ((r.score / v_total_points) * 100.0) >= v_asm.passing_percentage ELSE NULL END
        ) ORDER BY 
            CASE WHEN r.status IN ('SUBMITTED', 'EXPIRED') THEN 0 ELSE 1 END ASC,
            r.rank ASC NULLS LAST,
            r.full_name ASC,
            r.id ASC
    ), '[]'::jsonb)
    INTO v_students_json
    FROM (
        SELECT 
            att.id,
            att.student_id,
            COALESCE(sp.full_name, 'Anonymous Candidate') as full_name,
            COALESCE(sp.roll_number, 'N/A') as roll_number,
            COALESCE(sp.department, 'N/A') as department,
            COALESCE(sp.year_of_study::text, 'N/A') as year_of_study,
            COALESCE(sp.college, 'KITS') as college,
            att.score,
            att.status,
            COALESCE(att.strike_count, 0) as strike_count,
            att.started_at,
            att.submitted_at,
            CASE 
                WHEN att.submitted_at IS NOT NULL AND att.started_at IS NOT NULL 
                THEN GREATEST(0, round(extract(epoch from (att.submitted_at - att.started_at))))
                ELSE 0 
            END as time_taken_seconds,
            CASE 
                WHEN att.status IN ('SUBMITTED', 'EXPIRED')
                THEN RANK() OVER (
                    PARTITION BY CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END
                    ORDER BY COALESCE(att.score, 0.00) DESC
                )
                ELSE NULL
            END AS rank,
            CASE 
                WHEN att.status IN ('SUBMITTED', 'EXPIRED')
                THEN ((count(*) over (
                    partition by CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END, COALESCE(att.score, 0.00)
                )) > 1)
                ELSE false
            END AS is_tied
        FROM public.assessment_attempts att
        LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
    ) r;

    -- 9. Question Level Analytics & Difficulty
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q_sub.id,
            'question_number', q_sub.sort_order,
            'sort_order', q_sub.sort_order,
            'question_text', q_sub.question_text,
            'question_type', q_sub.question_type,
            'points', q_sub.points,
            'time_limit_seconds', 0,
            'total_responses', q_sub.total_responses,
            'correct_count', CASE WHEN v_is_released THEN q_sub.correct_count ELSE NULL END,
            'incorrect_count', CASE WHEN v_is_released THEN q_sub.incorrect_count ELSE NULL END,
            'unanswered_count', CASE WHEN v_is_released THEN (v_participants_count - q_sub.total_responses) ELSE NULL END,
            'correct_percentage', CASE WHEN v_is_released AND q_sub.total_responses > 0 THEN round((q_sub.correct_count * 100.0 / q_sub.total_responses), 2) ELSE NULL END,
            'accuracy_percentage', CASE WHEN v_is_released AND q_sub.total_responses > 0 THEN round((q_sub.correct_count * 100.0 / q_sub.total_responses), 2) ELSE NULL END,
            'incorrect_percentage', CASE WHEN v_is_released AND q_sub.total_responses > 0 THEN round((q_sub.incorrect_count * 100.0 / q_sub.total_responses), 2) ELSE NULL END,
            'avg_response_time_seconds', q_sub.avg_time,
            'is_difficult', CASE WHEN v_is_released AND q_sub.total_responses > 0 THEN ((q_sub.correct_count * 100.0 / q_sub.total_responses) < 40.0) ELSE false END,
            'correct_answer_preview', CASE 
                WHEN NOT v_is_released THEN 'REDACTED'
                WHEN q_sub.question_type = 'TRUE_FALSE' THEN (
                    SELECT CASE WHEN correct_boolean IS TRUE THEN 'True' ELSE 'False' END
                    FROM public.assessment_question_keys WHERE question_id = q_sub.id
                )
                ELSE (
                    SELECT string_agg(k_opt.option_text, ', ' ORDER BY k_opt.sort_order ASC)
                    FROM public.assessment_question_options k_opt
                    JOIN public.assessment_question_keys k ON k.option_id = k_opt.id
                    WHERE k_opt.question_id = q_sub.id
                )
            END,
            'correct_option_ids', CASE 
                WHEN NOT v_is_released THEN '[]'::jsonb
                ELSE (
                    SELECT COALESCE(jsonb_agg(option_id), '[]'::jsonb)
                    FROM public.assessment_question_keys
                    WHERE question_id = q_sub.id AND option_id IS NOT NULL
                )
            END,
            'options_breakdown', CASE WHEN v_is_released THEN (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'option_id', o.id,
                        'option_text', o.option_text,
                        'sort_order', o.sort_order,
                        'is_correct', EXISTS (
                            SELECT 1 FROM public.assessment_question_keys k
                            WHERE k.question_id = q_sub.id AND k.option_id = o.id
                        ),
                        'selected_count', (
                            SELECT count(*)
                            FROM public.assessment_attempt_answers ans2
                            JOIN public.assessment_attempts att2 ON att2.id = ans2.attempt_id
                            WHERE ans2.question_id = q_sub.id 
                              AND ans2.selected_option_id = o.id
                              AND att2.assessment_id = p_assessment_id
                              AND att2.status IN ('SUBMITTED', 'EXPIRED')
                        )
                    ) ORDER BY o.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options o
                WHERE o.question_id = q_sub.id
            ) ELSE '[]'::jsonb END
        ) ORDER BY q_sub.sort_order ASC
    ), '[]'::jsonb)
    INTO v_questions_json
    FROM (
        SELECT 
            q.id,
            q.sort_order,
            q.question_text,
            q.question_type,
            q.points,
            count(ans.id) as total_responses,
            count(ans.id) FILTER (WHERE ans.is_correct = true) as correct_count,
            count(ans.id) FILTER (WHERE ans.is_correct = false) as incorrect_count,
            COALESCE(round(AVG(ans.response_time_seconds)::numeric, 1), 0.0) as avg_time
        FROM public.assessment_questions q
        LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q.id
        LEFT JOIN public.assessment_attempts att ON att.id = ans.attempt_id 
             AND att.assessment_id = p_assessment_id
             AND att.status IN ('SUBMITTED', 'EXPIRED')
        WHERE q.assessment_id = p_assessment_id AND q.is_active_for_assessment = true
        GROUP BY q.id, q.sort_order, q.question_text, q.question_type, q.points
    ) q_sub;

    RETURN jsonb_build_object(
        'success', true,
        'assessment', jsonb_build_object(
            'id', v_asm.id,
            'title', v_asm.title,
            'description', COALESCE(v_asm.description, ''),
            'instructions', COALESCE(v_asm.instructions, ''),
            'status', v_asm.status,
            'duration_minutes', v_asm.duration_minutes,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'actual_start_time', v_asm.start_time,
            'actual_end_time', v_asm.end_time,
            'passing_percentage', v_asm.passing_percentage,
            'total_questions_count', v_asm.total_questions_count,
            'total_points', v_total_points,
            'report_finalized_at', v_now,
            'closed_at', v_asm.closed_at,
            'closed_by', v_asm.closed_by,
            'is_closed', (v_asm.status = 'CLOSED')
        ),
        'summary', jsonb_build_object(
            'total_eligible', v_eligible_count,
            'eligible_candidates_count', v_eligible_count,
            'total_participants', v_participants_count,
            'participants_count', v_participants_count,
            'total_attempts', v_participants_count,
            'completed_attempts', v_completed_count,
            'completed_count', v_completed_count,
            'submitted_count', v_completed_count,
            'expired_attempts', v_expired_count,
            'expired_count', v_expired_count,
            'terminated_attempts', v_terminated_count,
            'terminated_count', v_terminated_count,
            'in_progress_attempts', v_in_progress_count,
            'in_progress_count', v_in_progress_count,
            'completion_rate', v_completion_rate,
            'completion_rate_percentage', v_completion_rate,
            'avg_academic_score', v_avg_academic_score,
            'average_score', v_avg_academic_score,
            'avg_academic_percentage', v_avg_academic_percentage,
            'highest_academic_score', v_highest_academic_score,
            'highest_score', v_highest_academic_score,
            'lowest_academic_score', v_lowest_academic_score,
            'lowest_score', v_lowest_academic_score,
            'avg_eos_points', 0,
            'highest_eos_points', 0,
            'avg_response_time_seconds', v_avg_response_time_seconds,
            'total_answers_submitted', v_total_answers_submitted,
            'total_correct_answers', v_total_correct_answers,
            'avg_accuracy_percentage', v_avg_accuracy_percentage,
            'pass_count', v_pass_count,
            'fail_count', GREATEST(0, (v_completed_count + v_expired_count) - v_pass_count),
            'pass_percentage', v_pass_percentage,
            'answers_released', v_is_released
        ),
        'students', v_students_json,
        'questions', v_questions_json
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_report(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID, TEXT) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_assessment_report(UUID, TEXT) IS
'Authoritative assessment report RPC. Supports coordinator token authorization (anon/authenticated). Auto-sweeps expired attempts before computing stats.';

-- ----------------------------------------------------------------------------
-- 10. UNIFY assessment_scheduled_expiry_worker WITH sweep_expired_assessment_attempts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assessment_scheduled_expiry_worker()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
    v_closed_assessments_count INT := 0;
    v_sweep_res JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    -- Security verification: Only internal postgres session (pg_cron), service_role, or active allowlisted ADMIN
    IF SESSION_USER != 'postgres' AND CURRENT_USER != 'postgres' AND COALESCE(auth.role(), '') != 'service_role' THEN
        IF NOT public.is_admin() THEN
            RAISE EXCEPTION 'Access denied. Administrator privileges or service_role required.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 1. Automatically close published assessments whose scheduled end_time has arrived
    FOR v_asm IN
        SELECT id
        FROM public.assessments
        WHERE status = 'PUBLISHED'
          AND v_now >= end_time
        FOR UPDATE SKIP LOCKED
    LOOP
        PERFORM public.close_and_finalize_assessment(v_asm.id, 'SCHEDULED_WORKER', NULL);
        v_closed_assessments_count := v_closed_assessments_count + 1;
    END LOOP;

    -- 2. Sweep all expired attempts across assessments using unified sweep function
    v_sweep_res := public.sweep_expired_assessment_attempts(NULL);

    RETURN jsonb_build_object(
        'success', true,
        'closed_assessments_count', v_closed_assessments_count,
        'processed_attempts_count', COALESCE((v_sweep_res->>'expired_count')::int, 0),
        'timestamp', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.assessment_scheduled_expiry_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assessment_scheduled_expiry_worker() TO service_role, postgres;

-- ----------------------------------------------------------------------------
-- 11. PG_CRON SCHEDULER REGISTRATION (Idempotent / Safely Guarded)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        -- Unschedule previous job names to prevent duplicate schedulers
        PERFORM cron.unschedule('kits-eos-assessment-attempt-sweep')
        WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'kits-eos-assessment-attempt-sweep');

        PERFORM cron.unschedule('kits-eos-assessment-expiry-worker')
        WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'kits-eos-assessment-expiry-worker');

        -- Schedule exactly one authoritative worker running every minute
        PERFORM cron.schedule(
            'kits-eos-assessment-expiry-worker',
            '* * * * *',
            'SELECT public.assessment_scheduled_expiry_worker();'
        );
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'pg_cron scheduler registration deferred: %', SQLERRM;
END $$;

-- ----------------------------------------------------------------------------
-- 12. NOTIFY SCHEMA CACHE RELOAD
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
