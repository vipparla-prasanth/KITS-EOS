-- ============================================================================
-- Migration 147: Student Account Replacement & Email Policy Hardening
-- ============================================================================
-- Architecture Rules Enforced:
-- 1. Student Email Viewing Only:
--    - Students can VIEW their registered email address and verification status.
--    - Self-service email editing is disabled to preserve academic integrity and
--      prevent certificate/registration spoofing.
-- 2. Safe Account Replacement Workflow:
--    - When a student legitimately needs a new email, they submit an Account
--      Replacement Request.
--    - Prevents concurrent requests via partial unique index.
--    - Requires administrator approval and verified ownership of the new email.
--    - Atomically transfers student profile and all foreign-key records (registrations,
--      teams, attendance, certificates, assessments) to the new verified Auth account.
--    - Retires and deactivates the old identity in auth.users and public.users.
-- 3. Cleanup of Previous Failed 147 Statements:
--    - Safely and idempotently drops any partially applied counters, triggers,
--      or functions from earlier aborted attempts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CLEANUP OF PARTIALLY APPLIED ARTIFACTS
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_enforce_student_email_change_limit ON auth.users;
DROP TRIGGER IF EXISTS trg_sync_auth_user_email ON auth.users;
DROP TRIGGER IF EXISTS trg_protect_student_email_change_counters ON public.student_profiles;

DROP FUNCTION IF EXISTS public.enforce_student_email_change_limit();
DROP FUNCTION IF EXISTS public.sync_auth_user_email_to_public_users();
DROP FUNCTION IF EXISTS public.protect_student_email_change_counters();
DROP FUNCTION IF EXISTS public.student_request_email_change(TEXT);
DROP FUNCTION IF EXISTS public.student_get_email_status();
DROP FUNCTION IF EXISTS public.get_max_student_email_changes();

DROP TABLE IF EXISTS public.student_email_change_history;

ALTER TABLE public.student_profiles 
DROP CONSTRAINT IF EXISTS chk_student_profiles_email_changes_count;

ALTER TABLE public.student_profiles 
DROP COLUMN IF EXISTS email_changes_count,
DROP COLUMN IF EXISTS email_changed_at;

