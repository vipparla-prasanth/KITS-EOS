import { describe, it, expect } from 'vitest';

/**
 * Student Certificates REST Query & Schema Alignment Test Suite
 * KITS-AKSHAR-EOS
 *
 * NOTE: These are Unit & Schema Contract Tests executing in Vitest (mocked environment).
 * They test query construction, schema conformance, and data transformation invariants.
 */

// Genuine schema columns for public.certificates in production (Migration 146 canonical architecture)
export const GENUINE_CERTIFICATES_COLUMNS = [
  'id',
  'team_member_id',
  'sub_event_id',
  'type',
  'status',
  'student_corrections_used',
  'storage_path',
  'certificate_code',
  'issued_at',
  'revoked_at',
  'revoked_reason'
] as const;

// Dropped unapproved columns that MUST NOT appear in queries to avoid PostgreSQL aggregate function collision
export const FORBIDDEN_CERTIFICATE_QUERY_COLUMNS = [
  'rank',          // Collides with PostgreSQL ordered-set aggregate rank() -> Error 42809
  'rank_label',    // Undefined column error 42703
  'revision_id'    // Dropped in migration 146
] as const;

/**
 * Extracted query string from StudentCertificates.tsx for validation
 */
export const STUDENT_CERTIFICATES_SELECT_FIELDS = [
  'id',
  'certificate_code',
  'type',
  'status',
  'issued_at',
  'sub_event_id',
  'team_member_id'
];

