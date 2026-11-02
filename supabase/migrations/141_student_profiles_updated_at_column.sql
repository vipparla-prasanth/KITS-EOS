-- ============================================================================
-- Migration 141: Add updated_at Column to student_profiles & RPC Alignment
-- ============================================================================
-- 1. Schema Evolution:
--    - Adds updated_at TIMESTAMPTZ to public.student_profiles with DEFAULT now().
--    - Backfills any existing student profile rows where updated_at is NULL.
--    - Resolves production error: column "updated_at" of relation "student_profiles" does not exist.
--
-- 2. Authoritative RPC Alignment:
--    - public.student_assign_initial_section(p_section TEXT, p_other_section TEXT DEFAULT NULL)
--      Safely writes section, other_section, and updated_at.
--      Preserves strict single-assignment constraint (reassignment rejected).
--    - public.student_complete_profile(11 arguments)
--      Safely handles both fresh profile INSERTs and legacy profile section recovery.
--    - public.admin_edit_student_profile(12 arguments)
--      Preserves 3-edit count ceiling, audit log insertion, and updated_at tracking.
--
-- 3. Security & Grants:
--    - Revokes execute from anon/public and grants to authenticated.
--
-- 4. PostgREST Schema Cache Reload:
--    - Refreshes PostgREST schema cache to ensure immediate live recognition.
-- ============================================================================

-- 1. Add updated_at column to public.student_profiles
ALTER TABLE public.student_profiles 
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Backfill any existing records where updated_at might be null
UPDATE public.student_profiles
SET updated_at = COALESCE(privacy_acknowledged_at, now())
WHERE updated_at IS NULL;

-- 2. Authoritative RPC: public.student_assign_initial_section
CREATE OR REPLACE FUNCTION public.student_assign_initial_section(
    p_section TEXT,
    p_other_section TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_clean_section TEXT;
    v_clean_other_section TEXT;
    v_existing_section TEXT;
BEGIN
    -- 1. Identity Verification
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'UNAUTHORIZED',
            'message', 'Authentication required: please sign in first.'
        );
    END IF;

    -- 2. Validate Section (A, B, C, D, E, F, or OTHER)
    v_clean_section := upper(trim(COALESCE(p_section, '')));
    IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_SECTION',
            'message', 'Invalid section. Must be one of A, B, C, D, E, F, or OTHER.'
        );
    END IF;

    IF v_clean_section = 'OTHER' THEN
        v_clean_other_section := trim(COALESCE(p_other_section, ''));
        IF length(v_clean_other_section) = 0 THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'INVALID_OTHER_SECTION',
                'message', 'Please specify your custom section.'
            );
        END IF;
        IF length(v_clean_other_section) > 50 THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'INVALID_OTHER_SECTION',
                'message', 'Custom section name must not exceed 50 characters.'
            );
        END IF;
    ELSE
        v_clean_other_section := NULL;
    END IF;

    -- 3. Verify Profile Exists and Lock Row
    SELECT section INTO v_existing_section
    FROM public.student_profiles
    WHERE user_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'PROFILE_NOT_FOUND',
            'message', 'Student profile not found. Please complete initial onboarding.'
        );
    END IF;

    -- 4. Check if section is already assigned (Permanent lock for students)
    IF v_existing_section IS NOT NULL AND trim(v_existing_section) <> '' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'SECTION_ALREADY_ASSIGNED',
            'message', 'Academic section is already assigned and can only be modified by an authorized administrator.'
        );
    END IF;

    -- 5. Atomically Assign Initial Section and update timestamp
    UPDATE public.student_profiles
    SET section = v_clean_section,
        other_section = v_clean_other_section,
        updated_at = NOW()
    WHERE user_id = v_uid;

    RETURN jsonb_build_object(
        'success', true,
        'message', format('Section %s assigned successfully.', CASE WHEN v_clean_section = 'OTHER' THEN v_clean_other_section ELSE v_clean_section END),
        'section', v_clean_section,
        'other_section', v_clean_other_section
    );
END;
$$;