-- ----------------------------------------------------------------------------
-- 2. HARDEN FOREIGN KEYS FOR ATOMIC REPLACEMENT CASCADES
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    -- Ensure student_account_suspension_requests supports ON UPDATE CASCADE
    IF EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'student_account_suspension_requests_student_id_fkey'
    ) THEN
        ALTER TABLE public.student_account_suspension_requests
        DROP CONSTRAINT student_account_suspension_requests_student_id_fkey;

        ALTER TABLE public.student_account_suspension_requests
        ADD CONSTRAINT student_account_suspension_requests_student_id_fkey
        FOREIGN KEY (student_id) REFERENCES public.student_profiles(user_id)
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. CREATE TABLE: student_account_replacement_requests
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_account_replacement_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.student_profiles(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    current_email VARCHAR(255) NOT NULL,
    requested_new_email VARCHAR(255) NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED')),
    replacement_user_id UUID DEFAULT NULL REFERENCES public.users(id) ON DELETE SET NULL,
    admin_notes TEXT DEFAULT NULL,
    reviewed_by UUID DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ DEFAULT NULL,
    completed_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial Unique Index: Exactly one active PENDING replacement request per student
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_pending_replacement_request 
ON public.student_account_replacement_requests(student_id) 
WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_replacement_requests_status 
ON public.student_account_replacement_requests(status);

CREATE INDEX IF NOT EXISTS idx_replacement_requests_new_email 
ON public.student_account_replacement_requests(lower(trim(requested_new_email)));

CREATE INDEX IF NOT EXISTS idx_replacement_requests_created_at 
ON public.student_account_replacement_requests(created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY
-- ----------------------------------------------------------------------------
ALTER TABLE public.student_account_replacement_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view own replacement requests" ON public.student_account_replacement_requests;
CREATE POLICY "Students can view own replacement requests" 
ON public.student_account_replacement_requests 
FOR SELECT 
USING (auth.uid() = student_id);

DROP POLICY IF EXISTS "Students can insert own replacement requests" ON public.student_account_replacement_requests;
CREATE POLICY "Students can insert own replacement requests" 
ON public.student_account_replacement_requests 
FOR INSERT 
WITH CHECK (auth.uid() = student_id);

DROP POLICY IF EXISTS "Admins can view and manage all replacement requests" ON public.student_account_replacement_requests;
CREATE POLICY "Admins can view and manage all replacement requests" 
ON public.student_account_replacement_requests 
FOR ALL 
USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. RPC: student_request_account_replacement
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_request_account_replacement(
    p_requested_email TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_curr_email TEXT;
    v_clean_email TEXT;
    v_clean_reason TEXT;
    v_request_id UUID;
BEGIN
    -- 1. Identity Verification
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'UNAUTHORIZED',
            'message', 'Authentication required: please sign in first.'
        );
    END IF;

    -- 2. Fetch current student details
    SELECT email INTO v_curr_email
    FROM public.users
    WHERE id = v_uid AND role = 'STUDENT';

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'STUDENT_NOT_FOUND',
            'message', 'Only registered students can request account replacement.'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.student_profiles WHERE user_id = v_uid) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'PROFILE_INCOMPLETE',
            'message', 'Please complete your student profile before requesting account replacement.'
        );
    END IF;

    -- 3. Check for existing PENDING request
    IF EXISTS (
        SELECT 1 
        FROM public.student_account_replacement_requests 
        WHERE student_id = v_uid AND status = 'PENDING'
    ) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ACTIVE_REQUEST_EXISTS',
            'message', 'You already have an active replacement request pending administrator review.'
        );
    END IF;

    -- 4. Validate New Email Syntax
    v_clean_email := lower(trim(COALESCE(p_requested_email, '')));
    IF length(v_clean_email) < 5 OR length(v_clean_email) > 255 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_EMAIL_LENGTH',
            'message', 'Email address must be between 5 and 255 characters.'
        );
    END IF;

    IF v_clean_email !~ '^[A-Za-z0-9]+([._%+-][A-Za-z0-9]+)*@[A-Za-z0-9]+([.-][A-Za-z0-9]+)*\.[A-Za-z]{2,}$' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_EMAIL_SYNTAX',
            'message', 'Please enter a valid email address (e.g., student@example.com).'
        );
    END IF;

    -- 5. Same Email Rejection
    IF v_clean_email = lower(trim(v_curr_email)) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'SAME_EMAIL',
            'message', 'Requested email cannot be the same as your current registered email.'
        );
    END IF;

    -- 6. Duplicate Email Check across Active Students
    IF EXISTS (
        SELECT 1 FROM public.users 
        WHERE lower(trim(email)) = v_clean_email 
          AND status = 'ACTIVE' 
          AND id <> v_uid
    ) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'DUPLICATE_EMAIL',
            'message', 'This email address is already registered to an active student account.'
        );
    END IF;

    -- 7. Check if already targeted by another pending request
    IF EXISTS (
        SELECT 1 FROM public.student_account_replacement_requests
        WHERE lower(trim(requested_new_email)) = v_clean_email
          AND status = 'PENDING'
          AND student_id <> v_uid
    ) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'EMAIL_ALREADY_REQUESTED',
            'message', 'This email address is already requested in an active replacement review.'
        );
    END IF;

    -- 8. Validate Reason
    v_clean_reason := trim(COALESCE(p_reason, ''));
    IF length(v_clean_reason) < 10 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_REASON',
            'message', 'Please provide a clear reason for account replacement (at least 10 characters).'
        );
    END IF;

    IF length(v_clean_reason) > 1000 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'REASON_TOO_LONG',
            'message', 'Reason must not exceed 1000 characters.'
        );
    END IF;

    -- 9. Insert Request
    INSERT INTO public.student_account_replacement_requests (
        student_id,
        current_email,
        requested_new_email,
        reason,
        status
    ) VALUES (
        v_uid,
        v_curr_email,
        v_clean_email,
        v_clean_reason,
        'PENDING'
    ) RETURNING id INTO v_request_id;

    -- 10. Immutable Audit Trail
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_uid,
        'STUDENT_ACCOUNT_REPLACEMENT_REQUESTED',
        'student_account_replacement_requests',
        v_request_id,
        jsonb_build_object(
            'student_id', v_uid,
            'current_email', v_curr_email,
            'requested_new_email', v_clean_email,
            'reason', v_clean_reason,
            'timestamp', NOW()
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'code', 'REQUEST_SUBMITTED',
        'message', 'Account replacement request submitted successfully. Institutional administrators will review your request.',
        'request_id', v_request_id,
        'requested_new_email', v_clean_email
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. RPC: student_get_account_replacement_status
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_get_account_replacement_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req RECORD;
    v_user RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED');
    END IF;

    SELECT id, email INTO v_user
    FROM public.users
    WHERE id = v_uid;

    SELECT * INTO v_req
    FROM public.student_account_replacement_requests
    WHERE student_id = v_uid
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'has_request', false,
            'current_email', v_user.email,
            'can_request', true
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'has_request', true,
        'current_email', v_user.email,
        'can_request', (v_req.status IN ('REJECTED', 'CANCELLED')),
        'request', jsonb_build_object(
            'id', v_req.id,
            'requested_new_email', v_req.requested_new_email,
            'reason', v_req.reason,
            'status', v_req.status,
            'admin_notes', v_req.admin_notes,
            'created_at', v_req.created_at,
            'reviewed_at', v_req.reviewed_at,
            'completed_at', v_req.completed_at
        )
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. RPC: student_cancel_account_replacement_request
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_cancel_account_replacement_request(
    p_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required.');
    END IF;

    SELECT * INTO v_req
    FROM public.student_account_replacement_requests
    WHERE id = p_request_id AND student_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Request not found.');
    END IF;

    IF v_req.status <> 'PENDING' THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_PENDING', 'message', 'Only pending requests can be cancelled.');
    END IF;

    UPDATE public.student_account_replacement_requests
    SET status = 'CANCELLED',
        updated_at = NOW()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_uid,
        'STUDENT_ACCOUNT_REPLACEMENT_CANCELLED',
        'student_account_replacement_requests',
        p_request_id,
        jsonb_build_object('student_id', v_uid, 'timestamp', NOW()),
        NOW()
    );

    RETURN jsonb_build_object('success', true, 'code', 'CANCELLED', 'message', 'Account replacement request cancelled.');
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. RPC: admin_get_account_replacement_requests
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_account_replacement_requests(
    p_status TEXT DEFAULT 'ALL'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_requests JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Admin privileges required.');
    END IF;

    SELECT COALESCE(jsonb_agg(r_row), '[]'::jsonb) INTO v_requests
    FROM (
        SELECT 
            r.id,
            r.student_id,
            r.current_email,
            r.requested_new_email,
            r.reason,
            r.status,
            r.admin_notes,
            r.replacement_user_id,
            r.created_at,
            r.reviewed_at,
            r.completed_at,
            sp.full_name AS student_name,
            sp.roll_number AS student_roll,
            sp.department AS student_department,
            sp.college AS student_college,
            EXISTS(
                SELECT 1 FROM auth.users au 
                WHERE lower(trim(au.email)) = lower(trim(r.requested_new_email))
                  AND au.email_confirmed_at IS NOT NULL
            ) AS new_identity_ready
        FROM public.student_account_replacement_requests r
        LEFT JOIN public.student_profiles sp ON sp.user_id = r.student_id
        WHERE (p_status = 'ALL' OR r.status = p_status)
        ORDER BY 
            CASE WHEN r.status = 'PENDING' THEN 1 ELSE 2 END,
            r.created_at DESC
    ) r_row;

    RETURN jsonb_build_object('success', true, 'requests', v_requests);
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. RPC: admin_review_account_replacement_request
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_account_replacement_request(
    p_request_id UUID,
    p_decision TEXT,
    p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_req RECORD;
    v_new_status VARCHAR(20);
BEGIN
    IF v_admin_uid IS NULL OR NOT public.is_admin() THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Admin privileges required.');
    END IF;

    SELECT * INTO v_req
    FROM public.student_account_replacement_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Request not found.');
    END IF;

    IF v_req.status <> 'PENDING' THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_PENDING', 'message', format('Request status is already %s.', v_req.status));
    END IF;

    IF upper(trim(p_decision)) = 'APPROVE' THEN
        v_new_status := 'APPROVED';
    ELSIF upper(trim(p_decision)) = 'REJECT' THEN
        v_new_status := 'REJECTED';
    ELSE
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_DECISION', 'message', 'Decision must be APPROVE or REJECT.');
    END IF;

    UPDATE public.student_account_replacement_requests
    SET status = v_new_status,
        reviewed_by = v_admin_uid,
        reviewed_at = NOW(),
        admin_notes = trim(COALESCE(p_admin_notes, admin_notes)),
        updated_at = NOW()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_admin_uid,
        'ADMIN_REVIEW_ACCOUNT_REPLACEMENT',
        'student_account_replacement_requests',
        p_request_id,
        jsonb_build_object(
            'decision', v_new_status,
            'admin_id', v_admin_uid,
            'admin_notes', p_admin_notes,
            'timestamp', NOW()
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'status', v_new_status,
        'message', format('Account replacement request %s.', lower(v_new_status))
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. RPC: admin_complete_account_replacement (Atomic multi-table migration)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_complete_account_replacement(
    p_request_id UUID,
    p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_req RECORD;
    v_old_uid UUID;
    v_new_uid UUID;
    v_new_auth RECORD;
    v_target_email TEXT;
BEGIN
    -- 1. Authorization
    IF v_admin_uid IS NULL OR NOT public.is_admin() THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'UNAUTHORIZED',
            'message', 'Administrator privileges required.'
        );
    END IF;

    -- 2. Lock & Retrieve Request
    SELECT * INTO v_req
    FROM public.student_account_replacement_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'REQUEST_NOT_FOUND',
            'message', 'Account replacement request not found.'
        );
    END IF;

    IF v_req.status = 'COMPLETED' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ALREADY_COMPLETED',
            'message', 'This replacement request has already been completed.'
        );
    END IF;

    IF v_req.status IN ('REJECTED', 'CANCELLED') THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_STATUS',
            'message', format('Cannot complete request with status %s.', v_req.status)
        );
    END IF;

    v_old_uid := v_req.student_id;
    v_target_email := lower(trim(v_req.requested_new_email));

    -- 3. Verify Target Identity in auth.users
    SELECT id, email, email_confirmed_at INTO v_new_auth
    FROM auth.users
    WHERE lower(trim(email)) = v_target_email;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'NEW_AUTH_NOT_FOUND',
            'message', format('No Auth account found for %s. The student must sign up or log in with the new email first.', v_target_email)
        );
    END IF;

    v_new_uid := v_new_auth.id;

    IF v_new_uid = v_old_uid THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'IDENTICAL_IDENTITY',
            'message', 'Target account is identical to the current account.'
        );
    END IF;

    -- Verify new account email is confirmed
    IF v_new_auth.email_confirmed_at IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'EMAIL_NOT_VERIFIED',
            'message', format('The new email %s has not yet been verified. The student must confirm their email first.', v_target_email)
        );
    END IF;

    -- Ensure target account has a public.users row
    INSERT INTO public.users (id, email, role, status)
    VALUES (v_new_uid, v_new_auth.email, 'STUDENT', 'ACTIVE')
    ON CONFLICT (id) DO UPDATE
    SET role = 'STUDENT', status = 'ACTIVE';

    -- Ensure target account does not already have a completed student profile
    IF EXISTS (
        SELECT 1 FROM public.student_profiles 
        WHERE user_id = v_new_uid
    ) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'TARGET_HAS_PROFILE',
            'message', 'The target account already has an independent student profile. Merging two distinct student profiles is prohibited.'
        );
    END IF;

    -- 4. ATOMIC DATA MIGRATION: Transfer all foreign key records to v_new_uid

    -- A. Update public.student_profiles primary key (cascades to student_account_suspension_requests and replacement requests)
    UPDATE public.student_profiles
    SET user_id = v_new_uid,
        updated_at = NOW()
    WHERE user_id = v_old_uid;

    -- B. Update registrations leader
    UPDATE public.registrations
    SET leader_id = v_new_uid
    WHERE leader_id = v_old_uid;

    -- C. Update team members user_id
    UPDATE public.team_members
    SET user_id = v_new_uid
    WHERE user_id = v_old_uid;

    -- D. Update assessment records
    UPDATE public.assessment_attempts
    SET student_id = v_new_uid
    WHERE student_id = v_old_uid;

    UPDATE public.assessment_certificates
    SET student_id = v_new_uid
    WHERE student_id = v_old_uid;

    UPDATE public.assessment_feedback
    SET student_id = v_new_uid
    WHERE student_id = v_old_uid;

    UPDATE public.assessment_live_events
    SET student_id = v_new_uid
    WHERE student_id = v_old_uid;

    -- E. Update stalls, complaints, notifications, privacy requests
    UPDATE public.stalls
    SET created_by_student_id = v_new_uid
    WHERE created_by_student_id = v_old_uid;

    UPDATE public.complaints
    SET user_id = v_new_uid
    WHERE user_id = v_old_uid;

    UPDATE public.notifications
    SET user_id = v_new_uid
    WHERE user_id = v_old_uid;

    UPDATE public.privacy_requests
    SET user_id = v_new_uid
    WHERE user_id = v_old_uid;

    -- 5. RETIRE OLD IDENTITY
    UPDATE public.users
    SET status = 'DEACTIVATED',
        updated_at = NOW()
    WHERE id = v_old_uid;

    -- Ban old identity in Supabase Auth to terminate and reject all future logins
    UPDATE auth.users
    SET banned_until = '3000-01-01 00:00:00+00'::timestamptz,
        raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
            'retired', true,
            'replacement_user_id', v_new_uid,
            'replaced_at', NOW()
        )
    WHERE id = v_old_uid;

    -- 6. UPDATE REPLACEMENT REQUEST RECORD
    UPDATE public.student_account_replacement_requests
    SET status = 'COMPLETED',
        replacement_user_id = v_new_uid,
        reviewed_by = v_admin_uid,
        reviewed_at = COALESCE(reviewed_at, NOW()),
        completed_at = NOW(),
        admin_notes = COALESCE(p_admin_notes, admin_notes),
        updated_at = NOW()
    WHERE id = p_request_id;

    -- 7. WRITE IMMUTABLE AUDIT LOG
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_admin_uid,
        'STUDENT_ACCOUNT_REPLACED',
        'student_account_replacement_requests',
        p_request_id,
        jsonb_build_object(
            'old_user_id', v_old_uid,
            'new_user_id', v_new_uid,
            'old_email', v_req.current_email,
            'new_email', v_target_email,
            'admin_id', v_admin_uid,
            'admin_notes', p_admin_notes,
            'timestamp', NOW()
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'code', 'REPLACEMENT_COMPLETED',
        'message', format('Account replacement successfully completed. Student profile and records migrated to %s.', v_target_email),
        'old_user_id', v_old_uid,
        'new_user_id', v_new_uid,
        'new_email', v_target_email
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. PERMISSIONS & GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.student_request_account_replacement(TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_request_account_replacement(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.student_get_account_replacement_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_get_account_replacement_status() TO authenticated;

REVOKE ALL ON FUNCTION public.student_cancel_account_replacement_request(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_cancel_account_replacement_request(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_account_replacement_requests(TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_account_replacement_requests(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_review_account_replacement_request(UUID, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_account_replacement_request(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_complete_account_replacement(UUID, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_account_replacement(UUID, TEXT) TO authenticated;

REVOKE ALL ON TABLE public.student_account_replacement_requests FROM public, anon;
GRANT SELECT, INSERT ON public.student_account_replacement_requests TO authenticated;

-- ----------------------------------------------------------------------------
-- 12. RELOAD SCHEMA CACHE
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
