-- ============================================================================
-- Migration 143: Add other_section Column, Enforce Constraints & Directory RPC
-- ============================================================================
-- 1. Context & Problem Statement:
--    - Following migrations 141 and 142, RPCs (student_assign_initial_section,
--      student_complete_profile, admin_edit_student_profile) were aligned to
--      authoritatively support custom section values via the other_section field.
--    - However, the underlying public.student_profiles table in the production
--      database was missing the other_section column and its check constraints.
--    - This triggered PostgreSQL error 42703:
--      column "other_section" of relation "student_profiles" does not exist
--
-- 2. Schema Evolution:
--    - Adds other_section VARCHAR(50) DEFAULT NULL to public.student_profiles.
--    - Adds check_section_valid constraint (NULL, 'A'..'F', or 'OTHER').
--    - Adds check_other_section constraint following established data-model
--      conventions (like check_other_department):
--        * If section is NULL: other_section must be NULL.
--        * If section IN ('A'..'F'): other_section must be NULL.
--        * If section = 'OTHER': other_section must be NOT NULL (length 1..50).
--    - Preserves all 380 existing student records; existing NULL sections remain
--      safely unassigned without inferring or overwriting historical data.
--
-- 3. Hardened Trigger: enforce_student_profile_update_rules()
--    - Updates trigger to recognize 'OTHER' and validate other_section.
--    - Enforces permanent section and custom section immutability for students:
--      once assigned, students cannot change section or other_section.
--    - Admin-only correction workflow preserved with strict 3-edit count ceiling.
--
-- 4. Admin Directory RPC: admin_get_students_directory()
--    - Returns other_section alongside section so administrative and coordinator
--      views display custom section names accurately.
--
-- 5. Canonical Authoritative RPC Synchronization:
--    - Re-affirms canonical signatures:
--      * public.student_assign_initial_section(TEXT, TEXT)
--      * public.student_complete_profile(11 parameters)
--      * public.admin_edit_student_profile(12 parameters)
--    - Grants execute to authenticated, revokes from public/anon.
--    - Reloads PostgREST schema cache immediately.
-- ============================================================================

-- 1. Add other_section column to public.student_profiles
ALTER TABLE public.student_profiles 
ADD COLUMN IF NOT EXISTS other_section VARCHAR(50) DEFAULT NULL;

-- 2. Safe check constraint for section validity
ALTER TABLE public.student_profiles 
DROP CONSTRAINT IF EXISTS check_section_valid;

ALTER TABLE public.student_profiles 
ADD CONSTRAINT check_section_valid CHECK (
    section IS NULL OR section IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER')
);

-- 3. Safe check constraint for other_section consistency
ALTER TABLE public.student_profiles 
DROP CONSTRAINT IF EXISTS check_other_section;

ALTER TABLE public.student_profiles 
ADD CONSTRAINT check_other_section CHECK (
    (section IS NULL AND other_section IS NULL) OR
    (section IN ('A', 'B', 'C', 'D', 'E', 'F') AND other_section IS NULL) OR
    (section = 'OTHER' AND other_section IS NOT NULL AND length(trim(other_section)) > 0 AND length(trim(other_section)) <= 50)
);

-- 4. Hardened Trigger Function: enforce_student_profile_update_rules()
CREATE OR REPLACE FUNCTION public.enforce_student_profile_update_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
    v_digits text;
    v_clean_section text;
    v_clean_other_sec text;