-- 3. Authoritative RPC: public.student_complete_profile
CREATE OR REPLACE FUNCTION public.student_complete_profile(
    p_full_name TEXT,
    p_roll_number TEXT,
    p_college TEXT,
    p_department TEXT,
    p_other_department TEXT DEFAULT NULL,
    p_year_of_study INTEGER DEFAULT 1,
    p_phone TEXT DEFAULT '',
    p_privacy_acknowledged BOOLEAN DEFAULT true,
    p_privacy_notice_version TEXT DEFAULT '1.0',
    p_section TEXT DEFAULT NULL,
    p_other_section TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user_role public.user_role;
    v_user_status public.user_status;
    v_clean_name TEXT;
    v_clean_roll TEXT;
    v_clean_college TEXT;
    v_clean_dept TEXT;
    v_clean_other_dept TEXT;
    v_clean_phone TEXT;
    v_clean_section TEXT;
    v_clean_other_section TEXT;
    v_existing_profile_user UUID;
    v_existing_section TEXT;
BEGIN
    -- 1. Identity Verification
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'UNAUTHORIZED',
            'message', 'Authentication required: please sign in first.'
        );
    END IF;

    -- 2. Verify account in public.users
    SELECT role, status INTO v_user_role, v_user_status
    FROM public.users
    WHERE id = v_uid;

    IF v_user_role IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ACCOUNT_NOT_FOUND',
            'message', 'User account not found.'
        );
    END IF;

    IF v_user_status <> 'ACTIVE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ACCOUNT_INACTIVE',
            'message', 'Account is not in active status.'
        );
    END IF;

    -- 3. Clean & Normalize Section
    v_clean_section := upper(trim(COALESCE(p_section, '')));
    IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_SECTION',
            'message', 'Academic section is mandatory and must be one of A, B, C, D, E, F, or Other.'
        );
    END IF;

    IF v_clean_section = 'OTHER' THEN
        v_clean_other_section := trim(COALESCE(p_other_section, ''));
        IF length(v_clean_other_section) = 0 THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'INVALID_OTHER_SECTION',
                'message', 'Please specify your custom section.'
            );
        END IF;
        IF length(v_clean_other_section) > 50 THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'INVALID_OTHER_SECTION',
                'message', 'Custom section name must not exceed 50 characters.'
            );
        END IF;
    ELSE
        v_clean_other_section := NULL;
    END IF;

    -- 4. Check if profile already exists for this user (Recovery handling for existing accounts)
    IF EXISTS (SELECT 1 FROM public.student_profiles WHERE user_id = v_uid) THEN
        SELECT section INTO v_existing_section
        FROM public.student_profiles
        WHERE user_id = v_uid
        FOR UPDATE;

        IF v_existing_section IS NULL OR trim(v_existing_section) = '' THEN
            UPDATE public.student_profiles
            SET section = v_clean_section,
                other_section = v_clean_other_section,
                updated_at = NOW()
            WHERE user_id = v_uid;

            RETURN jsonb_build_object(
                'success', true,
                'message', 'Academic section assigned successfully to existing profile.',
                'section', v_clean_section,
                'other_section', v_clean_other_section
            );
        ELSE
            RETURN jsonb_build_object(
                'success', false,
                'code', 'PROFILE_ALREADY_EXISTS',
                'message', 'A student profile is already completed for this account.'
            );
        END IF;
    END IF;

    -- 5. Clean & Normalize Remaining Inputs
    v_clean_name := trim(COALESCE(p_full_name, ''));
    v_clean_roll := UPPER(trim(COALESCE(p_roll_number, '')));
    v_clean_college := trim(COALESCE(p_college, 'KITS Akshar Institute of Technology'));
    v_clean_dept := trim(COALESCE(p_department, ''));
    v_clean_phone := trim(COALESCE(p_phone, ''));
    v_clean_other_dept := CASE 
        WHEN v_clean_dept = 'OTHER' THEN trim(COALESCE(p_other_department, ''))
        ELSE NULL 
    END;

    -- 6. Field Validations
    IF length(v_clean_name) < 2 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_NAME',
            'message', 'Full legal name is required (at least 2 characters).'
        );
    END IF;

    IF length(v_clean_roll) < 2 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_ROLL_NUMBER',
            'message', 'Student roll number is required.'
        );
    END IF;

    IF length(v_clean_dept) = 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_DEPARTMENT',
            'message', 'Department selection is required.'
        );
    END IF;

    IF v_clean_dept = 'OTHER' AND (v_clean_other_dept IS NULL OR length(v_clean_other_dept) = 0) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_OTHER_DEPARTMENT',
            'message', 'Please specify your department name.'
        );
    END IF;

    IF p_year_of_study NOT IN (1, 2, 3, 4) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_YEAR',
            'message', 'Year of study must be 1, 2, 3, or 4.'
        );
    END IF;

    IF length(v_clean_phone) < 10 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_PHONE',
            'message', 'A valid 10-digit mobile number is required.'
        );
    END IF;

    IF length(v_clean_college) = 0 THEN
        v_clean_college := 'KITS Akshar Institute of Technology';
    END IF;

    -- 7. Check Duplicate Roll Number
    SELECT user_id INTO v_existing_profile_user
    FROM public.student_profiles
    WHERE roll_number = v_clean_roll;

    IF v_existing_profile_user IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'DUPLICATE_ROLL_NUMBER',
            'message', format('An account with Roll Number "%s" already exists.', v_clean_roll)
        );
    END IF;

    -- 8. Insert student_profiles with concurrency safety
    BEGIN
        INSERT INTO public.student_profiles (
            user_id,
            full_name,
            roll_number,
            college,
            department,
            other_department,
            year_of_study,
            phone,
            section,
            other_section,
            privacy_notice_version,
            privacy_acknowledged_at,
            account_status,
            admin_edit_count,
            updated_at
        ) VALUES (
            v_uid,
            v_clean_name,
            v_clean_roll,
            v_clean_college,
            v_clean_dept,
            v_clean_other_dept,
            p_year_of_study,
            v_clean_phone,
            v_clean_section,
            v_clean_other_section,
            CASE WHEN p_privacy_acknowledged THEN COALESCE(p_privacy_notice_version, '1.0') ELSE NULL END,
            CASE WHEN p_privacy_acknowledged THEN clock_timestamp() ELSE NULL END,
            'ACTIVE',
            0,
            NOW()
        );
    EXCEPTION 
        WHEN unique_violation THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'DUPLICATE_ROLL_NUMBER',
                'message', format('An account with Roll Number "%s" already exists.', v_clean_roll)
            );
    END;

    -- 9. Log Privacy Acknowledgement in Audit Logs
    IF p_privacy_acknowledged THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            metadata,
            created_at
        ) VALUES (
            v_uid,
            'STUDENT_PRIVACY_ACKNOWLEDGED',
            'student_profiles',
            v_uid,
            jsonb_build_object(
                'privacy_notice_version', COALESCE(p_privacy_notice_version, '1.0'),
                'acknowledged_at', clock_timestamp(),
                'ip_context', 'STUDENT_ONBOARDING',
                'section', v_clean_section,
                'other_section', v_clean_other_section
            ),
            clock_timestamp()
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Student profile completed successfully.',
        'profile', jsonb_build_object(
            'user_id', v_uid,
            'full_name', v_clean_name,
            'roll_number', v_clean_roll,
            'college', v_clean_college,
            'department', v_clean_dept,
            'other_department', v_clean_other_dept,
            'year_of_study', p_year_of_study,
            'phone', v_clean_phone,
            'section', v_clean_section,
            'other_section', v_clean_other_section,
            'account_status', 'ACTIVE'
        )
    );
