-- ============================================================================
-- Migration 142: Retire Obsolete student_assign_initial_section Overload
-- ============================================================================
-- 1. Context & Problem Statement:
--    - Following migration 141, the target database retained two overloaded
--      variants of student_assign_initial_section:
--        a) public.student_assign_initial_section(p_section TEXT) [interim 1-arg]
--        b) public.student_assign_initial_section(p_section TEXT, p_other_section TEXT DEFAULT NULL) [authoritative 2-arg]
--    - When called by PostgREST with { p_section }, PostgREST encountered
--      ambiguity because both signatures could satisfy a single named argument:
--      "Could not choose the best candidate function between:
--       public.student_assign_initial_section(p_section => text),
--       public.student_assign_initial_section(p_section => text, p_other_section => text)"
--
-- 2. Dependency Audit & Safety:
--    - pg_depend query verified: 0 dependent objects (no views, triggers, or FKs).
--    - Retires the obsolete 1-argument overload safely WITHOUT CASCADE.
--    - Cleanly retires legacy 10-arg student_complete_profile and 11-arg
--      admin_edit_student_profile overloads without CASCADE to eliminate all
--      candidate collisions across the student domain.
--
-- 3. Invariants & Security Preserved:
--    - Authoritative RPC public.student_assign_initial_section(p_section TEXT, p_other_section TEXT DEFAULT NULL).
--    - Strict auth.uid() identity enforcement (SECURITY DEFINER search_path = public, auth, pg_temp).
--    - Rigorous server-side validation: A-F standard sections or 'OTHER' with custom text (max 50 chars).
--    - Strict single-assignment constraint (row lock with FOR UPDATE; reassignment rejected).
--    - Admin-only correction workflow preserved via admin_edit_student_profile (3-edit limit).
--    - RLS policies and event certificates remain completely unaffected.
--    - PostgREST schema cache notification reloads cache immediately.
-- ============================================================================

-- 1. Safely retire obsolete overloads WITHOUT CASCADE
DROP FUNCTION IF EXISTS public.student_assign_initial_section(TEXT);
DROP FUNCTION IF EXISTS public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

-- 2. Re-affirm Canonical Authoritative RPC: public.student_assign_initial_section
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

    -- 3. Verify Profile Exists and Lock Row (prevents concurrent assignment race)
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

    -- 4. Check if section is already assigned (Permanent lock for students; admin-only correction)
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

-- 3. Re-affirm Canonical Authoritative RPC: public.student_complete_profile (11 arguments)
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

    -- 5. Normalize Inputs
    v_clean_name := trim(COALESCE(p_full_name, ''));
    v_clean_roll := upper(trim(COALESCE(p_roll_number, '')));
    v_clean_college := trim(COALESCE(p_college, ''));
    v_clean_dept := trim(COALESCE(p_department, ''));
    v_clean_other_dept := CASE WHEN v_clean_dept = 'OTHER' THEN trim(COALESCE(p_other_department, '')) ELSE NULL END;
    v_clean_phone := trim(COALESCE(p_phone, ''));

    IF length(v_clean_name) = 0 OR length(v_clean_roll) = 0 OR length(v_clean_college) = 0 OR length(v_clean_dept) = 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_INPUT',
            'message', 'Please fill in all mandatory profile fields.'
        );
    END IF;

    IF v_clean_dept = 'OTHER' AND length(COALESCE(v_clean_other_dept, '')) = 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_OTHER_DEPARTMENT',
            'message', 'Please specify your department.'
        );
    END IF;

    IF length(v_clean_phone) > 0 AND length(v_clean_phone) < 10 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_PHONE',
            'message', 'Please provide a valid 10-digit mobile number.'
        );
    END IF;

    -- 6. Check Roll Number Uniqueness
    SELECT user_id INTO v_existing_profile_user
    FROM public.student_profiles
    WHERE roll_number = v_clean_roll;

    IF v_existing_profile_user IS NOT NULL AND v_existing_profile_user <> v_uid THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'DUPLICATE_ROLL_NUMBER',
            'message', 'Roll number is already registered by another student.'
        );
    END IF;

    -- 7. Insert Student Profile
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
        privacy_acknowledged_at,
        privacy_notice_version,
        account_status,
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
        CASE WHEN p_privacy_acknowledged THEN NOW() ELSE NULL END,
        p_privacy_notice_version,
        'ACTIVE',
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Student profile completed successfully.',
        'section', v_clean_section,
        'other_section', v_clean_other_section
    );
END;
$$;

-- 4. Re-affirm Canonical Authoritative RPC: public.admin_edit_student_profile (12 arguments)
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
AS $$
DECLARE
    v_admin_uid UUID := auth.uid();
    v_admin_role public.user_role;
    v_admin_email TEXT;
    v_current_profile RECORD;
    v_clean_section TEXT;
    v_clean_other_section TEXT;
    v_changes JSONB := '{}'::jsonb;
    v_audit_old_values JSONB := '{}'::jsonb;
    v_audit_new_values JSONB := '{}'::jsonb;
