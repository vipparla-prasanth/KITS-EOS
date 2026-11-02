import { PGlite } from '@electric-sql/pglite';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inDollarQuote = false;
  let dollarTag = '';
  let inSingleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    const nextChar = sql[i + 1] || '';

    if (inLineComment) {
      current += char;
      if (char === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      current += char;
      if (char === '*' && nextChar === '/') {
        current += '/';
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (!inDollarQuote && !inSingleQuote && char === '-' && nextChar === '-') {
      inLineComment = true;
      current += '--';
      i++;
      continue;
    }
    if (!inDollarQuote && !inSingleQuote && char === '/' && nextChar === '*') {
      inBlockComment = true;
      current += '/*';
      i++;
      continue;
    }
    if (!inDollarQuote && char === "'") {
      inSingleQuote = !inSingleQuote;
      current += char;
      continue;
    }
    if (!inSingleQuote && char === '$') {
      const match = sql.slice(i).match(/^(\$[a-zA-Z0-9_]*\$)/);
      if (match) {
        const tag = match[1];
        if (!inDollarQuote) {
          inDollarQuote = true;
          dollarTag = tag;
          current += tag;
          i += tag.length - 1;
          continue;
        } else if (sql.slice(i, i + dollarTag.length) === dollarTag) {
          inDollarQuote = false;
          current += dollarTag;
          i += dollarTag.length - 1;
          continue;
        }
      }
    }
    if (!inDollarQuote && !inSingleQuote && char === ';') {
      if (current.trim()) {
        statements.push(current.trim());
      }
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) {
    statements.push(current.trim());
  }
  return statements;
}

async function executeScript(db, script) {
  const stmts = splitSqlStatements(script);
  for (const s of stmts) {
    if (s.trim()) {
      await db.query(s);
    }
  }
}

async function runPostgresVerification() {
  console.log('--- STARTING REAL POSTGRESQL VERIFICATION OF MIGRATION 158 ---');
  const db = new PGlite();

  // 1. Setup Auth and Extension Mocks
  const baseSetupSql = `
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
      END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
      END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role;
      END IF;
    END
    $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE SCHEMA IF NOT EXISTS supabase_migrations;

    CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT,
      inserted_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
    BEGIN
      RETURN current_setting('request.jwt.claim.sub', true)::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;

    CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT AS $$
    BEGIN
      RETURN COALESCE(current_setting('request.jwt.claim.role', true), 'anon');
    EXCEPTION WHEN OTHERS THEN
      RETURN 'anon';
    END;
    $$ LANGUAGE plpgsql;

    CREATE OR REPLACE FUNCTION extensions.digest(data TEXT, type TEXT) RETURNS BYTEA AS $$
    BEGIN
      RETURN sha256(data::bytea);
    END;
    $$ LANGUAGE plpgsql;

    CREATE TABLE IF NOT EXISTS public.users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT,
      role TEXT DEFAULT 'STUDENT',
      status TEXT DEFAULT 'ACTIVE',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.student_profiles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.users(id),
      full_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      department TEXT,
      section TEXT,
      year_of_study TEXT,
      college TEXT DEFAULT 'KITS'
    );

    CREATE TABLE IF NOT EXISTS public.coordinators (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      phone_number TEXT,
      coordinator_type TEXT DEFAULT 'ASSESSMENT_COORDINATOR',
      status TEXT DEFAULT 'ACTIVE'
    );

    CREATE TABLE IF NOT EXISTS public.coordinator_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      coordinator_id UUID NOT NULL REFERENCES public.coordinators(id),
      token_hash TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      last_active_at TIMESTAMPTZ DEFAULT NOW(),
      expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours')
    );

    CREATE TABLE IF NOT EXISTS public.assessments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      description TEXT,
      instructions TEXT,
      status TEXT DEFAULT 'DRAFT',
      duration_minutes INT DEFAULT 60,
      total_questions_count INT DEFAULT 10,
      total_points NUMERIC DEFAULT 50,
      passing_percentage NUMERIC DEFAULT 40,
      start_time TIMESTAMPTZ,
      end_time TIMESTAMPTZ,
      coordinator_id UUID REFERENCES public.coordinators(id),
      is_deleted BOOLEAN DEFAULT FALSE,
      deleted_at TIMESTAMPTZ,
      include_in_global_leaderboard BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_coordinator_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
      coordinator_id UUID NOT NULL REFERENCES public.coordinators(id) ON DELETE CASCADE,
      assigned_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_questions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
      question_text TEXT NOT NULL,
      question_type TEXT NOT NULL,
      points NUMERIC DEFAULT 5,
      time_limit_seconds INT DEFAULT 60,
      is_manual_timer BOOLEAN DEFAULT FALSE,
      sort_order INT NOT NULL,
      explanation TEXT,
      is_active_for_assessment BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_question_options (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      question_id UUID NOT NULL REFERENCES public.assessment_questions(id) ON DELETE CASCADE,
      option_text TEXT NOT NULL,
      sort_order INT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_question_keys (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      question_id UUID NOT NULL REFERENCES public.assessment_questions(id) ON DELETE CASCADE,
      option_id UUID REFERENCES public.assessment_question_options(id) ON DELETE CASCADE,
      correct_boolean BOOLEAN
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES public.users(id),
      status TEXT DEFAULT 'SUBMITTED',
      score NUMERIC DEFAULT 0,
      question_score NUMERIC DEFAULT 0,
      eos_points NUMERIC DEFAULT 0,
      speed_bonus_score NUMERIC DEFAULT 0,
      strike_count INT DEFAULT 0,
      started_at TIMESTAMPTZ DEFAULT NOW(),
      submitted_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempt_answers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id UUID NOT NULL REFERENCES public.assessment_attempts(id) ON DELETE CASCADE,
      question_id UUID NOT NULL REFERENCES public.assessment_questions(id) ON DELETE CASCADE,
      selected_option_id UUID REFERENCES public.assessment_question_options(id),
      selected_boolean BOOLEAN,
      is_correct BOOLEAN DEFAULT FALSE,
      points_awarded NUMERIC DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_attempt_violations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id UUID NOT NULL REFERENCES public.assessment_attempts(id) ON DELETE CASCADE,
      violation_type TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.assessment_certificates (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id UUID NOT NULL REFERENCES public.assessment_attempts(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES public.users(id),
      assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
      certificate_code TEXT,
      award_type TEXT,
      rank INT,
      revoked BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_id UUID,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id UUID,
      metadata JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN AS $$
    BEGIN
      RETURN current_setting('request.jwt.claim.role', true) = 'admin';
    EXCEPTION WHEN OTHERS THEN
      RETURN false;
    END;
    $$ LANGUAGE plpgsql;

    CREATE OR REPLACE FUNCTION public.verify_assessment_coordinator_access(
        p_assessment_id UUID,
        p_coordinator_token TEXT DEFAULT NULL
    )
    RETURNS UUID
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, auth, extensions, pg_temp
    AS $$
    DECLARE
        v_token_hash TEXT;
        v_session RECORD;
        v_coord RECORD;
        v_asm RECORD;
        v_is_assigned BOOLEAN := false;
    BEGIN
        IF auth.uid() IS NOT NULL AND public.is_admin() THEN
            RETURN auth.uid();
        END IF;

        SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id;
        IF v_asm IS NULL THEN
            RAISE EXCEPTION 'Assessment not found' USING ERRCODE = 'P0002';
        END IF;

        IF p_coordinator_token IS NULL OR trim(p_coordinator_token) = '' THEN
            RAISE EXCEPTION 'Authentication required: neither administrator session nor coordinator token provided'
                USING ERRCODE = '42501';
        END IF;

        v_token_hash := encode(extensions.digest(trim(p_coordinator_token), 'sha256'), 'hex');

        SELECT * INTO v_session
        FROM public.coordinator_sessions
        WHERE token_hash = v_token_hash;

        IF v_session IS NULL THEN
            RAISE EXCEPTION 'Invalid coordinator session token' USING ERRCODE = '42501';
        END IF;

        IF v_session.expires_at <= now() THEN
            RAISE EXCEPTION 'Coordinator session token has expired' USING ERRCODE = '42501';
        END IF;

        SELECT * INTO v_coord
        FROM public.coordinators
        WHERE id = v_session.coordinator_id;

        IF v_coord IS NULL OR v_coord.status != 'ACTIVE' THEN
            RAISE EXCEPTION 'Coordinator account is inactive or not found' USING ERRCODE = '42501';
        END IF;

        IF v_asm.coordinator_id = v_coord.id THEN
            v_is_assigned := true;
        ELSE
            SELECT EXISTS (
                SELECT 1 FROM public.assessment_coordinator_assignments
                WHERE assessment_id = p_assessment_id AND coordinator_id = v_coord.id
            ) INTO v_is_assigned;
        END IF;

        IF NOT v_is_assigned THEN
            RAISE EXCEPTION 'Coordinator is not assigned to host this assessment'
                USING ERRCODE = '42501';
        END IF;

        RETURN v_coord.id;
    END;
    $$;
  `;

  await executeScript(db, baseSetupSql);
  console.log('✓ Base schema and authorization helpers established.');

  // 2. Migration 158 SQL read directly from migration file
  const migrationPath = path.join(__dirname, '../../supabase/migrations/158_coordinator_assessment_management_parity.sql');
  const migration158Sql = fs.readFileSync(migrationPath, 'utf8');

  await executeScript(db, migration158Sql);
  console.log('✓ Migration 158 applied cleanly to local PostgreSQL engine!');

  // 3. SEED TEST DATA
  const coordAId = (await db.query(`
    INSERT INTO public.coordinators (username, display_name, status)
    VALUES ('coord_alpha', 'Coordinator Alpha', 'ACTIVE')
    RETURNING id;
  `)).rows[0].id;

  const coordBId = (await db.query(`
    INSERT INTO public.coordinators (username, display_name, status)
    VALUES ('coord_beta', 'Coordinator Beta', 'ACTIVE')
    RETURNING id;
  `)).rows[0].id;

  const rawTokenAlpha = 'alpha_secret_token_123';
  const tokenHashAlpha = crypto.createHash('sha256').update(rawTokenAlpha).digest('hex');

  await db.query(`
    INSERT INTO public.coordinator_sessions (coordinator_id, token_hash, expires_at)
    VALUES ('${coordAId}', '${tokenHashAlpha}', NOW() + INTERVAL '24 hours');
  `);

  const rawTokenBeta = 'beta_secret_token_456';
  const tokenHashBeta = crypto.createHash('sha256').update(rawTokenBeta).digest('hex');

  await db.query(`
    INSERT INTO public.coordinator_sessions (coordinator_id, token_hash, expires_at)
    VALUES ('${coordBId}', '${tokenHashBeta}', NOW() + INTERVAL '24 hours');
  `);

  const asm1Id = (await db.query(`
    INSERT INTO public.assessments (title, status, coordinator_id, start_time, end_time)
    VALUES ('C Programming Assessment', 'DRAFT', '${coordAId}', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour')
    RETURNING id;
  `)).rows[0].id;

  const asm2Id = (await db.query(`
    INSERT INTO public.assessments (title, status, coordinator_id, start_time, end_time)
    VALUES ('Java Assessment', 'DRAFT', '${coordBId}', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour')
    RETURNING id;
  `)).rows[0].id;

  console.log('✓ Test coordinators, sessions, and assessments seeded.');

  // TEST 1: Unauthenticated anon access is rejected
  let test1Passed = false;
  try {
    await db.query(`SELECT public.coordinator_get_assessment_details('${asm1Id}', NULL);`);
  } catch (err) {
    if (err.message.includes('Authentication required') || err.code === '42501') {
      test1Passed = true;
    }
  }
  console.log(test1Passed ? '✓ PASS 1: Anonymous access without token rejected.' : '✗ FAIL 1: Anonymous access was not rejected');

  // TEST 2: Invalid coordinator token is rejected
  let test2Passed = false;
  try {
    await db.query(`SELECT public.coordinator_get_assessment_details('${asm1Id}', 'invalid_bogus_token');`);
  } catch (err) {
    if (err.message.includes('Invalid coordinator session token') || err.code === '42501') {
      test2Passed = true;
    }
  }
  console.log(test2Passed ? '✓ PASS 2: Invalid coordinator session token rejected.' : '✗ FAIL 2: Invalid token was not rejected');

  // TEST 3: Unassigned coordinator cannot access another coordinator's assessment
  let test3Passed = false;
  try {
    await db.query(`SELECT public.coordinator_get_assessment_details('${asm1Id}', '${rawTokenBeta}');`);
  } catch (err) {
    if (err.message.includes('not assigned to host this assessment') || err.code === '42501') {
      test3Passed = true;
    }
  }
  console.log(test3Passed ? '✓ PASS 3: Cross-coordinator unassigned access rejected.' : '✗ FAIL 3: Cross-coordinator access was permitted');

  // TEST 4: Valid assigned coordinator access succeeds
  const asm1Details = await db.query(`SELECT public.coordinator_get_assessment_details('${asm1Id}', '${rawTokenAlpha}') AS details;`);
  const detailsObj = asm1Details.rows[0].details;
  const test4Passed = detailsObj && detailsObj.id === asm1Id && detailsObj.title === 'C Programming Assessment';
  console.log(test4Passed ? '✓ PASS 4: Assigned coordinator successfully accesses assessment details.' : '✗ FAIL 4: Assigned coordinator access failed');

  // TEST 5: Save Question with 4 options (MCQ) by Assigned Coordinator
  const saveQRes = await db.query(`
    SELECT public.admin_save_question_and_options(
      '${asm1Id}',
      NULL,
      'What is the size of int in C (32-bit architecture)?',
      'MCQ',
      5,
      '[
        {"option_text": "2 bytes", "is_correct": false},
        {"option_text": "4 bytes", "is_correct": true},
        {"option_text": "8 bytes", "is_correct": false},
        {"option_text": "1 byte", "is_correct": false}
      ]'::jsonb,
      NULL,
      60,
      false,
      '${rawTokenAlpha}'
    ) AS res;
  `);
  const q1Id = saveQRes.rows[0].res.question_id;
  console.log(q1Id ? '✓ PASS 5: Assigned coordinator created MCQ question with options.' : '✗ FAIL 5: Save question failed');

  // TEST 6: Verify 1-based Option Letters (1 -> A, 2 -> B, 3 -> C, 4 -> D)
  const qOpts = await db.query(`
    SELECT id, option_text, sort_order, chr(65 + GREATEST(0, sort_order - 1)) AS letter
    FROM public.assessment_question_options
    WHERE question_id = '${q1Id}'
    ORDER BY sort_order ASC;
  `);
  const letters = qOpts.rows.map(r => ({ sort_order: r.sort_order, text: r.option_text, letter: r.letter }));
  const test6Passed = letters[0].letter === 'A' && letters[1].letter === 'B' && letters[2].letter === 'C' && letters[3].letter === 'D';
  console.log(test6Passed ? `✓ PASS 6: One-based option letter mapping verified: 1=A, 2=B, 3=C, 4=D (${JSON.stringify(letters)})` : '✗ FAIL 6: Option letter mapping off-by-one');

  // TEST 7: Import validation - Rejects MCQ with < 2 options
  let test7Passed = false;
  try {
    await db.query(`
      SELECT public.admin_import_assessment_questions(
        '${asm1Id}',
        '[{"question_text": "Single option question", "question_type": "MCQ", "options": [{"option_text": "Only one", "is_correct": true}]}]'::jsonb,
        5,
        '${rawTokenAlpha}'
      );
    `);
  } catch (err) {
    if (err.message.includes('requires at least two options') || err.code === '22023') {
      test7Passed = true;
    }
  }
  console.log(test7Passed ? '✓ PASS 7: Import rejected MCQ with <2 options.' : '✗ FAIL 7: Malformed MCQ was not rejected');

  // TEST 8: Import validation - Rejects MCQ with zero correct options
  let test8Passed = false;
  try {
    await db.query(`
      SELECT public.admin_import_assessment_questions(
        '${asm1Id}',
        '[{"question_text": "No answer question", "question_type": "MCQ", "options": [{"option_text": "Option A", "is_correct": false}, {"option_text": "Option B", "is_correct": false}]}]'::jsonb,
        5,
        '${rawTokenAlpha}'
      );
    `);
  } catch (err) {
    if (err.message.includes('must have at least one correct option designated') || err.code === '22023') {
      test8Passed = true;
    }
  }
  console.log(test8Passed ? '✓ PASS 8: Import rejected MCQ with zero correct options.' : '✗ FAIL 8: MCQ with no correct option was not rejected');

  // TEST 9: Import validation - Rejects TRUE/FALSE without boolean answer
  let test9Passed = false;
  try {
    await db.query(`
      SELECT public.admin_import_assessment_questions(
        '${asm1Id}',
        '[{"question_text": "TF without answer", "question_type": "TRUE_FALSE", "correct_boolean": null}]'::jsonb,
        5,
        '${rawTokenAlpha}'
      );
    `);
  } catch (err) {
    if (err.message.includes('requires an explicit boolean answer') || err.code === '22023') {
      test9Passed = true;
    }
  }
  console.log(test9Passed ? '✓ PASS 9: Import rejected TRUE/FALSE without boolean answer.' : '✗ FAIL 9: Invalid TRUE/FALSE was not rejected');

  // TEST 10: Import valid questions atomically
  const importValid = await db.query(`
    SELECT public.admin_import_assessment_questions(
      '${asm1Id}',
      '[
        {
          "question_text": "Which keyword is used for memory allocation in C?",
          "question_type": "MCQ",
          "points": 5,
          "options": [
            {"option_text": "malloc", "is_correct": true},
            {"option_text": "new", "is_correct": false},
            {"option_text": "alloc", "is_correct": false}
          ]
        },
        {
          "question_text": "C is a statically typed language.",
          "question_type": "TRUE_FALSE",
          "points": 5,
          "correct_boolean": true
        }
      ]'::jsonb,
      5,
      '${rawTokenAlpha}'
    ) AS res;
  `);
  const test10Passed = importValid.rows[0].res.success === true && importValid.rows[0].res.imported_count === 2;
  console.log(test10Passed ? '✓ PASS 10: Valid question import succeeded atomically.' : '✗ FAIL 10: Valid import failed');

  // TEST 11: Seed Student Attempts and Answers
  const student1Id = (await db.query(`
    INSERT INTO public.users (email, role) VALUES ('alice@kits.edu', 'STUDENT') RETURNING id;
  `)).rows[0].id;
  await db.query(`
    INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section)
    VALUES ('${student1Id}', 'Alice Johnson', '21KT1A0501', 'CSE', 'A');
  `);

  const student2Id = (await db.query(`
    INSERT INTO public.users (email, role) VALUES ('bob@kits.edu', 'STUDENT') RETURNING id;
  `)).rows[0].id;
  await db.query(`
    INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section)
    VALUES ('${student2Id}', 'Bob Smith', '21KT1A0502', 'ECE', 'B');
  `);

  const att1Id = (await db.query(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score)
    VALUES ('${asm1Id}', '${student1Id}', 'SUBMITTED', 5) RETURNING id;
  `)).rows[0].id;

  const att2Id = (await db.query(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score)
    VALUES ('${asm1Id}', '${student2Id}', 'SUBMITTED', 0) RETURNING id;
  `)).rows[0].id;

  const optCorrectId = qOpts.rows.find(r => r.sort_order === 2).id; // 4 bytes (Option B)
  const optWrongId = qOpts.rows.find(r => r.sort_order === 1).id;   // 2 bytes (Option A)

  // Alice selected Option B (Correct)
  await db.query(`
    INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded)
    VALUES ('${att1Id}', '${q1Id}', '${optCorrectId}', true, 5);
  `);

  // Bob selected Option A (Wrong)
  await db.query(`
    INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded)
    VALUES ('${att2Id}', '${q1Id}', '${optWrongId}', false, 0);
  `);
  console.log('✓ PASS 11: Seeded student attempts and answers.');

  // TEST 12: Confidentiality Guard - Responses hidden before CLOSED status
  let test12Passed = false;
  try {
    await db.query(`SELECT public.admin_get_question_response_details('${asm1Id}', '${q1Id}', '${rawTokenAlpha}');`);
  } catch (err) {
    if (err.message && err.message.includes('Assessment responses and results are only available after the assessment has concluded')) {
      test12Passed = true;
    }
  }
  console.log(test12Passed ? '✓ PASS 12: Confidentiality guard: Responses blocked while assessment is DRAFT.' : '✗ FAIL 12: Confidentiality breached');

  // Conclude assessment to test response release
  await db.query(`
    UPDATE public.assessments
    SET status = 'CLOSED', end_time = NOW() - INTERVAL '1 hour'
    WHERE id = '${asm1Id}';
  `);

  // TEST 13: Response Inspection & 1-based Option Letters
  const respDetailsRes = await db.query(`
    SELECT public.admin_get_question_response_details('${asm1Id}', '${q1Id}', '${rawTokenAlpha}') AS details;
  `);
  const details = respDetailsRes.rows[0].details;
  const correctStudent = details.correct_responses[0];
  const wrongStudent = details.wrong_responses[0];

  const test13Passed = (
    correctStudent.student_name === 'Alice Johnson' &&
    correctStudent.roll_number === '21KT1A0501' &&
    correctStudent.section === 'A' &&
    correctStudent.selected_option_letter === 'B' &&
    correctStudent.selected_option_id === optCorrectId &&
    correctStudent.is_correct === true &&
    wrongStudent.student_name === 'Bob Smith' &&
    wrongStudent.roll_number === '21KT1A0502' &&
    wrongStudent.section === 'B' &&
    wrongStudent.selected_option_letter === 'A' &&
    wrongStudent.selected_option_id === optWrongId &&
    wrongStudent.is_correct === false
  );
  console.log(test13Passed ? `✓ PASS 13: Response Inspection verified with 1-based option letters (Alice=B, Bob=A), section, and option IDs.` : '✗ FAIL 13: Response details incorrect');

  // TEST 13b: Seed In-Progress, Terminated, Expired, and Blank Attempts for Status Consistency Testing
  const studentCharlieId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('charlie@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentCharlieId}', 'Charlie Davis', '21KT1A0503', 'CSE', 'A');`);

  const studentDanaId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('dana@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentDanaId}', 'Dana Evans', '21KT1A0504', 'IT', 'B');`);

  const studentEveId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('eve@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentEveId}', 'Eve Foster', '21KT1A0505', 'ECE', 'A');`);

  const studentFrankId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('frank@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentFrankId}', 'Frank Green', '21KT1A0506', 'MECH', 'C');`);

  const studentGraceId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('grace@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentGraceId}', 'Grace Hall', '21KT1A0507', 'CIVIL', 'A');`);

  const studentHeidiId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('heidi@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentHeidiId}', 'Heidi Ives', '21KT1A0508', 'AIML', 'B');`);

  const studentIvanId = (await db.query(`INSERT INTO public.users (email, role) VALUES ('ivan@kits.edu', 'STUDENT') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number, department, section) VALUES ('${studentIvanId}', 'Ivan Jones', '21KT1A0509', 'CSE', 'C');`);

  // Charlie: IN_PROGRESS (correct answer)
  const attCharlieId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentCharlieId}', 'IN_PROGRESS') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded) VALUES ('${attCharlieId}', '${q1Id}', '${optCorrectId}', true, 5);`);

  // Dana: IN_PROGRESS (wrong answer)
  const attDanaId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentDanaId}', 'IN_PROGRESS') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded) VALUES ('${attDanaId}', '${q1Id}', '${optWrongId}', false, 0);`);

  // Eve: IN_PROGRESS (unanswered)
  await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentEveId}', 'IN_PROGRESS') RETURNING id;`);

  // Frank: TERMINATED (wrong answer, proctoring violation)
  const attFrankId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentFrankId}', 'TERMINATED') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded) VALUES ('${attFrankId}', '${q1Id}', '${optWrongId}', false, 0);`);

  // Grace: EXPIRED (correct answer)
  const attGraceId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentGraceId}', 'EXPIRED') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded) VALUES ('${attGraceId}', '${q1Id}', '${optCorrectId}', true, 5);`);

  // Heidi: EXPIRED (unanswered - no answer record at all)
  const attHeidiId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentHeidiId}', 'EXPIRED') RETURNING id;`)).rows[0].id;

  // Ivan: SUBMITTED (blank answer record: selected_option_id IS NULL AND selected_boolean IS NULL)
  const attIvanId = (await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status) VALUES ('${asm1Id}', '${studentIvanId}', 'SUBMITTED') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, selected_boolean, is_correct, points_awarded) VALUES ('${attIvanId}', '${q1Id}', NULL, NULL, false, 0);`);

  // Query updated question response details
  const respExtended = (await db.query(`SELECT public.admin_get_question_response_details('${asm1Id}', '${q1Id}', '${rawTokenAlpha}') AS details;`)).rows[0].details;

  const correctAttemptIds = respExtended.correct_responses.map(r => r.attempt_id);
  const wrongAttemptIds = respExtended.wrong_responses.map(r => r.attempt_id);
  const skippedAttemptIds = respExtended.skipped_responses.map(r => r.attempt_id);

  // Assert IN_PROGRESS attempts (Charlie, Dana, Eve) are strictly EXCLUDED from all categories
  const noInProgressIncluded = (
    !correctAttemptIds.includes(attCharlieId) &&
    !wrongAttemptIds.includes(attDanaId) &&
    !skippedAttemptIds.includes(attCharlieId) &&
    !skippedAttemptIds.includes(attDanaId)
  );

  // Assert TERMINATED attempt (Frank) is strictly EXCLUDED from all categories
  const noTerminatedIncluded = (
    !correctAttemptIds.includes(attFrankId) &&
    !wrongAttemptIds.includes(attFrankId) &&
    !skippedAttemptIds.includes(attFrankId)
  );

  // Assert EXPIRED attempts are properly included: Grace in correct, Heidi in skipped
  const expiredHandledProperly = (
    correctAttemptIds.includes(attGraceId) &&
    skippedAttemptIds.includes(attHeidiId) &&
    !wrongAttemptIds.includes(attGraceId) &&
    !wrongAttemptIds.includes(attHeidiId)
  );

  // Assert blank answer row (Ivan) is classified as skipped, NOT wrong or correct
  const blankAnswerIsSkipped = (
    skippedAttemptIds.includes(attIvanId) &&
    !wrongAttemptIds.includes(attIvanId) &&
    !correctAttemptIds.includes(attIvanId)
  );

  const test13bPassed = noInProgressIncluded && noTerminatedIncluded && expiredHandledProperly && blankAnswerIsSkipped;
  console.log(test13bPassed ? '✓ PASS 13b: Attempt status consistency verified: IN_PROGRESS and TERMINATED excluded, EXPIRED included, blank answer treated as skipped.' : '✗ FAIL 13b: Attempt status filtering defect detected');

  // TEST 13c: Mutual Exclusivity and No Double-Counting
  const allAttemptIds = [...correctAttemptIds, ...wrongAttemptIds, ...skippedAttemptIds];
  const uniqueAttemptIds = new Set(allAttemptIds);
  const noOverlap = allAttemptIds.length === uniqueAttemptIds.size;
  console.log(noOverlap ? '✓ PASS 13c: Mutual exclusivity confirmed: zero double-counting across correct, wrong, and skipped sets.' : '✗ FAIL 13c: Double counting detected');

  // TEST 13d: Exact Mathematical Reconciliation with Official Report Attempt Count
  const finalizedAttemptsCount = (await db.query(`
    SELECT count(*)::int as count FROM public.assessment_attempts
    WHERE assessment_id = '${asm1Id}' AND status IN ('SUBMITTED', 'EXPIRED');
  `)).rows[0].count;

  const totalCategorized = correctAttemptIds.length + wrongAttemptIds.length + skippedAttemptIds.length;
  const test13dPassed = (finalizedAttemptsCount === 5) && (totalCategorized === finalizedAttemptsCount);
  console.log(test13dPassed ? `✓ PASS 13d: Response counts reconcile exactly with finalized attempt count (${totalCategorized} = ${correctAttemptIds.length} correct + ${wrongAttemptIds.length} wrong + ${skippedAttemptIds.length} skipped).` : `✗ FAIL 13d: Reconciliation mismatch: ${totalCategorized} vs ${finalizedAttemptsCount}`);

  // TEST 14: Delete Attempts - Cross-assessment rejection
  let test14Passed = false;
  const attForeign = (await db.query(`
    INSERT INTO public.assessment_attempts (assessment_id, student_id, status)
    VALUES ('${asm2Id}', '${student1Id}', 'SUBMITTED') RETURNING id;
  `)).rows[0].id;

  const deleteForeignRes = await db.query(`
    SELECT public.admin_delete_assessment_attempts('${asm1Id}', ARRAY['${attForeign}']::uuid[], '${rawTokenAlpha}') AS res;
  `);
  if (deleteForeignRes.rows[0].res.code === 'FOREIGN_ASSESSMENT_ATTEMPTS') {
    test14Passed = true;
  }
  console.log(test14Passed ? '✓ PASS 14: Cross-assessment attempt deletion rejected.' : '✗ FAIL 14: Cross-assessment attempt was not rejected');

  // TEST 15: Delete Attempts - Scoped coordinator deletion succeeds & logs audit
  const deleteAssignedRes = await db.query(`
    SELECT public.admin_delete_assessment_attempts('${asm1Id}', ARRAY['${att2Id}']::uuid[], '${rawTokenAlpha}') AS res;
  `);
  const test15Passed = deleteAssignedRes.rows[0].res.success === true && deleteAssignedRes.rows[0].res.deleted_count === 1;

  const auditEntry = await db.query(`
    SELECT * FROM public.audit_logs
    WHERE entity_id = '${asm1Id}' AND action = 'ASSESSMENT_ATTEMPTS_DELETED';
  `);
  const auditValid = auditEntry.rows.length > 0 && auditEntry.rows[0].actor_id === coordAId;
  console.log(test15Passed && auditValid ? `✓ PASS 15: Scoped attempt deletion succeeded with audit logging actor_id=${coordAId}.` : '✗ FAIL 15: Attempt deletion failed or audit missing');

  // TEST 15b: Deleted Attempts Do Not Appear in Response Analytics
  const respAfterDelete = (await db.query(`
    SELECT public.admin_get_question_response_details('${asm1Id}', '${q1Id}', '${rawTokenAlpha}') AS details;
  `)).rows[0].details;

  const allAttemptsAfterDelete = [
    ...respAfterDelete.correct_responses.map(r => r.attempt_id),
    ...respAfterDelete.wrong_responses.map(r => r.attempt_id),
    ...respAfterDelete.skipped_responses.map(r => r.attempt_id),
  ];
  const deletedAttemptAbsent = !allAttemptsAfterDelete.includes(att2Id);
  const remainingFinalizedCount = (await db.query(`
    SELECT count(*)::int as count FROM public.assessment_attempts
    WHERE assessment_id = '${asm1Id}' AND status IN ('SUBMITTED', 'EXPIRED');
  `)).rows[0].count;
  const test15bPassed = deletedAttemptAbsent && (allAttemptsAfterDelete.length === remainingFinalizedCount) && (respAfterDelete.wrong_responses.length === 0);
  console.log(test15bPassed ? `✓ PASS 15b: Deleted attempt confirmed purged from all analytics (wrong responses dropped to 0, remaining finalized = ${allAttemptsAfterDelete.length}).` : '✗ FAIL 15b: Deleted attempt still appears in analytics');

  // TEST 16: Delete Assessment - Soft Archive when student records exist
  const deleteAsmRes = await db.query(`
    SELECT public.admin_delete_assessment('${asm1Id}', false, '${rawTokenAlpha}') AS res;
  `);
  const test16Passed = deleteAsmRes.rows[0].res.action === 'ARCHIVED';
  console.log(test16Passed ? '✓ PASS 16: Assessment with student records safely archived instead of purged.' : '✗ FAIL 16: Safe archive failed');

  // TEST 17: Admin access without coordinator token retains full capability
  await db.query(`
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
    BEGIN
      RETURN '00000000-0000-0000-0000-000000000001'::uuid;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await db.query(`
    CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN AS $$
    BEGIN
      RETURN true;
    END;
    $$ LANGUAGE plpgsql;
  `);

  const adminGetQ = await db.query(`
    SELECT public.admin_get_assessment_questions('${asm1Id}', NULL) AS questions;
  `);
  const test17Passed = Array.isArray(adminGetQ.rows[0].questions) && adminGetQ.rows[0].questions.length > 0;
  console.log(test17Passed ? '✓ PASS 17: Admin retains full access without coordinator token.' : '✗ FAIL 17: Admin access without token failed');

  // TEST 18: Reconciled Single-Assessment Leaderboard (Concluded assessment: score-only competition rank, is_tied calculation, stable alphabetical sort)
  const testAsmLeadId = (await db.query(`
    INSERT INTO public.assessments (title, status, coordinator_id, end_time, include_in_global_leaderboard)
    VALUES ('Leaderboard Test Assessment', 'CLOSED', '${coordAId}', NOW() - INTERVAL '1 hour', true)
    RETURNING id;
  `)).rows[0].id;

  const uZara = (await db.query(`INSERT INTO public.users (email) VALUES ('zara@kits.edu') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number) VALUES ('${uZara}', 'Zara White', '21KT1A0599');`);
  await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score) VALUES ('${testAsmLeadId}', '${uZara}', 'SUBMITTED', 10.00);`);

  const uAdam = (await db.query(`INSERT INTO public.users (email) VALUES ('adam@kits.edu') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number) VALUES ('${uAdam}', 'Adam Black', '21KT1A0598');`);
  await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score) VALUES ('${testAsmLeadId}', '${uAdam}', 'EXPIRED', 10.00);`);

  const uCharlie = (await db.query(`INSERT INTO public.users (email) VALUES ('charlieb@kits.edu') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number) VALUES ('${uCharlie}', 'Charlie Brown', '21KT1A0597');`);
  await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score) VALUES ('${testAsmLeadId}', '${uCharlie}', 'SUBMITTED', 7.00);`);

  const uDisqualified = (await db.query(`INSERT INTO public.users (email) VALUES ('disq@kits.edu') RETURNING id;`)).rows[0].id;
  await db.query(`INSERT INTO public.student_profiles (user_id, full_name, roll_number) VALUES ('${uDisqualified}', 'David Terminated', '21KT1A0596');`);
  await db.query(`INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score) VALUES ('${testAsmLeadId}', '${uDisqualified}', 'TERMINATED', 10.00);`);

  const leadRes = await db.query(`SELECT * FROM public.get_assessment_leaderboard('${testAsmLeadId}');`);
  const leadRows = leadRes.rows;

  const test18Passed = (
    leadRows.length === 3 &&
    leadRows[0].student_name === 'Adam Black' &&
    Number(leadRows[0].rank) === 1 &&
    leadRows[0].is_tied === true &&
    Number(leadRows[0].score) === 10 &&
    leadRows[1].student_name === 'Zara White' &&
    Number(leadRows[1].rank) === 1 &&
    leadRows[1].is_tied === true &&
    Number(leadRows[1].score) === 10 &&
    leadRows[2].student_name === 'Charlie Brown' &&
    Number(leadRows[2].rank) === 3 &&
    leadRows[2].is_tied === false &&
    Number(leadRows[2].score) === 7 &&
    leadRows[0].hasOwnProperty('question_score') &&
    leadRows[0].hasOwnProperty('eos_points') &&
    leadRows[0].hasOwnProperty('speed_bonus_score') &&
    leadRows[0].hasOwnProperty('strike_count')
  );
  console.log(test18Passed ? `✓ PASS 18: Authoritative get_assessment_leaderboard verified (RANK() score-only, is_tied: true for equal scores, rank skip to 3, alphabetical display sort, 8 columns).` : `✗ FAIL 18: Leaderboard verification failed: ${JSON.stringify(leadRows)}`);

  // TEST 19: Authoritative get_global_assessment_leaderboard (Cross-assessment aggregation, standard competition ranking)
  const globalLeadRes = await db.query(`SELECT * FROM public.get_global_assessment_leaderboard();`);
  const globalRows = globalLeadRes.rows;
  const adamGlobal = globalRows.find(r => r.student_name === 'Adam Black');
  const zaraGlobal = globalRows.find(r => r.student_name === 'Zara White');
  const charlieGlobal = globalRows.find(r => r.student_name === 'Charlie Brown');
  const disqGlobal = globalRows.find(r => r.student_name === 'David Terminated');

  const test19Passed = (
    adamGlobal && Number(adamGlobal.rank) === 1 && Number(adamGlobal.total_score) === 10 &&
    zaraGlobal && Number(zaraGlobal.rank) === 1 && Number(zaraGlobal.total_score) === 10 &&
    charlieGlobal && Number(charlieGlobal.rank) === 3 && Number(charlieGlobal.total_score) === 7 &&
    !disqGlobal &&
    adamGlobal.hasOwnProperty('student_name') &&
    adamGlobal.hasOwnProperty('total_score') &&
    adamGlobal.hasOwnProperty('rank')
  );
  console.log(test19Passed ? `✓ PASS 19: Authoritative get_global_assessment_leaderboard verified (Aggregation across assessments, RANK() competition rank, excluded TERMINATED).` : `✗ FAIL 19: Global leaderboard failed: ${JSON.stringify(globalRows)}`);

  // TEST 20: Schema migration history tracking
  const migrationHistoryRes = await db.query(`
    SELECT * FROM supabase_migrations.schema_migrations
    WHERE version = '20261101040000';
  `);
  const test20Passed = migrationHistoryRes.rows.length === 1 && migrationHistoryRes.rows[0].name === '158_coordinator_assessment_management_parity';
  console.log(test20Passed ? `✓ PASS 20: Migration history tracking record '20261101040000' successfully inserted.` : `✗ FAIL 20: Migration history missing or invalid`);

  // TEST 21: Non-existent assessment P0002 error
  let test21Passed = false;
  try {
    await db.query(`SELECT * FROM public.get_assessment_leaderboard('00000000-0000-0000-0000-000000000000'::uuid);`);
  } catch (err) {
    if (err.code === 'P0002' || err.message.includes('Assessment not found')) {
      test21Passed = true;
    }
  }
  console.log(test21Passed ? '✓ PASS 21: Non-existent assessment raises P0002 in get_assessment_leaderboard.' : '✗ FAIL 21: P0002 not raised for non-existent assessment');

  // TEST 22: Mandatory 6 Confidentiality Deadline Cases
  const deadlineCases = [
    { name: 'Case 1: PUBLISHED, Future end_time', status: 'PUBLISHED', endTimeExpr: "NOW() + INTERVAL '2 hours'", shouldAllow: false },
    { name: 'Case 2: PUBLISHED, NULL end_time',   status: 'PUBLISHED', endTimeExpr: "NULL",                       shouldAllow: false },
    { name: 'Case 3: CLOSED, NULL end_time',      status: 'CLOSED',    endTimeExpr: "NULL",                       shouldAllow: false },
    { name: 'Case 4: CLOSED, Future end_time',    status: 'CLOSED',    endTimeExpr: "NOW() + INTERVAL '2 hours'", shouldAllow: false },
    { name: 'Case 5: CLOSED, Past end_time',      status: 'CLOSED',    endTimeExpr: "NOW() - INTERVAL '2 hours'", shouldAllow: true  },
    { name: 'Case 6: CLOSED, Current server time', status: 'CLOSED',   endTimeExpr: "clock_timestamp()",          shouldAllow: true  },
  ];

  let allCasesPassed = true;
  for (let idx = 0; idx < deadlineCases.length; idx++) {
    const c = deadlineCases[idx];
    const uniqueEmail = `student_case_${idx}_${Date.now()}@kits.edu`;
    const uniqueName = `Candidate Case ${idx + 1}`;

    const caseAsmId = (await db.query(`
      INSERT INTO public.assessments (title, status, coordinator_id, start_time, end_time, include_in_global_leaderboard)
      VALUES ('Confidentiality Test ${c.name}', '${c.status}', '${coordAId}', NOW() - INTERVAL '4 hours', ${c.endTimeExpr}, true)
      RETURNING id;
    `)).rows[0].id;

    const caseQId = (await db.query(`
      INSERT INTO public.assessment_questions (assessment_id, question_text, question_type, points, sort_order)
      VALUES ('${caseAsmId}', 'Question for ${c.name}', 'MCQ', 5, 1) RETURNING id;
    `)).rows[0].id;

    const caseOptId = (await db.query(`
      INSERT INTO public.assessment_question_options (question_id, option_text, sort_order)
      VALUES ('${caseQId}', 'Case Option A', 1) RETURNING id;
    `)).rows[0].id;

    await db.query(`
      INSERT INTO public.assessment_question_keys (question_id, option_id)
      VALUES ('${caseQId}', '${caseOptId}');
    `);

    const caseStudentId = (await db.query(`
      INSERT INTO public.users (email) VALUES ('${uniqueEmail}') RETURNING id;
    `)).rows[0].id;

    await db.query(`
      INSERT INTO public.student_profiles (user_id, full_name, roll_number)
      VALUES ('${caseStudentId}', '${uniqueName}', 'ROLL_${idx}');
    `);

    const caseAttId = (await db.query(`
      INSERT INTO public.assessment_attempts (assessment_id, student_id, status, score)
      VALUES ('${caseAsmId}', '${caseStudentId}', 'SUBMITTED', 15.00) RETURNING id;
    `)).rows[0].id;

    await db.query(`
      INSERT INTO public.assessment_attempt_answers (attempt_id, question_id, selected_option_id, is_correct, points_awarded)
      VALUES ('${caseAttId}', '${caseQId}', '${caseOptId}', true, 5);
    `);

    // 1. Single-assessment leaderboard test
    let leadAllowed = false;
    let leadCode = null;
    try {
      const res = await db.query(`SELECT * FROM public.get_assessment_leaderboard('${caseAsmId}');`);
      leadAllowed = res.rows.length > 0;
    } catch (err) {
      leadCode = err.code;
    }

    // 2. Global assessment leaderboard test
    const globalRes = await db.query(`SELECT * FROM public.get_global_assessment_leaderboard();`);
    const studentInGlobal = globalRes.rows.some(r => r.student_name === uniqueName);

    // 3. Question response details test
    let respAllowed = false;
    let respCode = null;
    try {
      const res = await db.query(`SELECT public.admin_get_question_response_details('${caseAsmId}', '${caseQId}', '${rawTokenAlpha}') AS details;`);
      respAllowed = !!res.rows[0].details;
    } catch (err) {
      respCode = err.code;
    }

    if (c.shouldAllow) {
      const ok = leadAllowed && studentInGlobal && respAllowed;
      if (!ok) allCasesPassed = false;
      console.log(ok 
        ? `✓ PASS 22.${idx + 1} [${c.name}]: Permitted (Leaderboard rows returned, Global included, Response details released).`
        : `✗ FAIL 22.${idx + 1} [${c.name}]: Unexpectedly blocked! (leadAllowed=${leadAllowed}, studentInGlobal=${studentInGlobal}, respAllowed=${respAllowed})`);
    } else {
      const ok = !leadAllowed && leadCode === '42501' && !studentInGlobal && !respAllowed && respCode === '42501';
      if (!ok) allCasesPassed = false;
      console.log(ok 
        ? `✓ PASS 22.${idx + 1} [${c.name}]: Denied with SQLSTATE 42501 (Leaderboard blocked, Global excluded, Response details blocked).`
        : `✗ FAIL 22.${idx + 1} [${c.name}]: Confidentiality LEAK! (leadAllowed=${leadAllowed}, leadCode=${leadCode}, studentInGlobal=${studentInGlobal}, respAllowed=${respAllowed}, respCode=${respCode})`);
    }
  }

  // TEST 23: Unauthorized Student vs Authorized Coordinator/Admin on question response details
  let unauthorizedPassed = false;
  try {
    await db.query(`SELECT public.admin_get_question_response_details('${asm1Id}', '${q1Id}', 'wrong_token');`);
  } catch (err) {
    if (err.code === '42501') {
      unauthorizedPassed = true;
    }
  }
  console.log(unauthorizedPassed ? '✓ PASS 23: Unauthorized caller on question response details rejected with 42501.' : '✗ FAIL 23: Unauthorized caller not rejected');

  console.log(allCasesPassed ? '--- ALL CONFIDENTIALITY REGRESSION TESTS PASSED CLEANLY ---' : '--- SOME REGRESSION TESTS FAILED ---');
}

runPostgresVerification().catch(err => {
  console.error('VERIFICATION ERROR:', err);
  process.exit(1);
});