BEGIN
    -- Administrative exemption via authoritative public.is_admin()
    IF public.is_admin() THEN
        -- Even for admins, ensure admin_edit_count cannot exceed 3
        IF NEW.admin_edit_count > 3 THEN
            RAISE EXCEPTION 'Maximum 3 edits have already been used for this student account.';
        END IF;

        -- Normalize and validate section if updated by admin
        IF NEW.section IS NOT NULL THEN
            v_clean_section := upper(trim(NEW.section));
            IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
                RAISE EXCEPTION 'Invalid section label "%". Must be one of A, B, C, D, E, F, or OTHER.', NEW.section;
            END IF;
            NEW.section := v_clean_section;

            IF NEW.section = 'OTHER' THEN
                v_clean_other_sec := trim(COALESCE(NEW.other_section, ''));
                IF length(v_clean_other_sec) = 0 OR length(v_clean_other_sec) > 50 THEN
                    RAISE EXCEPTION 'Custom section name is required and must be between 1 and 50 characters when section is OTHER.';
                END IF;
                NEW.other_section := v_clean_other_sec;
            ELSE
                NEW.other_section := NULL;
            END IF;
        ELSE
            NEW.other_section := NULL;
        END IF;

        RETURN NEW;
    END IF;

    -- RULE 0: Students cannot modify account_status, suspension info, or administrative edit tracking
    IF NEW.account_status IS DISTINCT FROM OLD.account_status OR
       NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason OR
       NEW.suspended_at IS DISTINCT FROM OLD.suspended_at OR
       NEW.suspended_by IS DISTINCT FROM OLD.suspended_by THEN
        RAISE EXCEPTION 'Account status and suspension metadata can only be modified by administrators.';
    END IF;

    IF NEW.admin_edit_count IS DISTINCT FROM OLD.admin_edit_count THEN
        RAISE EXCEPTION 'Administrative edit count cannot be modified by students.';
    END IF;

    -- RULE 1: Roll Number is permanently locked for students
    IF NEW.roll_number IS DISTINCT FROM OLD.roll_number THEN
        RAISE EXCEPTION 'Roll number is permanently assigned and cannot be changed by students.';
    END IF;

    -- RULE 2: Department & Branch are permanently locked for students
    IF NEW.department IS DISTINCT FROM OLD.department OR 
       NEW.other_department IS DISTINCT FROM OLD.other_department OR
       NEW.branch IS DISTINCT FROM OLD.branch THEN
        RAISE EXCEPTION 'Department and branch information cannot be modified by students.';
    END IF;

    -- RULE 3: College / Institution is permanently locked for students
    IF NEW.college IS DISTINCT FROM OLD.college THEN
        RAISE EXCEPTION 'College / Institution information cannot be modified by students.';
    END IF;

    -- RULE 4: Full Legal Name is ONE-TIME EDIT ONLY for students
    IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
        IF OLD.name_change_used = TRUE THEN
            RAISE EXCEPTION 'Your one-time legal name change has already been used.';
        END IF;
        NEW.name_change_used := TRUE;
    ELSE
        NEW.name_change_used := OLD.name_change_used;
    END IF;

    IF OLD.name_change_used = TRUE AND NEW.name_change_used = FALSE THEN
        NEW.name_change_used := TRUE;
    END IF;

    -- RULE 5: Year of Study validation (1, 2, 3, or 4)
    IF NEW.year_of_study NOT IN (1, 2, 3, 4) THEN
        RAISE EXCEPTION 'Year of study must be between 1 and 4.';
    END IF;

    -- RULE 6: Contact Number validation (10-digit Indian mobile)
    IF NEW.phone IS DISTINCT FROM OLD.phone THEN
        v_digits := regexp_replace(NEW.phone, '\D', '', 'g');
        IF length(v_digits) = 12 AND v_digits LIKE '91%' THEN
            v_digits := substr(v_digits, 3);
        ELSIF length(v_digits) = 11 AND v_digits LIKE '0%' THEN
            v_digits := substr(v_digits, 2);
        END IF;

        IF length(v_digits) != 10 OR v_digits !~ '^[6-9]' THEN
            RAISE EXCEPTION 'Invalid contact number. Must be a valid 10-digit Indian mobile number starting with 6-9.';
        END IF;

        NEW.phone := v_digits;
    END IF;

    -- RULE 7: Academic Section Immutability & Validation for Students
    -- Once a section is assigned, non-admins cannot change it under any circumstances.
    IF OLD.section IS NOT NULL AND (
        NEW.section IS DISTINCT FROM OLD.section OR 
        NEW.other_section IS DISTINCT FROM OLD.other_section
    ) THEN
        RAISE EXCEPTION 'Academic section is permanently assigned and can only be modified by an authorized administrator.';
    END IF;

    -- Validate initial section assignment
    IF NEW.section IS NOT NULL THEN
        v_clean_section := upper(trim(NEW.section));
        IF v_clean_section NOT IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER') THEN
            RAISE EXCEPTION 'Invalid section label "%". Must be one of A, B, C, D, E, F, or OTHER.', NEW.section;
        END IF;
        NEW.section := v_clean_section;

        IF NEW.section = 'OTHER' THEN
            v_clean_other_sec := trim(COALESCE(NEW.other_section, ''));
            IF length(v_clean_other_sec) = 0 OR length(v_clean_other_sec) > 50 THEN
                RAISE EXCEPTION 'Custom section name is required and must be between 1 and 50 characters when section is OTHER.';
            END IF;
            NEW.other_section := v_clean_other_sec;
        ELSE
            NEW.other_section := NULL;
        END IF;
    ELSE
        NEW.other_section := NULL;
    END IF;

    RETURN NEW;
