-- Migration 154: Assessment Analytics, Multi-Correct Options, Total Score Leaderboard Ranking & Strict Answer-Release Security
-- Description:
-- 1. Updates assessment_question_keys schema to allow multiple correct options per question for MCQs.
-- 2. Redefines admin_save_question_and_options to accept and store 1+ correct options for MCQs.
-- 3. Redefines student_autosave_answer: awards points when selected option matches ANY accepted key, and strictly enforces the single overall assessment deadline.
-- 4. Hardlines student_get_closed_assessment_solutions with strict server-authoritative answer release authorization (status = CLOSED AND end_time passed).
-- 5. Redefines admin_get_assessment_questions to mark all correct options using EXISTS.
-- 6. Redefines get_assessment_leaderboard: standard competition ranking strictly by Total Score alone (ties share rank, time taken never breaks ties).
-- 7. Redefines get_assessment_live_host_snapshot: Total Score competition ranking, hides question accuracy and candidate scores before official release.
-- 8. Redefines admin_get_question_response_details: protects question responses before official release, multi-correct support.
-- 9. Redefines admin_get_student_assessment_report: Total Score competition ranking, multi-correct support, coordinator confidentiality guard.
-- 10. Redefines get_assessment_report: Total Score competition ranking, multi-correct breakdown, answer release enforcement.
-- 11. Redefines admin_reorder_assessment_questions for atomic question reordering.

