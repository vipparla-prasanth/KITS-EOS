-- ============================================================================
-- Migration: 155_assessment_remediation_security_ranking_and_deadlines.sql
-- Description: Controlled Assessment Remediation (Phase 1, 2, 3)
--   1. DEF-04: Resolves get_assessment_report overload conflict by dropping both
--      (UUID, TEXT) and (UUID) and establishing one canonical contract with coordinator
--      token authorization support.
--   2. DEF-01: Redefines get_global_assessment_leaderboard to calculate rank strictly
--      via RANK() OVER (ORDER BY total_score DESC). Excludes TERMINATED attempts.
--   3. DEF-06: Removes response time, strikes, and submission time from tie ordering
--      in get_assessment_leaderboard and get_assessment_live_host_snapshot.
--   4. DEF-05: Enforces server-authoritative submission deadlines in student_submit_attempt.
--   5. DEF-09: Adds concurrency-safe sweep_expired_assessment_attempts fallback.
--   6. DEF-03: Removes ordinary administrator bypass from answer and analytics
--      confidentiality across all 4 host/report RPCs.
--   7. DEF-07 & DEF-08: Reconciles get_assessment_report summary schema contract and
--      establishes consistent attempt status filtering (SUBMITTED/EXPIRED ranked,
--      TERMINATED unranked/disqualified in roster, IN_PROGRESS monitored).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. DROP HISTORICAL OVERLOADS OF get_assessment_report
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_assessment_report(UUID, TEXT);
DROP FUNCTION IF EXISTS public.get_assessment_report(UUID);

-- ----------------------------------------------------------------------------
-- 2. REDEFINE get_global_assessment_leaderboard (DEF-01, DEF-08)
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
        WHERE asm.status IN ('PUBLISHED', 'CLOSED')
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
'Authoritative global assessment leaderboard. Ranks candidates strictly via RANK() OVER (ORDER BY total_score DESC). Excludes terminated attempts. Stable alphabetical tie display.';

-- ----------------------------------------------------------------------------
-- 3. REDEFINE get_assessment_leaderboard (DEF-02, DEF-06, DEF-08)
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
BEGIN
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
'Authoritative single-assessment competition leaderboard. Ranks valid finished attempts (SUBMITTED, EXPIRED) strictly by Total Score DESC. Tie ordering is stable alphabetical.';

-- ----------------------------------------------------------------------------
-- 4. REDEFINE student_submit_attempt WITH SERVER-AUTHORITATIVE DEADLINE (DEF-05)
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

    -- 4. Server-authoritative deadline evaluation
    IF (v_attempt.deadline IS NOT NULL AND v_now > v_attempt.deadline)
       OR (v_asm.end_time IS NOT NULL AND v_now > v_asm.end_time)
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
-- 5. SWEEP EXPIRED ASSESSMENT ATTEMPTS (DEF-09)
-- Reliable, non-blocking fallback for abandoned attempt expiry without pg_cron.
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
BEGIN
    FOR v_attempt IN
        SELECT a.id
        FROM public.assessment_attempts a
        JOIN public.assessments asm ON asm.id = a.assessment_id
        WHERE a.status = 'IN_PROGRESS'
          AND (p_assessment_id IS NULL OR a.assessment_id = p_assessment_id)
          AND (v_now >= a.deadline OR (asm.end_time IS NOT NULL AND v_now >= asm.end_time) OR asm.status = 'CLOSED')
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

REVOKE ALL ON FUNCTION public.sweep_expired_assessment_attempts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sweep_expired_assessment_attempts(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. REDEFINE get_assessment_live_host_snapshot (DEF-03, DEF-06, DEF-08)
-- Removes administrator bypass. Enforces CLOSED + end_time <= now.
-- Withholds confidential question accuracy, distribution, and scores before release.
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

    -- 3. Strict Answer-Release & Confidentiality Evaluation (DEF-03: No admin bypass)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 4. Overview Counts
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

    -- 5. Live Participants Telemetry (Operational data preserved; confidential scores/ranks withheld before release)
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
            'options_distribution', CASE 
                WHEN NOT v_is_released THEN '[]'::jsonb
                ELSE (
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
                            'is_correct', EXISTS(
                                SELECT 1 FROM public.assessment_question_keys k WHERE k.question_id = q_stat.id AND k.option_id = opt.id
                            )
                        ) ORDER BY opt.sort_order ASC
                    ), '[]'::jsonb)
                    FROM public.assessment_question_options opt
                    WHERE opt.question_id = q_stat.id
                )
            END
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

    -- 7. Competition Scoreboard: Withheld before release. When released, only SUBMITTED/EXPIRED ranked.
    IF v_is_released THEN
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'rank', sb.computed_rank,
                'student_name', sb.student_name,
                'score', sb.score,
                'question_score', sb.question_score,
                'is_tied', sb.is_tied,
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

    -- 8. Recent Live Events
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

