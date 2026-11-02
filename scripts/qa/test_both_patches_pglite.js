import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function run() {
  console.log('--- TESTING BOTH PATCHES IN PGLITE ---');
  const db = new PGlite();

  // Bootstrap mock schema
  await db.exec(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
    END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text AS $$ SELECT 'anon'; $$ LANGUAGE sql STABLE;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$ SELECT NULL::uuid; $$ LANGUAGE sql STABLE;
    CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean AS $$ SELECT false; $$ LANGUAGE sql STABLE;
    CREATE OR REPLACE FUNCTION extensions.digest(t text, algo text) RETURNS bytea AS $$ SELECT md5(t)::bytea; $$ LANGUAGE sql STABLE;

    CREATE TABLE IF NOT EXISTS public.assessments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT,
      description TEXT,
      instructions TEXT,
      status TEXT DEFAULT 'DRAFT',
      duration_minutes INT DEFAULT 60,
      start_time TIMESTAMPTZ,
      end_time TIMESTAMPTZ,
      actual_start_time TIMESTAMPTZ,
      actual_end_time TIMESTAMPTZ,
      passing_percentage NUMERIC(5,2) DEFAULT 40,
      total_questions_count INT DEFAULT 10,
      include_in_global_leaderboard BOOLEAN DEFAULT true,
      coordinator_id UUID,
      sub_event_id UUID,
      eligible_year TEXT,
      eligible_department TEXT,
      eligible_section TEXT,
      closed_at TIMESTAMPTZ,
      closed_by UUID
    );

    CREATE TABLE IF NOT EXISTS public.student_profiles (
      user_id UUID PRIMARY KEY,
      full_name TEXT,
      roll_number TEXT,
      department TEXT,
      year_of_study TEXT,
      section TEXT,
      other_section TEXT,
      college TEXT
    );

    CREATE TABLE IF NOT EXISTS public.users (
      id UUID PRIMARY KEY,
      role TEXT DEFAULT 'STUDENT',
      status TEXT DEFAULT 'ACTIVE'
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID REFERENCES public.assessments(id),
      student_id UUID,
      score NUMERIC(8,2) DEFAULT 0,
      question_score NUMERIC(8,2) DEFAULT 0,
      eos_points NUMERIC(8,2) DEFAULT 0,
      strike_count INT DEFAULT 0,
      status TEXT DEFAULT 'SUBMITTED',
      started_at TIMESTAMPTZ DEFAULT now() - interval '1 hour',
      submitted_at TIMESTAMPTZ DEFAULT now() - interval '30 minutes',
      correct_answers_count INT DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS public.assessment_questions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID REFERENCES public.assessments(id),
      question_text TEXT,
      question_type TEXT DEFAULT 'SINGLE_CHOICE',
      points NUMERIC(8,2) DEFAULT 5,
      sort_order INT DEFAULT 1,
      is_active_for_assessment BOOLEAN DEFAULT true
    );

    CREATE TABLE IF NOT EXISTS public.assessment_question_options (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      question_id UUID REFERENCES public.assessment_questions(id),
      option_text TEXT,
      sort_order INT DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS public.assessment_question_keys (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      question_id UUID REFERENCES public.assessment_questions(id),
      option_id UUID,
      correct_boolean BOOLEAN
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempt_answers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id UUID REFERENCES public.assessment_attempts(id),
      question_id UUID REFERENCES public.assessment_questions(id),
      selected_option_id UUID,
      selected_boolean BOOLEAN,
      is_correct BOOLEAN,
      response_time_seconds NUMERIC(8,2) DEFAULT 10
    );

    CREATE TABLE IF NOT EXISTS public.coordinator_sessions (
      token_hash TEXT PRIMARY KEY,
      coordinator_id UUID,
      created_at TIMESTAMPTZ DEFAULT now(),
      last_active_at TIMESTAMPTZ DEFAULT now(),
      expires_at TIMESTAMPTZ DEFAULT now() + interval '1 hour'
    );

    CREATE TABLE IF NOT EXISTS public.coordinators (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      status TEXT DEFAULT 'ACTIVE'
    );

    CREATE TABLE IF NOT EXISTS public.assessment_coordinator_assignments (
      assessment_id UUID,
      coordinator_id UUID
    );

    CREATE OR REPLACE FUNCTION public.verify_assessment_coordinator_access(p_assessment_id UUID, p_token TEXT DEFAULT NULL)
    RETURNS UUID AS $$
      SELECT gen_random_uuid();
    $$ LANGUAGE sql;

    CREATE OR REPLACE FUNCTION public.sweep_expired_assessment_attempts(p_assessment_id UUID)
    RETURNS INT AS $$ SELECT 0; $$ LANGUAGE sql;
  `);

  console.log('✓ Mock schema created');

  // Test 1: Leaderboard Hotfix SQL syntax & execution
  const lbPatch = fs.readFileSync('supabase/patches/20261102_leaderboard_confidentiality_hotfix.sql', 'utf8');
  await db.exec(lbPatch);
  console.log('✓ Leaderboard hotfix applied cleanly');

  // Test 2: Leaderboard Recovery SQL syntax & execution
  const lbRec = fs.readFileSync('supabase/patches/20261102_leaderboard_confidentiality_recovery.sql', 'utf8');
  await db.exec(lbRec);
  console.log('✓ Leaderboard recovery applied cleanly');

  // Re-apply Leaderboard Hotfix
  await db.exec(lbPatch);
  console.log('✓ Leaderboard hotfix re-applied cleanly');

  // Test 3: Section Patch SQL syntax & execution
  const secPatch = fs.readFileSync('supabase/patches/20261102_add_section_to_get_assessment_report.sql', 'utf8');
  await db.exec(secPatch);
  console.log('✓ Section patch applied cleanly');

  // Test 4: Section Recovery SQL syntax & execution
  const secRec = fs.readFileSync('supabase/patches/20261102_add_section_to_get_assessment_report_recovery.sql', 'utf8');
  await db.exec(secRec);
  console.log('✓ Section recovery applied cleanly');

  // Re-apply Section Patch
  await db.exec(secPatch);
  console.log('✓ Section patch re-applied cleanly');

  // Test 5: Call get_assessment_report with closed assessment
  const asmRes = await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Final Test Exam', 'CLOSED', now() - interval '10 minutes')
    RETURNING id;
  `);
  const asmId = asmRes.rows[0].id;

  const stuRes = await db.query(`
    INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, year_of_study, section, other_section)
    VALUES ('${asmId}', 'Student One', '022AK1A0501', 'CSE', '3', 'OTHER', 'CyberSec-A')
    RETURNING user_id;
  `);

  await db.query(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, score, status)
    VALUES ('${asmId}', '${asmId}', 95.00, 'SUBMITTED');
  `);

  const reportRes = await db.query(`SELECT public.get_assessment_report('${asmId}', 'test-token') as report;`);
  const report = reportRes.rows[0].report;
  
  if (!report || !report.success) throw new Error('Report call failed');
  if (report.students[0].section !== 'CyberSec-A') {
    throw new Error(`Expected section 'CyberSec-A', got '${report.students[0].section}'`);
  }
  console.log(`✓ get_assessment_report returned candidate section correctly: '${report.students[0].section}'`);
  console.log(`✓ Report summary answers_released: ${report.summary.answers_released}`);
  console.log(`✓ Report summary fail_count: ${report.summary.fail_count}`);

  console.log('--- ALL PGLITE VERIFICATION TESTS PASSED ---');
}

run().catch(err => {
  console.error('Test execution failed error:', err.message, err.code, err.detail);
  process.exit(1);
});
