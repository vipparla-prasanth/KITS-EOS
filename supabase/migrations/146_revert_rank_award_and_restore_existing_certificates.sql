-- ============================================================================
-- Migration 146: Revert Unapproved RANK_AWARD Certificate Type and Restore Existing Certificate Schema
--
-- Description:
--   Forward migration that reverses unapproved certificate schema changes:
--   1. Reverts any 'RANK_AWARD' certificate type usage back to the canonical
--      existing certificate architecture ('WINNER', 'RUNNER', 'THIRD_PLACE', 'PARTICIPANT').
--   2. Safely removes extraneous columns (rank, rank_label, revision_id) from
--      public.certificates if they exist.
--   3. Drops any extraneous indexes created solely for those columns.
--   4. Restores verify_certificate(cert_query TEXT) to canonical output without
--      unapproved certificate rank columns.
--   5. Restores admin_publish_result_revision(UUID, TEXT) to issue only standard
--      podium achievement certificates (WINNER, RUNNER, THIRD_PLACE) and preserves
--      all historical and issued certificates without automatic revocation or deletion.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SAFE DATA REMEDIATION (If any test data used 'RANK_AWARD')
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
          AND table_name = 'certificates'
    ) THEN
        BEGIN
            UPDATE public.certificates
            SET type = 'PARTICIPANT'::public.certificate_type
            WHERE type::text = 'RANK_AWARD';
        EXCEPTION WHEN OTHERS THEN
            -- Ignore if RANK_AWARD enum value does not exist or table is empty
            NULL;
        END;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. REMOVE UNAPPROVED CERTIFICATE COLUMNS & INDEXES
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_certificates_rank;
DROP INDEX IF EXISTS public.idx_certificates_revision_id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'certificates' AND column_name = 'rank'
    ) THEN
        ALTER TABLE public.certificates DROP COLUMN rank;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'certificates' AND column_name = 'rank_label'
    ) THEN
        ALTER TABLE public.certificates DROP COLUMN rank_label;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'certificates' AND column_name = 'revision_id'
    ) THEN
        ALTER TABLE public.certificates DROP COLUMN revision_id;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. RESTORE CANONICAL VERIFY_CERTIFICATE RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_certificate(cert_query TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
  v_clean_query TEXT := UPPER(TRIM(COALESCE(cert_query, '')));
  v_uuid_query TEXT := LOWER(TRIM(COALESCE(cert_query, '')));
BEGIN
  IF length(v_clean_query) = 0 THEN
    RETURN jsonb_build_object(
      'is_valid', false,
      'message', 'Please enter a valid certificate reference number or code.'
    );
  END IF;

  SELECT jsonb_build_object(
    'is_valid', true,
    'certificate_id', c.id,
    'certificate_code', c.certificate_code,
    'type', c.type,
    'status', c.status,
    'student_name', tm.snapshot_name,
    'roll_number', tm.snapshot_roll_number,
    'college', tm.snapshot_college,
    'department', tm.snapshot_department,
    'year', tm.snapshot_year,
    'sub_event_name', se.name,
    'event_name', COALESCE(e.name, (SELECT ev.name FROM public.categories cat JOIN public.events ev ON cat.event_id = ev.id WHERE cat.id = se.category_id)),
    'issued_at', c.issued_at,
    'verified_at', NOW(),
    'is_assessment', false
  )
  INTO v_result
  FROM public.certificates c
  JOIN public.team_members tm ON c.team_member_id = tm.id
  JOIN public.sub_events se ON c.sub_event_id = se.id
  LEFT JOIN public.events e ON se.event_id = e.id
  WHERE (
    c.certificate_code = v_clean_query 
    OR c.id::text = v_uuid_query
  )
  AND c.status = 'UNLOCKED';

  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  RETURN jsonb_build_object(
    'is_valid', false,
    'message', 'Certificate not found or not yet officially unlocked.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_certificate(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_certificate(TEXT) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. ENSURE ADMIN_PUBLISH_RESULT_REVISION DOES NOT USE UNAPPROVED CERTIFICATE TYPES
--    OR AUTO-REVOKE EXISTING CERTIFICATES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_publish_result_revision(
    p_revision_id UUID,
    p_edit_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_rev RECORD;
    v_sub_event RECORD;
    v_recipient_count INT := 0;
    v_cert_count INT := 0;
    v_old_rev_id UUID;
    v_recip RECORD;
    v_member RECORD;
    v_cert_type public.certificate_type;
    v_cert_code TEXT;
    v_top_winner UUID := NULL;
    v_top_runner UUID := NULL;
    v_top_third UUID := NULL;
BEGIN
    -- 1. Authorization: Only Admin or service_role can publish results
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can publish results.';
    END IF;

    -- 2. Fetch and lock revision
    SELECT * INTO v_rev 
    FROM public.sub_event_result_revisions 
    WHERE id = p_revision_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Revision % not found.', p_revision_id;
    END IF;

    IF v_rev.status = 'PUBLISHED' AND v_rev.is_current_published THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_published', true,
            'revision_id', p_revision_id,
            'message', 'This revision is already published and live.'
        );
    END IF;

    -- 3. Lock sub-event
    SELECT * INTO v_sub_event
    FROM public.sub_events
    WHERE id = v_rev.sub_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sub-event % not found.', v_rev.sub_event_id;
    END IF;

    -- Count recipients
    SELECT COUNT(*) INTO v_recipient_count
    FROM public.sub_event_result_recipients
    WHERE revision_id = p_revision_id;

    IF v_recipient_count = 0 THEN
        RAISE EXCEPTION 'Cannot publish revision % with no ranked recipients.', p_revision_id;
    END IF;

    -- 4. Find currently published revision if any
    SELECT id INTO v_old_rev_id
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = v_rev.sub_event_id AND is_current_published = TRUE;

    -- 5. Atomic revision status transition
    IF v_old_rev_id IS NOT NULL THEN
        UPDATE public.sub_event_result_revisions
        SET is_current_published = FALSE,
            status = 'SUPERSEDED',
            updated_at = now()
        WHERE id = v_old_rev_id;
    END IF;

    UPDATE public.sub_event_result_revisions
    SET is_current_published = TRUE,
        status = 'PUBLISHED',
        published_by = auth.uid(),
        published_at = now(),
        reviewed_by = COALESCE(reviewed_by, auth.uid()),
        reviewed_at = COALESCE(reviewed_at, now()),
        edit_reason = COALESCE(p_edit_reason, edit_reason),
        updated_at = now()
    WHERE id = p_revision_id;

    -- 6. Issue Achievement Certificates for attended members of podium recipients (Ranks 1, 2, 3)
    FOR v_recip IN
        SELECT r.rank, r.rank_label, r.team_id
        FROM public.sub_event_result_recipients r
        WHERE r.revision_id = p_revision_id
        ORDER BY r.rank ASC
    LOOP
        -- Record legacy podium teams
        IF v_recip.rank = 1 AND v_top_winner IS NULL THEN v_top_winner := v_recip.team_id;
        ELSIF v_recip.rank = 2 AND v_top_runner IS NULL THEN v_top_runner := v_recip.team_id;
        ELSIF v_recip.rank = 3 AND v_top_third IS NULL THEN v_top_third := v_recip.team_id;
        END IF;

        -- Only Ranks 1, 2, 3 receive achievement certificates under existing certificate architecture
        IF v_recip.rank IN (1, 2, 3) THEN
            v_cert_type := CASE 
                WHEN v_recip.rank = 1 THEN 'WINNER'::public.certificate_type
                WHEN v_recip.rank = 2 THEN 'RUNNER'::public.certificate_type
                WHEN v_recip.rank = 3 THEN 'THIRD_PLACE'::public.certificate_type
            END;

            -- For each attended member in the ranked team
            FOR v_member IN
                SELECT tm.id, tm.snapshot_name, tm.snapshot_roll_number, tm.snapshot_college, tm.snapshot_department
                FROM public.team_members tm
                JOIN public.attendance_records ar ON ar.scanned_member_id = tm.id
                WHERE tm.team_id = v_recip.team_id
                  AND ar.sub_event_id = v_rev.sub_event_id
            LOOP
                -- Check if certificate already exists for this member and rank
                SELECT certificate_code INTO v_cert_code
                FROM public.certificates
                WHERE team_member_id = v_member.id 
                  AND sub_event_id = v_rev.sub_event_id 
                  AND type = v_cert_type;

                IF v_cert_code IS NULL THEN
                    LOOP
                        v_cert_code := 'KITS-EOS-CERT-' || LPAD(FLOOR(RANDOM() * 10000000000)::TEXT, 10, '0');
                        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.certificates WHERE certificate_code = v_cert_code);
                    END LOOP;
                END IF;

                INSERT INTO public.certificates (
                    team_member_id,
                    sub_event_id,
                    type,
                    status,
                    certificate_code,
                    issued_at
                ) VALUES (
                    v_member.id,
                    v_rev.sub_event_id,
                    v_cert_type,
                    'UNLOCKED',
                    v_cert_code,
                    now()
                )
                ON CONFLICT (team_member_id, sub_event_id, type) DO UPDATE SET
                    status = 'UNLOCKED',
                    certificate_code = COALESCE(public.certificates.certificate_code, EXCLUDED.certificate_code);

                v_cert_count := v_cert_count + 1;
            END LOOP;
        END IF;
    END LOOP;

    -- 7. Synchronize sub_events legacy columns
    UPDATE public.sub_events
    SET results_published = TRUE,
        results_locked = TRUE,
        results_published_at = now(),
        winner_team_id = v_top_winner,
        runner_team_id = v_top_runner,
        third_team_id = v_top_third,
        result_edit_count = COALESCE(result_edit_count, 0) + 1,
        result_edited_at = now(),
        result_edited_by = auth.uid(),
        result_edit_reason = COALESCE(p_edit_reason, result_edit_reason),
        updated_at = now()
    WHERE id = v_rev.sub_event_id;

    -- 8. Synchronize result_submissions if this was a coordinator submission
    IF v_rev.status = 'PENDING_ADMIN_APPROVAL' OR v_rev.coordinator_id IS NOT NULL THEN
        UPDATE public.result_submissions
        SET status = 'APPROVED',
            reviewed_at = now(),
            reviewed_by = auth.uid(),
            updated_at = now()
        WHERE sub_event_id = v_rev.sub_event_id 
          AND status = 'PENDING_ADMIN_APPROVAL';
    END IF;

    -- 9. Audit Log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    ) VALUES (
        auth.uid(),
        'RESULTS_PUBLISHED_V2',
        'sub_event_result_revisions',
        p_revision_id,
        jsonb_build_object(
            'sub_event_id', v_rev.sub_event_id,
            'revision_number', v_rev.revision_number,
            'total_recipients', v_recipient_count,
            'certificates_issued', v_cert_count,
            'published_at', now()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'revision_id', p_revision_id,
        'revision_number', v_rev.revision_number,
        'status', 'PUBLISHED',
        'total_recipients', v_recipient_count,
        'total_certificates', v_cert_count,
        'message', 'Results published and official certificates generated successfully!'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_publish_result_revision(UUID, TEXT) TO authenticated, service_role;
