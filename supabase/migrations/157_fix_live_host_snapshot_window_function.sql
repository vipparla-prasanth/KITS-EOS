-- ============================================================================
-- Migration: 157_fix_live_host_snapshot_window_function.sql
-- Description: Fix SQLSTATE 42803 (aggregate function calls cannot contain
--              window function calls) in public.get_assessment_live_host_snapshot.
--              Separates RANK() OVER window calculation into subquery p.
--              Strictly preserves all coordinator authorization, confidentiality,
--              operational telemetry, and standard competition ranking.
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

    -- 6. Live Participants Telemetry
    -- FIX SQLSTATE 42803: Separate window ranking into subquery p so jsonb_agg does not wrap RANK() OVER
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'attempt_id', p.id,
            'student_id', p.student_id,
            'student_name', COALESCE(p.full_name, 'Candidate ' || substr(p.student_id::text, 1, 8)),
            'roll_number', p.roll_number,
            'department', p.department,
            'college', p.college,
            'status', p.status,
            'started_at', p.started_at,
            'deadline', p.deadline,
            'submitted_at', p.submitted_at,
            'elapsed_seconds', CASE 
                WHEN p.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED') AND p.submitted_at IS NOT NULL
                    THEN GREATEST(0, round(extract(epoch from (p.submitted_at - p.started_at))))
                ELSE GREATEST(0, round(extract(epoch from (v_now - p.started_at))))
            END,
            'strike_count', COALESCE(p.strike_count, 0),
            'answered_count', (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                WHERE ans.attempt_id = p.id 
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ),
            'total_questions', v_asm.total_questions_count,
            'score', CASE WHEN v_is_released AND p.status IN ('SUBMITTED', 'EXPIRED') THEN p.score ELSE NULL END,
            'question_score', CASE WHEN v_is_released AND p.status IN ('SUBMITTED', 'EXPIRED') THEN p.question_score ELSE NULL END,
            'rank', CASE WHEN v_is_released AND p.status IN ('SUBMITTED', 'EXPIRED') THEN p.computed_rank ELSE NULL END
        ) ORDER BY p.started_at DESC
    ), '[]'::jsonb)
    INTO v_participants
    FROM (
        SELECT 
            att.id,
            att.student_id,
            att.status,
            att.started_at,
            att.deadline,
            att.submitted_at,
            att.strike_count,
            att.score,
            att.question_score,
            sp.full_name,
            sp.roll_number,
            sp.department,
            sp.college,
            RANK() OVER (
                PARTITION BY CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END 
                ORDER BY COALESCE(att.score, 0.00) DESC
            ) AS computed_rank
        FROM public.assessment_attempts att
        LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
    ) p;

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
                        'option_id', od.id,
                        'option_text', od.option_text,
                        'selection_count', od.selection_count,
                        'is_correct', od.is_correct
                    ) ORDER BY od.sort_order ASC
                ), '[]'::jsonb)
                FROM (
                    SELECT 
                        opt.id,
                        opt.option_text,
                        opt.sort_order,
                        count(ans.id) AS selection_count,
                        EXISTS (
                            SELECT 1 FROM public.assessment_question_keys k
                            WHERE k.question_id = q_stat.id AND k.option_id = opt.id
                        ) AS is_correct
                    FROM public.assessment_question_options opt
                    LEFT JOIN public.assessment_attempt_answers ans 
                        ON ans.question_id = q_stat.id AND ans.selected_option_id = opt.id
                    WHERE opt.question_id = q_stat.id
                    GROUP BY opt.id, opt.option_text, opt.sort_order
                ) od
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
            'student_name', l.student_name,
            'question_context', l.question_context,
            'metadata', l.metadata,
            'created_at', l.created_at
        ) ORDER BY l.created_at DESC
    ), '[]'::jsonb)
    INTO v_recent_events
    FROM (
        SELECT id, event_type, student_name, question_context, metadata, created_at
        FROM public.assessment_live_events
        WHERE assessment_id = p_assessment_id
        ORDER BY created_at DESC
        LIMIT 50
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
        'recent_events', v_recent_events,
        'recent_activity', v_recent_events
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) IS
'Authoritative live host telemetry RPC. Supports coordinator token authorization (anon/authenticated). Uses subquery for window-based ranking to prevent SQLSTATE 42803.';

NOTIFY pgrst, 'reload schema';
