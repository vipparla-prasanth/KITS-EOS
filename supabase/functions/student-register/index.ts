// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { getCorsHeaders } from "../_shared/cors.ts";

declare const Deno: any;

class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

function handleError(error: unknown, corsHeaders: Record<string, string>) {
  const headers = { ...corsHeaders, "Content-Type": "application/json" };
  if (error instanceof HttpError) {
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: error.code, message: error.message }
      }),
      { status: error.statusCode, headers }
    );
  }

  console.error("Server Error:", error);
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." }
    }),
    { status: 500, headers }
  );
}

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
    }

    // 1. Authoritative Identity Forwarding via Student Bearer Token
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Missing authorization header');
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Invalid bearer token');
    }

    // 2. Parse & Validate Payload Envelope
    let body: any;
    try {
      body = await req.json();
    } catch {
      throw new HttpError(400, 'BAD_REQUEST', 'Invalid JSON body');
    }

    const {
      sub_event_id,
      mode = 'SOLO',
      team_name = null,
      team_members = [],
      uploaded_documents = [],
      payment_method = 'UPI',
      payment_reference = null,
    } = body;

    if (!sub_event_id || typeof sub_event_id !== 'string') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'sub_event_id is required');
    }

    if (!['SOLO', 'TEAM'].includes(mode)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'mode must be SOLO or TEAM');
    }

    if (!Array.isArray(team_members) || team_members.length === 0) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'At least one participant is required');
    }

    const emailRegex = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
    const normalizeRoll = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, '').toUpperCase();
    const normalizeCollege = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
    const normalizePhoneDigits = (v: unknown) => String(v ?? '').trim().replace(/[^0-9]/g, '');

    if (mode === 'TEAM') {
      if (team_members.length < 2) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Team registration requires at least 2 members');
      }
      if (!team_name || typeof team_name !== 'string' || !team_name.trim()) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Team name is required for team participation');
      }
    }

    const seenKeys = new Set<string>();
    for (let i = 0; i < team_members.length; i++) {
      const m = team_members[i];
      const isLeader = i === 0;
      const label = isLeader ? 'Team Leader / Participant' : `Team Member ${i + 1}`;
      const name = String(m?.snapshot_name ?? m?.name ?? '').trim();
      const roll = String(m?.snapshot_roll_number ?? m?.roll_number ?? '').trim();
      const dept = String(m?.snapshot_department ?? m?.department ?? '').trim();
      const year = Number(m?.snapshot_year ?? m?.year_of_study);
      const section = String(m?.snapshot_section ?? m?.section ?? '').trim();
      const email = String(m?.snapshot_email ?? m?.email ?? '').trim().toLowerCase();
      const phone = String(m?.snapshot_phone ?? m?.phone ?? '').trim();
      const college = String(m?.snapshot_college ?? m?.college ?? '').trim();

      // For leader (index 0), validate any supplied fields strictly and require complete payload for new submissions
      if (!isLeader || name || roll || dept || section || email || phone || college) {
        if (!isLeader || name) {
          if (name.length < 2) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_NAME' : 'INVALID_TEAM_MEMBER_NAME', `${label} must provide a valid full name.`);
          }
        }
        if (!isLeader || roll) {
          if (!roll) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_ROLL' : 'INVALID_TEAM_MEMBER_ROLL', `${label} must provide a valid roll / hall ticket number.`);
          }
        }
        if (!isLeader || dept) {
          if (!dept) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_DEPARTMENT' : 'INVALID_TEAM_MEMBER_DEPARTMENT', `${label} must specify a valid department or branch.`);
          }
        }
        if (!isLeader || m?.snapshot_year !== undefined || m?.year_of_study !== undefined) {
          if (!Number.isInteger(year) || year < 1 || year > 6) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_YEAR' : 'INVALID_TEAM_MEMBER_YEAR', `${label} must specify a valid year of study (1-6).`);
          }
        }
        if (!isLeader || section) {
          if (!section) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_SECTION' : 'INVALID_TEAM_MEMBER_SECTION', `${label} must provide a valid section.`);
          }
        }
        if (!isLeader || email) {
          if (!emailRegex.test(email)) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_EMAIL' : 'INVALID_TEAM_MEMBER_EMAIL', `${label} must provide a valid email address.`);
          }
        }
        if (!isLeader || phone) {
          const digits = normalizePhoneDigits(phone);
          if (digits.length < 10 || digits.length > 15) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_PHONE' : 'INVALID_TEAM_MEMBER_PHONE', `${label} must provide a valid 10-digit mobile number.`);
          }
        }
        if (!isLeader || college) {
          if (college.length < 2) {
            throw new HttpError(400, isLeader ? 'INVALID_LEADER_COLLEGE' : 'INVALID_TEAM_MEMBER_COLLEGE', `${label} must specify a valid college or institution.`);
          }
        }
      }

      if (roll && college) {
        const key = `${normalizeCollege(college)}::${normalizeRoll(roll)}`;
        if (seenKeys.has(key)) {
          throw new HttpError(400, 'DUPLICATE_TEAMMATE_ROLL', `Duplicate participant detected in team (${roll.toUpperCase()}). Each team member must be unique.`);
        }
        seenKeys.add(key);
      }
    }