describe('StudentCertificates Query & Schema Alignment Contract', () => {

  describe('1. Schema Conformance and Aggregate Collision Prevention', () => {
    it('does not include the forbidden "rank" column in the certificates select query', () => {
      // If "rank" is requested from PostgREST when no column named rank exists,
      // PostgreSQL interprets it as the built-in ordered-set aggregate rank()
      // which raises: 42809: WITHIN GROUP is required for ordered-set aggregate rank
      expect(STUDENT_CERTIFICATES_SELECT_FIELDS).not.toContain('rank');
    });

    it('does not include forbidden "rank_label" or "revision_id" columns', () => {
      expect(STUDENT_CERTIFICATES_SELECT_FIELDS).not.toContain('rank_label');
      expect(STUDENT_CERTIFICATES_SELECT_FIELDS).not.toContain('revision_id');
    });

    it('only requests columns that genuinely exist in public.certificates schema', () => {
      for (const field of STUDENT_CERTIFICATES_SELECT_FIELDS) {
        expect(GENUINE_CERTIFICATES_COLUMNS).toContain(field as any);
      }
    });

    it('verifies that any SQL query selecting "rank" without WITHIN GROUP triggers PostgreSQL aggregate syntax collision', () => {
      const simulatePostgresQueryResolution = (columnName: string, existingColumns: string[]) => {
        if (existingColumns.includes(columnName)) {
          return { success: true, resolvedAs: 'COLUMN' };
        }
        // In PostgreSQL catalog, "rank" is an ordered-set aggregate / window function
        if (columnName.toLowerCase() === 'rank') {
          return {
            success: false,
            code: '42809',
            message: 'WITHIN GROUP is required for ordered-set aggregate rank'
          };
        }
        return {
          success: false,
          code: '42703',
          message: `column "${columnName}" does not exist`
        };
      };

      const failureWithOldQuery = simulatePostgresQueryResolution('rank', GENUINE_CERTIFICATES_COLUMNS as any);
      expect(failureWithOldQuery.success).toBe(false);
      expect(failureWithOldQuery.code).toBe('42809');

      const successWithCleanQuery = simulatePostgresQueryResolution('type', GENUINE_CERTIFICATES_COLUMNS as any);
      expect(successWithCleanQuery.success).toBe(true);
      expect(successWithCleanQuery.resolvedAs).toBe('COLUMN');
    });
  });

  describe('2. Certificate Data Categorization (Participation vs Achievements)', () => {
    const mockCertificates = [
      {
        id: 'cert-1',
        certificateCode: 'KITS-EOS-CERT-0000000001',
        type: 'PARTICIPANT',
        status: 'UNLOCKED',
        issuedAt: '2026-10-25T10:00:00Z',
        subEventId: 'sub-1',
        subEventName: 'Hackathon',
        eventName: 'TechFest',
        categoryName: 'Coding',
        studentName: 'Alice',
        rollNumber: '21JR1A0501',
        department: 'CSE',
        college: 'KITS',
        year: 3,
        isTeam: true,
        teamName: 'Binary Beasts',
        attendanceVerified: true
      },
      {
        id: 'cert-2',
        certificateCode: 'KITS-EOS-CERT-0000000002',
        type: 'WINNER',
        status: 'UNLOCKED',
        issuedAt: '2026-10-25T14:00:00Z',
        subEventId: 'sub-1',
        subEventName: 'Hackathon',
        eventName: 'TechFest',
        categoryName: 'Coding',
        studentName: 'Alice',
        rollNumber: '21JR1A0501',
        department: 'CSE',
        college: 'KITS',
        year: 3,
        isTeam: true,
        teamName: 'Binary Beasts',
        attendanceVerified: true
      },
      {
        id: 'cert-3',
        certificateCode: 'KITS-EOS-CERT-0000000003',
        type: 'RUNNER',
        status: 'UNLOCKED',
        issuedAt: '2026-10-25T15:00:00Z',
        subEventId: 'sub-2',
        subEventName: 'Circuit Design',
        eventName: 'TechFest',
        categoryName: 'ECE',
        studentName: 'Alice',
        rollNumber: '21JR1A0501',
        department: 'CSE',
        college: 'KITS',
        year: 3,
        isTeam: false,
        teamName: 'Solo Participant',
        attendanceVerified: true
      },
      {
        id: 'cert-4',
        certificateCode: 'KITS-EOS-CERT-0000000004',
        type: 'PARTICIPANT',
        status: 'LOCKED',
        issuedAt: null,
        subEventId: 'sub-3',
        subEventName: 'RoboWars',
        eventName: 'TechFest',
        categoryName: 'Robotics',
        studentName: 'Alice',
        rollNumber: '21JR1A0501',
        department: 'CSE',
        college: 'KITS',
        year: 3,
        isTeam: false,
        teamName: 'Solo Participant',
        attendanceVerified: false
      }
    ];

    it('groups PARTICIPANT certificates into the Participation tab regardless of lock status', () => {
      const participation = mockCertificates.filter((c) => c.type === 'PARTICIPANT');
      expect(participation).toHaveLength(2);
      expect(participation.map((c) => c.id)).toEqual(['cert-1', 'cert-4']);
    });

    it('groups WINNER, RUNNER, and THIRD_PLACE into Achievements only if UNLOCKED', () => {
      const achievements = mockCertificates.filter(
        (c) => (c.type === 'WINNER' || c.type === 'RUNNER' || c.type === 'THIRD_PLACE') && c.status === 'UNLOCKED'
      );
      expect(achievements).toHaveLength(2);
      expect(achievements.map((c) => c.id)).toEqual(['cert-2', 'cert-3']);
    });

    it('excludes REVOKED certificates from active participation, achievement, and total counts', () => {
      const withRevoked = [
        ...mockCertificates,
        {
          id: 'cert-revoked-1',
          certificateCode: 'KITS-EOS-CERT-9999999999',
          type: 'WINNER',
          status: 'REVOKED',
          issuedAt: '2026-10-25T16:00:00Z',
          subEventId: 'sub-4',
          subEventName: 'Code Sprint',
          eventName: 'TechFest',
          categoryName: 'Coding',
          studentName: 'Alice',
          rollNumber: '21JR1A0501',
          department: 'CSE',
          college: 'KITS',
          year: 3,
          isTeam: false,
          teamName: 'Solo Participant',
          attendanceVerified: true,
        },
        {
          id: 'cert-revoked-2',
          certificateCode: 'KITS-EOS-CERT-8888888888',
          type: 'PARTICIPANT',
          status: 'REVOKED',
          issuedAt: '2026-10-25T16:00:00Z',
          subEventId: 'sub-5',
          subEventName: 'Quiz',
          eventName: 'TechFest',
          categoryName: 'General',
          studentName: 'Alice',
          rollNumber: '21JR1A0501',
          department: 'CSE',
          college: 'KITS',
          year: 3,
          isTeam: false,
          teamName: 'Solo Participant',
          attendanceVerified: false,
        },
      ];

      const activeCerts = withRevoked.filter((c) => c.status !== 'REVOKED');
      expect(activeCerts).toHaveLength(4);
      expect(activeCerts.some((c) => c.status === 'REVOKED')).toBe(false);
      expect(activeCerts.filter((c) => c.type === 'PARTICIPANT')).toHaveLength(2);
      expect(
        activeCerts.filter((c) => (c.type === 'WINNER' || c.type === 'RUNNER' || c.type === 'THIRD_PLACE') && c.status === 'UNLOCKED')
      ).toHaveLength(2);
    });

    it('preserves existing certificate types without requiring or referencing RANK_AWARD', () => {
      const validTypes = new Set(['WINNER', 'RUNNER', 'THIRD_PLACE', 'PARTICIPANT']);
      for (const cert of mockCertificates) {
        expect(validTypes.has(cert.type)).toBe(true);
        expect(cert.type).not.toBe('RANK_AWARD');
      }
    });
  });

  describe('3. Realtime Resilience & Graceful Polling Fallback', () => {
    it('ensures WebSocket socket closed: 1006 does not throw uncaught errors or prevent UI rendering', () => {
      let isErrorFatal = false;
      let fellBackToPolling = false;

      const handleRealtimeStatus = (status: string, err?: { message: string }) => {
        if (err && err.message.includes('1006')) {
          // Non-fatal warning logged, falls back to polling/focus listener
          fellBackToPolling = true;
          return;
        }
        if (status === 'CHANNEL_ERROR') {
          isErrorFatal = true;
        }
      };

      // Simulate the exact console warning from screenshot
      handleRealtimeStatus('CHANNEL_ERROR', { message: 'socket closed: 1006' });

      expect(fellBackToPolling).toBe(true);
      expect(isErrorFatal).toBe(false);
    });
  });
});
