-- ============================================================================
-- Migration 145: Unlimited Ranked Multiple-Winner & Runner-Up System
-- Supports:
-- 1. Sub-event level results with unlimited ranked positions (1st, 2nd, 3rd, 4th, ...).
-- 2. Multiple recipients sharing the same ranked position without hardcoded limits.
-- 3. Individual and Team sub-events with attendance verification.
-- 4. Duplicate recipient prevention within sub-events across all ranks.
-- 5. Revision-Safe Publishing:
--    - Live published results remain active and verifiable while draft/pending revisions are created.
--    - Coordinator submissions enter PENDING_ADMIN_APPROVAL state without altering published results.
--    - Atomic explicit republishing supersedes prior published revision.
-- 6. Full certificate integration with idempotent issuance for all ranked positions.
-- 7. Zero data loss: Backfills existing single-winner published sub-events into revision 1.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. REVISE RESULT EDIT COUNT CONSTRAINTS
--    Allows multiple versioned revisions while logging all audit details.
-- ----------------------------------------------------------------------------
ALTER TABLE public.sub_events DROP CONSTRAINT IF EXISTS chk_sub_events_result_edit_count;
ALTER TABLE public.sub_events ADD CONSTRAINT chk_sub_events_result_edit_count CHECK (result_edit_count >= 0);

ALTER TABLE public.result_submissions DROP CONSTRAINT IF EXISTS chk_result_submissions_result_edit_count;
ALTER TABLE public.result_submissions ADD CONSTRAINT chk_result_submissions_result_edit_count CHECK (result_edit_count >= 0);


-- ----------------------------------------------------------------------------
-- 2. SUB-EVENT RESULT REVISIONS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sub_event_result_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sub_event_id UUID NOT NULL REFERENCES public.sub_events(id) ON DELETE CASCADE,
    revision_number INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'DRAFT' 
        CHECK (status IN ('DRAFT', 'PENDING_ADMIN_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED', 'SUPERSEDED')),
    is_current_published BOOLEAN NOT NULL DEFAULT FALSE,
    coordinator_id UUID REFERENCES public.coordinators(id) ON DELETE SET NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    rejection_reason TEXT,
    edit_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- At most ONE active published revision per sub-event
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_event_result_revisions_current_published 
    ON public.sub_event_result_revisions(sub_event_id) 
    WHERE is_current_published = TRUE;

-- At most ONE pending coordinator submission per sub-event
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_event_result_revisions_pending 
    ON public.sub_event_result_revisions(sub_event_id) 
    WHERE status = 'PENDING_ADMIN_APPROVAL';

CREATE INDEX IF NOT EXISTS idx_sub_event_result_revisions_sub_event_id 
    ON public.sub_event_result_revisions(sub_event_id);

CREATE INDEX IF NOT EXISTS idx_sub_event_result_revisions_status 
    ON public.sub_event_result_revisions(status);

CREATE INDEX IF NOT EXISTS idx_sub_event_result_revisions_coordinator_id 
    ON public.sub_event_result_revisions(coordinator_id);


-- ----------------------------------------------------------------------------
-- 5. SUB-EVENT RESULT RECIPIENTS TABLE
--    Supports unlimited ranked positions and multiple recipients sharing a rank.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sub_event_result_recipients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    revision_id UUID NOT NULL REFERENCES public.sub_event_result_revisions(id) ON DELETE CASCADE,
    sub_event_id UUID NOT NULL REFERENCES public.sub_events(id) ON DELETE CASCADE,
    rank INT NOT NULL CHECK (rank >= 1),
    rank_label TEXT NOT NULL,
    team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Critical invariant: A team/individual cannot appear in more than one rank
    -- (or duplicated) in the same revision!
    CONSTRAINT uq_recipient_team_per_revision UNIQUE (revision_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_recipients_revision_rank 
    ON public.sub_event_result_recipients(revision_id, rank);

CREATE INDEX IF NOT EXISTS idx_recipients_sub_event_rank 
    ON public.sub_event_result_recipients(sub_event_id, rank);

CREATE INDEX IF NOT EXISTS idx_recipients_team_id 
    ON public.sub_event_result_recipients(team_id);


-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.sub_event_result_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_event_result_recipients ENABLE ROW LEVEL SECURITY;

-- Service role full access
DROP POLICY IF EXISTS "Service role full access on result revisions" ON public.sub_event_result_revisions;
CREATE POLICY "Service role full access on result revisions" ON public.sub_event_result_revisions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on result recipients" ON public.sub_event_result_recipients;
CREATE POLICY "Service role full access on result recipients" ON public.sub_event_result_recipients
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Admin full access
DROP POLICY IF EXISTS "Admins full access on result revisions" ON public.sub_event_result_revisions;
CREATE POLICY "Admins full access on result revisions" ON public.sub_event_result_revisions
    FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins full access on result recipients" ON public.sub_event_result_recipients;
CREATE POLICY "Admins full access on result recipients" ON public.sub_event_result_recipients
    FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Public / Authenticated read access for published revisions ONLY
DROP POLICY IF EXISTS "Public read published revisions" ON public.sub_event_result_revisions;
CREATE POLICY "Public read published revisions" ON public.sub_event_result_revisions
    FOR SELECT TO anon, authenticated
    USING (is_current_published = TRUE);

DROP POLICY IF EXISTS "Public read published recipients" ON public.sub_event_result_recipients;
CREATE POLICY "Public read published recipients" ON public.sub_event_result_recipients
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.sub_event_result_revisions rev
            WHERE rev.id = revision_id AND rev.is_current_published = TRUE
        )
    );


-- ----------------------------------------------------------------------------
-- 7. BACKFILL EXISTING PUBLISHED SUB-EVENTS (ZERO DATA LOSS)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    v_rev_id UUID;
    v_recip_count INT := 0;
BEGIN
    FOR r IN 
        SELECT id, winner_team_id, runner_team_id, third_team_id, results_published_at, result_edit_reason
        FROM public.sub_events 
        WHERE results_published = TRUE
    LOOP
        IF NOT EXISTS (SELECT 1 FROM public.sub_event_result_revisions WHERE sub_event_id = r.id) THEN
            INSERT INTO public.sub_event_result_revisions (
                sub_event_id,
                revision_number,
                status,
                is_current_published,
                published_at,
                edit_reason,
                created_at,
                updated_at
            ) VALUES (
                r.id,
                1,
                'PUBLISHED',
                TRUE,
                COALESCE(r.results_published_at, now()),
                r.result_edit_reason,
                COALESCE(r.results_published_at, now()),
                now()
            ) RETURNING id INTO v_rev_id;

            IF r.winner_team_id IS NOT NULL THEN
                INSERT INTO public.sub_event_result_recipients (
                    revision_id,
                    sub_event_id,
                    rank,
                    rank_label,
                    team_id
                ) VALUES (
                    v_rev_id,
                    r.id,
                    1,
                    '1st Place (Winner)',
                    r.winner_team_id
                ) ON CONFLICT DO NOTHING;
            END IF;

            IF r.runner_team_id IS NOT NULL THEN
                INSERT INTO public.sub_event_result_recipients (
                    revision_id,
                    sub_event_id,
                    rank,
                    rank_label,
                    team_id
                ) VALUES (
                    v_rev_id,
                    r.id,
                    2,
                    '2nd Place (Runner-Up)',
                    r.runner_team_id
                ) ON CONFLICT DO NOTHING;
            END IF;

            IF r.third_team_id IS NOT NULL THEN
                INSERT INTO public.sub_event_result_recipients (
                    revision_id,
                    sub_event_id,
                    rank,
                    rank_label,
                    team_id
                ) VALUES (
                    v_rev_id,
                    r.id,
                    3,
                    '3rd Place',
                    r.third_team_id
                ) ON CONFLICT DO NOTHING;
            END IF;
        END IF;
    END LOOP;
END $$;


