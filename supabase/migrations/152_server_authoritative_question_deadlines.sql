-- ============================================================================
-- Migration 152: Server-Authoritative Question Deadlines & Manual Timer Tracking
-- 
-- 1. Adds is_manual_timer column to assessment_questions to distinguish
--    automatic time allocation from administrator manual overrides.
-- 2. Updates admin_save_question_and_options to accept and persist p_is_manual_timer.
-- 3. Hardens student_autosave_answer to enforce server-authoritative cumulative
--    question-level deadlines with a 10-second network latency grace window,
--    preventing stale clients from submitting answers after question expiry.
-- ============================================================================

-- 1. Schema Enhancement: is_manual_timer on assessment_questions
ALTER TABLE public.assessment_questions 
ADD COLUMN IF NOT EXISTS is_manual_timer BOOLEAN NOT NULL DEFAULT FALSE;

-- Data Preservation: Preserve existing customized question timers
-- Any pre-existing question whose time_limit_seconds differs from the uniform duration/count allocation
-- is marked as is_manual_timer = TRUE so it is not inadvertently overwritten during future revisions.
UPDATE public.assessment_questions q
SET is_manual_timer = TRUE
FROM public.assessments a
WHERE q.assessment_id = a.id
  AND q.time_limit_seconds IS NOT NULL
  AND a.total_questions_count > 0
  AND a.duration_minutes > 0
  AND q.time_limit_seconds <> ROUND((a.duration_minutes * 60)::numeric / a.total_questions_count);

-- 2. Update admin_save_question_and_options with p_is_manual_timer
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT);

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

    -- Validate and clamp question timer limit (min 1 second)
    v_time_limit := COALESCE(p_time_limit_seconds, 60);
    IF v_time_limit < 1 THEN
        v_time_limit := 1;
    END IF;

    v_is_manual := COALESCE(p_is_manual_timer, FALSE);

    IF p_question_type = 'MCQ' THEN
        IF p_options IS NULL OR jsonb_typeof(p_options) != 'array' THEN
            RAISE EXCEPTION 'MCQ options must be a non-NULL JSON array' USING ERRCODE = '22023';
        END IF;

        v_opt_count := jsonb_array_length(p_options);
        IF v_opt_count < 3 OR v_opt_count > 5 THEN
            RAISE EXCEPTION 'MCQ questions must have between 3 and 5 options (received %)', v_opt_count
                USING ERRCODE = '22023';
        END IF;

        FOR v_opt IN SELECT * FROM jsonb_array_elements(p_options) LOOP
            IF jsonb_typeof(v_opt) != 'object' THEN
                RAISE EXCEPTION 'Malformed option element: option must be a JSON object' USING ERRCODE = '22023';
            END IF;

            v_opt_text := trim(v_opt->>'option_text');
            IF v_opt_text IS NULL OR length(v_opt_text) = 0 THEN
                RAISE EXCEPTION 'Option text cannot be NULL, empty, or whitespace' USING ERRCODE = '22023';
            END IF;

            IF v_opt->'is_correct' IS NULL OR jsonb_typeof(v_opt->'is_correct') != 'boolean' THEN
                RAISE EXCEPTION 'Option is_correct must be a non-NULL boolean' USING ERRCODE = '22023';
            END IF;

            IF (v_opt->>'is_correct')::BOOLEAN IS TRUE THEN
                v_correct_count := v_correct_count + 1;
            END IF;
        END LOOP;

        IF v_correct_count != 1 THEN
            RAISE EXCEPTION 'MCQ question must have exactly one correct option (found %)', v_correct_count
                USING ERRCODE = '22023';
        END IF;

    ELSIF p_question_type = 'TRUE_FALSE' THEN
        IF p_correct_boolean IS NULL THEN
            RAISE EXCEPTION 'True/False questions require a non-NULL boolean correct answer' USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 2. ROOT LOCK: Serializes against concurrent publication and edits
    SELECT status INTO v_status
    FROM public.assessments
    WHERE id = p_assessment_id
    FOR UPDATE;

    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_status IS DISTINCT FROM 'DRAFT' THEN
        RAISE EXCEPTION 'Assessment is in % status and cannot be modified', v_status
            USING ERRCODE = '22023';
    END IF;

    -- 3. QUESTION OWNERSHIP VALIDATION: Prevent cross-assessment corruption
    IF p_question_id IS NOT NULL THEN
        SELECT assessment_id INTO v_existing_assessment_id
        FROM public.assessment_questions
        WHERE id = p_question_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Question % not found', p_question_id USING ERRCODE = 'P0002';
        END IF;

        IF v_existing_assessment_id IS DISTINCT FROM p_assessment_id THEN
            RAISE EXCEPTION 'Cross-assessment modification rejected: question % belongs to assessment %, not %',
                p_question_id, v_existing_assessment_id, p_assessment_id
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 4. ATOMIC MUTATION WITH FOREIGN-KEY-SAFE DELETION ORDER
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

        FOR v_opt IN SELECT * FROM jsonb_array_elements(p_options) LOOP
            INSERT INTO public.assessment_question_options (question_id, option_text)
            VALUES (p_question_id, trim(v_opt->>'option_text'))
            RETURNING id INTO v_opt_id;

            IF (v_opt->>'is_correct')::BOOLEAN IS TRUE THEN
                INSERT INTO public.assessment_question_keys (question_id, option_id, correct_boolean)
                VALUES (p_question_id, v_opt_id, NULL);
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
        'question_id', p_question_id, 
        'time_limit_seconds', v_time_limit,
        'is_manual_timer', v_is_manual
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN) TO authenticated, service_role;