END;
$function$;

-- Ensure trigger is active
DROP TRIGGER IF EXISTS trg_enforce_student_profile_update_rules ON public.student_profiles;
CREATE TRIGGER trg_enforce_student_profile_update_rules
    BEFORE UPDATE ON public.student_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_student_profile_update_rules();

-- 5. Update admin_get_students_directory to return other_section
DROP FUNCTION IF EXISTS public.admin_get_students_directory();

CREATE OR REPLACE FUNCTION public.admin_get_students_directory()
RETURNS TABLE(
    user_id uuid,
    email character varying,
    role user_role,
    user_status user_status,
    user_created_at timestamp with time zone,
    full_name character varying,
    roll_number character varying,
    college character varying,
    department character varying,
    other_department character varying,
    branch character varying,
    section character varying,
    other_section character varying,
    year_of_study integer,
    phone character varying,
    admin_edit_count integer,
    account_status character varying,
    suspension_reason text,
    suspended_at timestamp with time zone,
    suspended_by uuid,
    is_profile_complete boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
    -- Verify admin authorization
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrative privileges required';
    END IF;

    RETURN QUERY
    SELECT 
        u.id AS user_id,
        u.email,
        u.role,
        u.status AS user_status,
        u.created_at AS user_created_at,
        sp.full_name,
        sp.roll_number,
        sp.college,
        sp.department,
        sp.other_department,
        sp.branch,
        sp.section,
        sp.other_section,
        sp.year_of_study,
        sp.phone,
        COALESCE(sp.admin_edit_count, 0) AS admin_edit_count,
        COALESCE(sp.account_status, CASE WHEN sp.user_id IS NULL THEN 'INCOMPLETE' ELSE 'ACTIVE' END) AS account_status,
        sp.suspension_reason,
        sp.suspended_at,
        sp.suspended_by,
        (sp.user_id IS NOT NULL AND sp.section IS NOT NULL) AS is_profile_complete
    FROM public.users u
    LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
    WHERE u.role = 'STUDENT' OR sp.user_id IS NOT NULL
    ORDER BY 
        COALESCE(NULLIF(trim(sp.full_name), ''), u.email) ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_students_directory() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_students_directory() TO authenticated;

-- 6. Re-affirm Authoritative Canonical RPCs:
--    a) public.student_assign_initial_section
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

--    b) public.student_complete_profile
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

--    c) public.admin_edit_student_profile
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

-- 7. Grants & Permissions
REVOKE ALL ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 8. Immediately notify PostgREST to reload schema cache
NOTIFY pgrst, 'reload schema';
