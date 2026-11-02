-- ============================================================================
-- KITS-EOS Forward Patch: Add Student Section to get_assessment_report (CORRECTED)
-- Target Database: Supabase (Project: jngmmjbmimxpndpoloib)
-- Baseline: Exact Production Definition (Migration 156)
-- Fix: Retains all 156 payload keys & uses ans.response_time_seconds
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_assessment_report(p_assessment_id uuid, p_coordinator_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
            'section', r.section,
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
            COALESCE(CASE WHEN sp.section = 'OTHER' THEN sp.other_section ELSE sp.section END, 'N/A') as section,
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
$function$;

REVOKE ALL ON FUNCTION public.get_assessment_report(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID, TEXT) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_assessment_report(UUID, TEXT) IS
'Authoritative assessment report generator returning competition standings, section, and analytics with strict deadline confidentiality.';

NOTIFY pgrst, 'reload schema';

COMMIT;