REVOKE ALL ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_assessment_live_host_snapshot(UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. REDEFINE admin_get_question_response_details (DEF-03)
-- Strict confidentiality: No admin bypass before CLOSED + end_time <= now.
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
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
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
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE ans.question_id = p_question_id
      AND att.assessment_id = p_assessment_id
      AND ans.is_correct = false
      AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL);

    -- Skipped Responses
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'student_name', COALESCE(sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(sp.roll_number, 'N/A'),
            'college', COALESCE(sp.college, 'N/A'),
            'department', COALESCE(sp.department, 'N/A'),
            'selected_option_text', 'Skipped / Unattempted',
            'correct_answer_text', v_correct_answer_text,
            'marks_awarded', 0.00
        ) ORDER BY sp.full_name ASC
    ), '[]'::jsonb)
    INTO v_skipped_responses
    FROM public.assessment_attempts att
    LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
    WHERE att.assessment_id = p_assessment_id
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

REVOKE ALL ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_question_response_details(UUID, UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. REDEFINE admin_get_student_assessment_report (DEF-03, DEF-08)
-- Applies answer confidentiality consistently to all human roles.
-- Valid competitors (SUBMITTED, EXPIRED) ranked; TERMINATED unranked (rank = NULL).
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

    -- Competition Rank: Only valid finished competitors receive a rank (DEF-08)
    IF v_att.status IN ('SUBMITTED', 'EXPIRED') THEN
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
    END IF;

    -- Question Breakdown with Disjunctive Multi-Correct Support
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
                    WHERE k.question_id = q.id 
                    LIMIT 1
                )
                ELSE (
                    SELECT string_agg(o.option_text, ', ' ORDER BY o.sort_order ASC) 
                    FROM public.assessment_question_options o 
                    JOIN public.assessment_question_keys k ON k.option_id = o.id 
                    WHERE o.question_id = q.id
                )
            END,
            'is_correct', COALESCE(ans.is_correct, false),
            'points_awarded', COALESCE(ans.points_awarded, 0.00),
            'options', (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', o.id,
                        'option_text', o.option_text,
                        'sort_order', o.sort_order,
                        'is_correct', EXISTS(
                            SELECT 1 FROM public.assessment_question_keys k WHERE k.option_id = o.id AND k.question_id = q.id
                        )
                    ) ORDER BY o.sort_order ASC
                ), '[]'::jsonb)
                FROM public.assessment_question_options o
                WHERE o.question_id = q.id
            )
        ) ORDER BY q.sort_order ASC, q.created_at ASC
    ), '[]'::jsonb)
    INTO v_breakdown
    FROM public.assessment_questions q
    LEFT JOIN public.assessment_attempt_answers ans ON ans.question_id = q.id AND ans.attempt_id = p_attempt_id
    LEFT JOIN public.assessment_question_options opt ON opt.id = ans.selected_option_id
    WHERE q.assessment_id = v_asm.id
      AND (q.is_active_for_assessment IS NULL OR q.is_active_for_assessment = true);

    RETURN jsonb_build_object(
        'success', true,
        'attempt', jsonb_build_object(
            'id', v_att.id,
            'status', v_att.status,
            'started_at', v_att.started_at,
            'submitted_at', v_att.submitted_at,
            'score', v_att.score,
            'question_score', v_att.question_score,
            'strike_count', v_att.strike_count,
            'total_possible_marks', v_total_points,
            'percentage', CASE WHEN v_total_points > 0 THEN round((v_att.score / v_total_points) * 100, 2) ELSE 0.00 END,
            'rank', v_rank,
            'is_tied', v_is_tied
        ),
        'student', jsonb_build_object(
            'id', v_att.student_id,
            'name', COALESCE(v_sp.full_name, 'Anonymous Student'),
            'roll_number', COALESCE(v_sp.roll_number, 'N/A'),
            'department', COALESCE(v_sp.department, 'N/A'),
            'college', COALESCE(v_sp.college, 'N/A')
        ),
        'breakdown', v_breakdown
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_student_assessment_report(UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. CANONICAL get_assessment_report (DEF-03, DEF-04, DEF-06, DEF-07, DEF-08)
-- Single canonical RPC signature with coordinator token authorization support.
-- Reconciles complete summary schema with AssessmentReportData.
-- Strict answer release: confidential fields withheld until CLOSED + end_time <= now.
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

    -- 3. Strict Answer-Release Evaluation (DEF-03: No admin bypass)
    v_is_released := (
        (auth.role() = 'service_role')
        OR (v_asm.status = 'CLOSED' AND v_asm.end_time IS NOT NULL AND v_now >= v_asm.end_time)
    );

    -- 4. Calculate total possible points
    SELECT COALESCE(SUM(points), 0.00) INTO v_total_points
    FROM public.assessment_questions
    WHERE assessment_id = p_assessment_id
      AND (is_active_for_assessment IS NULL OR is_active_for_assessment = true);

    -- 5. Calculate Eligible Candidates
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
                    partition by COALESCE(att.score, 0.00), CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END
                )) > 1)
                ELSE false
            END as is_tied
        FROM public.assessment_attempts att
        LEFT JOIN public.student_profiles sp ON sp.user_id = att.student_id
        WHERE att.assessment_id = p_assessment_id
          AND att.status IN ('SUBMITTED', 'EXPIRED', 'TERMINATED')
    ) r;

    -- 9. Questions Breakdown
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'question_id', q_stats.id,
            'question_text', q_stats.question_text,
            'question_type', q_stats.question_type,
            'points', q_stats.points,
            'sort_order', q_stats.sort_order,
            'total_attempts', q_stats.total_attempts,
            'correct_count', CASE WHEN v_is_released THEN q_stats.correct_count ELSE NULL END,
            'accuracy_percentage', CASE WHEN v_is_released THEN q_stats.accuracy_percentage ELSE NULL END,
            'avg_response_time_seconds', q_stats.avg_resp_time,
            'correct_answer_text', CASE WHEN v_is_released THEN q_stats.correct_answer_text ELSE NULL END,
            'options_distribution', CASE WHEN v_is_released THEN q_stats.options_distribution ELSE '[]'::jsonb END
        ) ORDER BY q_stats.sort_order ASC, q_stats.id ASC
    ), '[]'::jsonb)
    INTO v_questions_json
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
                  AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
            ) AS total_attempts,
            (
                SELECT count(*) 
                FROM public.assessment_attempt_answers ans 
                JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                WHERE ans.question_id = q.id 
                  AND att.assessment_id = p_assessment_id
                  AND ans.is_correct = true
            ) AS correct_count,
            CASE 
                WHEN (
                    SELECT count(*) 
                    FROM public.assessment_attempt_answers ans 
                    JOIN public.assessment_attempts att ON att.id = ans.attempt_id
                    WHERE ans.question_id = q.id 
                      AND att.assessment_id = p_assessment_id
                      AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL)
                ) > 0 THEN round((
                    (SELECT count(*) FROM public.assessment_attempt_answers ans JOIN public.assessment_attempts att ON att.id = ans.attempt_id WHERE ans.question_id = q.id AND att.assessment_id = p_assessment_id AND ans.is_correct = true)::numeric * 100.0 /
                    (SELECT count(*) FROM public.assessment_attempt_answers ans JOIN public.assessment_attempts att ON att.id = ans.attempt_id WHERE ans.question_id = q.id AND att.assessment_id = p_assessment_id AND (ans.selected_option_id IS NOT NULL OR ans.selected_boolean IS NOT NULL))
                ), 2)
                ELSE 0.00
            END AS accuracy_percentage,
            0.0 AS avg_resp_time,
            CASE 
                WHEN q.question_type = 'TRUE_FALSE' THEN (
                    SELECT CASE WHEN k.correct_boolean IS TRUE THEN 'True' ELSE 'False' END 
                    FROM public.assessment_question_keys k 
                    WHERE k.question_id = q.id 
                    LIMIT 1
                )
                ELSE (
                    SELECT string_agg(o.option_text, ', ' ORDER BY o.sort_order ASC) 
                    FROM public.assessment_question_options o 
                    JOIN public.assessment_question_keys k ON k.option_id = o.id 
                    WHERE o.question_id = q.id
                )
            END AS correct_answer_text,
            (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'option_id', opt.id,
                        'option_text', opt.option_text,
                        'sort_order', opt.sort_order,
                        'is_correct', EXISTS(
                            SELECT 1 FROM public.assessment_question_keys k WHERE k.option_id = opt.id AND k.question_id = q.id
                        ),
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
        WHERE q.assessment_id = p_assessment_id 
          AND (q.is_active_for_assessment IS NULL OR q.is_active_for_assessment = true)
    ) q_stats;

    RETURN jsonb_build_object(
        'success', true,
        'assessment', jsonb_build_object(
            'id', v_asm.id,
            'title', v_asm.title,
            'description', COALESCE(v_asm.description, ''),
            'instructions', COALESCE(v_asm.instructions, ''),
            'status', v_asm.status,
            'start_time', v_asm.start_time,
            'end_time', v_asm.end_time,
            'duration_minutes', v_asm.duration_minutes,
            'passing_percentage', v_asm.passing_percentage,
            'total_questions_count', v_asm.total_questions_count,
            'total_points', v_total_points,
            'report_finalized_at', COALESCE(v_asm.report_finalized_at, v_now),
            'closed_at', v_asm.closed_at,
            'closed_by', v_asm.closed_by,
            'is_closed', (v_asm.status = 'CLOSED')
        ),
        'summary', jsonb_build_object(
            -- Authoritative AssessmentReportData Contract (DEF-07)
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

REVOKE ALL ON FUNCTION public.get_assessment_report(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_assessment_report(UUID, TEXT) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_assessment_report(UUID, TEXT) IS
'Authoritative assessment report RPC. Single canonical signature with coordinator token authorization. Full AssessmentReportData summary contract. Strict answer release (CLOSED + end_time <= now).';
