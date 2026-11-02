-- Migration 149: Admin Edit Student Profile Incomplete Profile Resilience
-- Description: Enables administrators to assign sections and complete profiles for students
--              whose academic profiles are incomplete or missing, unblocking student portal access.
-- Authoritative Function: public.admin_edit_student_profile (12 arguments)

BEGIN;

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
    v_admin_email TEXT;
    v_current_profile RECORD;
    v_user RECORD;
    v_profile_exists BOOLEAN := false;
    v_clean_name TEXT;
    v_clean_roll TEXT;
    v_clean_dept TEXT;
    v_clean_branch TEXT;
    v_clean_other_dept TEXT;
    v_clean_year INTEGER;
    v_clean_college TEXT;
    v_clean_phone TEXT;
    v_clean_email TEXT;
    v_clean_section TEXT;
    v_clean_other_section TEXT;
    v_phone_digits TEXT;
    v_new_edit_count INTEGER;
    v_audit_old_values JSONB;
    v_audit_new_values JSONB;
BEGIN
    -- 1. Authorization: Only authenticated administrators can edit student profiles
    IF v_admin_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required.');
    END IF;

    -- Authoritative admin check via security definer is_admin() or service_role
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'Only administrators can modify student profiles.');
    END IF;

    -- Fetch administrator email for immutable audit trail
    SELECT email INTO v_admin_email
    FROM public.users
    WHERE id = v_admin_uid;

    -- 2. Fetch and lock target student user record first
    SELECT * INTO v_user
    FROM public.users
    WHERE id = p_student_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'User account not found.');
    END IF;

    -- 3. Fetch and lock target student profile (if exists)
    SELECT * INTO v_current_profile
    FROM public.student_profiles
    WHERE user_id = p_student_id
    FOR UPDATE;

    IF FOUND THEN
        v_profile_exists := true;
        -- Check edit limit (Maximum 3 edits per existing student profile)
        IF COALESCE(v_current_profile.admin_edit_count, 0) >= 3 THEN
            RETURN jsonb_build_object('success', false, 'code', 'EDIT_LIMIT_EXCEEDED', 'message', 'Maximum 3 edits have already been used for this student account.');
        END IF;
    END IF;

    -- 4. Validate and sanitize inputs
    -- Full Name
    v_clean_name := trim(COALESCE(p_full_name, CASE WHEN v_profile_exists THEN v_current_profile.full_name ELSE '' END));
    IF length(v_clean_name) < 2 OR length(v_clean_name) > 255 THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_NAME', 'message', 'Student full name must be between 2 and 255 characters.');
    END IF;

    -- Roll Number
    v_clean_roll := upper(trim(COALESCE(p_roll_number, CASE WHEN v_profile_exists THEN v_current_profile.roll_number ELSE '' END)));
    IF length(v_clean_roll) < 2 OR length(v_clean_roll) > 50 THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_ROLL_NUMBER', 'message', 'Roll number must be between 2 and 50 characters.');
    END IF;

    -- Unique roll number check across all other students
    IF EXISTS (
        SELECT 1 FROM public.student_profiles 
        WHERE upper(trim(roll_number)) = v_clean_roll 
          AND user_id != p_student_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_ROLL_NUMBER', 'message', format('Roll number %s is already assigned to another student.', v_clean_roll));
    END IF;

    -- Department & Branch
    v_clean_dept := trim(COALESCE(p_department, CASE WHEN v_profile_exists THEN v_current_profile.department ELSE '' END));
    IF length(v_clean_dept) < 2 OR length(v_clean_dept) > 255 THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_DEPARTMENT', 'message', 'Department must be specified.');
    END IF;

    v_clean_branch := CASE 
        WHEN p_branch IS NOT NULL AND length(trim(p_branch)) > 0 THEN trim(p_branch) 
        ELSE NULL 
    END;

    IF v_clean_dept = 'OTHER' THEN
        v_clean_other_dept := trim(COALESCE(p_other_department, CASE WHEN v_profile_exists THEN v_current_profile.other_department ELSE '' END, ''));
        IF length(v_clean_other_dept) < 2 THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_OTHER_DEPARTMENT', 'message', 'Other department name must be specified when Department is OTHER.');
        END IF;
    ELSE
        v_clean_other_dept := NULL;
    END IF;

    -- Year of Study
    v_clean_year := COALESCE(p_year_of_study, CASE WHEN v_profile_exists THEN v_current_profile.year_of_study ELSE 1 END);
    IF v_clean_year NOT IN (1, 2, 3, 4) THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_YEAR', 'message', 'Year of study must be between 1 and 4.');
    END IF;

    -- College / Institution
    v_clean_college := trim(COALESCE(p_college, CASE WHEN v_profile_exists THEN v_current_profile.college ELSE 'KITS Akshar Institute of Technology' END));
    IF length(v_clean_college) < 2 OR length(v_clean_college) > 255 THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_COLLEGE', 'message', 'College / Institution name must be specified.');
    END IF;

    -- Contact Number (10-digit Indian Mobile)
    v_phone_digits := regexp_replace(COALESCE(p_phone, CASE WHEN v_profile_exists THEN v_current_profile.phone ELSE '' END, ''), '\D', '', 'g');
    IF length(v_phone_digits) = 12 AND v_phone_digits LIKE '91%' THEN
        v_phone_digits := substr(v_phone_digits, 3);
    ELSIF length(v_phone_digits) = 11 AND v_phone_digits LIKE '0%' THEN
        v_phone_digits := substr(v_phone_digits, 2);
    END IF;

    IF length(v_phone_digits) != 10 OR v_phone_digits !~ '^[6-9]' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_PHONE', 'message', 'Invalid contact number. Must be a valid 10-digit Indian mobile number starting with 6-9.');
    END IF;

    -- Section & Other Section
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
        v_clean_section := CASE WHEN v_profile_exists THEN v_current_profile.section ELSE NULL END;
        v_clean_other_section := CASE WHEN v_profile_exists THEN v_current_profile.other_section ELSE NULL END;
    END IF;

    -- Email Address & Uniqueness
    v_clean_email := lower(trim(COALESCE(p_email, v_user.email)));
    IF length(v_clean_email) < 5 OR v_clean_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_EMAIL', 'message', 'Invalid email address format.');
    END IF;

    IF v_clean_email != lower(trim(v_user.email)) THEN
        IF EXISTS (
            SELECT 1 FROM public.users 
            WHERE lower(trim(email)) = v_clean_email 
              AND id != p_student_id
        ) THEN
            RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_EMAIL', 'message', format('Email %s is already in use by another account.', v_clean_email));
        END IF;

        IF EXISTS (
            SELECT 1 FROM auth.users 
            WHERE lower(trim(email)) = v_clean_email 
              AND id != p_student_id
        ) THEN
            RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_EMAIL', 'message', format('Email %s is already registered in authentication system.', v_clean_email));
        END IF;
    END IF;

    -- 5. Prepare audit log differences
    IF v_profile_exists THEN
        v_audit_old_values := jsonb_build_object(
            'full_name', v_current_profile.full_name,
            'roll_number', v_current_profile.roll_number,
            'department', v_current_profile.department,
            'branch', v_current_profile.branch,
            'section', v_current_profile.section,
            'other_section', v_current_profile.other_section,
            'other_department', v_current_profile.other_department,
            'year_of_study', v_current_profile.year_of_study,
            'college', v_current_profile.college,
            'phone', v_current_profile.phone,
            'email', v_user.email
        );
        v_new_edit_count := COALESCE(v_current_profile.admin_edit_count, 0) + 1;
    ELSE
        v_audit_old_values := jsonb_build_object('status', 'INCOMPLETE_OR_MISSING_PROFILE');
        v_new_edit_count := 1;
    END IF;

    v_audit_new_values := jsonb_build_object(
        'full_name', v_clean_name,
        'roll_number', v_clean_roll,
        'department', v_clean_dept,
        'branch', v_clean_branch,
        'section', v_clean_section,
        'other_section', v_clean_other_section,
        'other_department', v_clean_other_dept,
        'year_of_study', v_clean_year,
        'college', v_clean_college,
        'phone', v_phone_digits,
        'email', v_clean_email
    );

    -- 6. Atomically Upsert Profile
    IF v_profile_exists THEN
        UPDATE public.student_profiles
        SET full_name = v_clean_name,
            roll_number = v_clean_roll,
            department = v_clean_dept,
            branch = v_clean_branch,
            other_department = v_clean_other_dept,
            year_of_study = v_clean_year,
            college = v_clean_college,
            phone = v_phone_digits,
            section = v_clean_section,
            other_section = v_clean_other_section,
            admin_edit_count = v_new_edit_count,
            account_status = 'ACTIVE',
            updated_at = NOW()
        WHERE user_id = p_student_id;
    ELSE
        INSERT INTO public.student_profiles (
            user_id,
            full_name,
            roll_number,
            college,
            department,
            other_department,
            branch,
            year_of_study,
            phone,
            section,
            other_section,
            admin_edit_count,
            account_status,
            updated_at
        ) VALUES (
            p_student_id,
            v_clean_name,
            v_clean_roll,
            v_clean_college,
            v_clean_dept,
            v_clean_other_dept,
            v_clean_branch,
            v_clean_year,
            v_phone_digits,
            v_clean_section,
            v_clean_other_section,
            v_new_edit_count,
            'ACTIVE',
            NOW()
        );
    END IF;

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

    -- 7. Immutable Audit Logging (conforming to public.audit_logs schema)
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at
    ) VALUES (
        v_admin_uid,
        'ADMIN_EDIT_STUDENT_PROFILE',
        'student_profiles',
        p_student_id,
        jsonb_build_object(
            'admin_id', v_admin_uid,
            'admin_email', v_admin_email,
            'student_id', p_student_id,
            'edit_count', v_new_edit_count,
            'remaining_edits', GREATEST(0, 3 - v_new_edit_count),
            'was_new_profile', NOT v_profile_exists,
            'old_values', v_audit_old_values,
            'new_values', v_audit_new_values
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'code', 'SUCCESS',
        'message', CASE 
            WHEN NOT v_profile_exists THEN 'Student profile initialized and section assigned successfully.'
            ELSE 'Student profile updated successfully.'
        END,
        'admin_edit_count', v_new_edit_count,
        'remaining_edits', GREATEST(0, 3 - v_new_edit_count),
        'student', jsonb_build_object(
            'user_id', p_student_id,
            'full_name', v_clean_name,
            'roll_number', v_clean_roll,
            'department', v_clean_dept,
            'branch', v_clean_branch,
            'section', v_clean_section,
            'other_section', v_clean_other_section,
            'year_of_study', v_clean_year,
            'college', v_clean_college,
            'phone', v_phone_digits,
            'email', v_clean_email,
            'admin_edit_count', v_new_edit_count,
            'is_profile_complete', (v_clean_section IS NOT NULL)
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

COMMIT;
