-- ============================================================================
-- Migration 158: Coordinator Assessment Management Parity, Secure Delegation,
-- Response Inspection Hardening & Reconciled Competition Leaderboards
--
-- PURPOSE:
-- 1. Extend Admin assessment management RPCs with coordinator token delegation,
--    enabling coordinators to manage assigned assessments with full parity.
-- 2. Correct option letter calculation to 1-based sort order (1=A, 2=B, 3=C, 4=D).
-- 3. Pre-validate question payloads during question bank imports.
-- 4. Enforce strict, NULL-safe server-side confidentiality boundary for student responses.
-- 5. Scope attempt and assessment deletion to authorized coordinators with safe
--    audit logging and soft-archive protection.
-- 6. Reconcile missing score-only competition leaderboards from Migration 155 with
--    mandatory server-side confidentiality guards:
--    - get_assessment_leaderboard(UUID): score-only competition rank, is_tied calculation,
--      alphabetical tie display, and strict confidentiality guard (status CLOSED & end_time reached).
--    - get_global_assessment_leaderboard(): aggregates strictly closed assessments with elapsed
--      deadlines via standard score-only competition ranking.
-- ============================================================================

BEGIN;

-- Clean up any prior function overloads to prevent PostgREST PGRST202 ambiguous resolution
DROP FUNCTION IF EXISTS public.coordinator_get_assessment_details(UUID, TEXT);
DROP FUNCTION IF EXISTS public.admin_get_assessment_questions(UUID);
DROP FUNCTION IF EXISTS public.admin_get_assessment_questions(UUID, TEXT);
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT);
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.admin_import_assessment_questions(UUID, JSONB, NUMERIC);
DROP FUNCTION IF EXISTS public.admin_import_assessment_questions(UUID, JSONB, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.admin_get_question_response_details(UUID, UUID);
DROP FUNCTION IF EXISTS public.admin_get_question_response_details(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.admin_delete_assessment_attempts(UUID, UUID[]);
DROP FUNCTION IF EXISTS public.admin_delete_assessment_attempts(UUID, UUID[], TEXT);
DROP FUNCTION IF EXISTS public.admin_delete_assessment(UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_delete_assessment(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.get_assessment_leaderboard(UUID);
DROP FUNCTION IF EXISTS public.get_global_assessment_leaderboard();


-- ----------------------------------------------------------------------------
-- 1. COORDINATOR GET ASSESSMENT DETAILS
-- Retrieves full assessment metadata for authorized Admin or assigned Coordinator
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.coordinator_get_assessment_details(
    p_assessment_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_result JSONB;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT to_jsonb(a.*) INTO v_result
    FROM public.assessments a
    WHERE a.id = p_assessment_id;

    IF v_result IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.coordinator_get_assessment_details(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coordinator_get_assessment_details(UUID, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 2. ADMIN GET ASSESSMENT QUESTIONS
-- Retrieves questions and options (answer keys included for authoring/editing)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_assessment_questions(
    p_assessment_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_questions JSONB;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT jsonb_agg(q_row ORDER BY q_row.sort_order)
    INTO v_questions
    FROM (
        SELECT
            q.id,
            q.assessment_id,
            q.question_text,
            q.question_type,
            q.points,
            q.time_limit_seconds,
            COALESCE(q.is_manual_timer, false) AS is_manual_timer,
            q.sort_order,
            q.explanation,
            q.is_active_for_assessment,
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', opt.id,
                        'question_id', opt.question_id,
                        'option_text', opt.option_text,
                        'sort_order', opt.sort_order,
                        'is_correct', EXISTS (
                            SELECT 1 FROM public.assessment_question_keys k
                            WHERE k.question_id = q.id AND k.option_id = opt.id
                        )
                    ) ORDER BY opt.sort_order
                )
                FROM public.assessment_question_options opt
                WHERE opt.question_id = q.id
            ) AS options,
            (
                SELECT k.correct_boolean
                FROM public.assessment_question_keys k
                WHERE k.question_id = q.id AND k.option_id IS NULL
                LIMIT 1
            ) AS correct_boolean
        FROM public.assessment_questions q
        WHERE q.assessment_id = p_assessment_id
    ) q_row;

    RETURN COALESCE(v_questions, '[]'::jsonb);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_assessment_questions(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_assessment_questions(UUID, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 3. ADMIN SAVE QUESTION AND OPTIONS
-- Declared signature has exactly 10 parameters.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_save_question_and_options(
    p_assessment_id UUID,
    p_question_id UUID,
    p_question_text TEXT,
    p_question_type TEXT,
    p_points NUMERIC,
    p_options JSONB,
    p_correct_boolean BOOLEAN,
    p_time_limit_seconds INT DEFAULT 60,
    p_is_manual_timer BOOLEAN DEFAULT FALSE,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_question_id UUID;
    v_next_sort INT;
    v_opt RECORD;
    v_has_correct_option BOOLEAN := false;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    IF p_question_text IS NULL OR trim(p_question_text) = '' THEN
        RAISE EXCEPTION 'Question text cannot be empty' USING ERRCODE = '22023';
    END IF;

    IF p_question_type NOT IN ('MCQ', 'TRUE_FALSE') THEN
        RAISE EXCEPTION 'Unsupported question type: %', p_question_type USING ERRCODE = '22023';
    END IF;

    IF p_question_type = 'MCQ' THEN
        IF p_options IS NULL OR jsonb_array_length(p_options) < 2 THEN
            RAISE EXCEPTION 'Multiple choice questions require at least two answer options' USING ERRCODE = '22023';
        END IF;

        FOR v_opt IN SELECT * FROM jsonb_to_recordset(p_options) AS x(option_text TEXT, is_correct BOOLEAN) LOOP
            IF v_opt.is_correct = true THEN
                v_has_correct_option := true;
            END IF;
        END LOOP;

        IF NOT v_has_correct_option THEN
            RAISE EXCEPTION 'Multiple choice questions must have at least one correct option designated' USING ERRCODE = '22023';
        END IF;
    ELSIF p_question_type = 'TRUE_FALSE' THEN
        IF p_correct_boolean IS NULL THEN
            RAISE EXCEPTION 'True/False questions require an explicit correct answer' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF p_question_id IS NOT NULL THEN
        SELECT id INTO v_question_id
        FROM public.assessment_questions
        WHERE id = p_question_id AND assessment_id = p_assessment_id;

        IF v_question_id IS NULL THEN
            RAISE EXCEPTION 'Question not found in this assessment' USING ERRCODE = 'P0002';
        END IF;

        UPDATE public.assessment_questions
        SET
            question_text = trim(p_question_text),
            question_type = p_question_type,
            points = GREATEST(0.5, p_points),
            time_limit_seconds = GREATEST(10, COALESCE(p_time_limit_seconds, 60)),
            is_manual_timer = COALESCE(p_is_manual_timer, false),
            updated_at = clock_timestamp()
        WHERE id = v_question_id;

        DELETE FROM public.assessment_question_options WHERE question_id = v_question_id;
        DELETE FROM public.assessment_question_keys WHERE question_id = v_question_id;
    ELSE
        SELECT COALESCE(MAX(sort_order), 0) + 1 INTO v_next_sort
        FROM public.assessment_questions
        WHERE assessment_id = p_assessment_id;

        INSERT INTO public.assessment_questions (
            assessment_id,
            question_text,
            question_type,
            points,
            time_limit_seconds,
            is_manual_timer,
            sort_order
        ) VALUES (
            p_assessment_id,
            trim(p_question_text),
            p_question_type,
            GREATEST(0.5, p_points),
            GREATEST(10, COALESCE(p_time_limit_seconds, 60)),
            COALESCE(p_is_manual_timer, false),
            v_next_sort
        ) RETURNING id INTO v_question_id;
    END IF;

    IF p_question_type = 'MCQ' AND p_options IS NOT NULL THEN
        DECLARE
            v_opt_id UUID;
            v_opt_sort INT := 1;
        BEGIN
            FOR v_opt IN SELECT * FROM jsonb_to_recordset(p_options) AS x(option_text TEXT, is_correct BOOLEAN) LOOP
                INSERT INTO public.assessment_question_options (
                    question_id,
                    option_text,
                    sort_order
                ) VALUES (
                    v_question_id,
                    trim(v_opt.option_text),
                    v_opt_sort
                ) RETURNING id INTO v_opt_id;

                IF v_opt.is_correct = true THEN
                    INSERT INTO public.assessment_question_keys (
                        question_id,
                        option_id
                    ) VALUES (
                        v_question_id,
                        v_opt_id
                    );
                END IF;

                v_opt_sort := v_opt_sort + 1;
            END LOOP;
        END;
    ELSIF p_question_type = 'TRUE_FALSE' THEN
        INSERT INTO public.assessment_question_keys (
            question_id,
            correct_boolean
        ) VALUES (
            v_question_id,
            p_correct_boolean
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'question_id', v_question_id
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT, BOOLEAN, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 4. ADMIN IMPORT ASSESSMENT QUESTIONS
-- Atomic bulk import with strict validation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_import_assessment_questions(
    p_assessment_id UUID,
    p_questions JSONB,
    p_default_points NUMERIC DEFAULT 5,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_q RECORD;
    v_next_sort INT;
    v_imported_count INT := 0;
    v_q_id UUID;
    v_opt RECORD;
    v_opt_id UUID;
    v_opt_sort INT;
    v_has_correct BOOLEAN;
    v_q_idx INT := 0;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    IF p_questions IS NULL OR jsonb_array_length(p_questions) = 0 THEN
        RAISE EXCEPTION 'No questions provided for import' USING ERRCODE = '22023';
    END IF;

    -- Pre-validation loop: enforce integrity before any insertions occur
    FOR v_q IN SELECT * FROM jsonb_to_recordset(p_questions) AS x(
        question_text TEXT,
        question_type TEXT,
        points NUMERIC,
        options JSONB,
        correct_boolean BOOLEAN
    ) LOOP
        v_q_idx := v_q_idx + 1;

        IF v_q.question_text IS NULL OR trim(v_q.question_text) = '' THEN
            RAISE EXCEPTION 'Question % has empty question text', v_q_idx USING ERRCODE = '22023';
        END IF;

        IF v_q.question_type = 'MCQ' THEN
            IF v_q.options IS NULL OR jsonb_array_length(v_q.options) < 2 THEN
                RAISE EXCEPTION 'Question % (MCQ) requires at least two options', v_q_idx USING ERRCODE = '22023';
            END IF;

            v_has_correct := false;
            FOR v_opt IN SELECT * FROM jsonb_to_recordset(v_q.options) AS o(option_text TEXT, is_correct BOOLEAN) LOOP
                IF v_opt.is_correct = true THEN
                    v_has_correct := true;
                END IF;
            END LOOP;

            IF NOT v_has_correct THEN
                RAISE EXCEPTION 'Question % (MCQ) must have at least one correct option designated', v_q_idx USING ERRCODE = '22023';
            END IF;
        ELSIF v_q.question_type = 'TRUE_FALSE' THEN
            IF v_q.correct_boolean IS NULL THEN
                RAISE EXCEPTION 'Question % (TRUE_FALSE) requires an explicit boolean answer', v_q_idx USING ERRCODE = '22023';
            END IF;
        ELSE
            RAISE EXCEPTION 'Question % has invalid question type: %', v_q_idx, v_q.question_type USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- Insertion loop
    SELECT COALESCE(MAX(sort_order), 0) + 1 INTO v_next_sort
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id;

    FOR v_q IN SELECT * FROM jsonb_to_recordset(p_questions) AS x(
        question_text TEXT,
        question_type TEXT,
        points NUMERIC,
        options JSONB,
        correct_boolean BOOLEAN
    ) LOOP
        INSERT INTO public.assessment_questions (
            assessment_id,
            question_text,
            question_type,
            points,
            sort_order
        ) VALUES (
            p_assessment_id,
            trim(v_q.question_text),
            v_q.question_type,
            COALESCE(v_q.points, p_default_points, 5),
            v_next_sort
        ) RETURNING id INTO v_q_id;

        IF v_q.question_type = 'MCQ' AND v_q.options IS NOT NULL THEN
            v_opt_sort := 1;
            FOR v_opt IN SELECT * FROM jsonb_to_recordset(v_q.options) AS o(option_text TEXT, is_correct BOOLEAN) LOOP
                INSERT INTO public.assessment_question_options (
                    question_id,
                    option_text,
                    sort_order
                ) VALUES (
                    v_q_id,
                    trim(v_opt.option_text),
                    v_opt_sort
                ) RETURNING id INTO v_opt_id;

                IF v_opt.is_correct = true THEN
                    INSERT INTO public.assessment_question_keys (
                        question_id,
                        option_id
                    ) VALUES (
                        v_q_id,
                        v_opt_id
                    );
                END IF;

                v_opt_sort := v_opt_sort + 1;
            END LOOP;
        ELSIF v_q.question_type = 'TRUE_FALSE' THEN
            INSERT INTO public.assessment_question_keys (
                question_id,
                correct_boolean
            ) VALUES (
                v_q_id,
                v_q.correct_boolean
            );
        END IF;

        v_next_sort := v_next_sort + 1;
        v_imported_count := v_imported_count + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'imported_count', v_imported_count
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_import_assessment_questions(UUID, JSONB, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_assessment_questions(UUID, JSONB, NUMERIC, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 5. ADMIN GET QUESTION RESPONSE DETAILS
-- Confidentiality boundary: NULL-safe check
-- (status IS DISTINCT FROM 'CLOSED' OR end_time IS NULL OR clock_timestamp() < end_time)
-- Option letter mapping: 1-based sort_order (1=A, 2=B, 3=C, 4=D)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_question_response_details(
    p_assessment_id UUID,
    p_question_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_asm RECORD;
    v_q RECORD;
    v_correct_json JSONB;
    v_wrong_json JSONB;
    v_skipped_json JSONB;
    v_correct_key TEXT;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT * INTO v_asm
    FROM public.assessments
    WHERE id = p_assessment_id;

    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Strict NULL-safe server-side confidentiality boundary enforcement
    IF v_asm.status IS DISTINCT FROM 'CLOSED' OR v_asm.end_time IS NULL OR clock_timestamp() < v_asm.end_time THEN
        RAISE EXCEPTION 'Assessment responses and results are only available after the assessment has concluded (status CLOSED and end time reached)'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_q
    FROM public.assessment_questions
    WHERE id = p_question_id AND assessment_id = p_assessment_id;

    IF v_q IS NULL THEN
        RAISE EXCEPTION 'Question not found' USING ERRCODE = 'P0002';
    END IF;

    -- Correct key text
    IF v_q.question_type = 'MCQ' THEN
        SELECT string_agg(
            chr(65 + GREATEST(0, opt.sort_order - 1)) || ': ' || opt.option_text,
            ', ' ORDER BY opt.sort_order
        ) INTO v_correct_key
        FROM public.assessment_question_keys k
        JOIN public.assessment_question_options opt ON opt.id = k.option_id
        WHERE k.question_id = p_question_id;
    ELSIF v_q.question_type = 'TRUE_FALSE' THEN
        SELECT CASE WHEN k.correct_boolean THEN 'TRUE' ELSE 'FALSE' END INTO v_correct_key
        FROM public.assessment_question_keys k
        WHERE k.question_id = p_question_id AND k.option_id IS NULL
        LIMIT 1;
    END IF;

    -- Correct responses (strictly finalized attempts: SUBMITTED, EXPIRED)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', att.id,
            'student_id', u.id,
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'department', sp.department,
            'section', sp.section,
            'college', COALESCE(sp.college, 'KITS'),
            'selected_option_id', ans.selected_option_id,
            'selected_option_letter', CASE
                WHEN opt2.sort_order IS NOT NULL THEN chr(65 + GREATEST(0, opt2.sort_order - 1))
                ELSE NULL
            END,
            'selected_option_text', CASE
                WHEN ans.selected_boolean IS NOT NULL THEN CASE WHEN ans.selected_boolean THEN 'TRUE' ELSE 'FALSE' END
                ELSE opt2.option_text
            END,
            'marks_awarded', ans.points_awarded,
            'is_correct', true,
            'correct_answer_text', v_correct_key
        ) ORDER BY COALESCE(sp.full_name, '')
    ), '[]'::jsonb) INTO v_correct_json
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    JOIN public.users u ON u.id = att.student_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
    LEFT JOIN public.assessment_question_options opt2 ON opt2.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND ans.is_correct = true
      AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL);

    -- Wrong responses (strictly finalized attempts: SUBMITTED, EXPIRED)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', att.id,
            'student_id', u.id,
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'department', sp.department,
            'section', sp.section,
            'college', COALESCE(sp.college, 'KITS'),
            'selected_option_id', ans.selected_option_id,
            'selected_option_letter', CASE
                WHEN opt2.sort_order IS NOT NULL THEN chr(65 + GREATEST(0, opt2.sort_order - 1))
                ELSE NULL
            END,
            'selected_option_text', CASE
                WHEN ans.selected_boolean IS NOT NULL THEN CASE WHEN ans.selected_boolean THEN 'TRUE' ELSE 'FALSE' END
                ELSE opt2.option_text
            END,
            'marks_awarded', ans.points_awarded,
            'is_correct', false,
            'correct_answer_text', v_correct_key
        ) ORDER BY COALESCE(sp.full_name, '')
    ), '[]'::jsonb) INTO v_wrong_json
    FROM public.assessment_attempt_answers ans
    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
    JOIN public.users u ON u.id = att.student_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
    LEFT JOIN public.assessment_question_options opt2 ON opt2.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND ans.is_correct = false
      AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL);

    -- Skipped responses (strictly finalized attempts: SUBMITTED, EXPIRED)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', att.id,
            'student_id', u.id,
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'department', sp.department,
            'section', sp.section,
            'college', COALESCE(sp.college, 'KITS'),
            'selected_option_id', NULL,
            'selected_option_letter', NULL,
            'selected_option_text', 'Skipped / Unanswered',
            'marks_awarded', 0,
            'is_correct', false,
            'correct_answer_text', v_correct_key
        ) ORDER BY COALESCE(sp.full_name, '')
    ), '[]'::jsonb) INTO v_skipped_json
    FROM public.assessment_attempts att
    JOIN public.users u ON u.id = att.student_id
    LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
    WHERE att.assessment_id = p_assessment_id
      AND att.status IN ('SUBMITTED', 'EXPIRED')
      AND NOT EXISTS (
          SELECT 1 FROM public.assessment_attempt_answers ans
          WHERE ans.attempt_id = att.id 
            AND ans.question_id = p_question_id
            AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
      );

    RETURN jsonb_build_object(
        'question_id', p_question_id,
        'question_text', v_q.question_text,
        'question_type', v_q.question_type,
        'points', v_q.points,
        'correct_answer_text', v_correct_key,
        'correct_responses', v_correct_json,
        'wrong_responses', v_wrong_json,
        'skipped_responses', v_skipped_json
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 6. ADMIN DELETE ASSESSMENT ATTEMPTS
-- Scoped deletion: enforces that all attempts belong to p_assessment_id
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_assessment_attempts(
    p_assessment_id UUID,
    p_attempt_ids UUID[],
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_foreign_count INT;
    v_deleted_count INT := 0;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    IF p_attempt_ids IS NULL OR array_length(p_attempt_ids, 1) = 0 THEN
        RETURN jsonb_build_object(
            'success', true,
            'deleted_count', 0,
            'message', 'No attempts specified'
        );
    END IF;

    -- Guard against cross-assessment attempt deletion
    SELECT COUNT(*) INTO v_foreign_count
    FROM public.assessment_attempts
    WHERE id = ANY(p_attempt_ids) AND assessment_id != p_assessment_id;

    IF v_foreign_count > 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'FOREIGN_ASSESSMENT_ATTEMPTS',
            'message', 'Operation rejected: one or more attempt IDs belong to another assessment'
        );
    END IF;

    -- Execute deletion (cascades to answers and violations)
    DELETE FROM public.assessment_attempts
    WHERE id = ANY(p_attempt_ids) AND assessment_id = p_assessment_id;

    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    -- Audit log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    ) VALUES (
        v_actor_id,
        'ASSESSMENT_ATTEMPTS_DELETED',
        'assessments',
        p_assessment_id,
        jsonb_build_object(
            'deleted_count', v_deleted_count,
            'attempt_ids', p_attempt_ids,
            'deleted_at', clock_timestamp()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'deleted_count', v_deleted_count,
        'message', format('Successfully deleted %s attempt record(s)', v_deleted_count)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_delete_assessment_attempts(UUID, UUID[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_assessment_attempts(UUID, UUID[], TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 7. ADMIN DELETE ASSESSMENT
-- Safe archive protection when student attempts exist
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_assessment(
    p_assessment_id UUID,
    p_force_permanent BOOLEAN DEFAULT FALSE,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_actor_id UUID;
    v_asm RECORD;
    v_attempts_count INT := 0;
BEGIN
    v_actor_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT * INTO v_asm
    FROM public.assessments
    WHERE id = p_assessment_id;

    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT COUNT(*) INTO v_attempts_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id;

    -- If student attempts exist and permanent deletion was requested, force safe archive instead
    IF v_attempts_count > 0 AND p_force_permanent = true THEN
        UPDATE public.assessments
        SET
            status = 'ARCHIVED',
            is_deleted = true,
            deleted_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE id = p_assessment_id;

        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            metadata
        ) VALUES (
            v_actor_id,
            'ASSESSMENT_SAFE_ARCHIVED',
            'assessments',
            p_assessment_id,
            jsonb_build_object(
                'reason', 'Permanent deletion overridden: student records exist. Safely archived.',
                'attempts_count', v_attempts_count,
                'archived_at', clock_timestamp()
            )
        );

        RETURN jsonb_build_object(
            'success', true,
            'action', 'ARCHIVED',
            'is_permanent', false,
            'attempts_count', v_attempts_count,
            'message', 'Assessment contains active student records. Safely archived to preserve institutional audit trails.'
        );
    END IF;

    -- If safe archive requested (p_force_permanent = false)
    IF NOT p_force_permanent THEN
        UPDATE public.assessments
        SET
            status = 'ARCHIVED',
            is_deleted = true,
            deleted_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE id = p_assessment_id;

        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            metadata
        ) VALUES (
            v_actor_id,
            'ASSESSMENT_ARCHIVED',
            'assessments',
            p_assessment_id,
            jsonb_build_object(
                'attempts_count', v_attempts_count,
                'archived_at', clock_timestamp()
            )
        );

        RETURN jsonb_build_object(
            'success', true,
            'action', 'ARCHIVED',
            'is_permanent', false,
            'attempts_count', v_attempts_count,
            'message', 'Assessment archived successfully.'
        );
    END IF;

    -- Permanent deletion when NO student attempts exist
    DELETE FROM public.assessments WHERE id = p_assessment_id;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    ) VALUES (
        v_actor_id,
        'ASSESSMENT_PERMANENTLY_DELETED',
        'assessments',
        p_assessment_id,
        jsonb_build_object(
            'purged_at', clock_timestamp()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'action', 'PERMANENTLY_DELETED',
        'is_permanent', true,
        'attempts_count', 0,
        'message', 'Assessment permanently deleted.'
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_delete_assessment(UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_assessment(UUID, BOOLEAN, TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 8. GET ASSESSMENT LEADERBOARD (Reconciled from Migration 155 with Confidentiality Guard)
-- Authoritative single-assessment competition leaderboard.
-- Strict Server-Side Confidentiality Guard:
--   - Assessment must exist (P0002)
--   - Assessment status must be exactly 'CLOSED'
--   - end_time must not be NULL
--   - clock_timestamp() must be >= end_time
-- Standard competition ranking: RANK() OVER (ORDER BY COALESCE(a.score, 0.00) DESC).
-- Strict score-only criteria: no time, strikes, duration or student ID tie-breakers.
-- Calculates is_tied = true when peer candidates share the exact score.
-- Stable alphabetical display ordering: ORDER BY rank ASC, st.full_name ASC, a.id ASC.
-- Preserves expected 8-column API return shape.
-- ----------------------------------------------------------------------------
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
    -- Results and leaderboard remain confidential until status is CLOSED and scheduled end_time has passed.
    IF v_asm.status IS DISTINCT FROM 'CLOSED' OR v_asm.end_time IS NULL OR clock_timestamp() < v_asm.end_time THEN
        RAISE EXCEPTION 'Assessment leaderboard is only available after the assessment has concluded (status CLOSED and end time reached)'
            USING ERRCODE = '42501';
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
-- 9. GET GLOBAL ASSESSMENT LEADERBOARD (Reconciled from Migration 155 with Confidentiality Guard)
-- Authoritative cross-assessment global leaderboard.
-- Standard competition ranking: RANK() OVER (ORDER BY sa.total_score DESC).
-- Strict Server-Side Confidentiality Guard:
--   - Excludes assessments unless status = 'CLOSED' AND end_time IS NOT NULL AND clock_timestamp() >= end_time.
--   - include_in_global_leaderboard must be true.
-- Strictly filters out unfinalized or disqualified attempts (status IN SUBMITTED, EXPIRED).
-- Stable alphabetical display ordering.
-- ----------------------------------------------------------------------------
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
'Authoritative global assessment leaderboard. Server-enforced confidentiality: aggregates strictly CLOSED assessments with past end_time. Ranks candidates strictly via RANK() OVER (ORDER BY total_score DESC). Excludes terminated attempts. Stable alphabetical tie display.';


-- ----------------------------------------------------------------------------
-- 10. MIGRATION TRACKING RECORD
-- Explicit tracking insert for CLI execution via supabase db query --linked --file
-- ----------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261101040000', '158_coordinator_assessment_management_parity')
ON CONFLICT (version) DO NOTHING;

COMMIT;
