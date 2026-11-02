-- ============================================================================
-- Migration 139: Student Custom Section Support, RPC Overload Cleanup & Hardening
-- ============================================================================
-- 1. Schema Evolution:
--    - Adds other_section VARCHAR(50) to public.student_profiles.
--    - Adds check_other_section constraint:
--      * A-F sections must have other_section IS NULL.
--      * OTHER requires non-empty other_section (trimmed length 1..50).
--      * Unassigned/NULL section must have other_section IS NULL.
--    - Adds check_section_valid constraint:
--      * section must be NULL or one of ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER').
--
-- 2. Eliminates Critical RPC Overloading Collisions:
--    - Drops legacy 9-argument student_complete_profile (from migration 113).
--    - Drops interim 10-argument student_complete_profile (from migration 138).
--    - Drops legacy 10-argument admin_edit_student_profile (from migration 106).
--    - Drops interim 11-argument admin_edit_student_profile (from migration 138).
--    - Drops interim 1-argument student_assign_initial_section (from migration 138).
--    - Drops prior admin_get_students_directory.
--
-- 3. Implements Authoritative Replacement RPCs:
--    - public.student_assign_initial_section(p_section TEXT, p_other_section TEXT DEFAULT NULL)
--    - public.student_complete_profile(11 parameters with custom section & department support)
--    - public.admin_edit_student_profile(12 parameters with admin-only section correction)
--    - public.admin_get_students_directory() returning section and other_section
--
-- 4. Hardens enforce_student_profile_update_rules() Trigger:
--    - Enforces permanent section and custom section immutability for students.
--    - Blocks students from changing assigned standard or custom section.
--    - Preserves admin-only correction workflow and strict 3-edit count limit.
--    - Validates server-side that OTHER requires non-blank other_section.
-- ============================================================================

-- 1. Add other_section column and check constraints
ALTER TABLE public.student_profiles 
ADD COLUMN IF NOT EXISTS other_section VARCHAR(50) DEFAULT NULL;

-- Drop constraints if already existing so migration is idempotent
ALTER TABLE public.student_profiles 
DROP CONSTRAINT IF EXISTS check_other_section;

ALTER TABLE public.student_profiles 
ADD CONSTRAINT check_other_section CHECK (
    (section IS NULL AND other_section IS NULL) OR
    (section <> 'OTHER' AND other_section IS NULL) OR
    (section = 'OTHER' AND other_section IS NOT NULL AND length(trim(other_section)) > 0 AND length(trim(other_section)) <= 50)
);

ALTER TABLE public.student_profiles 
DROP CONSTRAINT IF EXISTS check_section_valid;

ALTER TABLE public.student_profiles 
ADD CONSTRAINT check_section_valid CHECK (
    section IS NULL OR section IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER')
);

-- 2. Cleanly Retire Obsolete / Legacy RPC Signatures (Fixes Overloading Vulnerability)
DROP FUNCTION IF EXISTS public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.student_assign_initial_section(TEXT);
DROP FUNCTION IF EXISTS public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.admin_get_students_directory();

-- 3. Hardened Trigger: enforce_student_profile_update_rules()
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
    -- Once a section is assigned, non-admins cannot change it (neither standard nor custom)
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

-- 4. Authoritative RPC: public.student_assign_initial_section
-- For existing accounts with NULL/empty section to complete mandatory section onboarding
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

    -- 2. Validate Section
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

    -- 4. Check if section is already assigned
    IF v_existing_section IS NOT NULL AND trim(v_existing_section) <> '' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'SECTION_ALREADY_ASSIGNED',
            'message', 'Academic section is already assigned and can only be modified by an authorized administrator.'
        );
    END IF;

    -- 5. Atomically Assign Initial Section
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

-- 5. Authoritative RPC: public.student_complete_profile (11 Parameters, Unambiguous)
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
            admin_edit_count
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
            0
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

-- 6. Authoritative Admin RPC: public.admin_edit_student_profile (12 Parameters, Admin-Only)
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

-- 7. Authoritative Directory RPC: public.admin_get_students_directory()
CREATE OR REPLACE FUNCTION public.admin_get_students_directory()
RETURNS TABLE (
    user_id UUID,
    email VARCHAR(255),
    role public.user_role,
    user_status public.user_status,
    user_created_at TIMESTAMPTZ,
    full_name VARCHAR(255),
    roll_number VARCHAR(255),
    college VARCHAR(255),
    department VARCHAR(255),
    other_department VARCHAR(255),
    branch VARCHAR(255),
    section VARCHAR(50),
    other_section VARCHAR(50),
    year_of_study INTEGER,
    phone VARCHAR(255),
    admin_edit_count INTEGER,
    account_status VARCHAR(255),
    suspension_reason TEXT,
    suspended_at TIMESTAMPTZ,
    suspended_by UUID,
    is_profile_complete BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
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
        (sp.user_id IS NOT NULL AND sp.section IS NOT NULL AND (sp.section <> 'OTHER' OR (sp.other_section IS NOT NULL AND length(trim(sp.other_section)) > 0))) AS is_profile_complete
    FROM public.users u
    LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
    WHERE u.role = 'STUDENT' OR sp.user_id IS NOT NULL
    ORDER BY 
        COALESCE(NULLIF(trim(sp.full_name), ''), u.email) ASC;
END;
$$;

-- 8. Explicit Permissions and Least-Privilege Grants
REVOKE ALL ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_assign_initial_section(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_complete_profile(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_edit_student_profile(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_students_directory() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_students_directory() TO authenticated;
