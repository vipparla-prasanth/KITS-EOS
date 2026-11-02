import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function run() {
  console.log('--- STARTING EMERGENCY LEADERBOARD CONFIDENTIALITY HOTFIX TESTS ---');
  const db = new PGlite();

  // 1. Setup mock Supabase environment
  await db.exec(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
    END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text AS $$
      SELECT COALESCE(current_setting('request.jwt.claim.role', true), 'anon');
    $$ LANGUAGE sql STABLE;

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
      SELECT NULL::uuid;
    $$ LANGUAGE sql STABLE;

    CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean AS $$
      SELECT auth.role() = 'service_role';
    $$ LANGUAGE sql STABLE;

    CREATE TABLE IF NOT EXISTS public.assessments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      end_time TIMESTAMPTZ,
      include_in_global_leaderboard BOOLEAN DEFAULT true
    );

    CREATE TABLE IF NOT EXISTS public.student_profiles (
      user_id UUID PRIMARY KEY,
      full_name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID NOT NULL REFERENCES public.assessments(id),
      student_id UUID NOT NULL,
      score NUMERIC(8,2) NOT NULL DEFAULT 0,
      question_score NUMERIC(8,2) DEFAULT 0,
      strike_count INT DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'SUBMITTED',
      started_at TIMESTAMPTZ DEFAULT now() - interval '1 hour',
      submitted_at TIMESTAMPTZ DEFAULT now() - interval '30 minutes',
      correct_answers_count INT DEFAULT 0
    );
  `);

  // 2. Load and apply the Hotfix SQL
  const hotfixSql = fs.readFileSync(
    path.join(__dirname, '../../supabase/patches/20261102_leaderboard_confidentiality_hotfix.sql'),
    'utf-8'
  );
  await db.exec(hotfixSql);
  console.log('✓ Successfully applied hotfix patch to test database');

  // Seed test candidates
  const studentAlice = '11111111-1111-1111-1111-111111111111';
  const studentBob   = '22222222-2222-2222-2222-222222222222';
  const studentCarol = '33333333-3333-3333-3333-333333333333';
  const studentDave  = '44444444-4444-4444-4444-444444444444';

  await db.exec(`
    INSERT INTO public.student_profiles (user_id, full_name) VALUES
      ('${studentAlice}', 'Alice'),
      ('${studentBob}', 'Bob'),
      ('${studentCarol}', 'Carol'),
      ('${studentDave}', 'Dave');
  `);

  let testCount = 0;
  function assert(condition, message) {
    testCount++;
    if (!condition) {
      console.error(`❌ TEST FAILED: ${message}`);
      process.exit(1);
    }
    console.log(`✓ Test ${testCount}: ${message}`);
  }

  // Set role to 'anon' (simulating anonymous public client)
  await db.exec("SELECT set_config('request.jwt.claim.role', 'anon', false);");

  // Helper for running queries expected to throw
  async function testExpectedError(query, expectedSnippet, testName) {
    let thrown = null;
    await db.exec('BEGIN;');
    try {
      await db.query(query);
    } catch (e) {
      thrown = e;
    } finally {
      await db.exec('ROLLBACK;');
    }
    assert(thrown && thrown.message.includes(expectedSnippet), testName);
  }

  // TEST 1: PUBLISHED with future end_time -> DENIED
  const asm1 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Published Future', 'PUBLISHED', now() + interval '2 hours')
    RETURNING id;
  `)).rows[0].id;
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm1}'::uuid);`,
    'confidential',
    'PUBLISHED with future end_time is denied (42501)'
  );

  // TEST 2: PUBLISHED with NULL end_time -> DENIED
  const asm2 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Published Null EndTime', 'PUBLISHED', NULL)
    RETURNING id;
  `)).rows[0].id;
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm2}'::uuid);`,
    'confidential',
    'PUBLISHED with NULL end_time is denied (42501)'
  );

  // TEST 3: PUBLISHED with past end_time -> DENIED (status must be CLOSED)
  const asm3 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Published Past EndTime', 'PUBLISHED', now() - interval '1 hour')
    RETURNING id;
  `)).rows[0].id;
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm3}'::uuid);`,
    'confidential',
    'PUBLISHED with past end_time is denied (status must be CLOSED)'
  );

  // TEST 4: CLOSED with NULL end_time -> DENIED
  const asm4 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Closed Null EndTime', 'CLOSED', NULL)
    RETURNING id;
  `)).rows[0].id;
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm4}'::uuid);`,
    'confidential',
    'CLOSED with NULL end_time is denied (42501)'
  );

  // TEST 5: CLOSED with future end_time -> DENIED
  const asm5 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Closed Future EndTime', 'CLOSED', now() + interval '1 hour')
    RETURNING id;
  `)).rows[0].id;
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm5}'::uuid);`,
    'confidential',
    'CLOSED with future end_time is denied (clock < end_time)'
  );

  // TEST 6: CLOSED with past end_time -> ALLOWED
  const asm6 = (await db.query(`
    INSERT INTO public.assessments (title, status, end_time)
    VALUES ('Closed Concluded Exam', 'CLOSED', now() - interval '10 minutes')
    RETURNING id;
  `)).rows[0].id;

  // Insert attempts: Alice=100, Bob=100 (tie), Carol=90, Dave=80
  await db.exec(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, score, status) VALUES
      ('${asm6}', '${studentAlice}', 100.00, 'SUBMITTED'),
      ('${asm6}', '${studentBob}',   100.00, 'SUBMITTED'),
      ('${asm6}', '${studentCarol}',  90.00, 'SUBMITTED'),
      ('${asm6}', '${studentDave}',   80.00, 'SUBMITTED');
  `);

  const res6 = await db.query(`SELECT * FROM public.get_assessment_leaderboard('${asm6}'::uuid);`);
  assert(res6.rows.length === 4, 'CLOSED with past end_time returns all 4 finalized attempts');

  // TEST 7: Standard Competition Ranking: 100, 100, 90, 80 -> ranks 1, 1, 3, 4
  const rows = res6.rows;
  console.log('DEBUG rows:', rows);
  assert(Number(rows[0].rank) === 1 && Number(rows[0].score) === 100, 'First candidate has rank 1 with score 100');
  assert(Number(rows[1].rank) === 1 && Number(rows[1].score) === 100, 'Tied second candidate has rank 1 with score 100');
  assert(Number(rows[2].rank) === 3 && Number(rows[2].score) === 90, 'Third candidate has standard competition rank 3 (not dense rank 2)');
  assert(Number(rows[3].rank) === 4 && Number(rows[3].score) === 80, 'Fourth candidate has rank 4 with score 80');

  // TEST 8: is_tied calculation
  assert(rows[0].is_tied === true, 'Alice is_tied is true');
  assert(rows[1].is_tied === true, 'Bob is_tied is true');
  assert(rows[2].is_tied === false, 'Carol is_tied is false');
  assert(rows[3].is_tied === false, 'Dave is_tied is false');

  // TEST 9: Authenticated student role cannot bypass confidentiality
  await db.exec("SELECT set_config('request.jwt.claim.role', 'authenticated', false);");
  await testExpectedError(
    `SELECT * FROM public.get_assessment_leaderboard('${asm1}'::uuid);`,
    'confidential',
    'Authenticated student direct RPC is strictly denied for unreleased assessment'
  );

  // TEST 10: Service role bypass for backend jobs
  await db.exec("SELECT set_config('request.jwt.claim.role', 'service_role', false);");
  const resSvc = await db.query(`SELECT * FROM public.get_assessment_leaderboard('${asm1}'::uuid);`);
  assert(Array.isArray(resSvc.rows), 'service_role is permitted to read unreleased assessment for server maintenance');

  // Back to anon for global leaderboard test
  await db.exec("SELECT set_config('request.jwt.claim.role', 'anon', false);");

  // TEST 11: Global Leaderboard only aggregates released assessments
  // asm6 is released (CLOSED + past end_time), asm1..asm5 are unreleased
  // Add an attempt for Alice on asm1 (PUBLISHED future)
  await db.exec(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, score, status)
    VALUES ('${asm1}', '${studentAlice}', 500.00, 'SUBMITTED');
  `);

  const globalRes = await db.query(`SELECT * FROM public.get_global_assessment_leaderboard();`);
  const aliceGlobal = globalRes.rows.find(r => r.student_name === 'Alice');
  assert(aliceGlobal && aliceGlobal.total_score === '100.00', 'Global leaderboard strictly excludes unreleased assessment scores (Alice total is 100, not 600)');

  // TEST 12: Recovery Rollback Script Execution
  const recoverySql = fs.readFileSync(
    path.join(__dirname, '../../supabase/patches/20261102_leaderboard_confidentiality_recovery.sql'),
    'utf-8'
  );
  await db.exec(recoverySql);
  console.log('✓ Successfully applied recovery rollback script to test database');

  // Verify rollback restored legacy behavior (PUBLISHED allowed in legacy)
  const resRollback = await db.query(`SELECT * FROM public.get_assessment_leaderboard('${asm1}'::uuid);`);
  assert(resRollback.rows.length === 1, 'Rollback successfully restored previous definition (unreleased PUBLISHED allowed)');

  console.log('--- ALL 12 PRE-DEPLOYMENT TEST SCENARIOS PASSED CLEANLY ---');
}

run().catch((e) => {
  console.error('Test execution error:', e);
  process.exit(1);
});
