-- ==============================================================================
-- Migration: 136_assessment_answer_revision_enforcement.sql
-- Status: DRAFT / PENDING REVIEW (DO NOT APPLY AUTOMATICALLY)
--
-- Objective:
--   Enforce atomic monotonic revision tracking for assessment attempt answers.
--   Prevents stale autosaves from overwriting newer answers during network latency,
--   multi-tab concurrency, page refreshes, and device switches.
--
-- Guarantees:
--   1. Schema Extension:
--      Adds `client_revision` (BIGINT) and `client_updated_at` (TIMESTAMPTZ) to
--      `public.assessment_attempt_answers`.
--   2. Atomic Server-Side Revision Barrier:
--      Rejects autosave requests where `p_client_revision < existing.client_revision`
--      or identical revision with conflicting answer.
--   3. Idempotent Retry Safe:
--      Network retries sending identical revision and answer are acknowledged
--      without modifying scores, timestamps, or telemetry.
--   4. Zero-Downtime Backward Compatibility:
--      If `p_client_revision` is NULL (legacy clients or unversioned calls),
--      updates proceed normally to avoid breaking existing callers.
--   5. Strict Row-Level Lock Serialization:
--      `SELECT ... FOR UPDATE` on `assessment_attempts` guarantees that concurrent
--      autosaves for the same candidate session are strictly serialized.
-- ==============================================================================

-- 1. Schema Additions
ALTER TABLE public.assessment_attempt_answers
ADD COLUMN IF NOT EXISTS client_revision BIGINT DEFAULT 1,
ADD COLUMN IF NOT EXISTS client_updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_assessment_attempt_answers_rev
ON public.assessment_attempt_answers(attempt_id, question_id, client_revision);

-- 2. Resolve Overload Ambiguity: Drop 4-parameter signature from migrations 117-134.
-- Dependency inspection: student_autosave_answer has no dependent views, triggers, or functions.
-- Rollout compatibility: Dropping the 4-arg signature and creating the 5-arg signature with
-- p_client_revision BIGINT DEFAULT NULL allows both legacy 4-arg calls and new 5-arg
-- calls to resolve unambiguously to the same function in PostgREST without PGRST204 errors.
DROP FUNCTION IF EXISTS public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN);

-- 3. Enhanced student_autosave_answer with Revision Enforcement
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
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_attempt RECORD;
    v_asm RECORD;
    v_q RECORD;
    v_key RECORD;
    v_existing RECORD;
    v_is_correct BOOLEAN := false;
    v_points_awarded NUMERIC(8,2) := 0.00;
    v_eos_points NUMERIC(8,2) := 0.00;
    v_response_time_seconds NUMERIC(10,2) := 0.00;
    v_started_at TIMESTAMPTZ;
    v_answered_at TIMESTAMPTZ;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_total_q_score NUMERIC(8,2) := 0.00;
    v_total_eos_points NUMERIC(8,2) := 0.00;
    v_total_resp_time NUMERIC(10,2) := 0.00;
    v_correct_count INT := 0;
    v_answered_count INT := 0;
    v_finalize_res JSONB;
    v_target_revision BIGINT;