-- ============================================================================
-- 1. SCHEMA UPDATE: Allow Multiple Correct Option Keys per Question
-- ============================================================================
ALTER TABLE public.assessment_question_keys DROP CONSTRAINT IF EXISTS assessment_question_keys_question_id_key;
ALTER TABLE public.assessment_question_keys DROP CONSTRAINT IF EXISTS uq_question_option_key;
ALTER TABLE public.assessment_question_keys ADD CONSTRAINT uq_question_option_key UNIQUE (question_id, option_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_question_tf_key ON public.assessment_question_keys (question_id) WHERE option_id IS NULL;

-- ============================================================================
-- 2. REDEFINE admin_save_question_and_options (Multi-Correct MCQ Support)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_save_question_and_options(
    p_assessment_id UUID,
    p_question_id UUID,
    p_question_text TEXT,
    p_question_type TEXT,
    p_points NUMERIC,
    p_options JSONB, -- Array of objects: [{ "option_text": "...", "is_correct": true }]
    p_correct_boolean BOOLEAN DEFAULT NULL,
    p_time_limit_seconds INT DEFAULT 60,
    p_is_manual_timer BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_status TEXT;
    v_existing_assessment_id UUID;
    v_opt JSONB;
    v_opt_id UUID;
    v_opt_text TEXT;
    v_is_correct BOOLEAN;
    v_correct_count INT := 0;
    v_opt_count INT := 0;
    v_time_limit INT;
    v_is_manual BOOLEAN;
BEGIN
    -- 0. AUTHORIZATION CHECK: Enforce Active Allowlisted Admin or Service Role
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Access denied: administrative privileges required'
            USING ERRCODE = '42501';
    END IF;

    -- 1. HARDENED INPUT VALIDATION (Pre-Lock & Pre-DML)
    IF p_assessment_id IS NULL THEN
        RAISE EXCEPTION 'Assessment ID cannot be NULL' USING ERRCODE = '22023';
    END IF;

    IF p_question_text IS NULL OR length(trim(p_question_text)) = 0 THEN
        RAISE EXCEPTION 'Question text cannot be NULL, empty, or whitespace' USING ERRCODE = '22023';
    END IF;

    IF p_question_type IS NULL OR p_question_type NOT IN ('MCQ', 'TRUE_FALSE') THEN
        RAISE EXCEPTION 'Invalid question type: % (must be strictly MCQ or TRUE_FALSE)', p_question_type
            USING ERRCODE = '22023';
    END IF;

    IF p_points IS NULL 
       OR p_points = 'NaN'::numeric 
       OR p_points <= 0 
       OR p_points::text IN ('NaN', 'Infinity', '-Infinity', '+Infinity') THEN
        RAISE EXCEPTION 'Points must be a positive, finite non-NULL numeric value' USING ERRCODE = '22023';
    END IF;

    -- Legacy timer fields: preserve passed values or sensible defaults without blocking
    v_time_limit := COALESCE(p_time_limit_seconds, 60);
    v_is_manual := COALESCE(p_is_manual_timer, FALSE);

    IF p_question_type = 'MCQ' THEN
        IF p_options IS NULL OR jsonb_typeof(p_options) != 'array' THEN
            RAISE EXCEPTION 'MCQ options must be a non-NULL JSON array' USING ERRCODE = '22023';
        END IF;

        v_opt_count := jsonb_array_length(p_options);
        IF v_opt_count < 3 OR v_opt_count > 5 THEN
            RAISE EXCEPTION 'MCQ must have between 3 and 5 options, received: %', v_opt_count
                USING ERRCODE = '22023';
        END IF;

        -- Validate individual options and count marked correct keys
        FOR i IN 0..(v_opt_count - 1) LOOP
            v_opt := p_options->i;
            v_opt_text := trim(COALESCE(v_opt->>'option_text', ''));
            IF length(v_opt_text) = 0 THEN
                RAISE EXCEPTION 'Option % cannot be empty or whitespace', (i + 1)
                    USING ERRCODE = '22023';
            END IF;

            IF (v_opt->>'is_correct')::boolean IS TRUE THEN
                v_correct_count := v_correct_count + 1;
            END IF;
        END LOOP;

        IF v_correct_count < 1 THEN
            RAISE EXCEPTION 'MCQ must have at least one correct option marked, received: %', v_correct_count
                USING ERRCODE = '22023';
        END IF;

    ELSIF p_question_type = 'TRUE_FALSE' THEN
        IF p_correct_boolean IS NULL THEN
            RAISE EXCEPTION 'TRUE_FALSE question requires p_correct_boolean to be non-NULL'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 2. ASSESSMENT STATE CHECK
    SELECT status INTO v_status
    FROM public.assessments
    WHERE id = p_assessment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_status NOT IN ('DRAFT', 'SCHEDULED') THEN
        RAISE EXCEPTION 'Cannot modify questions for an assessment with status: %', v_status
            USING ERRCODE = '22023';
    END IF;

    -- 3. QUESTION UPDATE/INSERT WITH ATOMIC INTEGRITY
    IF p_question_id IS NOT NULL THEN
        SELECT assessment_id INTO v_existing_assessment_id
        FROM public.assessment_questions
        WHERE id = p_question_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Question % not found', p_question_id USING ERRCODE = 'P0002';
        END IF;

        IF v_existing_assessment_id != p_assessment_id THEN
            RAISE EXCEPTION 'Question % belongs to a different assessment', p_question_id
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 4. ATOMIC PERSISTENCE
    IF p_question_type = 'MCQ' THEN
        IF p_question_id IS NULL THEN
            INSERT INTO public.assessment_questions (
                id, assessment_id, question_text, question_type, points, time_limit_seconds, is_manual_timer
            )
            VALUES (
                gen_random_uuid(), p_assessment_id, trim(p_question_text), 'MCQ', p_points, v_time_limit, v_is_manual
            )
            RETURNING id INTO p_question_id;
        ELSE
            UPDATE public.assessment_questions
            SET question_text = trim(p_question_text),
                question_type = 'MCQ',
                points = p_points,
                time_limit_seconds = v_time_limit,
                is_manual_timer = v_is_manual,
                updated_at = clock_timestamp()
            WHERE id = p_question_id AND assessment_id = p_assessment_id;
        END IF;

        -- FK-SAFE DELETION ORDER: Delete child keys before referenced options!
        DELETE FROM public.assessment_question_keys WHERE question_id = p_question_id;
        DELETE FROM public.assessment_question_options WHERE question_id = p_question_id;

        -- Insert fresh options and record all correct keys
        FOR i IN 0..(v_opt_count - 1) LOOP
            v_opt := p_options->i;
            v_opt_text := trim(v_opt->>'option_text');
            v_is_correct := (v_opt->>'is_correct')::boolean;
            v_opt_id := gen_random_uuid();

            INSERT INTO public.assessment_question_options (
                id, question_id, option_text, sort_order
            )
            VALUES (
                v_opt_id, p_question_id, v_opt_text, i
            );

            IF v_is_correct IS TRUE THEN
                INSERT INTO public.assessment_question_keys (question_id, option_id, correct_boolean)
                VALUES (p_question_id, v_opt_id, NULL)
                ON CONFLICT (question_id, option_id) DO NOTHING;
            END IF;
        END LOOP;

    ELSIF p_question_type = 'TRUE_FALSE' THEN
        IF p_question_id IS NULL THEN
            INSERT INTO public.assessment_questions (
                id, assessment_id, question_text, question_type, points, time_limit_seconds, is_manual_timer
            )
            VALUES (
                gen_random_uuid(), p_assessment_id, trim(p_question_text), 'TRUE_FALSE', p_points, v_time_limit, v_is_manual
            )
            RETURNING id INTO p_question_id;
        ELSE
            UPDATE public.assessment_questions
            SET question_text = trim(p_question_text),
                question_type = 'TRUE_FALSE',
                points = p_points,
                time_limit_seconds = v_time_limit,
                is_manual_timer = v_is_manual,
                updated_at = clock_timestamp()
            WHERE id = p_question_id AND assessment_id = p_assessment_id;
        END IF;

        -- FK-SAFE DELETION ORDER: Delete child keys before referenced options!
        DELETE FROM public.assessment_question_keys WHERE question_id = p_question_id;
        DELETE FROM public.assessment_question_options WHERE question_id = p_question_id;

        INSERT INTO public.assessment_question_keys (question_id, option_id, correct_boolean)
        VALUES (p_question_id, NULL, p_correct_boolean);
    END IF;

    -- Update total questions count on parent assessment
    UPDATE public.assessments
    SET total_questions_count = (SELECT count(*) FROM public.assessment_questions WHERE assessment_id = p_assessment_id),
        updated_at = clock_timestamp()
    WHERE id = p_assessment_id;

    RETURN jsonb_build_object(
        'success', true, 
        'question_id', p_question_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN) TO authenticated, service_role;

-- ============================================================================
-- 3. REDEFINE student_autosave_answer (Multi-Correct Scoring & Single Overall Deadline)
-- ============================================================================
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

    -- 2. Enforce Hard Overall Assessment Expiry Boundary
    -- The single overall assessment timer dictates access across all questions.
    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    IF v_now > v_attempt.deadline OR (v_asm.end_time IS NOT NULL AND v_now > v_asm.end_time) THEN
        v_finalize_res := public.internal_finalize_attempt(v_attempt.id, 'EXPIRED', 'Autosave after overall deadline elapsed');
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

    -- 4. Evaluate Answer Correctness (Multi-Correct MCQ Support)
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

    -- 5. Atomic Upsert with Non-Linear Revision Tracking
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

-- ============================================================================
-- 4. REDEFINE student_get_closed_assessment_solutions (Multi-Correct & Hardline Confidentiality Guard)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.student_get_closed_assessment_solutions(p_assessment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_result JSONB;
BEGIN
    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- STRICT INTEGRITY INVARIANT: Explicit, NULL-safe Answer-Release Authorization
    -- 1. Assessment must be officially CLOSED.
    -- 2. Configured official deadline (end_time) must have elapsed.
    -- 3. If end_time is NULL, answers are NOT released automatically.
    -- (Admins and coordinators are strictly bound; only internal service_role retains backend access).
    IF NOT (
        auth.role() = 'service_role' 
        OR (
            v_asm.status = 'CLOSED' 
            AND v_asm.end_time IS NOT NULL 
            AND v_now >= v_asm.end_time
        )
    ) THEN
        RAISE EXCEPTION 'Solutions and answer keys remain confidential until the assessment is officially closed and the scheduled deadline has passed'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q.id,
            'question_type', q.question_type,
            'explanation', q.explanation,
            'correct_option_ids', (
                SELECT jsonb_agg(k.option_id)
                FROM public.assessment_question_keys k
                WHERE k.question_id = q.id AND k.option_id IS NOT NULL
            ),
            'correct_option_id', (
                SELECT k.option_id
                FROM public.assessment_question_keys k
                WHERE k.question_id = q.id AND k.option_id IS NOT NULL
                LIMIT 1
            ),
            'correct_boolean', (
                SELECT k.correct_boolean
                FROM public.assessment_question_keys k
                WHERE k.question_id = q.id AND k.correct_boolean IS NOT NULL
                LIMIT 1
            )
        )
    ), '[]'::jsonb) INTO v_result
    FROM public.assessment_questions q
    WHERE q.assessment_id = p_assessment_id;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.student_get_closed_assessment_solutions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_get_closed_assessment_solutions(UUID) TO authenticated, service_role;

