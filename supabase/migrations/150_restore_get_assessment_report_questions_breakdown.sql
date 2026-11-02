-- ==============================================================================
-- Migration: 150_restore_get_assessment_report_questions_breakdown.sql
-- Description: Restores question-level breakdown and analytics in get_assessment_report
--              RPC. Migration 137 accidentally dropped v_questions_json from the return object,
--              causing AssessmentReportView to throw:
--              TypeError: Cannot read properties of undefined (reading 'length')
-- ==============================================================================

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
    -- 1. Enforce strict authorization
    v_caller_id := public.verify_assessment_coordinator_access(p_assessment_id, p_coordinator_token);

    SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    IF v_asm IS NULL THEN
        RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
    END IF;

    -- 2. Self-healing closure: If assessment is PUBLISHED and end_time has passed
    IF v_asm.status = 'PUBLISHED' AND v_now >= v_asm.end_time THEN
        PERFORM public.close_and_finalize_assessment(p_assessment_id, 'AUTO_ON_REPORT_FETCH', v_caller_id);
        SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
    END IF;

    -- 3. Calculate total possible points of active questions
    SELECT COALESCE(SUM(points), 0.00) INTO v_total_points
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id AND is_active_for_assessment = true;

    -- 4. Calculate Eligible Candidates from configured eligibility criteria (Migration 137 hardening)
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

    -- Feedback analytics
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

    -- Ranked Students Table with deterministic tie-breaking (Migration 137 rules)
    SELECT COALESCE(jsonb_agg(row_to_json(s_rows)), '[]'::jsonb) INTO v_students_json
    FROM (
        SELECT 
            DENSE_RANK() OVER (
                ORDER BY 
                    att.score DESC, 
                    att.strike_count ASC, 
                    att.submitted_at ASC NULLS LAST, 
                    sp.full_name ASC, 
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

    -- Question-Level Performance Breakdown (RESTORED)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q_stats.id,
            'question_number', q_stats.q_num,
            'sort_order', q_stats.sort_order,
            'question_text', q_stats.question_text,
            'question_type', q_stats.question_type,
            'points', q_stats.points,
            'time_limit_seconds', q_stats.time_limit_seconds,
            'total_responses', q_stats.total_responses,
            'correct_count', q_stats.correct_count,
            'incorrect_count', q_stats.incorrect_count,
            'unanswered_count', GREATEST(0, v_participants_count - q_stats.total_responses),
            'correct_percentage', CASE 
                WHEN v_participants_count > 0 
                THEN round((q_stats.correct_count * 100.0 / v_participants_count), 1)
                ELSE 0.0 
            END,
            'incorrect_percentage', CASE 
                WHEN v_participants_count > 0 
                THEN round((q_stats.incorrect_count * 100.0 / v_participants_count), 1)
                ELSE 0.0 
            END,
            'avg_response_time_seconds', q_stats.avg_resp_time,
            'is_difficult', (v_participants_count > 0 AND (q_stats.correct_count * 100.0 / v_participants_count) < 40.0),
            'correct_answer_preview', q_stats.correct_answer_text,
            'options_breakdown', q_stats.options_distribution
        ) ORDER BY q_stats.sort_order ASC, q_stats.q_num ASC
    ), '[]'::jsonb)
    INTO v_questions_json
    FROM (
        SELECT 
            q.id,
            q.sort_order,
            q.question_text,
            q.question_type,
            q.points,
            q.time_limit_seconds,
            ROW_NUMBER() OVER (ORDER BY q.sort_order ASC, q.created_at ASC) AS q_num,
            (
                SELECT count(*)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ) AS total_responses,
            (
                SELECT count(*)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.is_correct = true
            ) AS correct_count,
            (
                SELECT count(*)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.is_correct = false
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ) AS incorrect_count,
            COALESCE((
                SELECT round(avg(ans.response_time_seconds), 2)
                FROM public.assessment_attempt_answers ans
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.response_time_seconds IS NOT NULL
            ), 0.00) AS avg_resp_time,
            (
                CASE 
                    WHEN v_asm.status = 'CLOSED' THEN
                        CASE 
                            WHEN q.question_type = 'TRUE_FALSE' THEN 
                                CASE WHEN (SELECT k.correct_boolean FROM public.assessment_question_keys k WHERE k.question_id = q.id LIMIT 1) IS TRUE THEN 'True' ELSE 'False' END
                            ELSE
                                (
                                    SELECT opt.option_text 
                                    FROM public.assessment_question_options opt
                                    JOIN public.assessment_question_keys k ON k.option_id = opt.id
                                    WHERE opt.question_id = q.id 
                                    LIMIT 1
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
                        'is_correct', CASE WHEN v_asm.status = 'CLOSED' THEN (k.option_id = opt.id) ELSE NULL END,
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
                LEFT JOIN public.assessment_question_keys k ON k.option_id = opt.id AND k.question_id = q.id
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
        'questions', COALESCE(v_questions_json, '[]'::jsonb),
        'feedback', v_feedback_json
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_report(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID, TEXT) TO anon, authenticated, service_role;