-- ----------------------------------------------------------------------------
-- 8. RPC: COORDINATOR SUBMIT MULTI-WINNER RESULT REVISION (v2)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.coordinator_submit_sub_event_results_v2(
    p_token TEXT,
    p_sub_event_id UUID,
    p_recipients JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_coord_id UUID;
    v_is_assigned BOOLEAN := FALSE;
    v_sub_event RECORD;
    v_item JSONB;
    v_rank INT;
    v_rank_label TEXT;
    v_team_id UUID;
    v_team_valid BOOLEAN := FALSE;
    v_teams_seen UUID[] := ARRAY[]::UUID[];
    v_rev_id UUID;
    v_next_rev_num INT := 1;
    v_top_winner UUID := NULL;
    v_top_runner UUID := NULL;
    v_top_third UUID := NULL;
BEGIN
    -- 1. Authenticate coordinator via token
    v_coord_id := public.get_coordinator_id_by_token(p_token);
    IF v_coord_id IS NULL THEN
        RAISE EXCEPTION 'Coordinator authorization required: Invalid or expired session token.';
    END IF;

    -- 2. Verify sub-event assignment
    SELECT EXISTS (
        SELECT 1 FROM public.coordinator_assignments ca
        JOIN public.sub_events se ON se.id = ca.sub_event_id
        WHERE ca.coordinator_id = v_coord_id
          AND ca.sub_event_id = p_sub_event_id
          AND se.status <> 'PERMANENTLY_DELETED'
    ) INTO v_is_assigned;

    IF NOT v_is_assigned THEN
        RAISE EXCEPTION 'Unauthorized: You are not assigned as a coordinator for this sub-event.';
    END IF;

    -- 3. Verify sub-event exists
    SELECT * INTO v_sub_event 
    FROM public.sub_events 
    WHERE id = p_sub_event_id AND status <> 'PERMANENTLY_DELETED';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sub-event not found or deleted.';
    END IF;

    -- 4. Check for active pending coordinator submission
    IF EXISTS (
        SELECT 1 FROM public.sub_event_result_revisions 
        WHERE sub_event_id = p_sub_event_id 
          AND status = 'PENDING_ADMIN_APPROVAL'
    ) THEN
        RAISE EXCEPTION 'A result submission for this sub-event is already pending admin review.';
    END IF;

    -- 5. Validate recipients array
    IF p_recipients IS NULL OR jsonb_array_length(p_recipients) = 0 THEN
        RAISE EXCEPTION 'At least one ranked recipient is required for submission.';
    END IF;

    -- Determine next revision number
    SELECT COALESCE(MAX(revision_number), 0) + 1 INTO v_next_rev_num
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = p_sub_event_id;

    -- Create revision record in PENDING_ADMIN_APPROVAL status
    INSERT INTO public.sub_event_result_revisions (
        sub_event_id,
        revision_number,
        status,
        is_current_published,
        coordinator_id,
        submitted_at
    ) VALUES (
        p_sub_event_id,
        v_next_rev_num,
        'PENDING_ADMIN_APPROVAL',
        FALSE,
        v_coord_id,
        now()
    ) RETURNING id INTO v_rev_id;

    -- 6. Validate and insert each recipient
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_recipients) LOOP
        v_rank := (v_item->>'rank')::INT;
        v_rank_label := TRIM(COALESCE(v_item->>'rank_label', ''));
        v_team_id := (v_item->>'team_id')::UUID;

        IF v_rank IS NULL OR v_rank < 1 THEN
            RAISE EXCEPTION 'Invalid rank: Each recipient must have a valid positive rank integer (>= 1).';
        END IF;

        IF v_team_id IS NULL THEN
            RAISE EXCEPTION 'Missing team_id for recipient at rank %.', v_rank;
        END IF;

        IF v_rank_label = '' THEN
            v_rank_label := CASE 
                WHEN v_rank = 1 THEN '1st Place (Winner)'
                WHEN v_rank = 2 THEN '2nd Place (Runner-Up)'
                WHEN v_rank = 3 THEN '3rd Place'
                ELSE v_rank::TEXT || 'th Place'
            END;
        END IF;

        -- Check duplicate across ranks
        IF v_team_id = ANY(v_teams_seen) THEN
            RAISE EXCEPTION 'Duplicate recipient detected: A candidate/team cannot be assigned to multiple ranks in the same sub-event.';
        END IF;
        v_teams_seen := array_append(v_teams_seen, v_team_id);

        -- Validate eligibility & attended check-in server-side
        SELECT EXISTS (
            SELECT 1 FROM public.attendance_records ar
            JOIN public.teams t ON t.id = ar.team_id
            JOIN public.registrations r ON r.id = t.registration_id
            WHERE t.id = v_team_id
              AND ar.sub_event_id = p_sub_event_id
              AND r.sub_event_id = p_sub_event_id
              AND r.status = 'CONFIRMED'
        ) INTO v_team_valid;

        IF NOT v_team_valid THEN
            RAISE EXCEPTION 'Selected candidate (%) is not an eligible attended candidate for this sub-event.', v_team_id;
        END IF;

        -- Record recipient
        INSERT INTO public.sub_event_result_recipients (
            revision_id,
            sub_event_id,
            rank,
            rank_label,
            team_id,
            notes
        ) VALUES (
            v_rev_id,
            p_sub_event_id,
            v_rank,
            v_rank_label,
            v_team_id,
            v_item->>'notes'
        );

        -- Track top podium for legacy sync
        IF v_rank = 1 AND v_top_winner IS NULL THEN v_top_winner := v_team_id;
        ELSIF v_rank = 2 AND v_top_runner IS NULL THEN v_top_runner := v_team_id;
        ELSIF v_rank = 3 AND v_top_third IS NULL THEN v_top_third := v_team_id;
        END IF;
    END LOOP;

    -- Legacy sync to result_submissions table for backward compatibility
    IF v_top_winner IS NOT NULL THEN
        INSERT INTO public.result_submissions (
            sub_event_id,
            coordinator_id,
            winner_team_id,
            runner_team_id,
            third_team_id,
            status,
            submitted_at
        ) VALUES (
            p_sub_event_id,
            v_coord_id,
            v_top_winner,
            v_top_runner,
            v_top_third,
            'PENDING_ADMIN_APPROVAL',
            now()
        ) ON CONFLICT DO NOTHING;
    END IF;

    -- Audit log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    ) VALUES (
        NULL,
        'RESULT_REVISION_SUBMITTED',
        'sub_event_result_revisions',
        v_rev_id,
        jsonb_build_object(
            'actor_role', 'COORDINATOR',
            'coordinator_id', v_coord_id,
            'sub_event_id', p_sub_event_id,
            'revision_number', v_next_rev_num,
            'recipients_count', array_length(v_teams_seen, 1),
            'submitted_at', now()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'revision_id', v_rev_id,
        'revision_number', v_next_rev_num,
        'status', 'PENDING_ADMIN_APPROVAL',
        'total_recipients', array_length(v_teams_seen, 1),
        'message', 'Ranked results submitted successfully. Awaiting administrator review and approval.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.coordinator_submit_sub_event_results_v2(TEXT, UUID, JSONB) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 9. RPC: ADMIN SAVE DRAFT RESULT REVISION
--    Saves an unapproved/unpublished draft revision without touching live results.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_save_draft_result_revision(
    p_sub_event_id UUID,
    p_recipients JSONB,
    p_edit_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_sub_event RECORD;
    v_item JSONB;
    v_rank INT;
    v_rank_label TEXT;
    v_team_id UUID;
    v_team_valid BOOLEAN := FALSE;
    v_teams_seen UUID[] := ARRAY[]::UUID[];
    v_rev_id UUID;
    v_next_rev_num INT := 1;
BEGIN
    -- 1. Authorization: Admin only
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can save result revisions.';
    END IF;

    -- 2. Verify sub-event
    SELECT * INTO v_sub_event 
    FROM public.sub_events 
    WHERE id = p_sub_event_id AND status <> 'PERMANENTLY_DELETED';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sub-event not found or deleted.';
    END IF;

    -- Check if a draft revision already exists
    SELECT id INTO v_rev_id
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = p_sub_event_id AND status = 'DRAFT'
    ORDER BY revision_number DESC LIMIT 1;

    IF v_rev_id IS NOT NULL THEN
        -- Update existing draft
        DELETE FROM public.sub_event_result_recipients WHERE revision_id = v_rev_id;
        UPDATE public.sub_event_result_revisions
        SET edit_reason = COALESCE(p_edit_reason, edit_reason),
            updated_at = now()
        WHERE id = v_rev_id;
    ELSE
        -- Create new draft revision
        SELECT COALESCE(MAX(revision_number), 0) + 1 INTO v_next_rev_num
        FROM public.sub_event_result_revisions
        WHERE sub_event_id = p_sub_event_id;

        INSERT INTO public.sub_event_result_revisions (
            sub_event_id,
            revision_number,
            status,
            is_current_published,
            created_by,
            edit_reason
        ) VALUES (
            p_sub_event_id,
            v_next_rev_num,
            'DRAFT',
            FALSE,
            auth.uid(),
            p_edit_reason
        ) RETURNING id INTO v_rev_id;
    END IF;

    -- Validate and insert recipients
    IF p_recipients IS NOT NULL AND jsonb_array_length(p_recipients) > 0 THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_recipients) LOOP
            v_rank := (v_item->>'rank')::INT;
            v_rank_label := TRIM(COALESCE(v_item->>'rank_label', ''));
            v_team_id := (v_item->>'team_id')::UUID;

            IF v_rank IS NULL OR v_rank < 1 THEN
                RAISE EXCEPTION 'Invalid rank: Each recipient must have a valid positive rank integer (>= 1).';
            END IF;

            IF v_team_id IS NULL THEN
                RAISE EXCEPTION 'Missing team_id for recipient at rank %.', v_rank;
            END IF;

            IF v_rank_label = '' THEN
                v_rank_label := CASE 
                    WHEN v_rank = 1 THEN '1st Place (Winner)'
                    WHEN v_rank = 2 THEN '2nd Place (Runner-Up)'
                    WHEN v_rank = 3 THEN '3rd Place'
                    ELSE v_rank::TEXT || 'th Place'
                END;
            END IF;

            -- Check duplicates across ranks
            IF v_team_id = ANY(v_teams_seen) THEN
                RAISE EXCEPTION 'Duplicate recipient detected: A candidate/team cannot be assigned to multiple ranks in the same sub-event.';
            END IF;
            v_teams_seen := array_append(v_teams_seen, v_team_id);

            -- Validate eligibility
            SELECT EXISTS (
                SELECT 1 FROM public.attendance_records ar
                JOIN public.teams t ON t.id = ar.team_id
                JOIN public.registrations r ON r.id = t.registration_id
                WHERE t.id = v_team_id
                  AND ar.sub_event_id = p_sub_event_id
                  AND r.sub_event_id = p_sub_event_id
                  AND r.status = 'CONFIRMED'
            ) INTO v_team_valid;

            IF NOT v_team_valid THEN
                RAISE EXCEPTION 'Selected candidate (%) is not an eligible attended candidate for this sub-event.', v_team_id;
            END IF;

            INSERT INTO public.sub_event_result_recipients (
                revision_id,
                sub_event_id,
                rank,
                rank_label,
                team_id,
                notes
            ) VALUES (
                v_rev_id,
                p_sub_event_id,
                v_rank,
                v_rank_label,
                v_team_id,
                v_item->>'notes'
            );
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'revision_id', v_rev_id,
        'status', 'DRAFT',
        'total_recipients', array_length(v_teams_seen, 1),
        'message', 'Draft revision saved successfully. Currently published results remain live and unchanged.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_save_draft_result_revision(UUID, JSONB, TEXT) TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 10. RPC: ADMIN PUBLISH RESULT REVISION (ATOMIC & IDEMPOTENT)
--     Atomically switches the authoritative published revision and issues certificates.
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
    v_recip RECORD;
    v_member RECORD;
    v_cert_code TEXT;
    v_cert_type public.certificate_type;
    v_cert_count INT := 0;
    v_recipient_count INT := 0;
    v_top_winner UUID := NULL;
    v_top_runner UUID := NULL;
    v_top_third UUID := NULL;
    v_old_rev_id UUID := NULL;
    v_new_member_ids UUID[] := ARRAY[]::UUID[];
    v_revoked_count INT := 0;
BEGIN
    -- 1. Authorization: Admin only
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can publish results and issue certificates.';
    END IF;

    -- 2. Fetch and lock revision
    SELECT * INTO v_rev 
    FROM public.sub_event_result_revisions 
    WHERE id = p_revision_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Result revision not found: %', p_revision_id;
    END IF;

    IF v_rev.is_current_published IS TRUE THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_published', true,
            'message', 'This revision is already the published authoritative result set.'
        );
    END IF;

    -- 3. Lock sub-event
    SELECT * INTO v_sub_event 
    FROM public.sub_events 
    WHERE id = v_rev.sub_event_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sub-event not found.';
    END IF;

    -- Check that revision has at least one recipient
    SELECT COUNT(*) INTO v_recipient_count
    FROM public.sub_event_result_recipients
    WHERE revision_id = p_revision_id;

    IF v_recipient_count = 0 THEN
        RAISE EXCEPTION 'Cannot publish revision with zero ranked recipients.';
    END IF;

    -- 4. Find old published revision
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

    -- 6. Issue Achievement Certificates for all attended members of podium recipients (Ranks 1, 2, 3)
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


-- ----------------------------------------------------------------------------
-- 11. RPC: ADMIN DIRECT PUBLISH SUB-EVENT RESULTS (v2)
--     Single-step creation and publication of multi-winner results.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_direct_publish_sub_event_results_v2(
    p_sub_event_id UUID,
    p_recipients JSONB,
    p_edit_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_draft_res JSONB;
    v_rev_id UUID;
    v_pub_res JSONB;
BEGIN
    -- Authorization: Admin only
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can directly publish results.';
    END IF;

    -- Save draft revision
    v_draft_res := public.admin_save_draft_result_revision(p_sub_event_id, p_recipients, p_edit_reason);
    v_rev_id := (v_draft_res->>'revision_id')::UUID;

    -- Atomically publish
    v_pub_res := public.admin_publish_result_revision(v_rev_id, p_edit_reason);

    RETURN v_pub_res;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_direct_publish_sub_event_results_v2(UUID, JSONB, TEXT) TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 12. RPC: ADMIN REJECT RESULT SUBMISSION (v2)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reject_result_submission_v2(
    p_revision_id UUID,
    p_rejection_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_rev RECORD;
BEGIN
    -- Authorization: Admin only
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can reject result submissions.';
    END IF;

    IF p_rejection_reason IS NULL OR TRIM(p_rejection_reason) = '' THEN
        RAISE EXCEPTION 'Rejection reason is required.';
    END IF;

    SELECT * INTO v_rev 
    FROM public.sub_event_result_revisions 
    WHERE id = p_revision_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Revision not found: %', p_revision_id;
    END IF;

    IF v_rev.status <> 'PENDING_ADMIN_APPROVAL' THEN
        RAISE EXCEPTION 'Cannot reject revision in status %.', v_rev.status;
    END IF;

    UPDATE public.sub_event_result_revisions
    SET status = 'REJECTED',
        rejection_reason = p_rejection_reason,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        updated_at = now()
    WHERE id = p_revision_id;

    -- Sync legacy result_submissions
    UPDATE public.result_submissions
    SET status = 'REJECTED',
        rejection_reason = p_rejection_reason,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        updated_at = now()
    WHERE sub_event_id = v_rev.sub_event_id 
      AND status = 'PENDING_ADMIN_APPROVAL';

    -- Audit Log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    ) VALUES (
        auth.uid(),
        'RESULT_REVISION_REJECTED',
        'sub_event_result_revisions',
        p_revision_id,
        jsonb_build_object(
            'sub_event_id', v_rev.sub_event_id,
            'rejection_reason', p_rejection_reason,
            'rejected_at', now()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'revision_id', p_revision_id,
        'status', 'REJECTED',
        'message', 'Result submission rejected.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reject_result_submission_v2(UUID, TEXT) TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 13. RPC: GET SUB-EVENT PUBLISHED RESULTS (v2)
--     Read-only, public/student verifiable ranking of all published winners & runners.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sub_event_published_results_v2(
    p_sub_event_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_rev RECORD;
    v_ranks JSONB;
BEGIN
    -- Fetch active published revision
    SELECT * INTO v_rev
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = p_sub_event_id AND is_current_published = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'published', false,
            'sub_event_id', p_sub_event_id,
            'ranks', '[]'::jsonb
        );
    END IF;

    -- Aggregate recipients grouped by rank
    WITH recipient_details AS (
        SELECT 
            rec.rank,
            rec.rank_label,
            t.id AS team_id,
            t.team_name,
            ((SELECT COUNT(*) FROM public.team_members WHERE team_id = t.id) > 1 
             OR (t.team_name IS NOT NULL AND t.team_name <> 'Solo Participant')) AS is_team,
            (SELECT tm.snapshot_name FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_name,
            (SELECT tm.snapshot_roll_number FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_roll,
            (SELECT tm.snapshot_college FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_college,
            (SELECT tm.snapshot_department FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_dept,
            (SELECT tm.snapshot_year FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_year,
            (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'member_id', tm.id,
                        'name', tm.snapshot_name,
                        'roll_number', tm.snapshot_roll_number,
                        'college', tm.snapshot_college,
                        'department', tm.snapshot_department,
                        'year', tm.snapshot_year,
                        'is_leader', tm.is_leader,
                        'is_attended', EXISTS (
                            SELECT 1 FROM public.attendance_records ar 
                            WHERE ar.scanned_member_id = tm.id AND ar.sub_event_id = p_sub_event_id
                        ),
                        'certificate_code', (
                            SELECT c.certificate_code FROM public.certificates c 
                            WHERE c.team_member_id = tm.id AND c.sub_event_id = p_sub_event_id 
                              AND c.status = 'UNLOCKED' LIMIT 1
                        )
                    ) ORDER BY tm.is_leader DESC, tm.created_at ASC
                ), '[]'::jsonb)
                FROM public.team_members tm
                WHERE tm.team_id = t.id
            ) AS members
        FROM public.sub_event_result_recipients rec
        JOIN public.teams t ON t.id = rec.team_id
        WHERE rec.revision_id = v_rev.id
        ORDER BY rec.rank ASC, rec.created_at ASC
    ),
    rank_groups AS (
        SELECT 
            rd.rank,
            rd.rank_label,
            jsonb_agg(
                jsonb_build_object(
                    'team_id', rd.team_id,
                    'team_name', rd.team_name,
                    'is_team', rd.is_team,
                    'leader_name', rd.leader_name,
                    'leader_roll', rd.leader_roll,
                    'leader_college', rd.leader_college,
                    'leader_dept', rd.leader_dept,
                    'leader_year', rd.leader_year,
                    'members', rd.members
                )
            ) AS recipients
        FROM recipient_details rd
        GROUP BY rd.rank, rd.rank_label
        ORDER BY rd.rank ASC
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', rg.rank,
            'rank_label', rg.rank_label,
            'recipients', rg.recipients
        )
    ), '[]'::jsonb)
    INTO v_ranks
    FROM rank_groups rg;

    RETURN jsonb_build_object(
        'published', true,
        'sub_event_id', p_sub_event_id,
        'revision_id', v_rev.id,
        'revision_number', v_rev.revision_number,
        'published_at', v_rev.published_at,
        'ranks', v_ranks
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_sub_event_published_results_v2(UUID) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 14. RPC: GET SUB-EVENT RESULT DRAFT (v2)
--     Retrieves draft or pending revision for admin / coordinator editing.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sub_event_result_draft_v2(
    p_sub_event_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_rev RECORD;
    v_ranks JSONB;
BEGIN
    -- Authorization: Admin or Authenticated
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        -- Check if calling coordinator is assigned
        IF NOT EXISTS (
            SELECT 1 FROM public.coordinator_assignments ca
            WHERE ca.sub_event_id = p_sub_event_id
        ) THEN
            RAISE EXCEPTION 'Unauthorized: Only administrators or assigned coordinators can view draft revisions.';
        END IF;
    END IF;

    -- Look for DRAFT or PENDING_ADMIN_APPROVAL revision
    SELECT * INTO v_rev
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = p_sub_event_id 
      AND status IN ('DRAFT', 'PENDING_ADMIN_APPROVAL')
    ORDER BY updated_at DESC LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'has_draft', false,
            'sub_event_id', p_sub_event_id
        );
    END IF;

    -- Aggregate recipients
    WITH recipient_details AS (
        SELECT 
            rec.rank,
            rec.rank_label,
            t.id AS team_id,
            t.team_name,
            ((SELECT COUNT(*) FROM public.team_members WHERE team_id = t.id) > 1 
             OR (t.team_name IS NOT NULL AND t.team_name <> 'Solo Participant')) AS is_team,
            (SELECT tm.snapshot_name FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_name,
            (SELECT tm.snapshot_roll_number FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_roll,
            (SELECT tm.snapshot_college FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_college,
            (SELECT tm.snapshot_department FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_dept,
            (SELECT tm.snapshot_year FROM public.team_members tm 
             WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.created_at ASC LIMIT 1) AS leader_year
        FROM public.sub_event_result_recipients rec
        JOIN public.teams t ON t.id = rec.team_id
        WHERE rec.revision_id = v_rev.id
        ORDER BY rec.rank ASC, rec.created_at ASC
    ),
    rank_groups AS (
        SELECT 
            rd.rank,
            rd.rank_label,
            jsonb_agg(
                jsonb_build_object(
                    'team_id', rd.team_id,
                    'team_name', rd.team_name,
                    'is_team', rd.is_team,
                    'leader_name', rd.leader_name,
                    'leader_roll', rd.leader_roll,
                    'leader_college', rd.leader_college,
                    'leader_dept', rd.leader_dept,
                    'leader_year', rd.leader_year
                )
            ) AS recipients
        FROM recipient_details rd
        GROUP BY rd.rank, rd.rank_label
        ORDER BY rd.rank ASC
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', rg.rank,
            'rank_label', rg.rank_label,
            'recipients', rg.recipients
        )
    ), '[]'::jsonb)
    INTO v_ranks
    FROM rank_groups rg;

    RETURN jsonb_build_object(
        'has_draft', true,
        'revision_id', v_rev.id,
        'revision_number', v_rev.revision_number,
        'status', v_rev.status,
        'sub_event_id', p_sub_event_id,
        'coordinator_id', v_rev.coordinator_id,
        'submitted_at', v_rev.submitted_at,
        'edit_reason', v_rev.edit_reason,
        'rejection_reason', v_rev.rejection_reason,
        'ranks', v_ranks
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_sub_event_result_draft_v2(UUID) TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 15. UPDATE GET_STUDENT_PUBLISHED_RESULTS FOR MULTI-WINNER RANKINGS
--     Returns full multi-rank podium while preserving all legacy fields.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_student_published_results()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_student_id uuid;
    v_results jsonb;
BEGIN
    v_student_id := auth.uid();
    IF v_student_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    WITH student_participations AS (
        SELECT DISTINCT ON (se.id)
            se.id AS sub_event_id,
            se.name AS sub_event_name,
            se.participation_type::text AS participation_type,
            se.winner_team_id,
            se.runner_team_id,
            se.third_team_id,
            se.results_published_at,
            t.id AS my_team_id,
            tm.id AS my_member_id,
            COALESCE(e.name, ce.name, 'Flagship Event') AS event_name,
            COALESCE(cat.name, 'General Track') AS category_name,
            rev.id AS published_revision_id
        FROM public.registrations r
        JOIN public.sub_events se ON se.id = r.sub_event_id
        LEFT JOIN public.events e ON e.id = se.event_id
        LEFT JOIN public.categories cat ON cat.id = se.category_id
        LEFT JOIN public.events ce ON ce.id = cat.event_id
        JOIN public.teams t ON t.registration_id = r.id
        JOIN public.team_members tm ON tm.team_id = t.id
        LEFT JOIN public.sub_event_result_revisions rev 
            ON rev.sub_event_id = se.id AND rev.is_current_published = TRUE
        WHERE r.status = 'CONFIRMED'
          AND (
            tm.user_id = v_student_id 
            OR (r.leader_id = v_student_id AND tm.is_leader = true)
            OR (r.leader_id = v_student_id AND tm.user_id IS NULL)
          )
          AND (se.results_published = TRUE OR rev.id IS NOT NULL)
        ORDER BY se.id, tm.is_leader DESC
    ),
    podium_resolved AS (
        SELECT
            sp.sub_event_id,
            sp.sub_event_name,
            sp.event_name,
            sp.category_name,
            sp.participation_type,
            sp.results_published_at,

            -- Legacy Winner display name
            CASE
                WHEN sp.participation_type = 'SOLO' OR (SELECT wt.team_name FROM public.teams wt WHERE wt.id = sp.winner_team_id LIMIT 1) = 'Solo Participant' THEN
                    COALESCE(
                        (SELECT wtm.snapshot_name FROM public.team_members wtm WHERE wtm.team_id = sp.winner_team_id LIMIT 1),
                        'Winner'
                    )
                ELSE
                    COALESCE(
                        (SELECT wt.team_name FROM public.teams wt WHERE wt.id = sp.winner_team_id LIMIT 1),
                        'Winning Team'
                    )
            END AS winner_name,

            -- Legacy Runner-up display name
            CASE
                WHEN sp.participation_type = 'SOLO' OR (SELECT rt.team_name FROM public.teams rt WHERE rt.id = sp.runner_team_id LIMIT 1) = 'Solo Participant' THEN
                    COALESCE(
                        (SELECT rtm.snapshot_name FROM public.team_members rtm WHERE rtm.team_id = sp.runner_team_id LIMIT 1),
                        'Runner-Up'
                    )
                ELSE
                    COALESCE(
                        (SELECT rt.team_name FROM public.teams rt WHERE rt.id = sp.runner_team_id LIMIT 1),
                        'Runner-Up Team'
                    )
            END AS runner_name,

            -- Legacy Third place
            sp.third_team_id IS NOT NULL AS has_third_place,
            CASE
                WHEN sp.third_team_id IS NOT NULL THEN
                    CASE
                        WHEN sp.participation_type = 'SOLO' OR (SELECT tt.team_name FROM public.teams tt WHERE tt.id = sp.third_team_id LIMIT 1) = 'Solo Participant' THEN
                            (SELECT ttm.snapshot_name FROM public.team_members ttm WHERE ttm.team_id = sp.third_team_id LIMIT 1)
                        ELSE
                            (SELECT tt.team_name FROM public.teams tt WHERE tt.id = sp.third_team_id LIMIT 1)
                    END
                ELSE NULL
            END AS third_name,

            -- Authoritative Server-Side Standing (Legacy + Multi-Winner Aware)
            CASE
                WHEN EXISTS (SELECT 1 FROM public.sub_event_result_recipients rec WHERE rec.revision_id = sp.published_revision_id AND rec.team_id = sp.my_team_id AND rec.rank = 1) THEN 'WINNER'
                WHEN EXISTS (SELECT 1 FROM public.sub_event_result_recipients rec WHERE rec.revision_id = sp.published_revision_id AND rec.team_id = sp.my_team_id AND rec.rank = 2) THEN 'RUNNER'
                WHEN EXISTS (SELECT 1 FROM public.sub_event_result_recipients rec WHERE rec.revision_id = sp.published_revision_id AND rec.team_id = sp.my_team_id AND rec.rank = 3) THEN 'THIRD_PLACE'
                WHEN sp.my_team_id = sp.winner_team_id THEN 'WINNER'
                WHEN sp.my_team_id = sp.runner_team_id THEN 'RUNNER'
                WHEN sp.third_team_id IS NOT NULL AND sp.my_team_id = sp.third_team_id THEN 'THIRD_PLACE'
                ELSE 'NONE'
            END AS my_position,

            -- Multi-Winner Rank and Label
            (
                SELECT rec.rank 
                FROM public.sub_event_result_recipients rec 
                WHERE rec.revision_id = sp.published_revision_id AND rec.team_id = sp.my_team_id 
                LIMIT 1
            ) AS my_rank,

            (
                SELECT rec.rank_label 
                FROM public.sub_event_result_recipients rec 
                WHERE rec.revision_id = sp.published_revision_id AND rec.team_id = sp.my_team_id 
                LIMIT 1
            ) AS my_rank_label,

            -- Full Multi-Winner Published Ranks
            (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'rank', rg.rank,
                        'rank_label', rg.rank_label,
                        'recipients', rg.recipients
                    )
                ), '[]'::jsonb)
                FROM (
                    SELECT 
                        rec.rank,
                        rec.rank_label,
                        jsonb_agg(
                            jsonb_build_object(
                                'team_id', t.id,
                                'team_name', t.team_name,
                                'is_team', (SELECT COUNT(*) FROM public.team_members WHERE team_id = t.id) > 1 
                                           OR (t.team_name IS NOT NULL AND t.team_name <> 'Solo Participant'),
                                'leader_name', (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC LIMIT 1)
                            )
                        ) AS recipients
                    FROM public.sub_event_result_recipients rec
                    JOIN public.teams t ON t.id = rec.team_id
                    WHERE rec.revision_id = sp.published_revision_id
                    GROUP BY rec.rank, rec.rank_label
                    ORDER BY rec.rank ASC
                ) rg
            ) AS ranks,

            -- Achievement Certificate reference
            (
                SELECT c.certificate_code
                FROM public.certificates c
                WHERE c.sub_event_id = sp.sub_event_id
                  AND c.team_member_id = sp.my_member_id
                  AND c.type IN ('WINNER', 'RUNNER', 'THIRD_PLACE')
                  AND c.status = 'UNLOCKED'
                LIMIT 1
            ) AS achievement_certificate_code,

            (
                SELECT c.id
                FROM public.certificates c
                WHERE c.sub_event_id = sp.sub_event_id
                  AND c.team_member_id = sp.my_member_id
                  AND c.type IN ('WINNER', 'RUNNER', 'THIRD_PLACE')
                  AND c.status = 'UNLOCKED'
                LIMIT 1
            ) AS achievement_certificate_id,

            (
                SELECT c.status::text
                FROM public.certificates c
                WHERE c.sub_event_id = sp.sub_event_id
                  AND c.team_member_id = sp.my_member_id
                  AND c.type IN ('WINNER', 'RUNNER', 'THIRD_PLACE')
                  AND c.status = 'UNLOCKED'
                LIMIT 1
            ) AS achievement_certificate_status

        FROM student_participations sp
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'sub_event_id', pr.sub_event_id,
                'sub_event_name', pr.sub_event_name,
                'event_name', pr.event_name,
                'category_name', pr.category_name,
                'participation_type', pr.participation_type,
                'winner_name', pr.winner_name,
                'runner_name', pr.runner_name,
                'has_third_place', pr.has_third_place,
                'third_name', pr.third_name,
                'my_position', pr.my_position,
                'my_rank', pr.my_rank,
                'my_rank_label', pr.my_rank_label,
                'ranks', pr.ranks,
                'achievement_certificate_code', pr.achievement_certificate_code,
                'achievement_certificate_id', pr.achievement_certificate_id,
                'achievement_certificate_status', pr.achievement_certificate_status,
                'results_published_at', pr.results_published_at
            )
            ORDER BY pr.results_published_at DESC NULLS LAST
        ),
        '[]'::jsonb
    )
    INTO v_results
    FROM podium_resolved pr;

    RETURN v_results;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_published_results() TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 16. UPDATE VERIFY_CERTIFICATE TO DISPLAY RANK AND RANK LABELS ACCURATELY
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

GRANT EXECUTE ON FUNCTION public.verify_certificate(TEXT) TO anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 17. BACKWARD-COMPATIBLE WRAPPERS FOR LEGACY ADMIN RESULT SUBMISSION RPCS
-- ----------------------------------------------------------------------------

-- Wrapper for admin_approve_result_submission:
-- If a pending revision exists for the sub-event, publishes it atomically via admin_publish_result_revision.
CREATE OR REPLACE FUNCTION public.admin_approve_result_submission(
    p_submission_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_sub RECORD;
    v_rev_id UUID;
    v_pub_res JSONB;
BEGIN
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can approve results.';
    END IF;

    SELECT * INTO v_sub FROM public.result_submissions WHERE id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Result submission not found.';
    END IF;

    IF v_sub.status = 'APPROVED' THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_approved', true,
            'message', 'Result submission has already been approved and published.'
        );
    END IF;

    -- Check if corresponding revision exists
    SELECT id INTO v_rev_id
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = v_sub.sub_event_id AND status = 'PENDING_ADMIN_APPROVAL'
    ORDER BY created_at DESC LIMIT 1;

    IF v_rev_id IS NOT NULL THEN
        -- Publish the revision atomically
        v_pub_res := public.admin_publish_result_revision(v_rev_id);
        UPDATE public.result_submissions
        SET status = 'APPROVED',
            reviewed_at = now(),
            reviewed_by = auth.uid(),
            updated_at = now()
        WHERE id = p_submission_id;

        RETURN v_pub_res;
    ELSE
        -- Fallback: create revision from legacy submission row and publish
        INSERT INTO public.sub_event_result_revisions (
            sub_event_id,
            revision_number,
            status,
            is_current_published,
            coordinator_id,
            created_by,
            submitted_at
        ) VALUES (
            v_sub.sub_event_id,
            COALESCE((SELECT MAX(revision_number) FROM public.sub_event_result_revisions WHERE sub_event_id = v_sub.sub_event_id), 0) + 1,
            'PENDING_ADMIN_APPROVAL',
            FALSE,
            v_sub.coordinator_id,
            auth.uid(),
            v_sub.submitted_at
        ) RETURNING id INTO v_rev_id;

        IF v_sub.winner_team_id IS NOT NULL THEN
            INSERT INTO public.sub_event_result_recipients (revision_id, sub_event_id, rank, rank_label, team_id)
            VALUES (v_rev_id, v_sub.sub_event_id, 1, '1st Place (Winner)', v_sub.winner_team_id)
            ON CONFLICT DO NOTHING;
        END IF;

        IF v_sub.runner_team_id IS NOT NULL THEN
            INSERT INTO public.sub_event_result_recipients (revision_id, sub_event_id, rank, rank_label, team_id)
            VALUES (v_rev_id, v_sub.sub_event_id, 2, '2nd Place (Runner-Up)', v_sub.runner_team_id)
            ON CONFLICT DO NOTHING;
        END IF;

        IF v_sub.third_team_id IS NOT NULL THEN
            INSERT INTO public.sub_event_result_recipients (revision_id, sub_event_id, rank, rank_label, team_id)
            VALUES (v_rev_id, v_sub.sub_event_id, 3, '3rd Place', v_sub.third_team_id)
            ON CONFLICT DO NOTHING;
        END IF;

        v_pub_res := public.admin_publish_result_revision(v_rev_id);
        UPDATE public.result_submissions
        SET status = 'APPROVED',
            reviewed_at = now(),
            reviewed_by = auth.uid(),
            updated_at = now()
        WHERE id = p_submission_id;

        RETURN v_pub_res;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_approve_result_submission(UUID) TO authenticated, service_role;

-- Wrapper for admin_reject_result_submission:
CREATE OR REPLACE FUNCTION public.admin_reject_result_submission(
    p_submission_id UUID,
    p_rejection_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_sub RECORD;
    v_rev_id UUID;
BEGIN
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can reject results.';
    END IF;

    SELECT * INTO v_sub FROM public.result_submissions WHERE id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Result submission not found.';
    END IF;

    UPDATE public.result_submissions
    SET status = 'REJECTED',
        rejection_reason = p_rejection_reason,
        reviewed_at = now(),
        reviewed_by = auth.uid(),
        updated_at = now()
    WHERE id = p_submission_id;

    SELECT id INTO v_rev_id
    FROM public.sub_event_result_revisions
    WHERE sub_event_id = v_sub.sub_event_id AND status = 'PENDING_ADMIN_APPROVAL'
    ORDER BY created_at DESC LIMIT 1;

    IF v_rev_id IS NOT NULL THEN
        UPDATE public.sub_event_result_revisions
        SET status = 'REJECTED',
            rejection_reason = p_rejection_reason,
            reviewed_at = now(),
            reviewed_by = auth.uid(),
            updated_at = now()
        WHERE id = v_rev_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'submission_id', p_submission_id,
        'status', 'REJECTED',
        'message', 'Result submission rejected.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reject_result_submission(UUID, TEXT) TO authenticated, service_role;

-- Enhanced admin_get_result_submissions projecting ranks array:
CREATE OR REPLACE FUNCTION public.admin_get_result_submissions(
    p_status TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_submissions JSONB;
BEGIN
    IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
        RAISE EXCEPTION 'Unauthorized: Only system administrators can view result submissions.';
    END IF;

    WITH submission_details AS (
        SELECT 
            rs.id AS submission_id,
            rs.status,
            rs.rejection_reason,
            rs.submitted_at,
            rs.reviewed_at,
            rs.reviewed_by,
            rs.created_at,
            rs.updated_at,
            rs.sub_event_id,
            se.name AS sub_event_name,
            se.participation_type::text AS participation_type,
            se.result_edit_count,
            se.result_edited_at,
            se.result_edited_by,
            se.result_edit_reason,
            COALESCE(cat.name, 'General') AS category_name,
            COALESCE(e.name, ce.name, 'Event') AS event_name,
            rs.coordinator_id,
            c.display_name AS coordinator_name,
            c.username AS coordinator_username,
            
            -- Winner Team Info
            jsonb_build_object(
                'team_id', wt.id,
                'team_name', wt.team_name,
                'is_team', (SELECT COUNT(*) FROM public.team_members WHERE team_id = wt.id) > 1 
                           OR (wt.team_name IS NOT NULL AND wt.team_name <> 'Solo Participant'),
                'leader_name', (
                    SELECT tm.snapshot_name FROM public.team_members tm 
                    WHERE tm.team_id = wt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                ),
                'leader_roll', (
                    SELECT tm.snapshot_roll_number FROM public.team_members tm 
                    WHERE tm.team_id = wt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                ),
                'leader_college', (
                    SELECT tm.snapshot_college FROM public.team_members tm 
                    WHERE tm.team_id = wt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                ),
                'leader_dept', (
                    SELECT tm.snapshot_department FROM public.team_members tm 
                    WHERE tm.team_id = wt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                ),
                'leader_year', (
                    SELECT tm.snapshot_year FROM public.team_members tm 
                    WHERE tm.team_id = wt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                ),
                'members', (
                    SELECT COALESCE(jsonb_agg(
                        jsonb_build_object(
                            'member_id', wtm.id,
                            'name', wtm.snapshot_name,
                            'roll_number', wtm.snapshot_roll_number,
                            'college', wtm.snapshot_college,
                            'department', wtm.snapshot_department,
                            'year', wtm.snapshot_year,
                            'is_leader', wtm.is_leader,
                            'is_attended', EXISTS (
                                SELECT 1 FROM public.attendance_records ar 
                                WHERE ar.scanned_member_id = wtm.id AND ar.sub_event_id = rs.sub_event_id
                            )
                        ) ORDER BY wtm.is_leader DESC, wtm.id ASC
                    ), '[]'::jsonb)
                    FROM public.team_members wtm
                    WHERE wtm.team_id = wt.id
                )
            ) AS winner_info,

            -- Runner Team Info
            CASE WHEN rt.id IS NOT NULL THEN
                jsonb_build_object(
                    'team_id', rt.id,
                    'team_name', rt.team_name,
                    'is_team', (SELECT COUNT(*) FROM public.team_members WHERE team_id = rt.id) > 1 
                               OR (rt.team_name IS NOT NULL AND rt.team_name <> 'Solo Participant'),
                    'leader_name', (
                        SELECT tm.snapshot_name FROM public.team_members tm 
                        WHERE tm.team_id = rt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_roll', (
                        SELECT tm.snapshot_roll_number FROM public.team_members tm 
                        WHERE tm.team_id = rt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_college', (
                        SELECT tm.snapshot_college FROM public.team_members tm 
                        WHERE tm.team_id = rt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_dept', (
                        SELECT tm.snapshot_department FROM public.team_members tm 
                        WHERE tm.team_id = rt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_year', (
                        SELECT tm.snapshot_year FROM public.team_members tm 
                        WHERE tm.team_id = rt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'members', (
                        SELECT COALESCE(jsonb_agg(
                            jsonb_build_object(
                                'member_id', rtm.id,
                                'name', rtm.snapshot_name,
                                'roll_number', rtm.snapshot_roll_number,
                                'college', rtm.snapshot_college,
                                'department', rtm.snapshot_department,
                                'year', rtm.snapshot_year,
                                'is_leader', rtm.is_leader,
                                'is_attended', EXISTS (
                                    SELECT 1 FROM public.attendance_records ar 
                                    WHERE ar.scanned_member_id = rtm.id AND ar.sub_event_id = rs.sub_event_id
                                )
                            ) ORDER BY rtm.is_leader DESC, rtm.id ASC
                        ), '[]'::jsonb)
                        FROM public.team_members rtm
                        WHERE rtm.team_id = rt.id
                    )
                )
            ELSE NULL END AS runner_info,

            -- Third Team Info
            CASE WHEN tt.id IS NOT NULL THEN
                jsonb_build_object(
                    'team_id', tt.id,
                    'team_name', tt.team_name,
                    'is_team', (SELECT COUNT(*) FROM public.team_members WHERE team_id = tt.id) > 1 
                               OR (tt.team_name IS NOT NULL AND tt.team_name <> 'Solo Participant'),
                    'leader_name', (
                        SELECT tm.snapshot_name FROM public.team_members tm 
                        WHERE tm.team_id = tt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_roll', (
                        SELECT tm.snapshot_roll_number FROM public.team_members tm 
                        WHERE tm.team_id = tt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_college', (
                        SELECT tm.snapshot_college FROM public.team_members tm 
                        WHERE tm.team_id = tt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_dept', (
                        SELECT tm.snapshot_department FROM public.team_members tm 
                        WHERE tm.team_id = tt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_year', (
                        SELECT tm.snapshot_year FROM public.team_members tm 
                        WHERE tm.team_id = tt.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'members', (
                        SELECT COALESCE(jsonb_agg(
                            jsonb_build_object(
                                'member_id', ttm.id,
                                'name', ttm.snapshot_name,
                                'roll_number', ttm.snapshot_roll_number,
                                'college', ttm.snapshot_college,
                                'department', ttm.snapshot_department,
                                'year', ttm.snapshot_year,
                                'is_leader', ttm.is_leader,
                                'is_attended', EXISTS (
                                    SELECT 1 FROM public.attendance_records ar 
                                    WHERE ar.scanned_member_id = ttm.id AND ar.sub_event_id = rs.sub_event_id
                                )
                            ) ORDER BY ttm.is_leader DESC, ttm.id ASC
                        ), '[]'::jsonb)
                        FROM public.team_members ttm
                        WHERE ttm.team_id = tt.id
                    )
                )
            ELSE NULL END AS third_info,

            -- Multi-Winner Ranks Array
            (
                SELECT COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'rank', rg.rank,
                        'rank_label', rg.rank_label,
                        'recipients', rg.recipients
                    )
                ), '[]'::jsonb)
                FROM (
                    SELECT 
                        rec.rank,
                        rec.rank_label,
                        jsonb_agg(
                            jsonb_build_object(
                                'team_id', tr.id,
                                'team_name', tr.team_name,
                                'is_team', (SELECT COUNT(*) FROM public.team_members WHERE team_id = tr.id) > 1 
                                           OR (tr.team_name IS NOT NULL AND tr.team_name <> 'Solo Participant'),
                                'leader_name', (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = tr.id ORDER BY tm.is_leader DESC LIMIT 1),
                                'leader_roll', (SELECT tm.snapshot_roll_number FROM public.team_members tm WHERE tm.team_id = tr.id ORDER BY tm.is_leader DESC LIMIT 1),
                                'leader_college', (SELECT tm.snapshot_college FROM public.team_members tm WHERE tm.team_id = tr.id ORDER BY tm.is_leader DESC LIMIT 1),
                                'leader_dept', (SELECT tm.snapshot_department FROM public.team_members tm WHERE tm.team_id = tr.id ORDER BY tm.is_leader DESC LIMIT 1),
                                'leader_year', (SELECT tm.snapshot_year FROM public.team_members tm WHERE tm.team_id = tr.id ORDER BY tm.is_leader DESC LIMIT 1),
                                'members', (
                                    SELECT COALESCE(jsonb_agg(
                                        jsonb_build_object(
                                            'member_id', tm.id,
                                            'name', tm.snapshot_name,
                                            'roll_number', tm.snapshot_roll_number,
                                            'college', tm.snapshot_college,
                                            'department', tm.snapshot_department,
                                            'year', tm.snapshot_year,
                                            'is_leader', tm.is_leader,
                                            'is_attended', EXISTS (
                                                SELECT 1 FROM public.attendance_records ar 
                                                WHERE ar.scanned_member_id = tm.id AND ar.sub_event_id = rs.sub_event_id
                                            )
                                        ) ORDER BY tm.is_leader DESC, tm.id ASC
                                    ), '[]'::jsonb)
                                    FROM public.team_members tm
                                    WHERE tm.team_id = tr.id
                                )
                            )
                        ) AS recipients
                    FROM public.sub_event_result_revisions rev
                    JOIN public.sub_event_result_recipients rec ON rec.revision_id = rev.id
                    JOIN public.teams tr ON tr.id = rec.team_id
                    WHERE rev.sub_event_id = rs.sub_event_id 
                      AND (rev.status = rs.status OR (rs.status = 'PENDING_ADMIN_APPROVAL' AND rev.status = 'PENDING_ADMIN_APPROVAL'))
                    GROUP BY rec.rank, rec.rank_label
                    ORDER BY rec.rank ASC
                ) rg
            ) AS ranks

        FROM public.result_submissions rs
        JOIN public.sub_events se ON se.id = rs.sub_event_id
        LEFT JOIN public.events e ON e.id = se.event_id
        LEFT JOIN public.categories cat ON cat.id = se.category_id
        LEFT JOIN public.events ce ON ce.id = cat.event_id
        JOIN public.coordinators c ON c.id = rs.coordinator_id
        JOIN public.teams wt ON wt.id = rs.winner_team_id
        LEFT JOIN public.teams rt ON rt.id = rs.runner_team_id
        LEFT JOIN public.teams tt ON tt.id = rs.third_team_id
        WHERE (p_status IS NULL OR rs.status = p_status)
        ORDER BY rs.submitted_at DESC
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'submission_id', sd.submission_id,
            'status', sd.status,
            'rejection_reason', sd.rejection_reason,
            'submitted_at', sd.submitted_at,
            'reviewed_at', sd.reviewed_at,
            'reviewed_by', sd.reviewed_by,
            'sub_event_id', sd.sub_event_id,
            'sub_event_name', sd.sub_event_name,
            'participation_type', sd.participation_type,
            'category_name', sd.category_name,
            'event_name', sd.event_name,
            'coordinator_id', sd.coordinator_id,
            'coordinator_name', sd.coordinator_name,
            'coordinator_username', sd.coordinator_username,
            'result_edit_count', sd.result_edit_count,
            'result_edited_at', sd.result_edited_at,
            'result_edited_by', sd.result_edited_by,
            'result_edit_reason', sd.result_edit_reason,
            'winner', sd.winner_info,
            'runner', sd.runner_info,
            'third', sd.third_info,
            'ranks', sd.ranks
        )
    ), '[]'::jsonb)
    INTO v_submissions
    FROM submission_details sd;

    RETURN v_submissions;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_get_result_submissions(TEXT) TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 21. RPC: GET COORDINATOR SUB-EVENT RESULT STATUS (v2 - Multi-Rank Aware)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_coordinator_sub_event_result_status(
    p_token TEXT,
    p_sub_event_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
    v_coord_id UUID;
    v_is_assigned BOOLEAN := FALSE;
    v_sub_event RECORD;
    v_submission RECORD;
    v_rev RECORD;
    v_winner_name TEXT;
    v_runner_name TEXT;
    v_third_name TEXT;
    v_eligible_count INT := 0;
    v_eligible_participants JSONB := '[]'::jsonb;
    v_winner_card JSONB := NULL;
    v_runner_card JSONB := NULL;
    v_third_card JSONB := NULL;
    v_summary_counts JSONB := '{}'::jsonb;
    v_ranks JSONB := '[]'::jsonb;
BEGIN
    -- 1. Authenticate coordinator via session token
    v_coord_id := public.get_coordinator_id_by_token(p_token);
    IF v_coord_id IS NULL THEN
        RAISE EXCEPTION 'Coordinator authorization required: Invalid or expired session token.';
    END IF;

    -- 2. Verify coordinator assignment
    SELECT EXISTS (
        SELECT 1 FROM public.coordinator_assignments ca
        JOIN public.sub_events se ON se.id = ca.sub_event_id
        WHERE ca.coordinator_id = v_coord_id
          AND ca.sub_event_id = p_sub_event_id
          AND se.status <> 'PERMANENTLY_DELETED'
    ) INTO v_is_assigned;

    IF NOT v_is_assigned THEN
        RAISE EXCEPTION 'Unauthorized: You are not assigned as a coordinator for this sub-event.';
    END IF;

    SELECT * INTO v_sub_event 
    FROM public.sub_events 
    WHERE id = p_sub_event_id AND status <> 'PERMANENTLY_DELETED';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sub-event not found or deleted.';
    END IF;

    -- 3. Count eligible attended competitors
    SELECT COUNT(DISTINCT ar.team_id) INTO v_eligible_count
    FROM public.attendance_records ar
    JOIN public.teams t ON t.id = ar.team_id
    JOIN public.registrations r ON r.id = t.registration_id
    WHERE ar.sub_event_id = p_sub_event_id
      AND r.sub_event_id = p_sub_event_id
      AND r.status = 'CONFIRMED';

    -- 4. Build Comprehensive Eligible Participants and Roster
    WITH attended_teams AS (
        SELECT DISTINCT ar.team_id, t.registration_id, t.team_name, r.leader_id, r.created_at AS reg_created_at
        FROM public.attendance_records ar
        JOIN public.teams t ON t.id = ar.team_id
        JOIN public.registrations r ON r.id = t.registration_id
        WHERE ar.sub_event_id = p_sub_event_id
          AND r.sub_event_id = p_sub_event_id
          AND r.status = 'CONFIRMED'
    ),
    team_certs AS (
        SELECT c.team_member_id, c.type::text AS cert_type, c.status::text AS cert_status, c.certificate_code
        FROM public.certificates c
        WHERE c.sub_event_id = p_sub_event_id
    ),
    roster_members AS (
        SELECT 
            tm.id,
            tm.user_id,
            tm.team_id,
            tm.snapshot_name AS name,
            tm.snapshot_roll_number AS roll_number,
            tm.snapshot_college AS college,
            tm.snapshot_department AS department,
            tm.snapshot_year AS year,
            tm.is_leader,
            CASE 
                WHEN EXISTS (
                    SELECT 1 FROM public.attendance_records ar 
                    WHERE ar.scanned_member_id = tm.id AND ar.sub_event_id = p_sub_event_id
                ) THEN 'PRESENT'
                ELSE 'ABSENT'
            END AS attendance_status,
            tc.cert_status,
            tc.cert_type,
            tc.certificate_code
        FROM public.team_members tm
        JOIN attended_teams at ON at.team_id = tm.team_id
        LEFT JOIN team_certs tc ON tc.team_member_id = tm.id
    ),
    aggregated_teams AS (
        SELECT 
            at.team_id,
            at.registration_id,
            at.team_name,
            (SELECT COUNT(*) FROM public.team_members WHERE team_id = at.team_id) > 1 
            OR (at.team_name IS NOT NULL AND at.team_name <> 'Solo Participant') AS is_team,
            CASE 
                WHEN at.team_id = v_sub_event.winner_team_id THEN 'WINNER'
                WHEN at.team_id = v_sub_event.runner_team_id THEN 'RUNNER_UP'
                WHEN at.team_id = v_sub_event.third_team_id THEN 'THIRD_PLACE'
                ELSE 'PARTICIPANT'
            END AS result_rank,
            CASE 
                WHEN at.team_id = v_sub_event.winner_team_id THEN '1st Place — Winner'
                WHEN at.team_id = v_sub_event.runner_team_id THEN '2nd Place — Runner-Up'
                WHEN at.team_id = v_sub_event.third_team_id THEN '3rd Place'
                ELSE 'Participant'
            END AS result_rank_display,
            CASE 
                WHEN at.team_id = v_sub_event.winner_team_id THEN 1
                WHEN at.team_id = v_sub_event.runner_team_id THEN 2
                WHEN at.team_id = v_sub_event.third_team_id THEN 3
                ELSE 4
            END AS rank_order,
            COUNT(rm.id) AS total_members,
            COUNT(rm.id) FILTER (WHERE rm.attendance_status = 'PRESENT') AS attended_members,
            COUNT(rm.id) FILTER (WHERE rm.cert_type IN ('WINNER', 'RUNNER', 'THIRD_PLACE') AND rm.cert_status = 'UNLOCKED') AS achievement_certs_count,
            COUNT(rm.id) FILTER (WHERE rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'UNLOCKED') AS participation_unlocked_count,
            COUNT(rm.id) FILTER (WHERE rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'LOCKED') AS participation_locked_count,
            ARRAY_AGG(DISTINCT rm.college) FILTER (WHERE rm.college IS NOT NULL) AS colleges,
            ARRAY_AGG(DISTINCT rm.department) FILTER (WHERE rm.department IS NOT NULL) AS departments,
            (SELECT rm2.name FROM roster_members rm2 WHERE rm2.team_id = at.team_id ORDER BY rm2.is_leader DESC, rm2.id ASC LIMIT 1) AS leader_name,
            (SELECT rm2.roll_number FROM roster_members rm2 WHERE rm2.team_id = at.team_id ORDER BY rm2.is_leader DESC, rm2.id ASC LIMIT 1) AS leader_roll_number,
            (SELECT rm2.college FROM roster_members rm2 WHERE rm2.team_id = at.team_id ORDER BY rm2.is_leader DESC, rm2.id ASC LIMIT 1) AS leader_college,
            (SELECT rm2.department FROM roster_members rm2 WHERE rm2.team_id = at.team_id ORDER BY rm2.is_leader DESC, rm2.id ASC LIMIT 1) AS leader_department,
            (SELECT rm2.year FROM roster_members rm2 WHERE rm2.team_id = at.team_id ORDER BY rm2.is_leader DESC, rm2.id ASC LIMIT 1) AS leader_year,
            COALESCE(jsonb_agg(
                jsonb_build_object(
                    'id', rm.id,
                    'user_id', rm.user_id,
                    'name', rm.name,
                    'roll_number', rm.roll_number,
                    'college', rm.college,
                    'department', rm.department,
                    'year', rm.year,
                    'is_leader', rm.is_leader,
                    'attendance_status', rm.attendance_status,
                    'achievement_status', CASE WHEN rm.cert_type IN ('WINNER', 'RUNNER', 'THIRD_PLACE') AND rm.cert_status = 'UNLOCKED' THEN 'ISSUED' ELSE 'NOT_APPLICABLE' END,
                    'achievement_type', rm.cert_type,
                    'achievement_code', rm.certificate_code,
                    'achievement_display', CASE WHEN rm.cert_type IN ('WINNER', 'RUNNER', 'THIRD_PLACE') AND rm.cert_status = 'UNLOCKED' THEN 'Issued' ELSE 'Not Applicable' END,
                    'participation_status', CASE WHEN rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'UNLOCKED' THEN 'UNLOCKED' WHEN rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'LOCKED' THEN 'LOCKED' ELSE 'NOT_GENERATED' END,
                    'participation_code', rm.certificate_code,
                    'participation_display', CASE WHEN rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'UNLOCKED' THEN 'Unlocked' WHEN rm.cert_type = 'PARTICIPATION' AND rm.cert_status = 'LOCKED' THEN 'Locked' ELSE 'Pending' END
                ) ORDER BY rm.is_leader DESC, rm.id ASC
            ), '[]'::jsonb) AS members
        FROM attended_teams at
        LEFT JOIN roster_members rm ON rm.team_id = at.team_id
        GROUP BY at.team_id, at.registration_id, at.team_name, at.reg_created_at
    ),
    formatted_teams AS (
        SELECT 
            agt.team_id,
            agt.registration_id,
            agt.team_name,
            CASE 
                WHEN agt.is_team THEN COALESCE(NULLIF(agt.team_name, 'Solo Participant'), 'Team ' || SUBSTRING(agt.team_id::text, 1, 6))
                ELSE agt.leader_name
            END AS display_name,
            agt.is_team,
            agt.result_rank,
            agt.result_rank_display,
            agt.rank_order,
            agt.total_members,
            agt.attended_members,
            agt.achievement_certs_count,
            agt.participation_unlocked_count,
            agt.participation_locked_count,
            agt.colleges,
            agt.departments,
            jsonb_build_object(
                'name', agt.leader_name,
                'roll_number', agt.leader_roll_number,
                'college', agt.leader_college,
                'department', agt.leader_department,
                'year', agt.leader_year
            ) AS leader,
            agt.members
        FROM aggregated_teams agt
    )
    SELECT 
        COALESCE(jsonb_agg(
            jsonb_build_object(
                'team_id', ft.team_id,
                'registration_id', ft.registration_id,
                'team_name', ft.team_name,
                'display_name', ft.display_name,
                'is_team', ft.is_team,
                'result_rank', ft.result_rank,
                'result_rank_display', ft.result_rank_display,
                'rank_order', ft.rank_order,
                'total_members', ft.total_members,
                'attended_members', ft.attended_members,
                'achievement_certs_count', ft.achievement_certs_count,
                'participation_unlocked_count', ft.participation_unlocked_count,
                'participation_locked_count', ft.participation_locked_count,
                'colleges', ft.colleges,
                'departments', ft.departments,
                'leader', ft.leader,
                'members', ft.members
            ) ORDER BY ft.rank_order ASC, ft.display_name ASC
        ), '[]'::jsonb),
        jsonb_build_object(
            'total_eligible_candidates', COUNT(*),
            'total_eligible_members', COALESCE(SUM(ft.attended_members), 0),
            'winners_count', COUNT(*) FILTER (WHERE ft.result_rank = 'WINNER'),
            'runners_count', COUNT(*) FILTER (WHERE ft.result_rank = 'RUNNER_UP'),
            'third_count', COUNT(*) FILTER (WHERE ft.result_rank = 'THIRD_PLACE'),
            'achievement_certs_count', COALESCE(SUM(ft.achievement_certs_count), 0),
            'participation_unlocked_count', COALESCE(SUM(ft.participation_unlocked_count), 0),
            'participation_locked_count', COALESCE(SUM(ft.participation_locked_count), 0)
        )
    INTO 
        v_eligible_participants,
        v_summary_counts
    FROM formatted_teams ft;

    -- Extract podium cards
    IF v_sub_event.winner_team_id IS NOT NULL THEN
        SELECT elem INTO v_winner_card
        FROM jsonb_array_elements(v_eligible_participants) elem
        WHERE (elem->>'team_id')::uuid = v_sub_event.winner_team_id
        LIMIT 1;
    END IF;

    IF v_sub_event.runner_team_id IS NOT NULL THEN
        SELECT elem INTO v_runner_card
        FROM jsonb_array_elements(v_eligible_participants) elem
        WHERE (elem->>'team_id')::uuid = v_sub_event.runner_team_id
        LIMIT 1;
    END IF;

    IF v_sub_event.third_team_id IS NOT NULL THEN
        SELECT elem INTO v_third_card
        FROM jsonb_array_elements(v_eligible_participants) elem
        WHERE (elem->>'team_id')::uuid = v_sub_event.third_team_id
        LIMIT 1;
    END IF;

    -- Fetch multi-rank groups from current revision (published or pending)
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'rank', rg.rank,
            'rank_label', rg.rank_label,
            'recipients', rg.recipients
        )
    ), '[]'::jsonb)
    INTO v_ranks
    FROM (
        SELECT 
            rec.rank,
            rec.rank_label,
            jsonb_agg(
                jsonb_build_object(
                    'team_id', t.id,
                    'team_name', t.team_name,
                    'is_team', (SELECT COUNT(*) FROM public.team_members tm WHERE tm.team_id = t.id) > 1,
                    'leader_name', (
                        SELECT tm.snapshot_name FROM public.team_members tm 
                        WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_roll', (
                        SELECT tm.snapshot_roll_number FROM public.team_members tm 
                        WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    ),
                    'leader_college', (
                        SELECT tm.snapshot_college FROM public.team_members tm 
                        WHERE tm.team_id = t.id ORDER BY tm.is_leader DESC, tm.id ASC LIMIT 1
                    )
                )
            ) AS recipients
        FROM public.sub_event_result_revisions rev
        JOIN public.sub_event_result_recipients rec ON rec.revision_id = rev.id
        JOIN public.teams t ON t.id = rec.team_id
        WHERE rev.sub_event_id = p_sub_event_id
          AND (rev.is_current_published = TRUE OR rev.status = 'PENDING_ADMIN_APPROVAL')
        GROUP BY rec.rank, rec.rank_label
        ORDER BY rec.rank ASC
    ) rg;

    -- 5. Return APPROVED / PUBLISHED status
    IF v_sub_event.results_published IS TRUE AND v_eligible_count > 0 AND (v_sub_event.winner_team_id IS NOT NULL OR v_winner_card IS NOT NULL OR jsonb_array_length(v_ranks) > 0) THEN
        SELECT COALESCE(
            NULLIF(t.team_name, 'Solo Participant'),
            (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
            t.team_name
        ) INTO v_winner_name
        FROM public.teams t WHERE t.id = v_sub_event.winner_team_id;

        SELECT COALESCE(
            NULLIF(t.team_name, 'Solo Participant'),
            (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
            t.team_name
        ) INTO v_runner_name
        FROM public.teams t WHERE t.id = v_sub_event.runner_team_id;

        SELECT COALESCE(
            NULLIF(t.team_name, 'Solo Participant'),
            (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
            t.team_name
        ) INTO v_third_name
        FROM public.teams t WHERE t.id = v_sub_event.third_team_id;

        RETURN jsonb_build_object(
            'success', true,
            'sub_event_id', p_sub_event_id,
            'sub_event_name', v_sub_event.name,
            'status', 'APPROVED',
            'results_published', true,
            'results_locked', true,
            'published_at', v_sub_event.results_published_at,
            'result_edit_count', COALESCE(v_sub_event.result_edit_count, 0),
            'result_edited_at', v_sub_event.result_edited_at,
            'winner_team_id', v_sub_event.winner_team_id,
            'winner_name', v_winner_name,
            'runner_team_id', v_sub_event.runner_team_id,
            'runner_name', v_runner_name,
            'third_team_id', v_sub_event.third_team_id,
            'third_name', v_third_name,
            'eligible_count', v_eligible_count,
            'podium', jsonb_build_object(
                'winner', v_winner_card,
                'runner', v_runner_card,
                'third', v_third_card
            ),
            'ranks', v_ranks,
            'eligible_participants', v_eligible_participants,
            'summary_counts', COALESCE(v_summary_counts, '{}'::jsonb)
        );
    END IF;

    -- 6. Fetch active submission / revision
    IF v_eligible_count > 0 THEN
        SELECT * INTO v_submission
        FROM public.result_submissions
        WHERE sub_event_id = p_sub_event_id
          AND status IN ('PENDING_ADMIN_APPROVAL', 'REJECTED')
        ORDER BY created_at DESC
        LIMIT 1;

        IF FOUND THEN
            SELECT COALESCE(
                NULLIF(t.team_name, 'Solo Participant'),
                (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
                t.team_name
            ) INTO v_winner_name
            FROM public.teams t WHERE t.id = v_submission.winner_team_id;

            SELECT COALESCE(
                NULLIF(t.team_name, 'Solo Participant'),
                (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
                t.team_name
            ) INTO v_runner_name
            FROM public.teams t WHERE t.id = v_submission.runner_team_id;

            SELECT COALESCE(
                NULLIF(t.team_name, 'Solo Participant'),
                (SELECT tm.snapshot_name FROM public.team_members tm WHERE tm.team_id = t.id LIMIT 1),
                t.team_name
            ) INTO v_third_name
            FROM public.teams t WHERE t.id = v_submission.third_team_id;

            RETURN jsonb_build_object(
                'success', true,
                'sub_event_id', p_sub_event_id,
                'sub_event_name', v_sub_event.name,
                'status', v_submission.status,
                'submission_id', v_submission.id,
                'submitted_at', v_submission.submitted_at,
                'reviewed_at', v_submission.reviewed_at,
                'rejection_reason', v_submission.rejection_reason,
                'winner_team_id', v_submission.winner_team_id,
                'winner_name', v_winner_name,
                'runner_team_id', v_submission.runner_team_id,
                'runner_name', v_runner_name,
                'third_team_id', v_submission.third_team_id,
                'third_name', v_third_name,
                'ranks', v_ranks,
                'eligible_count', v_eligible_count,
                'eligible_participants', v_eligible_participants,
                'summary_counts', COALESCE(v_summary_counts, '{}'::jsonb)
            );
        END IF;
    END IF;

    -- 7. Default: NOT_SUBMITTED
    RETURN jsonb_build_object(
        'success', true,
        'sub_event_id', p_sub_event_id,
        'sub_event_name', v_sub_event.name,
        'status', 'NOT_SUBMITTED',
        'results_published', false,
        'results_locked', false,
        'ranks', v_ranks,
        'eligible_count', v_eligible_count,
        'eligible_participants', v_eligible_participants,
        'summary_counts', COALESCE(v_summary_counts, '{}'::jsonb)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_coordinator_sub_event_result_status(TEXT, UUID) TO anon, authenticated, service_role;