-- 3. Hardened student_autosave_answer with Server-Authoritative Question Deadlines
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
    v_response_time_seconds NUMERIC(10,2) := 0.00;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_total_q_score NUMERIC(8,2) := 0.00;
    v_total_resp_time NUMERIC(10,2) := 0.00;
    v_correct_count INT := 0;
    v_answered_count INT := 0;
    v_finalize_res JSONB;
    v_target_revision BIGINT;
    v_q_idx INT := 0;
    v_curr_id UUID;
    v_cum_seconds INT := 0;
    v_curr_time_limit INT;
    v_q_deadline TIMESTAMPTZ;
    v_grace_interval INTERVAL := interval '10 seconds'; -- Network latency grace window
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

    -- 2. Enforce Hard Overall Expiry Boundary
    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    IF v_now > v_attempt.deadline OR (v_asm.end_time IS NOT NULL AND v_now > v_asm.end_time) THEN
        v_finalize_res := public.internal_finalize_attempt(v_attempt.id, 'EXPIRED', 'Autosave after overall deadline elapsed');
        RETURN jsonb_build_object('success', false, 'status', 'EXPIRED', 'message', 'Assessment deadline elapsed');
    END IF;

    -- 3. Validate Question Belongs to Assessment
    SELECT * INTO v_q FROM public.assessment_questions
    WHERE id = p_question_id AND assessment_id = v_attempt.assessment_id;
    IF v_q IS NULL THEN
        RAISE EXCEPTION 'Question does not belong to this assessment' USING ERRCODE = '22023';
    END IF;

    -- 4. SERVER-AUTHORITATIVE QUESTION-SPECIFIC DEADLINE ENFORCEMENT
    -- If the attempt has question_order and the question has a time limit,
    -- calculate cumulative deadline from attempt.started_at
    IF v_attempt.question_order IS NOT NULL AND array_length(v_attempt.question_order, 1) > 0 THEN
        v_cum_seconds := 0;
        FOR v_q_idx IN 1..array_length(v_attempt.question_order, 1) LOOP
            v_curr_id := v_attempt.question_order[v_q_idx];
            SELECT COALESCE(time_limit_seconds, 60) INTO v_curr_time_limit
            FROM public.assessment_questions WHERE id = v_curr_id;

            v_cum_seconds := v_cum_seconds + COALESCE(v_curr_time_limit, 60);

            IF v_curr_id = p_question_id THEN
                -- Cumulative deadline for this question + network grace window
                v_q_deadline := v_attempt.started_at + (v_cum_seconds * interval '1 second') + v_grace_interval;
                IF v_now > v_q_deadline THEN
                    RETURN jsonb_build_object(
                        'success', false,
                        'status', 'QUESTION_EXPIRED',
                        'question_expired', true,
                        'message', 'Question time limit has elapsed on the server'
                    );
                END IF;
                EXIT;
            END IF;
        END LOOP;
    END IF;

    -- 5. Authoritative Server-Side Correctness Check (Isolated Answer Keys)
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

    IF v_is_correct THEN
        v_points_awarded := v_q.points;
    ELSE
        v_points_awarded := 0.00;
    END IF;

    -- Calculate response time elapsed since attempt started
    v_response_time_seconds := GREATEST(0.00, round(EXTRACT(EPOCH FROM (v_now - v_attempt.started_at))::numeric, 2));

    -- 6. Monotonic Revision Barrier: Prevent Stale Overwrites
    SELECT * INTO v_existing FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id AND question_id = p_question_id
    FOR UPDATE;

    IF v_existing IS NOT NULL THEN
        IF p_client_revision IS NOT NULL THEN
            IF v_existing.client_revision IS NOT NULL AND p_client_revision <= v_existing.client_revision THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'stale_rejected', true,
                    'current_revision', v_existing.client_revision,
                    'status', 'IN_PROGRESS',
                    'message', 'Stale revision rejected'
                );
            END IF;
            v_target_revision := p_client_revision;
        ELSE
            IF v_existing.client_revision IS NOT NULL AND v_existing.client_revision > 1 THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'stale_rejected', true,
                    'current_revision', v_existing.client_revision,
                    'status', 'IN_PROGRESS',
                    'message', 'Legacy write rejected by newer revision'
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

    -- 7. Update Aggregates on Assessment Attempt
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
COMMENT ON FUNCTION public.student_autosave_answer(UUID, UUID, UUID, BOOLEAN, BIGINT) IS 'Draft Migration 152: Autosaves answer with atomic monotonic revision enforcement and server-authoritative question deadlines.';