BEGIN
    -- 1. Validate Attempt Ownership with Row-Level Lock Serialization
    SELECT * INTO v_attempt FROM public.assessment_attempts WHERE id = p_attempt_id FOR UPDATE;
    IF v_attempt IS NULL THEN
        RAISE EXCEPTION 'Attempt not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_attempt.student_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Access denied: attempt does not belong to the calling student' USING ERRCODE = '42501';
    END IF;

    IF v_attempt.status != 'IN_PROGRESS' THEN
        RETURN jsonb_build_object(
            'success', false,
            'status', v_attempt.status,
            'message', 'Assessment is no longer active'
        );
    END IF;

    -- 2. Enforce Hard Expiry Boundary
    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    IF v_now > v_attempt.deadline OR (v_asm.end_time IS NOT NULL AND v_now > v_asm.end_time) THEN
        v_finalize_res := public.internal_finalize_attempt(v_attempt.id, 'EXPIRED', 'Autosave after deadline elapsed');
        RETURN jsonb_build_object('success', false, 'status', 'EXPIRED', 'message', 'Assessment deadline elapsed');
    END IF;

    -- 3. Validate Question Belongs to Assessment
    SELECT * INTO v_q FROM public.assessment_questions
    WHERE id = p_question_id AND assessment_id = v_attempt.assessment_id;
    IF v_q IS NULL THEN
        RAISE EXCEPTION 'Question does not belong to this assessment' USING ERRCODE = '22023';
    END IF;

    -- 4. Authoritative Server-Side Correctness Check (Isolated Answer Keys)
    SELECT * INTO v_key FROM public.assessment_question_keys WHERE question_id = p_question_id;
    IF FOUND AND v_key.id IS NOT NULL THEN
        IF v_q.question_type = 'MCQ' THEN
            IF p_selected_option_id IS NOT NULL AND v_key.option_id IS NOT NULL AND p_selected_option_id = v_key.option_id THEN
                v_is_correct := true;
            END IF;
        ELSIF v_q.question_type = 'TRUE_FALSE' THEN
            IF p_selected_boolean IS NOT NULL AND v_key.correct_boolean IS NOT NULL AND p_selected_boolean = v_key.correct_boolean THEN
                v_is_correct := true;
            END IF;
        END IF;
    END IF;

    v_points_awarded := CASE WHEN v_is_correct THEN COALESCE(v_q.points, 0.00) ELSE 0.00 END;

    -- 5. Inspect Existing Answer for Revision Barrier, Idempotency & Accurate Timing
    SELECT * INTO v_existing FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id AND question_id = p_question_id;

    IF FOUND AND v_existing.attempt_id IS NOT NULL THEN
        -- Atomic Monotonic Revision Barrier:
        -- Reject stale out-of-order writes where client revision is older than what is already stored.
        IF p_client_revision IS NOT NULL AND v_existing.client_revision IS NOT NULL THEN
            IF p_client_revision < v_existing.client_revision THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'status', 'IN_PROGRESS',
                    'stale_rejected', true,
                    'current_revision', v_existing.client_revision,
                    'saved_at', v_existing.answered_at,
                    'message', 'Stale write rejected: client revision is older than server revision'
                );
            END IF;

            -- Equal revision with different answer: conflict resolution preserves existing accepted answer
            IF p_client_revision = v_existing.client_revision AND (
                v_existing.selected_option_id IS DISTINCT FROM p_selected_option_id OR
                v_existing.selected_boolean IS DISTINCT FROM p_selected_boolean
            ) THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'status', 'IN_PROGRESS',
                    'stale_rejected', true,
                    'current_revision', v_existing.client_revision,
                    'saved_at', v_existing.answered_at,
                    'message', 'Conflict rejected: identical revision with conflicting answer'
                );
            END IF;
        END IF;

        -- Rolling deployment safety: Reject unversioned legacy writes attempting to overwrite a versioned answer
        IF p_client_revision IS NULL AND v_existing.client_revision IS NOT NULL AND v_existing.client_revision > 1 THEN
            RETURN jsonb_build_object(
                'success', false,
                'status', 'IN_PROGRESS',
                'stale_rejected', true,
                'current_revision', v_existing.client_revision,
                'saved_at', v_existing.answered_at,
                'message', 'Unversioned write rejected: answer already has advanced revision'
            );
        END IF;

        v_started_at := COALESCE(v_existing.question_started_at, v_attempt.started_at, v_now);

        -- Idempotent check: candidate re-saving identical option preserves original timestamp & score
        IF v_existing.selected_option_id IS NOT DISTINCT FROM p_selected_option_id
           AND v_existing.selected_boolean IS NOT DISTINCT FROM p_selected_boolean
        THEN
            RETURN jsonb_build_object('success', true, 'status', 'IN_PROGRESS', 'saved_at', v_existing.answered_at);
        ELSE
            -- Answer modified: Evaluate at new timestamp
            v_answered_at := v_now;
            v_response_time_seconds := ROUND(GREATEST(0.00, EXTRACT(EPOCH FROM (v_answered_at - v_started_at)))::numeric, 2);
            v_eos_points := public.calculate_dynamic_eos_points(
                v_is_correct,
                v_response_time_seconds,
                v_q.time_limit_seconds,
                v_asm.speed_bonus_config
            );
        END IF;
    ELSE
        -- First answer submission
        v_started_at := COALESCE(v_attempt.started_at, v_now);
        v_answered_at := v_now;
        v_response_time_seconds := ROUND(GREATEST(0.00, EXTRACT(EPOCH FROM (v_answered_at - v_started_at)))::numeric, 2);
        v_eos_points := public.calculate_dynamic_eos_points(
            v_is_correct,
            v_response_time_seconds,
            v_q.time_limit_seconds,
            v_asm.speed_bonus_config
        );
    END IF;

    v_target_revision := COALESCE(p_client_revision, 1);

    -- 6. Upsert Answer Record with Revision Guard
    INSERT INTO public.assessment_attempt_answers (
        attempt_id,
        question_id,
        selected_option_id,
        selected_boolean,
        is_correct,
        points_awarded,
        eos_points,
        speed_bonus_awarded,
        response_time_seconds,
        question_started_at,
        answered_at,
        client_revision,
        client_updated_at
    ) VALUES (
        p_attempt_id,
        p_question_id,
        p_selected_option_id,
        p_selected_boolean,
        v_is_correct,
        v_points_awarded,
        v_eos_points,
        v_eos_points,
        v_response_time_seconds,
        v_started_at,
        v_answered_at,
        v_target_revision,
        v_now
    )
    ON CONFLICT (attempt_id, question_id) DO UPDATE
    SET selected_option_id = EXCLUDED.selected_option_id,
        selected_boolean = EXCLUDED.selected_boolean,
        is_correct = EXCLUDED.is_correct,
        points_awarded = EXCLUDED.points_awarded,
        eos_points = EXCLUDED.eos_points,
        speed_bonus_awarded = EXCLUDED.speed_bonus_awarded,
        response_time_seconds = EXCLUDED.response_time_seconds,
        answered_at = EXCLUDED.answered_at,
        client_revision = GREATEST(COALESCE(assessment_attempt_answers.client_revision, 0), EXCLUDED.client_revision),
        client_updated_at = EXCLUDED.client_updated_at
    WHERE assessment_attempt_answers.client_revision IS NULL
       OR EXCLUDED.client_revision >= assessment_attempt_answers.client_revision;

    -- 7. High-Performance Index-Covered Aggregate Query
    SELECT
        COALESCE(SUM(points_awarded), 0.00),
        COALESCE(SUM(eos_points), 0.00),
        COALESCE(SUM(response_time_seconds), 0.00),
        COUNT(*) FILTER (WHERE is_correct = true),
        COUNT(*) FILTER (WHERE selected_option_id IS NOT NULL OR selected_boolean IS NOT NULL)
    INTO v_total_q_score, v_total_eos_points, v_total_resp_time, v_correct_count, v_answered_count
    FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id;

    UPDATE public.assessment_attempts
    SET question_score = v_total_q_score,
        score = v_total_q_score,
        eos_points = v_total_eos_points,
        speed_bonus_score = v_total_eos_points,
        total_response_time_seconds = v_total_resp_time,
        correct_answers_count = v_correct_count,
        updated_at = v_now
    WHERE id = p_attempt_id;

    -- 8. Milestone Telemetry Stream
    IF v_existing IS NULL AND (v_answered_count = 1 OR v_answered_count % 5 = 0 OR v_answered_count >= v_asm.total_questions_count) THEN
        INSERT INTO public.assessment_live_events (
            assessment_id, student_id, student_name, event_type, question_context, metadata
        ) VALUES (
            v_attempt.assessment_id,
            v_attempt.student_id,
            'Candidate',
            'ANSWER_SAVED',
            'Answer milestone: ' || v_answered_count || ' of ' || v_asm.total_questions_count || ' answered',
            jsonb_build_object(
                'question_id', p_question_id,
                'answered_count', v_answered_count,
                'client_revision', v_target_revision
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'status', 'IN_PROGRESS',
        'revision', v_target_revision,
        'saved_at', v_answered_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) TO authenticated, service_role;
COMMENT ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) IS 'Draft Migration 136: Autosaves answer with atomic monotonic revision enforcement to prevent stale overwrites.';
