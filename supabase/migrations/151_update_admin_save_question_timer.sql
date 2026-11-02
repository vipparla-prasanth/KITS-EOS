-- ============================================================================
-- Migration 151: Update admin_save_question_and_options with time_limit_seconds
-- 
-- Adds p_time_limit_seconds parameter to admin_save_question_and_options,
-- persisting question-wise timer allocations cleanly on insert and update.
-- ============================================================================

DROP FUNCTION IF EXISTS public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN);

CREATE OR REPLACE FUNCTION public.admin_save_question_and_options(
    p_assessment_id UUID,
    p_question_id UUID,
    p_question_text TEXT,
    p_question_type TEXT,
    p_points NUMERIC,
    p_options JSONB, -- Array of objects: [{ "option_text": "...", "is_correct": true }]
    p_correct_boolean BOOLEAN DEFAULT NULL,
    p_time_limit_seconds INT DEFAULT 60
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

    -- Validate and clamp question timer limit (min 5 seconds)
    v_time_limit := COALESCE(p_time_limit_seconds, 60);
    IF v_time_limit < 5 THEN
        v_time_limit := 5;
    END IF;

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
                id, assessment_id, question_text, question_type, points, time_limit_seconds
            )
            VALUES (
                gen_random_uuid(), p_assessment_id, trim(p_question_text), 'MCQ', p_points, v_time_limit
            )
            RETURNING id INTO p_question_id;
        ELSE
            UPDATE public.assessment_questions
            SET question_text = trim(p_question_text),
                question_type = 'MCQ',
                points = p_points,
                time_limit_seconds = v_time_limit,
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
                id, assessment_id, question_text, question_type, points, time_limit_seconds
            )
            VALUES (
                gen_random_uuid(), p_assessment_id, trim(p_question_text), 'TRUE_FALSE', p_points, v_time_limit
            )
            RETURNING id INTO p_question_id;
        ELSE
            UPDATE public.assessment_questions
            SET question_text = trim(p_question_text),
                question_type = 'TRUE_FALSE',
                points = p_points,
                time_limit_seconds = v_time_limit,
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

    RETURN jsonb_build_object('success', true, 'question_id', p_question_id, 'time_limit_seconds', v_time_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_question_and_options(UUID, UUID, TEXT, TEXT, NUMERIC, JSONB, BOOLEAN, INT) TO authenticated, service_role;