-- ============================================================================
-- 5. REDEFINE admin_get_assessment_questions (Multi-Correct Options Indication)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_get_assessment_questions(p_assessment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_keys_visible BOOLEAN := false;
    v_result JSONB;
BEGIN
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Access denied: administrative privileges required'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Strict Answer Key Confidentiality Invariant:
    -- Answer keys and explanations are visible in DRAFT/SCHEDULED for authoring,
    -- or in CLOSED once the official deadline has elapsed.
    -- While an assessment is ACTIVE, keys are redacted to prevent in-flight leakage.
    v_keys_visible := (
        auth.role() = 'service_role'
        OR v_asm.status IN ('DRAFT', 'SCHEDULED')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', q.id,
            'assessment_id', q.assessment_id,
            'question_text', q.question_text,
            'question_type', q.question_type,
            'points', q.points,
            'time_limit_seconds', COALESCE(q.time_limit_seconds, 60),
            'is_manual_timer', COALESCE(q.is_manual_timer, false),
            'sort_order', q.sort_order,
            'explanation', CASE WHEN v_keys_visible THEN q.explanation ELSE NULL END,
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', opt.id,
                        'option_text', opt.option_text,
                        'sort_order', opt.sort_order,
                        'is_correct', CASE WHEN v_keys_visible THEN EXISTS(
                            SELECT 1 FROM public.assessment_question_keys k 
                            WHERE k.question_id = q.id AND k.option_id = opt.id
                        ) ELSE NULL END
                    ) ORDER BY opt.sort_order ASC, opt.created_at ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options opt
                WHERE opt.question_id = q.id
            ),
            'correct_boolean', CASE WHEN v_keys_visible THEN (
                SELECT k.correct_boolean
                FROM public.assessment_question_keys k
                WHERE k.question_id = q.id AND k.correct_boolean IS NOT NULL
                LIMIT 1
            ) ELSE NULL END
        ) ORDER BY q.sort_order ASC, q.created_at ASC
    ), '[]'::jsonb) INTO v_result
    FROM public.assessment_questions q
    WHERE q.assessment_id = p_assessment_id
      AND (q.is_active_for_assessment IS NULL OR q.is_active_for_assessment = true);

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_assessment_questions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_assessment_questions(UUID) TO authenticated, service_role;

-- ============================================================================
-- 6. REDEFINE get_assessment_leaderboard (Standard Competition Ranking by Total Score ONLY)
-- ============================================================================
DROP FUNCTION IF EXISTS public.get_assessment_leaderboard(UUID);