function resolvePublishableKey(): string {
  const raw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (raw && typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.default === 'string' && parsed.default.trim().length > 0) {
          return parsed.default.trim();
        }
        const candidate = Object.values(parsed).find(
          (v): v is string => typeof v === 'string' && v.trim().startsWith('sb_publishable_')
        );
        if (candidate) return candidate.trim();
      } else if (typeof parsed === 'string' && parsed.trim().length > 0) {
        return parsed.trim();
      }
    } catch {}
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
}

    // 3. Forward Student JWT to PostgreSQL User-Context Client
    // This allows PostgreSQL to cryptographically resolve auth.uid() natively
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const clientApiKey = resolvePublishableKey();

    const userClient = createClient(
      supabaseUrl,
      clientApiKey,
      {
        global: {
          headers: { Authorization: `Bearer ${token}` },
        },
        auth: { persistSession: false },
      }
    );

    // 4. Execute Atomic Single-Transaction Registration RPC
    const { data: rpcResult, error: rpcError } = await userClient.rpc('student_register_atomic', {
      p_sub_event_id: sub_event_id,
      p_mode: mode,
      p_team_name: team_name,
      p_team_members: team_members,
      p_uploaded_documents: uploaded_documents,
      p_payment_method: payment_method,
      p_payment_reference: payment_reference,
    });

    if (rpcError) {
      const errText = rpcError.message || '';
      if (errText.includes('Authentication required') || errText.includes('JWT')) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired session');
      }
      if (errText.includes('Account is inactive') || errText.includes('suspended')) {
        throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'Your account is currently inactive or suspended');
      }
      if (errText.includes('permission denied') || errText.includes('violates row-level')) {
        throw new HttpError(403, 'FORBIDDEN', 'Permission denied');
      }
      console.error('Registration RPC database error:', rpcError);
      const isTechnicalError = errText.includes('enum') || errText.includes('relation') || errText.includes('syntax') || errText.includes('table');
      const safeMessage = isTechnicalError 
        ? 'A database processing error occurred while recording your registration. Please try again or contact event operations.'
        : (errText || 'Registration transaction failed');
      throw new HttpError(500, 'DATABASE_ERROR', safeMessage);
    }

    if (!rpcResult || rpcResult.success === false) {
      const code = rpcResult?.code || 'REGISTRATION_FAILED';
      const message = rpcResult?.message || 'Registration could not be completed';
      let statusCode = 400;

      if (code === 'ALREADY_REGISTERED' || code === 'MEMBER_ALREADY_REGISTERED' || code === 'CAPACITY_REACHED') {
        statusCode = 409;
      } else if (code === 'NOT_FOUND') {
        statusCode = 404;
      } else if (code === 'ACCOUNT_SUSPENDED') {
        statusCode = 403;
      } else if (code === 'UNAUTHORIZED') {
        statusCode = 401;
      }

      throw new HttpError(statusCode, code, message);
    }

    // 5. Build Authoritative Response Preserving Exact JSON Contracts
    // (Both flat properties and nested registration object for complete compatibility)
    const authoritativeRegStatus = rpcResult.status || rpcResult.registration_status || (rpcResult.payment?.status === 'SUCCESS' || rpcResult.is_free ? 'CONFIRMED' : 'PENDING_PAYMENT');
    const responsePayload = {
      success: true,
      registration_id: rpcResult.registration_id,
      team_id: rpcResult.team_id,
      members_count: rpcResult.members_count,
      status: authoritativeRegStatus,
      registration_status: authoritativeRegStatus,
      is_free: Boolean(rpcResult.is_free),
      payment: rpcResult.payment,
      members: rpcResult.members,
      registration: {
        id: rpcResult.registration_id,
        status: authoritativeRegStatus,
        created_at: new Date().toISOString(),
        payment: rpcResult.payment,
        team: {
          id: rpcResult.team_id,
          team_name: mode === 'TEAM' ? (team_name?.trim() || 'Team') : 'Solo Participant',
          members: rpcResult.members,
        },
      },
    };

    return new Response(
      JSON.stringify(responsePayload),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );

  } catch (error) {
    return handleError(error, corsHeaders);
  }
});
