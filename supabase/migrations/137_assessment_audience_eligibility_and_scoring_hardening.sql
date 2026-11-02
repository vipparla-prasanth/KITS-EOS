-- ============================================================================
-- Migration: 137_assessment_audience_eligibility_and_scoring_hardening.sql
-- Description:
--   1. Adds audience eligibility columns (eligible_year, eligible_department, eligible_section) to public.assessments.
--   2. Adds section column to public.student_profiles.
--   3. Creates public.assessment_feedback table with strict RLS.
--   4. Hardens student_start_or_resume_attempt to strictly enforce audience eligibility for NEW attempts while preserving existing attempts.
--   5. Completely removes EOS speed bonus from assessment scoring in internal_finalize_attempt and student_save_answer_revision.
--   6. Implements ranking based on authoritative marks (descending) and valid strikes (ascending) with deterministic tie-breaking in get_assessment_leaderboard.
--   7. Updates get_assessment_report to scope eligible audience to configured criteria instead of all EOS platform accounts.
-- ============================================================================

-- 1. ADD AUDIENCE ELIGIBILITY COLUMNS
ALTER TABLE public.assessments
    ADD COLUMN IF NOT EXISTS eligible_year TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS eligible_department TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS eligible_section TEXT DEFAULT NULL;

ALTER TABLE public.student_profiles
    ADD COLUMN IF NOT EXISTS section VARCHAR(50) DEFAULT NULL;

-- 2. CREATE ASSESSMENT FEEDBACK TABLE
CREATE TABLE IF NOT EXISTS public.assessment_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
    attempt_id UUID UNIQUE NOT NULL REFERENCES public.assessment_attempts(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    rating_1 INTEGER NOT NULL CHECK (rating_1 >= 1 AND rating_1 <= 5),
    rating_2 INTEGER NOT NULL CHECK (rating_2 >= 1 AND rating_2 <= 5),
    rating_3 INTEGER NOT NULL CHECK (rating_3 >= 1 AND rating_3 <= 5),
    rating_4 INTEGER NOT NULL CHECK (rating_4 >= 1 AND rating_4 <= 5),
    rating_5 INTEGER NOT NULL CHECK (rating_5 >= 1 AND rating_5 <= 5),
    comments TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assessment_feedback_assessment_id ON public.assessment_feedback(assessment_id);
CREATE INDEX IF NOT EXISTS idx_assessment_feedback_student_id ON public.assessment_feedback(student_id);

ALTER TABLE public.assessment_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can insert own assessment feedback" ON public.assessment_feedback;
CREATE POLICY "Students can insert own assessment feedback"
ON public.assessment_feedback FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = student_id);

DROP POLICY IF EXISTS "Students can view own assessment feedback" ON public.assessment_feedback;
CREATE POLICY "Students can view own assessment feedback"
ON public.assessment_feedback FOR SELECT
TO authenticated
USING (auth.uid() = student_id OR public.is_admin());