BEGIN
    -- 1. Authorization: Only administrators can edit student profiles
    IF v_admin_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required.');
    END IF;

    SELECT role, email INTO v_admin_role, v_admin_email
    FROM public.users
    WHERE id = v_admin_uid;

    IF v_admin_role NOT IN ('administrator', 'superadmin') THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'Only administrators can modify student profiles.');
    END IF;

    -- 2. Fetch current profile with lock
    SELECT * INTO v_current_profile
    FROM public.student_profiles
    WHERE user_id = p_student_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Student profile not found.');
    END IF;

    -- 3. Check edit limit (Maximum 3 edits per student profile)
    IF COALESCE(v_current_profile.admin_edit_count, 0) >= 3 THEN
        RETURN jsonb_build_object('success', false, 'code', 'EDIT_LIMIT_EXCEEDED', 'message', 'Maximum edit limit (3) reached for this student profile.');
    END IF;

    -- 4. Validate and Clean Section
    IF upper(trim(COALESCE(p_section, ''))) = 'UNASSIGNED' THEN
        v_clean_section := NULL;
        v_clean_other_section := NULL;
    ELSIF p_section IS NOT NULL AND length(trim(p_section)) > 0 THEN
        v_clean_section := upper(trim(p_section));
        IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_SECTION', 'message', 'Invalid section. Must be one of A, B, C, D, E, F, or OTHER.');
        END IF;

        IF v_clean_section = 'OTHER' THEN
            v_clean_other_section := trim(COALESCE(p_other_section, ''));
            IF length(v_clean_other_section) = 0 THEN
                RETURN jsonb_build_object('success', false, 'code', 'INVALID_OTHER_SECTION', 'message', 'Custom section name is required when section is OTHER.');
            END IF;
            IF length(v_clean_other_section) > 50 THEN
                RETURN jsonb_build_object('success', false, 'code', 'INVALID_OTHER_SECTION', 'message', 'Custom section name must not exceed 50 characters.');
            END IF;
        ELSE
            v_clean_other_section := NULL;
        END IF;
    ELSE
        v_clean_section := v_current_profile.section;
        v_clean_other_section := v_current_profile.other_section;
    END IF;

    -- 5. Record changes
    IF trim(COALESCE(p_full_name, '')) <> '' AND trim(p_full_name) <> v_current_profile.full_name THEN
        v_audit_old_values := v_audit_old_values || jsonb_build_object('full_name', v_current_profile.full_name);
        v_audit_new_values := v_audit_new_values || jsonb_build_object('full_name', trim(p_full_name));
    END IF;

    IF trim(COALESCE(p_roll_number, '')) <> '' AND upper(trim(p_roll_number)) <> v_current_profile.roll_number THEN
        v_audit_old_values := v_audit_old_values || jsonb_build_object('roll_number', v_current_profile.roll_number);
        v_audit_new_values := v_audit_new_values || jsonb_build_object('roll_number', upper(trim(p_roll_number)));
    END IF;

    IF v_clean_section IS DISTINCT FROM v_current_profile.section THEN
        v_audit_old_values := v_audit_old_values || jsonb_build_object('section', v_current_profile.section);
        v_audit_new_values := v_audit_new_values || jsonb_build_object('section', v_clean_section);
    END IF;

    IF v_clean_other_section IS DISTINCT FROM v_current_profile.other_section THEN
        v_audit_old_values := v_audit_old_values || jsonb_build_object('other_section', v_current_profile.other_section);
        v_audit_new_values := v_audit_new_values || jsonb_build_object('other_section', v_clean_other_section);
    END IF;

    -- 6. Apply profile update
    UPDATE public.student_profiles
    SET full_name = CASE WHEN trim(COALESCE(p_full_name, '')) <> '' THEN trim(p_full_name) ELSE full_name END,
        roll_number = CASE WHEN trim(COALESCE(p_roll_number, '')) <> '' THEN upper(trim(p_roll_number)) ELSE roll_number END,
        department = CASE WHEN trim(COALESCE(p_department, '')) <> '' THEN trim(p_department) ELSE department END,
        other_department = CASE WHEN p_department = 'OTHER' THEN trim(COALESCE(p_other_department, '')) ELSE other_department END,
        year_of_study = CASE WHEN p_year_of_study IS NOT NULL THEN p_year_of_study ELSE year_of_study END,
        college = CASE WHEN trim(COALESCE(p_college, '')) <> '' THEN trim(p_college) ELSE college END,
        phone = CASE WHEN trim(COALESCE(p_phone, '')) <> '' THEN trim(p_phone) ELSE phone END,
        branch = CASE WHEN p_branch IS NOT NULL THEN trim(p_branch) ELSE branch END,
        section = v_clean_section,
        other_section = v_clean_other_section,
        admin_edit_count = COALESCE(admin_edit_count, 0) + 1,
        updated_at = NOW()
    WHERE user_id = p_student_id;

    -- 7. Audit log
    INSERT INTO public.audit_logs (
        actor_id,
        actor_role,
        action,
        entity_type,
        entity_id,
        old_values,
        new_values,
        metadata
    ) VALUES (
        v_admin_uid,
        v_admin_role::text,
        'ADMIN_EDIT_STUDENT_PROFILE',
        'student_profiles',
        p_student_id,
        v_audit_old_values,
        v_audit_new_values,
        jsonb_build_object(
            'admin_email', v_admin_email,
            'edit_number', COALESCE(v_current_profile.admin_edit_count, 0) + 1,
            'timestamp', NOW()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Student profile updated successfully.',
        'edit_count', COALESCE(v_current_profile.admin_edit_count, 0) + 1,
        'remaining_edits', 3 - (COALESCE(v_current_profile.admin_edit_count, 0) + 1)
    );
END;
$$;

-- 5. Revoke from public/anon and Grant EXECUTE on canonical signatures
REVOKE ALL ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 6. Immediately notify PostgREST to reload its schema cache
NOTIFY pgrst, 'reload schema';