CREATE OR REPLACE FUNCTION public.get_assessment_leaderboard(p_assessment_id UUID)
RETURNS TABLE (
    rank BIGINT,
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
    v_status TEXT;
BEGIN
    SELECT status INTO v_status FROM public.assessments WHERE id = p_assessment_id;
    IF v_status IS NULL OR v_status NOT IN ('PUBLISHED', 'CLOSED') THEN
        IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
            RAISE EXCEPTION 'Assessment not found or not active' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        RANK() OVER (
            ORDER BY COALESCE(a.score, 0.00) DESC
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
    ORDER BY 
        rank ASC, 
        a.total_response_time_seconds ASC NULLS LAST, 
        COALESCE(a.strike_count, 0) ASC, 
        a.submitted_at ASC NULLS LAST, 
        st.full_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_leaderboard(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_leaderboard(UUID) TO anon, authenticated, service_role;

-- ============================================================================
-- 7. REDEFINE get_assessment_live_host_snapshot (Total Score Ranking & Answer-Release Security)
-- ============================================================================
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
    v_coord_id UUID;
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
    v_scoreboard JSONB;
    v_recent_events JSONB;
BEGIN
    -- 1. Authorization Verification
    IF p_coordinator_token IS NOT NULL AND length(trim(p_coordinator_token)) > 0 THEN
        SELECT coordinator_id INTO v_coord_id
        FROM public.assessment_coordinator_sessions
        WHERE token = trim(p_coordinator_token)
          AND expires_at > v_now;

        IF v_coord_id IS NULL THEN
            RAISE EXCEPTION 'Invalid or expired coordinator token' USING ERRCODE = '42501';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.assessment_coordinator_assignments
            WHERE coordinator_id = v_coord_id AND assessment_id = p_assessment_id
        ) THEN
            RAISE EXCEPTION 'Access denied: coordinator not assigned to this examination' USING ERRCODE = '42501';
        END IF;
    ELSE
        IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
            RAISE EXCEPTION 'Access denied: administrative privileges or valid coordinator token required'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 2. Assessment Master Record
    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Confidentiality / Answer-Release Evaluation
    v_is_released := (
        public.is_admin() 
        OR auth.role() = 'service_role' 
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 4. Counts & Aggregate Overview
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

    SELECT count(*) INTO v_eligible_count
    FROM public.student_profiles sp
    WHERE (v_asm.eligible_year IS NULL OR sp.year_of_study = v_asm.eligible_year)
      AND (v_asm.eligible_department IS NULL OR sp.department = v_asm.eligible_department);

    IF v_eligible_count = 0 THEN
        v_eligible_count := v_started_count;
    END IF;

    IF v_eligible_count > 0 THEN
        v_completion_rate := round(((v_submitted_count + v_expired_count + v_terminated_count)::numeric * 100.0) / v_eligible_count, 1);
    END IF;

    -- 5. Build Participant Roster with Accurate Elapsed Time
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', att.id,
            'student_id', att.student_id,
            'student_name', COALESCE(sp.full_name, 'Candidate ' || substr(att.student_id::text, 1, 8)),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'status', att.status,
            'started_at', att.started_at,
            'submitted_at', att.submitted_at,
            'deadline', att.deadline,
            'elapsed_seconds', CASE 
                WHEN att.submitted_at IS NOT NULL AND att.started_at IS NOT NULL 
                    THEN GREATEST(0, round(extract(epoch from (att.submitted_at - att.started_at))))
                WHEN att.status IN ('EXPIRED', 'TERMINATED') AND att.started_at IS NOT NULL 
                    THEN GREATEST(0, round(extract(epoch from (COALESCE(att.updated_at, att.deadline) - att.started_at))))
                WHEN att.started_at IS NOT NULL 
                    THEN GREATEST(0, round(extract(epoch from (v_now - att.started_at))))
                ELSE 0
            END,
            'strike_count', att.strike_count,
            'answered_count', (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                WHERE ans.attempt_id = att.id 
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ),
            'total_questions', v_asm.total_questions_count,
            'score', CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') AND v_is_released THEN att.score ELSE NULL END,
            'question_score', CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') AND v_is_released THEN att.question_score ELSE NULL END,
            'rank', CASE WHEN v_is_released THEN RANK() OVER (ORDER BY COALESCE(att.score, 0.00) DESC) ELSE NULL END
        ) ORDER BY att.started_at DESC
    ), '[]'::jsonb)
    INTO v_participants
    FROM public.assessment_attempts att
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    WHERE att.assessment_id = p_assessment_id;

    -- 6. Question-Level Progress & Difficulty Analytics (Confidential until release)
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
            'wrong_count', CASE WHEN v_is_released THEN q_stat.wrong_count ELSE NULL END,
            'skipped_count', CASE WHEN v_is_released THEN (v_started_count - q_stat.answered_count) ELSE NULL END,
            'correct_pct', CASE WHEN v_is_released AND q_stat.answered_count > 0 THEN round((q_stat.correct_count * 100.0) / q_stat.answered_count, 1) ELSE NULL END,
            'wrong_pct', CASE WHEN v_is_released AND q_stat.answered_count > 0 THEN round((q_stat.wrong_count * 100.0) / q_stat.answered_count, 1) ELSE NULL END,
            'difficulty', CASE 
                WHEN NOT v_is_released THEN NULL
                WHEN q_stat.answered_count < 3 THEN 'INSUFFICIENT_ATTEMPTS'
                WHEN round((q_stat.correct_count * 100.0) / q_stat.answered_count, 1) >= 80.0 THEN 'EASY'
                WHEN round((q_stat.correct_count * 100.0) / q_stat.answered_count, 1) >= 50.0 THEN 'MODERATE'
                ELSE 'DIFFICULT'
            END,
            'options_distribution', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'option_id', opt.id,
                        'option_text', opt.option_text,
                        'sort_order', opt.sort_order,
                        'selected_count', (
                            SELECT count(*)
                            FROM public.assessment_attempt_answers ans
                            WHERE ans.question_id = q_stat.id AND ans.selected_option_id = opt.id
                        ),
                        'is_correct', CASE WHEN v_is_released THEN EXISTS(
                            SELECT 1 FROM public.assessment_question_keys k WHERE k.question_id = q_stat.id AND k.option_id = opt.id
                        ) ELSE NULL END
                    ) ORDER BY opt.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options opt
                WHERE opt.question_id = q_stat.id
            )
        ) ORDER BY q_stat.sort_order ASC, q_stat.created_at ASC
    ), '[]'::jsonb)
    INTO v_question_progress
    FROM (
        SELECT 
            q.id,
            q.question_text,
            q.question_type,
            q.sort_order,
            q.points,
            q.created_at,
            (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ) as answered_count,
            (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.is_correct = true
            ) as correct_count,
            (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.is_correct = false
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ) as wrong_count
        FROM public.assessment_questions q
        WHERE q.assessment_id = p_assessment_id
          AND (q.is_active_for_assessment IS NULL OR q.is_active_for_assessment = true)
    ) q_stat;

    -- 7. Competition Ranking Scoreboard (Standard Competition Ranking by Total Score ONLY)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', sb.computed_rank,
            'student_name', sb.student_name,
            'score', CASE WHEN v_is_released THEN sb.score ELSE NULL END,
            'question_score', CASE WHEN v_is_released THEN sb.question_score ELSE NULL END,
            'is_tied', sb.is_tied,
            'status', sb.status,
            'submitted_at', sb.submitted_at
        ) ORDER BY sb.computed_rank ASC, sb.total_response_time_seconds ASC NULLS LAST, sb.strike_count ASC, sb.submitted_at ASC NULLS LAST, sb.student_name ASC
    ), '[]'::jsonb)
    INTO v_scoreboard
    FROM (
        SELECT 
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
            att.submitted_at,
            att.strike_count,
            att.total_response_time_seconds
        FROM public.assessment_attempts att
        LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
    ) sb;

    -- 8. Recent Integrity & Proctoring Events
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', l.id,
            'event_type', l.event_type,
            'severity', l.severity,
            'details', l.details,
            'created_at', l.created_at,
            'student_name', COALESCE(sp.full_name, 'Candidate ' || substr(att.student_id::text, 1, 8)),
            'roll_number', COALESCE(sp.roll_number, 'N/A')
        ) ORDER BY l.created_at DESC
    ), '[]'::jsonb)
    INTO v_recent_events
    FROM (
        SELECT *
        FROM public.assessment_event_logs
        WHERE assessment_id = p_assessment_id
        ORDER BY created_at DESC
        LIMIT 50
    ) l
    JOIN public.assessment_attempts att ON att.id = l.attempt_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id;

    RETURN jsonb_build_object(
        'overview', jsonb_build_object(
            'assessment_id', v_asm.id,
            'title', v_asm.title,
            'status', v_asm.status,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'duration_minutes', v_asm.duration_minutes,
            'total_questions', v_asm.total_questions_count,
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

-- ============================================================================
-- 8. REDEFINE admin_get_question_response_details (Confidentiality Guard & Multi-Correct Support)
-- ============================================================================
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
    v_coord_id UUID;
    v_q RECORD;
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_correct_responses JSONB;
    v_wrong_responses JSONB;
    v_skipped_responses JSONB;
    v_correct_answer_text TEXT;
BEGIN
    -- 1. Authorization
    IF p_coordinator_token IS NOT NULL AND length(trim(p_coordinator_token)) > 0 THEN
        SELECT coordinator_id INTO v_coord_id
        FROM public.assessment_coordinator_sessions
        WHERE token = trim(p_coordinator_token)
          AND expires_at > v_now;

        IF v_coord_id IS NULL THEN
            RAISE EXCEPTION 'Invalid or expired coordinator token' USING ERRCODE = '42501';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.assessment_coordinator_assignments
            WHERE coordinator_id = v_coord_id AND assessment_id = p_assessment_id
        ) THEN
            RAISE EXCEPTION 'Access denied: coordinator not assigned to this examination' USING ERRCODE = '42501';
        END IF;
    ELSE
        IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
            RAISE EXCEPTION 'Access denied: administrative privileges required' USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 2. Answer-Release & Confidentiality Enforcement
    -- Sensitive response details remain strictly confidential until the assessment
    -- is officially closed AND the scheduled deadline has passed.
    v_is_released := (
        public.is_admin() 
        OR auth.role() = 'service_role' 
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

    -- Resolve Correct Answer Text for Display (Multi-Correct supported)
    IF v_q.question_type = 'TRUE_FALSE' THEN
        SELECT CASE WHEN k.correct_boolean IS TRUE THEN 'True' ELSE 'False' END INTO v_correct_answer_text
        FROM public.assessment_question_keys k
        WHERE k.question_id = p_question_id AND k.correct_boolean IS NOT NULL
        LIMIT 1;
    ELSE
        SELECT string_agg(opt.option_text, ', ' ORDER BY opt.sort_order ASC) INTO v_correct_answer_text
        FROM public.assessment_question_options opt
        JOIN public.assessment_question_keys k ON k.option_id = opt.id
        WHERE opt.question_id = p_question_id;
    END IF;

    -- 1. Correct Responses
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
        ) ORDER BY sp.roll_number ASC, sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_correct_responses
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
      AND ans.is_correct = true;

    -- 2. Wrong Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', CASE 
                WHEN v_q.question_type = 'TRUE_FALSE' THEN (CASE WHEN ans.selected_boolean IS TRUE THEN 'True' ELSE 'False' END)
                ELSE COALESCE(opt.option_text, 'Incorrect Choice')
            END,
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', ans.points_awarded
        ) ORDER BY sp.roll_number ASC, sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_wrong_responses
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
      AND ans.is_correct = false
      AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL);

    -- 3. Skipped Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', 'No answer submitted',
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', 0.00
        ) ORDER BY sp.roll_number ASC, sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_skipped_responses
    FROM public.assessment_attempts att
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    WHERE att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
      AND NOT EXISTS (
          SELECT 1 FROM public.assessment_attempt_answers ans
          WHERE ans.attempt_id = att.id AND ans.question_id = p_question_id
            AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
      );

    RETURN jsonb_build_object(
        'question_id', v_q.id,
        'question_text', v_q.question_text,
        'points', v_q.points,
        'correct_responses', v_correct_responses,
        'wrong_responses', v_wrong_responses,
        'skipped_responses', v_skipped_responses
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 9. REDEFINE admin_get_student_assessment_report (Total Score Competition Ranking & Security)
-- ============================================================================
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
    v_coord_id UUID;
    v_att RECORD;
    v_asm RECORD;
    v_sp RECORD;
    v_total_points NUMERIC;
    v_rank INT;
    v_is_tied BOOLEAN;
    v_correct_count INT := 0;
    v_wrong_count INT := 0;
    v_skipped_count INT := 0;
    v_breakdown JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    SELECT * INTO v_att FROM public.assessment_attempts WHERE id = p_attempt_id;
    IF v_att IS NULL THEN
        RAISE EXCEPTION 'Attempt not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = v_att.assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Authorization & Confidentiality
    IF p_coordinator_token IS NOT NULL AND length(trim(p_coordinator_token)) > 0 THEN
        SELECT coordinator_id INTO v_coord_id
        FROM public.assessment_coordinator_sessions
        WHERE token = trim(p_coordinator_token) AND expires_at > v_now;

        IF v_coord_id IS NULL THEN
            RAISE EXCEPTION 'Invalid or expired coordinator token' USING ERRCODE = '42501';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.assessment_coordinator_assignments
            WHERE coordinator_id = v_coord_id AND assessment_id = v_asm.id
        ) THEN
            RAISE EXCEPTION 'Access denied: coordinator not assigned to this examination' USING ERRCODE = '42501';
        END IF;

        IF NOT (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time) THEN
            RAISE EXCEPTION 'Student assessment reports remain confidential until the assessment is closed and the official deadline has elapsed'
                USING ERRCODE = '42501';
        END IF;
    ELSE
        IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
            RAISE EXCEPTION 'Access denied: administrative privileges required' USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT * INTO v_sp FROM public.student_profiles WHERE user_id = v_att.student_id;
    SELECT COALESCE(sum(points), 0.00) INTO v_total_points FROM public.assessment_questions WHERE assessment_id = v_asm.id;

    -- Compute Competition Rank & Tie (EXCLUSIVELY by Total Score)
    SELECT 
        computed_rank, is_tied INTO v_rank, v_is_tied
    FROM (
        SELECT 
            id,
            RANK() OVER (
                ORDER BY COALESCE(score, 0.00) DESC
            ) as computed_rank,
            ((count(*) over (
                partition by COALESCE(score, 0.00)
            )) > 1) as is_tied
        FROM public.assessment_attempts
        WHERE assessment_id = v_asm.id AND status IN ('SUBMITTED', 'EXPIRED')
    ) r_sub
    WHERE r_sub.id = p_attempt_id;

    -- Question Breakdown with Multi-Correct Option Support
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q.id,
            'question_text', q.question_text,
            'question_type', q.question_type,
            'points', q.points,
            'selected_answer', CASE 
                WHEN ans.id IS NULL THEN 'Unattempted'
                WHEN q.question_type = 'TRUE_FALSE' THEN (CASE WHEN ans.selected_boolean IS TRUE THEN 'True' ELSE 'False' END)
                ELSE COALESCE(opt.option_text, 'Selected Option')
            END,
            'correct_answer', CASE 
                WHEN q.question_type = 'TRUE_FALSE' THEN (
                    SELECT CASE WHEN k.correct_boolean IS TRUE THEN 'True' ELSE 'False' END
                    FROM public.assessment_question_keys k
                    WHERE k.question_id = q.id AND k.correct_boolean IS NOT NULL LIMIT 1
                )
                ELSE (
                    SELECT string_agg(o2.option_text, ', ' ORDER BY o2.sort_order ASC)
                    FROM public.assessment_question_options o2
                    JOIN public.assessment_question_keys k2 ON k2.option_id = o2.id
                    WHERE o2.question_id = q.id
                )
            END,
            'is_correct', COALESCE(ans.is_correct, false),
            'points_awarded', COALESCE(ans.points_awarded, 0.00)
        ) ORDER BY q.sort_order ASC, q.created_at ASC
    ), '[]'::jsonb)
    INTO v_breakdown
    FROM public.assessment_questions q
    LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q.id AND ans.attempt_id = p_attempt_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE q.assessment_id = v_asm.id;

    -- Counts
    SELECT 
        COUNT(*) FILTER (WHERE ans.is_correct = true),
        COUNT(*) FILTER (WHERE ans.is_correct = false AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL))
    INTO v_correct_count, v_wrong_count
    FROM public.assessment_attempt_answers ans
    WHERE ans.attempt_id = p_attempt_id;

    v_skipped_count := GREATEST(0, v_asm.total_questions_count - (v_correct_count + v_wrong_count));

    RETURN jsonb_build_object(
        'student_name', COALESCE(v_sp.full_name, 'Anonymous Student'),
        'roll_number', COALESCE(v_sp.roll_number, 'N/A'),
        'college', COALESCE(v_sp.college, 'N/A'),
        'department', COALESCE(v_sp.department, 'N/A'),
        'section', v_sp.section,
        'assessment_id', v_asm.id,
        'assessment_title', v_asm.title,
        'status', v_att.status,
        'started_at', v_att.started_at,
        'submitted_at', v_att.submitted_at,
        'elapsed_seconds', CASE 
            WHEN v_att.submitted_at IS NOT NULL AND v_att.started_at IS NOT NULL 
                THEN GREATEST(0, round(extract(epoch from (v_att.submitted_at - v_att.started_at))))
            WHEN v_att.started_at IS NOT NULL 
                THEN GREATEST(0, round(extract(epoch from (v_now - v_att.started_at))))
            ELSE 0
        END,
        'total_score', v_att.score,
        'question_points', v_att.question_score,
        'percentage', CASE WHEN v_total_points > 0 THEN round((v_att.score * 100.0) / v_total_points, 1) ELSE 0.0 END,
        'rank', v_rank,
        'is_tied', COALESCE(v_is_tied, false),
        'correct_count', v_correct_count,
        'wrong_count', v_wrong_count,
        'skipped_count', v_skipped_count,
        'is_passed', (CASE WHEN v_total_points > 0 THEN ((v_att.score * 100.0) / v_total_points) >= v_asm.passing_percentage ELSE false END),
        'passing_percentage', v_asm.passing_percentage,
        'question_breakdown', v_breakdown
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 10. REDEFINE get_assessment_report (Total Score Competition Ranking & Answers Security)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_assessment_report(p_assessment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_is_released BOOLEAN;
    v_total_attempts INT;
    v_submitted_count INT;
    v_expired_count INT;
    v_terminated_count INT;
    v_avg_score NUMERIC(5,2);
    v_highest_score NUMERIC(8,2);
    v_lowest_score NUMERIC(8,2);
    v_total_q_points NUMERIC(8,2);
    v_pass_count INT;
    v_pass_percentage NUMERIC(5,2);
    v_student_breakdown JSONB;
    v_questions_breakdown JSONB;
BEGIN
    -- 1. Authorization: Only allow authenticated admins or service_role
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Access denied: administrative privileges required'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Fetch assessment details
    SELECT * INTO v_asm
    FROM public.assessments
    WHERE id = p_assessment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Answer Release Policy
    v_is_released := (
        public.is_admin() 
        OR auth.role() = 'service_role' 
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 3. Calculate overview aggregates across completed attempts
    SELECT 
        COUNT(*),
        COUNT(*) FILTER (WHERE status = 'SUBMITTED'),
        COUNT(*) FILTER (WHERE status = 'EXPIRED'),
        COUNT(*) FILTER (WHERE status = 'TERMINATED'),
        COALESCE(ROUND(AVG(score), 2), 0.00),
        COALESCE(MAX(score), 0.00),
        COALESCE(MIN(score), 0.00)
    INTO 
        v_total_attempts,
        v_submitted_count,
        v_expired_count,
        v_terminated_count,
        v_avg_score,
        v_highest_score,
        v_lowest_score
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id
      AND status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED');

    -- Total potential points
    SELECT COALESCE(SUM(points), 0.00)
    INTO v_total_q_points
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id
      AND is_active_for_assessment = true;

    -- Passing count
    IF v_total_q_points > 0 THEN
        SELECT COUNT(*)
        INTO v_pass_count
        FROM public.assessment_attempts
        WHERE assessment_id = p_assessment_id
          AND status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
          AND ((score / v_total_q_points) * 100) >= v_asm.passing_percentage;

        v_pass_percentage := ROUND((v_pass_count::numeric / GREATEST(v_total_attempts, 1)) * 100, 2);
    ELSE
        v_pass_count := 0;
        v_pass_percentage := 0.00;
    END IF;

    -- 4. Student Roster Breakdown with Standard Competition Ranking
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', r.rank,
            'is_tied', r.is_tied,
            'attempt_id', r.id,
            'student_id', r.student_id,
            'student_name', r.full_name,
            'roll_number', r.roll_number,
            'department', r.department,
            'year_of_study', r.year_of_study,
            'college', r.college,
            'score', r.score,
            'percentage', CASE WHEN v_total_q_points > 0 THEN ROUND((r.score / v_total_q_points) * 100, 2) ELSE 0.00 END,
            'status', r.status,
            'strike_count', r.strike_count,
            'started_at', r.started_at,
            'submitted_at', r.submitted_at,
            'time_taken_seconds', CASE 
                WHEN r.submitted_at IS NOT NULL AND r.started_at IS NOT NULL 
                THEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (r.submitted_at - r.started_at))))
                ELSE 0 
            END,
            'is_passed', CASE WHEN v_total_q_points > 0 THEN ((r.score / v_total_q_points) * 100) >= v_asm.passing_percentage ELSE false END
        ) ORDER BY r.rank ASC, r.time_taken_seconds ASC NULLS LAST, r.strike_count ASC, r.submitted_at ASC NULLS LAST, r.full_name ASC
    ), '[]'::jsonb)
    INTO v_student_breakdown
    FROM (
        SELECT 
            att.id,
            att.student_id,
            sp.full_name,
            sp.roll_number,
            sp.department,
            sp.year_of_study,
            sp.college,
            att.score,
            att.status,
            att.strike_count,
            att.started_at,
            att.submitted_at,
            CASE 
                WHEN att.submitted_at IS NOT NULL AND att.started_at IS NOT NULL 
                THEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (att.submitted_at - att.started_at))))
                ELSE 0 
            END as time_taken_seconds,
            RANK() OVER (
                ORDER BY COALESCE(att.score, 0.00) DESC
            ) AS rank,
            ((count(*) over (
                partition by COALESCE(att.score, 0.00)
            )) > 1) as is_tied
        FROM public.assessment_attempts att
        LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
          AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
    ) r;

    -- 5. Question Analytics & Options Breakdown (Multi-Correct Supported)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q_stats.id,
            'question_text', q_stats.question_text,
            'question_type', q_stats.question_type,
            'points', q_stats.points,
            'sort_order', q_stats.sort_order,
            'total_attempts', q_stats.total_attempts,
            'correct_count', q_stats.correct_count,
            'accuracy_percentage', q_stats.accuracy_percentage,
            'avg_response_time_seconds', q_stats.avg_resp_time,
            'correct_answer_text', q_stats.correct_answer_text,
            'options_distribution', q_stats.options_distribution
        ) ORDER BY q_stats.sort_order ASC
    ), '[]'::jsonb)
    INTO v_questions_breakdown
    FROM (
        SELECT 
            q.id,
            q.question_text,
            q.question_type,
            q.points,
            q.sort_order,
            (
                SELECT count(*)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
            ) AS total_attempts,
            (
                SELECT count(*)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
                  AND ans.is_correct = true
            ) AS correct_count,
            COALESCE(ROUND((
                SELECT (count(*) FILTER (WHERE ans.is_correct = true)::numeric / GREATEST(count(*), 1)::numeric) * 100
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
            ), 2), 0.00) AS accuracy_percentage,
            COALESCE(ROUND((
                SELECT AVG(ans.response_time_seconds)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.response_time_seconds IS NOT NULL
            ), 2), 0.00) AS avg_resp_time,
            (
                CASE 
                    WHEN v_is_released THEN
                        CASE 
                            WHEN q.question_type = 'TRUE_FALSE' THEN 
                                CASE WHEN (SELECT k.correct_boolean FROM public.assessment_question_keys k WHERE k.question_id = q.id LIMIT 1) IS TRUE THEN 'True' ELSE 'False' END
                            ELSE
                                (
                                    SELECT string_agg(opt.option_text, ', ' ORDER BY opt.sort_order ASC) 
                                    FROM public.assessment_question_options opt
                                    JOIN public.assessment_question_keys k ON k.option_id = opt.id
                                    WHERE opt.question_id = q.id 
                                )
                        END
                    ELSE 'Hidden until assessment closure'
                END
            ) AS correct_answer_text,
            (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'option_id', opt.id,
                        'option_text', opt.option_text,
                        'sort_order', opt.sort_order,
                        'is_correct', CASE WHEN v_is_released THEN EXISTS(
                            SELECT 1 FROM public.assessment_question_keys k WHERE k.option_id = opt.id AND k.question_id = q.id
                        ) ELSE NULL END,
                        'selected_count', (
                            SELECT count(*)
                            FROM public.assessment_attempt_answers ans
                            JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                            WHERE ans.question_id = q.id 
                              AND att.assessment_id = p_assessment_id
                              AND ans.selected_option_id = opt.id
                        )
                    ) ORDER BY opt.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options opt
                WHERE opt.question_id = q.id
            ) AS options_distribution
        FROM public.assessment_questions q
        WHERE q.assessment_id = p_assessment_id AND q.is_active_for_assessment = true
    ) q_stats;

    RETURN jsonb_build_object(
        'success', true,
        'assessment', jsonb_build_object(
            'id', v_asm.id,
            'title', v_asm.title,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'duration_minutes', v_asm.duration_minutes,
            'status', v_asm.status,
            'passing_percentage', v_asm.passing_percentage,
            'total_questions', v_asm.total_questions_count,
            'total_possible_marks', v_total_q_points
        ),
        'summary', jsonb_build_object(
            'total_attempts', v_total_attempts,
            'submitted_count', v_submitted_count,
            'expired_count', v_expired_count,
            'terminated_count', v_terminated_count,
            'pass_count', v_pass_count,
            'fail_count', GREATEST(0, v_total_attempts - v_pass_count),
            'pass_percentage', v_pass_percentage,
            'average_score', v_avg_score,
            'highest_score', v_highest_score,
            'lowest_score', v_lowest_score
        ),
        'students', v_student_breakdown,
        'questions', v_questions_breakdown
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_report(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID) TO authenticated, service_role;

-- ============================================================================
-- 11. REDEFINE admin_reorder_assessment_questions
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_reorder_assessment_questions(
    p_assessment_id UUID,
    p_question_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_idx INT;
    v_qid UUID;
BEGIN
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Access denied: administrative privileges required' USING ERRCODE = '42501';
    END IF;

    IF p_question_ids IS NOT NULL AND array_length(p_question_ids, 1) > 0 THEN
        FOR v_idx IN 1..array_length(p_question_ids, 1) LOOP
            v_qid := p_question_ids[v_idx];
            UPDATE public.assessment_questions
            SET sort_order = v_idx, updated_at = NOW()
            WHERE id = v_qid AND assessment_id = p_assessment_id;
        END LOOP;
    END IF;

    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reorder_assessment_questions(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reorder_assessment_questions(UUID, UUID[]) TO authenticated, service_role;