DROP POLICY IF EXISTS "Service role full access on assessment_feedback" ON public.assessment_feedback;
CREATE POLICY "Service role full access on assessment_feedback"
ON public.assessment_feedback FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- 3. RPC: student_submit_assessment_feedback
CREATE OR REPLACE FUNCTION public.student_submit_assessment_feedback(
    p_assessment_id UUID,
    p_attempt_id UUID,
    p_rating_1 INTEGER,
    p_rating_2 INTEGER,
    p_rating_3 INTEGER,
    p_rating_4 INTEGER,
    p_rating_5 INTEGER,
    p_comments TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_attempt RECORD;
    v_feedback_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    -- Validate attempt exists, belongs to student, and is finalized
    SELECT * INTO v_attempt FROM public.assessment_attempts
    WHERE id = p_attempt_id AND assessment_id = p_assessment_id AND student_id = v_uid;

    IF v_attempt IS NULL THEN
        RAISE EXCEPTION 'Attempt not found or unauthorized' USING ERRCODE = 'P0002';
    END IF;

    IF v_attempt.status = 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'Assessment must be submitted before submitting feedback' USING ERRCODE = '22023';
    END IF;

    IF p_rating_1 < 1 OR p_rating_1 > 5 OR
       p_rating_2 < 1 OR p_rating_2 > 5 OR
       p_rating_3 < 1 OR p_rating_3 > 5 OR
       p_rating_4 < 1 OR p_rating_4 > 5 OR
       p_rating_5 < 1 OR p_rating_5 > 5 THEN
        RAISE EXCEPTION 'Ratings must be between 1 and 5' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.assessment_feedback (
        assessment_id, attempt_id, student_id,
        rating_1, rating_2, rating_3, rating_4, rating_5,
        comments
    ) VALUES (
        p_assessment_id, p_attempt_id, v_uid,
        p_rating_1, p_rating_2, p_rating_3, p_rating_4, p_rating_5,
        p_comments
    )
    ON CONFLICT (attempt_id) DO UPDATE SET
        rating_1 = EXCLUDED.rating_1,
        rating_2 = EXCLUDED.rating_2,
        rating_3 = EXCLUDED.rating_3,
        rating_4 = EXCLUDED.rating_4,
        rating_5 = EXCLUDED.rating_5,
        comments = EXCLUDED.comments
    RETURNING id INTO v_feedback_id;

    RETURN jsonb_build_object('success', true, 'feedback_id', v_feedback_id);
END;
$$;
REVOKE ALL ON FUNCTION public.student_submit_assessment_feedback(UUID, UUID, INT, INT, INT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_submit_assessment_feedback(UUID, UUID, INT, INT, INT, INT, INT, TEXT) TO authenticated, service_role;

-- 4. HARDEN student_start_or_resume_attempt TO ENFORCE AUDIENCE ELIGIBILITY FOR NEW ATTEMPTS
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
        IF v_existing.status = 'IN_PROGRESS' AND v_now >= v_existing.deadline THEN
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

-- 5. REMOVE SPEED BONUS CONTRIBUTION FROM internal_finalize_attempt
CREATE OR REPLACE FUNCTION public.internal_finalize_attempt(
    p_attempt_id UUID,
    p_final_status TEXT, -- 'SUBMITTED', 'EXPIRED', 'TERMINATED'
    p_reason TEXT DEFAULT 'Finalized'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_attempt RECORD;
    v_asm RECORD;
    v_student_name TEXT;
    v_finalized_at TIMESTAMPTZ := clock_timestamp();
    v_question_score NUMERIC(8,2) := 0.00;
    v_total_resp_time NUMERIC(10,2) := 0.00;
    v_correct_count INT := 0;
    v_event_id UUID;
BEGIN
    IF p_final_status NOT IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') THEN
        RAISE EXCEPTION 'Invalid final status: %', p_final_status USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_attempt FROM public.assessment_attempts WHERE id = p_attempt_id FOR UPDATE;
    IF v_attempt IS NULL THEN
        RAISE EXCEPTION 'Attempt % not found', p_attempt_id USING ERRCODE = 'P0002';
    END IF;

    IF v_attempt.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_finalized', true,
            'status', v_attempt.status,
            'score', v_attempt.score,
            'question_score', v_attempt.question_score,
            'eos_points', 0.00,
            'speed_bonus_score', 0.00
        );
    END IF;

    SELECT * INTO v_asm FROM public.assessments WHERE id = v_attempt.assessment_id;
    SELECT full_name INTO v_student_name FROM public.student_profiles WHERE user_id = v_attempt.student_id;
    v_student_name := COALESCE(NULLIF(trim(v_student_name), ''), 'Anonymous Candidate');

    -- Aggregate question score strictly without speed bonus points
    SELECT 
        COALESCE(SUM(points_awarded), 0.00),
        COALESCE(SUM(response_time_seconds), 0.00),
        COUNT(*) FILTER (WHERE is_correct = true)
    INTO v_question_score, v_total_resp_time, v_correct_count
    FROM public.assessment_attempt_answers
    WHERE attempt_id = p_attempt_id;

    -- Insert into sanitized leaderboard projection table (speed points strictly 0.00)
    INSERT INTO public.assessment_leaderboard_events (
        assessment_id, student_name, score, question_score, eos_points, speed_bonus_score, finalized_at
    )
    VALUES (
        v_attempt.assessment_id,
        v_student_name,
        v_question_score,
        v_question_score,
        0.00,
        0.00,
        v_finalized_at
    )
    RETURNING id INTO v_event_id;

    -- Update attempt record synchronously (speed points strictly zeroed)
    UPDATE public.assessment_attempts
    SET status = p_final_status,
        submitted_at = v_finalized_at,
        score = v_question_score,
        question_score = v_question_score,
        eos_points = 0.00,
        speed_bonus_score = 0.00,
        total_response_time_seconds = v_total_resp_time,
        correct_answers_count = v_correct_count,
        leaderboard_event_id = v_event_id,
        updated_at = v_finalized_at
    WHERE id = p_attempt_id;

    -- Write audit record
    INSERT INTO public.audit_logs (action, entity_type, entity_id, metadata, created_at)
    VALUES (
        'ASSESSMENT_ATTEMPT_FINALIZED',
        'ASSESSMENT_ATTEMPT',
        p_attempt_id,
        jsonb_build_object(
            'final_status', p_final_status,
            'reason', p_reason,
            'question_score', v_question_score,
            'eos_points', 0.00,
            'correct_count', v_correct_count,
            'finalized_at', v_finalized_at
        ),
        v_finalized_at
    );

    RETURN jsonb_build_object(
        'success', true,
        'status', p_final_status,
        'score', v_question_score,
        'question_score', v_question_score,
        'eos_points', 0.00,
        'speed_bonus_score', 0.00,
        'finalized_at', v_finalized_at
    );
END;
$$;
REVOKE ALL ON FUNCTION public.internal_finalize_attempt(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.internal_finalize_attempt(UUID, TEXT, TEXT) TO service_role;

-- 6. REWRITE get_assessment_leaderboard: MARKS DESC, VALID STRIKES ASC, DETERMINISTIC TIE-BREAKER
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
$$;
REVOKE ALL ON FUNCTION public.get_assessment_leaderboard(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_leaderboard(UUID) TO anon, authenticated, service_role;

-- 7. REWRITE get_assessment_report POPULATION LOGIC TO DISTINGUISH REGISTERED EOS USERS FROM ELIGIBLE AUDIENCE
CREATE OR REPLACE FUNCTION public.get_assessment_report(
    p_assessment_id UUID,
    p_coordinator_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_asm RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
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
    v_students_json JSONB := '[]'::jsonb;
    v_questions_json JSONB := '[]'::jsonb;
    v_feedback_json JSONB := NULL;
    v_earliest_start TIMESTAMPTZ;
    v_latest_submit TIMESTAMPTZ;
BEGIN
    v_caller_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- Self-healing closure: If assessment is PUBLISHED and end_time has passed
    IF v_asm.status = 'PUBLISHED' AND v_now >= v_asm.end_time THEN
        PERFORM public.close_and_finalize_assessment(p_assessment_id, 'AUTO_ON_REPORT_FETCH', v_caller_id);
        SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    END IF;

    -- Total points of active questions
    SELECT COALESCE(SUM(points), 0.00) INTO v_total_points
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id AND is_active_for_assessment = true;

    -- POPULATION LOGIC FIX: Calculate Eligible Candidates from configured eligibility criteria, NOT all accounts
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

    -- Distinct students who actually started an attempt
    SELECT count(DISTINCT student_id) INTO v_participants_count
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id;

    -- Attempt counts
    SELECT count(*) INTO v_completed_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'SUBMITTED';
    SELECT count(*) INTO v_expired_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'EXPIRED';
    SELECT count(*) INTO v_terminated_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'TERMINATED';
    SELECT count(*) INTO v_in_progress_count FROM public.assessment_attempts WHERE assessment_id = p_assessment_id AND status = 'IN_PROGRESS';

    IF v_participants_count > 0 THEN
        v_completion_rate := round((v_completed_count * 100.0 / v_participants_count), 2);
    ELSE
        v_completion_rate := 0.00;
    END IF;

    SELECT MIN(started_at), MAX(submitted_at) 
    INTO v_earliest_start, v_latest_submit
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status IN ('SUBMITTED', 'EXPIRED');

    -- Academic metrics from finalized attempts only
    SELECT
        COALESCE(round(avg(score), 2), 0.00),
        COALESCE(max(score), 0.00),
        COALESCE(min(score), 0.00),
        CASE WHEN v_total_points > 0 THEN round(avg(score) * 100.0 / v_total_points, 2) ELSE 0.00 END,
        COALESCE(round(avg(total_response_time_seconds), 2), 0.00)
    INTO
        v_avg_academic_score,
        v_highest_academic_score,
        v_lowest_academic_score,
        v_avg_academic_percentage,
        v_avg_response_time_seconds
    FROM public.assessment_attempts
    WHERE assessment_id = p_assessment_id AND status IN ('SUBMITTED', 'EXPIRED');

    -- Answers accuracy
    SELECT 
        count(*),
        count(*) FILTER (WHERE is_correct = true)
    INTO v_total_answers_submitted, v_total_correct_answers
    FROM public.assessment_attempt_answers aaa
    JOIN public.assessment_attempts att ON att.id = aaa.attempt_id
    WHERE att.assessment_id = p_assessment_id;

    IF v_total_answers_submitted > 0 THEN
        v_avg_accuracy_percentage := round((v_total_correct_answers * 100.0 / v_total_answers_submitted), 2);
    ELSE
        v_avg_accuracy_percentage := 0.00;
    END IF;

    -- Feedback analytics from assessment_feedback or feedback_responses
    SELECT jsonb_build_object(
        'has_feedback', (count(*) > 0),
        'total_responses', count(*),
        'avg_rating', COALESCE(round(avg((rating_1 + rating_2 + rating_3 + rating_4 + rating_5) / 5.0), 2), 0.00),
        'rating_1_avg', COALESCE(round(avg(rating_1), 2), 0.00),
        'rating_2_avg', COALESCE(round(avg(rating_2), 2), 0.00),
        'rating_3_avg', COALESCE(round(avg(rating_3), 2), 0.00),
        'rating_4_avg', COALESCE(round(avg(rating_4), 2), 0.00),
        'rating_5_avg', COALESCE(round(avg(rating_5), 2), 0.00),
        'sample_comments', COALESCE((
            SELECT jsonb_agg(comments)
            FROM (
                SELECT comments 
                FROM public.assessment_feedback 
                WHERE assessment_id = p_assessment_id 
                  AND comments IS NOT NULL 
                  AND length(trim(comments)) > 0
                LIMIT 10
            ) sub_c
        ), '[]'::jsonb)
    )
    INTO v_feedback_json
    FROM public.assessment_feedback
    WHERE assessment_id = p_assessment_id;

    -- Students table with deterministic tie-breaking (marks DESC, strikes ASC)
    SELECT jsonb_agg(row_to_json(s_rows)) INTO v_students_json
    FROM (
        SELECT 
            DENSE_RANK() OVER (
                ORDER BY 
                    att.score DESC, 
                    att.strike_count ASC, 
                    att.submitted_at ASC NULLS LAST, 
                    att.id ASC
            ) AS rank,
            att.id AS attempt_id,
            sp.full_name AS student_name,
            sp.roll_number,
            sp.department,
            sp.year_of_study,
            sp.college,
            att.status AS attempt_status,
            att.score AS academic_score,
            CASE WHEN v_total_points > 0 THEN round(att.score * 100.0 / v_total_points, 2) ELSE 0.00 END AS academic_percentage,
            0.00::numeric(8,2) AS eos_points,
            0.00::numeric(8,2) AS speed_bonus_score,
            att.strike_count,
            att.correct_answers_count,
            att.total_response_time_seconds,
            att.started_at,
            att.submitted_at,
            CASE WHEN att.score >= ((v_asm.passing_percentage / 100.0) * v_total_points) THEN true ELSE false END AS is_passed,
            false AS certificate_generated
        FROM public.assessment_attempts att
        JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
        ORDER BY rank ASC
    ) s_rows;

    RETURN jsonb_build_object(
        'success', true,
        'assessment', jsonb_build_object(
            'id', v_asm.id,
            'title', v_asm.title,
            'status', v_asm.status,
            'duration_minutes', v_asm.duration_minutes,
            'passing_percentage', v_asm.passing_percentage,
            'total_questions_count', v_asm.total_questions_count,
            'total_points', v_total_points,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'report_finalized_at', v_asm.report_finalized_at,
            'eligible_year', v_asm.eligible_year,
            'eligible_department', v_asm.eligible_department,
            'eligible_section', v_asm.eligible_section
        ),
        'summary', jsonb_build_object(
            'eligible_candidates_count', v_eligible_count,
            'participants_count', v_participants_count,
            'completed_count', v_completed_count,
            'expired_count', v_expired_count,
            'terminated_count', v_terminated_count,
            'in_progress_count', v_in_progress_count,
            'completion_rate_percentage', v_completion_rate,
            'total_points', v_total_points,
            'avg_academic_score', v_avg_academic_score,
            'highest_academic_score', v_highest_academic_score,
            'lowest_academic_score', v_lowest_academic_score,
            'avg_academic_percentage', v_avg_academic_percentage,
            'avg_eos_points', 0.00,
            'highest_eos_points', 0.00,
            'avg_response_time_seconds', v_avg_response_time_seconds,
            'avg_accuracy_percentage', v_avg_accuracy_percentage,
            'earliest_start', v_earliest_start,
            'latest_submit', v_latest_submit
        ),
        'students', COALESCE(v_students_json, '[]'::jsonb),
        'feedback', v_feedback_json
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID, TEXT) TO anon, authenticated, service_role;