END;
$$;

-- 4. Authoritative Admin RPC: public.admin_edit_student_profile
CREATE OR REPLACE FUNCTION public.admin_edit_student_profile(
    p_student_id UUID,
    p_full_name TEXT,
    p_roll_number TEXT,
    p_department TEXT,
    p_year_of_study INTEGER,
    p_college TEXT,
    p_phone TEXT,
    p_branch TEXT DEFAULT NULL,
    p_other_department TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_section TEXT DEFAULT NULL,
    p_other_section TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
    v_actor_id UUID;
    v_profile RECORD;
    v_user RECORD;
    v_clean_name TEXT;
    v_clean_roll TEXT;
    v_clean_dept TEXT;
    v_clean_branch TEXT;
    v_clean_other_dept TEXT;
    v_clean_college TEXT;
    v_clean_email TEXT;
    v_clean_section TEXT;
    v_clean_other_sec TEXT;
    v_phone_digits TEXT;
    v_new_edit_count INTEGER;
BEGIN
    -- 1. Verify Authenticated User
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    -- 2. Verify Authorized Admin Access (Coordinators are strictly rejected)
    IF NOT (public.is_admin()) THEN
        RAISE EXCEPTION 'Access denied: Administrator privileges required.';
    END IF;

    -- 3. Verify Target Student Exists and Lock Row
    SELECT *
    INTO v_profile
    FROM public.student_profiles
    WHERE user_id = p_student_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Student profile not found for user ID %.', p_student_id;
    END IF;

    SELECT *
    INTO v_user
    FROM public.users
    WHERE id = p_student_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User account not found for user ID %.', p_student_id;
    END IF;

    -- 4. Enforce 3-Edit Limit (Edit 1, 2, 3 allowed; Edit 4+ blocked)
    IF v_profile.admin_edit_count >= 3 THEN
        RAISE EXCEPTION 'Maximum 3 edits have already been used for this student account.';
    END IF;

    -- 5. Validate Input Details
    -- Full Name
    v_clean_name := trim(COALESCE(p_full_name, ''));
    IF length(v_clean_name) < 2 OR length(v_clean_name) > 255 THEN
        RAISE EXCEPTION 'Student full name must be between 2 and 255 characters.';
    END IF;

    -- Roll Number
    v_clean_roll := upper(trim(COALESCE(p_roll_number, '')));
    IF length(v_clean_roll) < 2 OR length(v_clean_roll) > 50 THEN
        RAISE EXCEPTION 'Roll number must be between 2 and 50 characters.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.student_profiles 
        WHERE upper(trim(roll_number)) = v_clean_roll 
          AND user_id != p_student_id
    ) THEN
        RAISE EXCEPTION 'Roll number % is already assigned to another student.', v_clean_roll;
    END IF;

    -- Department
    v_clean_dept := trim(COALESCE(p_department, ''));
    IF length(v_clean_dept) < 2 OR length(v_clean_dept) > 255 THEN
        RAISE EXCEPTION 'Department must be specified.';
    END IF;

    -- Branch
    v_clean_branch := trim(COALESCE(p_branch, ''));
    IF length(v_clean_branch) = 0 THEN
        v_clean_branch := NULL;
    END IF;

    -- Other Department
    IF v_clean_dept = 'OTHER' THEN
        v_clean_other_dept := trim(COALESCE(p_other_department, ''));
        IF length(v_clean_other_dept) < 2 THEN
            RAISE EXCEPTION 'Other department name must be specified when Department is OTHER.';
        END IF;
    ELSE
        v_clean_other_dept := NULL;
    END IF;

    -- Section & Other Section Handling
    IF upper(trim(COALESCE(p_section, ''))) = 'UNASSIGNED' THEN
        v_clean_section := NULL;
        v_clean_other_sec := NULL;
    ELSIF p_section IS NOT NULL AND length(trim(p_section)) > 0 THEN
        v_clean_section := upper(trim(p_section));
        IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
            RAISE EXCEPTION 'Invalid section label "%". Must be one of A, B, C, D, E, F, or OTHER.', p_section;
        END IF;

        IF v_clean_section = 'OTHER' THEN
            v_clean_other_sec := trim(COALESCE(p_other_section, ''));
            IF length(v_clean_other_sec) = 0 OR length(v_clean_other_sec) > 50 THEN
                RAISE EXCEPTION 'Custom section name is required and must be between 1 and 50 characters when section is OTHER.';
            END IF;
        ELSE
            v_clean_other_sec := NULL;
        END IF;
    ELSE
        v_clean_section := v_profile.section;
        v_clean_other_sec := v_profile.other_section;
    END IF;

    -- Year of Study (1 to 4)
    IF p_year_of_study NOT IN (1, 2, 3, 4) THEN
        RAISE EXCEPTION 'Year of study must be between 1 and 4.';
    END IF;

    -- College / Institution
    v_clean_college := trim(COALESCE(p_college, ''));
    IF length(v_clean_college) < 2 OR length(v_clean_college) > 255 THEN
        RAISE EXCEPTION 'College / Institution name must be specified.';
    END IF;

    -- Contact Number (10-digit Indian Mobile)
    v_phone_digits := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
    IF length(v_phone_digits) = 12 AND v_phone_digits LIKE '91%' THEN
        v_phone_digits := substr(v_phone_digits, 3);
    ELSIF length(v_phone_digits) = 11 AND v_phone_digits LIKE '0%' THEN
        v_phone_digits := substr(v_phone_digits, 2);
    END IF;

    IF length(v_phone_digits) != 10 OR v_phone_digits !~ '^[6-9]' THEN
        RAISE EXCEPTION 'Invalid contact number. Must be a valid 10-digit Indian mobile number starting with 6-9.';
    END IF;

    -- Email Address
    v_clean_email := lower(trim(COALESCE(p_email, v_user.email)));
    IF length(v_clean_email) < 5 OR v_clean_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
        RAISE EXCEPTION 'Invalid email address format.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.users 
        WHERE lower(trim(email)) = v_clean_email 
          AND id != p_student_id
    ) THEN
        RAISE EXCEPTION 'Email % is already in use by another account.', v_clean_email;
    END IF;

    IF EXISTS (
        SELECT 1 FROM auth.users 
        WHERE lower(trim(email)) = v_clean_email 
          AND id != p_student_id
    ) THEN
        RAISE EXCEPTION 'Email % is already registered in authentication system.', v_clean_email;
    END IF;

    -- 6. Atomically Increment Edit Count & Update Profile
    v_new_edit_count := v_profile.admin_edit_count + 1;

    UPDATE public.student_profiles
    SET full_name = v_clean_name,
        roll_number = v_clean_roll,
        department = v_clean_dept,
        branch = v_clean_branch,
        section = v_clean_section,
        other_section = v_clean_other_sec,
        other_department = v_clean_other_dept,
        year_of_study = p_year_of_study,
        college = v_clean_college,
        phone = v_phone_digits,
        admin_edit_count = v_new_edit_count,
        updated_at = NOW()
    WHERE user_id = p_student_id;

    -- Update email in public.users and auth.users if changed
    IF v_clean_email != lower(trim(v_user.email)) THEN
        UPDATE public.users 
        SET email = v_clean_email, 
            updated_at = NOW() 
        WHERE id = p_student_id;

        UPDATE auth.users 
        SET email = v_clean_email,
            email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
            updated_at = NOW()
        WHERE id = p_student_id;
    END IF;

    -- 7. Immutable Audit Log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_actor_id,
        'ADMIN_EDIT_STUDENT_PROFILE',
        'student_profiles',
        p_student_id,
        jsonb_build_object(
            'student_id', p_student_id,
            'edit_number', v_new_edit_count,
            'remaining_edits', 3 - v_new_edit_count,
            'old_values', jsonb_build_object(
                'full_name', v_profile.full_name,
                'roll_number', v_profile.roll_number,
                'department', v_profile.department,
                'branch', v_profile.branch,
                'section', v_profile.section,
                'other_section', v_profile.other_section,
                'other_department', v_profile.other_department,
                'year_of_study', v_profile.year_of_study,
                'college', v_profile.college,
                'phone', v_profile.phone,
                'email', v_user.email
            ),
            'new_values', jsonb_build_object(
                'full_name', v_clean_name,
                'roll_number', v_clean_roll,
                'department', v_clean_dept,
                'branch', v_clean_branch,
                'section', v_clean_section,
                'other_section', v_clean_other_sec,
                'other_department', v_clean_other_dept,
                'year_of_study', p_year_of_study,
                'college', v_clean_college,
                'phone', v_phone_digits,
                'email', v_clean_email
            ),
            'performed_by', v_actor_id
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', format('Student profile updated successfully. (%s of 3 edits used)', v_new_edit_count),
        'edit_count', v_new_edit_count,
        'remaining_edits', 3 - v_new_edit_count,
        'student', jsonb_build_object(
            'user_id', p_student_id,
            'full_name', v_clean_name,
            'roll_number', v_clean_roll,
            'department', v_clean_dept,
            'branch', v_clean_branch,
            'section', v_clean_section,
            'other_section', v_clean_other_sec,
            'other_department', v_clean_other_dept,
            'year_of_study', p_year_of_study,
            'college', v_clean_college,
            'phone', v_phone_digits,
            'admin_edit_count', v_new_edit_count,
            'email', v_clean_email
        )
    );
END;
$function$;

-- 5. Permissions and Grants
REVOKE ALL ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 6. Reload PostgREST Schema Cache
NOTIFY pgrst, 'reload schema';
