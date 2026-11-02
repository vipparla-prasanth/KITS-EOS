-- ============================================================================
-- QA SYNTHETIC TEST DATA SEED SCRIPT (PROPOSAL ONLY - DO NOT RUN DIRECTLY)
-- Target Database: QA Project (agzgxwfutajwawwtsbco)
-- Purpose: Seeds 100% synthetic, non-production data for 50/100/250/300 VU load tests
-- Safety: NEVER touches or copies production student data
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. BASE EVENT & SUB-EVENT
-- ----------------------------------------------------------------------------
INSERT INTO public.events (
    id, name, description, status, start_date, end_date, status_mode, manual_status
) VALUES (
    'e0000000-0000-0000-0000-000000000001',
    'KITS Akshar QA Benchmark Fest 2026',
    'Dedicated synthetic load-testing event container for KITS-EOS V3.',
    'ACTIVE',
    now() - interval '1 day',
    now() + interval '7 days',
    'MANUAL',
    'ONGOING'
) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status;

INSERT INTO public.categories (
    id, event_id, name, description, status
) VALUES (
    'c0000000-0000-0000-0000-000000000001',
    'e0000000-0000-0000-0000-000000000001',
    'Technical Assessments',
    'Online assessments category for load benchmarks.',
    'ACTIVE'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sub_events (
    id, category_id, event_id, name, description, status, participation_type, max_team_size, is_free
) VALUES (
    's0000000-0000-0000-0000-000000000001',
    'c0000000-0000-0000-0000-000000000001',
    'e0000000-0000-0000-0000-000000000001',
    'CodeSprint & EOS Speed Sprint 2026',
    'High-concurrency benchmark examination container.',
    'ACTIVE',
    'SOLO',
    1,
    true
) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status;

-- ----------------------------------------------------------------------------
-- 2. BENCHMARK ASSESSMENT CONTAINER (50 Questions, Academic Scoring Only)
-- ----------------------------------------------------------------------------
INSERT INTO public.assessments (
    id, event_id, sub_event_id, title, description, instructions,
    duration_minutes, start_time, end_time, status, passing_percentage,
    total_questions_count, include_in_global_leaderboard,
    randomize_questions, randomize_options
) VALUES (
    'a0000000-0000-0000-0000-000000000001',
    'e0000000-0000-0000-0000-000000000001',
    's0000000-0000-0000-0000-000000000001',
    'KITS-EOS Concurrency Benchmark Assessment (500 VUs)',
    'Synthetic stress test assessment designed to validate deadline stampede & autosave IOPS.',
    'Answer all 50 questions. Pure academic marks. Answer all questions within the exam deadline.',
    30,
    now() - interval '1 hour',
    now() + interval '3 hours',
    'PUBLISHED',
    40.00,
    50,
    true,
    false,
    false
) ON CONFLICT (id) DO UPDATE
SET status = 'PUBLISHED',
    total_questions_count = 50,
    end_time = now() + interval '3 hours';

-- ----------------------------------------------------------------------------
-- 3. 50 SYNTHETIC QUESTIONS WITH OPTIONS & KEYS
-- ----------------------------------------------------------------------------
-- Clean existing questions for this assessment
DELETE FROM public.assessment_questions WHERE assessment_id = 'a0000000-0000-0000-0000-000000000001';

DO $$
DECLARE
    v_q_id UUID;
    v_opt_correct_id UUID;
    v_opt_wrong_id UUID;
    i INT;
BEGIN
    FOR i IN 1..50 LOOP
        v_q_id := ('b0000000-0000-0000-0000-' || LPAD(i::text, 12, '0'))::UUID;

        IF i <= 40 THEN
            -- MCQ Question
            INSERT INTO public.assessment_questions (
                id, assessment_id, question_text, question_type, points, sort_order, time_limit_seconds, is_active_for_assessment
            ) VALUES (
                v_q_id,
                'a0000000-0000-0000-0000-000000000001',
                'Synthetic Question ' || i || ': What is the time complexity of operation #' || i || '?',
                'MCQ',
                2.00,
                i,
                30,
                true
            );

            -- Option 1 (Correct)
            v_opt_correct_id := ('c0000000-0000-0000-0001-' || LPAD(i::text, 12, '0'))::UUID;
            INSERT INTO public.assessment_question_options (id, question_id, option_text, sort_order)
            VALUES (v_opt_correct_id, v_q_id, 'O(1) Constant Time (Correct)', 1);

            -- Options 2, 3, 4 (Distractors)
            INSERT INTO public.assessment_question_options (id, question_id, option_text, sort_order) VALUES
            (('c0000000-0000-0000-0002-' || LPAD(i::text, 12, '0'))::UUID, v_q_id, 'O(N) Linear Time', 2),
            (('c0000000-0000-0000-0003-' || LPAD(i::text, 12, '0'))::UUID, v_q_id, 'O(N log N) Log-linear', 3),
            (('c0000000-0000-0000-0004-' || LPAD(i::text, 12, '0'))::UUID, v_q_id, 'O(N^2) Quadratic', 4);

            -- Key
            INSERT INTO public.assessment_question_keys (question_id, option_id, correct_boolean)
            VALUES (v_q_id, v_opt_correct_id, NULL);

        ELSE
            -- TRUE_FALSE Question
            INSERT INTO public.assessment_questions (
                id, assessment_id, question_text, question_type, points, sort_order, time_limit_seconds, is_active_for_assessment
            ) VALUES (
                v_q_id,
                'a0000000-0000-0000-0000-000000000001',
                'Synthetic Question ' || i || ': PostgreSQL uses MVCC for read consistency.',
                'TRUE_FALSE',
                1.00,
                i,
                20,
                true
            );

            INSERT INTO public.assessment_question_keys (question_id, option_id, correct_boolean)
            VALUES (v_q_id, NULL, true);
        END IF;
    END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. STUDENT ACCOUNTS PROVISIONING POLICY
-- ----------------------------------------------------------------------------
-- Per QA Architecture Policy, student accounts MUST NOT be seeded via direct SQL
-- writes into auth.users with predetermined UUIDs.
-- All 500 synthetic candidates must be provisioned via the real GoTrue signup,
-- genuine OTP email verification, and onboarding RPC (scripts/loadtest/signup_and_verify_identities.cjs).
-- This guarantees real Auth UUID generation, active password hashes, and proper trigger firing.

-- ----------------------------------------------------------------------------
-- 5. HOST COORDINATOR ACCOUNT & ASSIGNMENT
-- ----------------------------------------------------------------------------
INSERT INTO public.coordinators (
    id, username, password_hash, display_name, phone_number, status, coordinator_type
) VALUES (
    'f0000000-0000-0000-0000-000000000001',
    'qa_coordinator',
    encode(extensions.digest('CoordinatorPass2026!', 'sha256'), 'hex'),
    'Prof. QA Host Coordinator',
    '9876543210',
    'ACTIVE',
    'FACULTY'
) ON CONFLICT (username) DO UPDATE
SET status = 'ACTIVE',
    password_hash = EXCLUDED.password_hash;

INSERT INTO public.assessment_coordinator_assignments (
    assessment_id, coordinator_id, assigned_at
) VALUES (
    'a0000000-0000-0000-0000-000000000001',
    'f0000000-0000-0000-0000-000000000001',
    now()
) ON CONFLICT (assessment_id) DO UPDATE
SET coordinator_id = EXCLUDED.coordinator_id;

COMMIT;
