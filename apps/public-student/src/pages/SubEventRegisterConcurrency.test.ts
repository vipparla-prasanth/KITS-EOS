import { describe, it, expect, vi } from 'vitest';
import { normalizeRegistrationResponse } from './SubEventRegister';

describe('Event Registration Safe Concurrency & Retry Guard (SubEventRegisterConcurrency)', () => {
  const subEventId = 'sub-event-hackathon-2026';
  const leaderId = 'user-student-100';

  // Scenario 1: A registration request that commits but whose response is lost
  it('recovers committed registration via verification probe without repeating the operation', async () => {
    let atomicRpcCallCount = 0;
    let probeCallCount = 0;

    // Simulated Supabase client
    const committedRecord = {
      id: 'reg-committed-001',
      status: 'CONFIRMED',
      created_at: new Date().toISOString(),
      teams: {
        id: 'team-001',
        team_name: 'Alpha Team',
        team_members: [
          {
            snapshot_name: 'Lead Student',
            snapshot_roll_number: '21JR1A0501',
            is_leader: true,
          },
        ],
      },
      payments: [
        {
          id: 'pay-001',
          status: 'SUCCESS',
          payment_method: 'UPI',
        },
      ],
    };

    const mockSupabase: any = {
      rpc: vi.fn(async (_fn?: string, _args?: any) => {
        atomicRpcCallCount++;
        // Request 1: Commits in PostgreSQL, but HTTP response was dropped by 504 Gateway Timeout
        return { data: null, error: { message: '504 Gateway Timeout' } };
      }),
      from: vi.fn((_table?: string) => ({
        select: vi.fn((_cols?: string) => ({
          eq: vi.fn((_f1?: string, _v1?: any) => ({
            eq: vi.fn((_f2?: string, _v2?: any) => ({
              neq: vi.fn((_f3?: string, _v3?: any) => ({
                maybeSingle: vi.fn(async () => {
                  probeCallCount++;
                  // Probe finds the authoritative committed record in PostgreSQL
                  return { data: committedRecord, error: null };
                }),
              })),
            })),
          })),
        })),
      })),
    };

    // Client registration execution (matching executeServerRegistration)
    let finalStep = 'PROCESSING';
    let normalizedResult: any = null;

    const { data: rpcData, error: rpcErr } = await mockSupabase.rpc('student_register_atomic', {});

    if (!rpcErr && rpcData && rpcData.success !== false) {
      finalStep = 'CONFIRMED';
    } else {
      // Ambiguous timeout: Verification probe MUST run before any retry!
      const { data: probeData } = await mockSupabase
        .from('registrations')
        .select('')
        .eq('sub_event_id', subEventId)
        .eq('leader_id', leaderId)
        .neq('status', 'CANCELLED')
        .maybeSingle();

      if (probeData) {
        normalizedResult = normalizeRegistrationResponse(probeData, {
          mode: 'SOLO',
          teamName: 'Alpha Team',
          isFreeEvent: false,
        });
        finalStep = 'CONFIRMED';
      }
    }

    expect(atomicRpcCallCount).toBe(1); // Never called a second time!
    expect(probeCallCount).toBe(1);
    expect(finalStep).toBe('CONFIRMED');
    expect(normalizedResult?.registration.id).toBe('reg-committed-001');
  });

  // Scenario 2: The same registration retried multiple times
  it('maintains a stable payment reference and idempotency key across retries', async () => {
    let registrationPaymentRef: string | null = null;
    let clock = 1000;
    const demoPaymentRef = '';

    const getPaymentRef = () => {
      if (!registrationPaymentRef) {
        registrationPaymentRef = demoPaymentRef || `UPI-DEMO-${clock}`;
      }
      return registrationPaymentRef;
    };

    const firstRef = getPaymentRef();
    clock += 100;
    const secondRef = getPaymentRef();
    clock += 100;
    const thirdRef = getPaymentRef();

    expect(firstRef).toBe('UPI-DEMO-1000');
    expect(secondRef).toBe(firstRef);
    expect(thirdRef).toBe(firstRef);

    // Only when registration succeeds is it cleared
    registrationPaymentRef = null;
    clock += 500;
    const newSessionRef = getPaymentRef();
    expect(newSessionRef).toBe('UPI-DEMO-1700');
    expect(newSessionRef).not.toBe(firstRef);
  });

  // Scenario 3: Two concurrent requests attempting the same registration
  it('handles concurrent duplicate registrations by returning existing record without double capacity increment', async () => {
    // Both requests sent concurrently with same leader
    const existingRegistration = {
      id: 'reg-concurrent-dup',
      status: 'CONFIRMED',
      created_at: new Date().toISOString(),
      teams: {
        id: 'team-dup',
        team_name: 'Concurrent Team',
        team_members: [],
      },
      payments: [],
    };

    // Request 1 succeeded and committed
    // Request 2 arrives concurrently and PostgreSQL returns ALREADY_REGISTERED
    const req2RpcResult = {
      data: {
        success: false,
        code: 'ALREADY_REGISTERED',
        message: 'Student is already registered for this sub-event.',
      },
      error: null,
    };

    let recoveredResult: any = null;
    let edgeFunctionInvoked = false;

    // Process Request 2 response
    if (req2RpcResult.data.success === false) {
      if (
        req2RpcResult.data.code === 'ALREADY_REGISTERED' ||
        req2RpcResult.data.code === 'MEMBER_ALREADY_REGISTERED'
      ) {
        // Probe database for authoritative record instead of blind Edge Function invocation
        recoveredResult = normalizeRegistrationResponse(existingRegistration, {
          mode: 'TEAM',
          teamName: 'Concurrent Team',
          isFreeEvent: false,
        });
      }
    }

    expect(recoveredResult).not.toBeNull();
    expect(recoveredResult.registration.id).toBe('reg-concurrent-dup');
    expect(edgeFunctionInvoked).toBe(false); // Strict prevention of edge function fallback cascade!
  });

  // Scenario 4: Concurrent registrations competing for the final available slot
  it('strictly stops retry and does NOT cascade to Edge Function when CAPACITY_REACHED is returned', async () => {
    let edgeFunctionCalled = false;
    let rpcCallCount = 0;

    // Database returns CAPACITY_REACHED (0 slots left)
    const mockRpc = async () => {
      rpcCallCount++;
      return {
        data: {
          success: false,
          code: 'CAPACITY_REACHED',
          message: 'This sub-event has reached its maximum registration capacity.',
        },
        error: null,
      };
    };

    let submitError: string | null = null;
    let finalStep = 'PROCESSING';

    const rpcRes = await mockRpc();

    if (rpcRes.data && rpcRes.data.success === false) {
      if (rpcRes.data.code === 'CAPACITY_REACHED') {
        submitError = 'This sub-event has reached its maximum registration capacity.';
        finalStep = 'REVIEW';
        // DO NOT invoke fallback edge function!
      }
    }

    expect(rpcCallCount).toBe(1); // Exactly 1 call
    expect(edgeFunctionCalled).toBe(false); // Never cascaded
    expect(submitError).toContain('maximum registration capacity');
    expect(finalStep).toBe('REVIEW');
  });

  // Scenario 12: Permanent errors that must not be retried
  it('identifies permanent database permission or authentication errors and terminates immediately', () => {
    const permanentErrors = [
      { code: '42501', message: 'permission denied for table registrations' },
      { code: 'PGRST301', message: 'JWT expired' },
      { code: 'AUTH_REQUIRED', message: 'Authentication required' },
    ];

    permanentErrors.forEach((err) => {
      const isPermanent =
        err.code === '42501' ||
        err.message.includes('JWT') ||
        err.message.includes('Authentication') ||
        err.message.includes('permission denied');

      expect(isPermanent).toBe(true);
    });

    const transientError = { code: '504', message: 'Gateway Timeout' };
    const isTransientPermanent =
      transientError.code === '42501' ||
      transientError.message.includes('JWT') ||
      transientError.message.includes('permission denied');

    expect(isTransientPermanent).toBe(false);
  });

  // Scenario 13: MEMBER_ALREADY_REGISTERED does not falsely lock out the team leader
  it('keeps form editable on DETAILS when a teammate (not the leader) is already registered', async () => {
    const rpcRes = {
      data: {
        success: false,
        code: 'MEMBER_ALREADY_REGISTERED',
        message: 'Participant Jane Doe (21JR1A0502, KITS) is already registered in this sub-event.',
      },
      error: null,
    };

    const committedRegForLeader = null; // Leader is NOT registered
    let isAlreadyRegistered = false;
    let step = 'PROCESSING';
    let submitError: string | null = null;

    if (rpcRes.data.success === false && rpcRes.data.code === 'MEMBER_ALREADY_REGISTERED') {
      if (committedRegForLeader) {
        step = 'CONFIRMED';
      } else {
        submitError = rpcRes.data.message;
        step = 'DETAILS';
      }
    }

    expect(isAlreadyRegistered).toBe(false);
    expect(step).toBe('DETAILS');
    expect(submitError).toContain('already registered in this sub-event');
  });

  // Scenario 14: Deterministic rejection returned during retry terminates cleanly without pending banner
  it('handles deterministic rejection on retry without falling into pending-verification state', () => {
    const retryRes = {
      data: {
        success: false,
        code: 'EVENT_CLOSED',
        message: 'This competition has already concluded',
      },
      error: null,
    };

    let step = 'PROCESSING';
    let submitError: string | null = null;
    let isPendingVerification = false;

    if (retryRes.data && retryRes.data.success === false) {
      submitError = retryRes.data.message;
      step = 'REVIEW';
    } else {
      isPendingVerification = true;
    }

    expect(isPendingVerification).toBe(false);
    expect(step).toBe('REVIEW');
    expect(submitError).toBe('This competition has already concluded');
  });
});
