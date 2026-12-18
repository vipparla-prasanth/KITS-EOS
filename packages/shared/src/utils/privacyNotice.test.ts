import { describe, it, expect, beforeEach } from 'vitest';
import {
  CURRENT_PRIVACY_NOTICE_VERSION,
  HISTORICAL_PRIVACY_NOTICE_VERSIONS,
  IS_MANDATORY_REACCEPTANCE_ACTIVE,
  FALLBACK_PRIVACY_NOTICE,
  isPrivacyNoticeAcknowledged,
  hasAcknowledgedAnyPrivacyVersion,
  shouldPromptPrivacyNotice
} from './privacyNotice';

describe('Mandatory Privacy Notice Review & Version-Based Acknowledgement', () => {
  beforeEach(() => {
    (globalThis as any).window = globalThis.window || {};
  });

  describe('Section 1 & 3: Version Matrix Enforcement', () => {
    it('sets mandatory reacceptance active as true', () => {
      expect(IS_MANDATORY_REACCEPTANCE_ACTIVE).toBe(true);
      expect(CURRENT_PRIVACY_NOTICE_VERSION).toBe('4.0');
      expect(HISTORICAL_PRIVACY_NOTICE_VERSIONS).toContain('1.0');
    });

    // Example table from prompt:
    // Student A | Current 4.0 | Acknowledged 4.0 | Allow access (shouldPrompt = false)
    it('Student A: allows access when acknowledged version matches current notice (4.0 === 4.0)', () => {
      const studentA = {
        privacy_notice_version: '4.0',
        privacy_acknowledged_at: '2026-11-17T12:00:00Z'
      };

      expect(isPrivacyNoticeAcknowledged(studentA, '4.0')).toBe(true);
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: studentA,
        expectedVersion: '4.0'
      })).toBe(false);
    });

    // Student B | Current 4.0 | Acknowledged 3.0 | Show popup (shouldPrompt = true)
    it('Student B: requires mandatory popup when acknowledged version is older (3.0 !== 4.0)', () => {
      const studentB = {
        privacy_notice_version: '3.0',
        privacy_acknowledged_at: '2026-09-01T12:00:00Z'
      };

      expect(isPrivacyNoticeAcknowledged(studentB, '4.0')).toBe(false);
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: studentB,
        expectedVersion: '4.0'
      })).toBe(true);
    });

    // Student C | Current 4.0 | Acknowledged None | Show popup (shouldPrompt = true)
    it('Student C: requires mandatory popup when student has never acknowledged any version', () => {
      const studentC = {
        privacy_notice_version: null,
        privacy_acknowledged_at: null
      };

      expect(isPrivacyNoticeAcknowledged(studentC, '4.0')).toBe(false);
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: studentC,
        expectedVersion: '4.0'
      })).toBe(true);
    });

    // Student D | Current 5.0 | Acknowledged 4.0 | Show popup (shouldPrompt = true)
    it('Student D: requires mandatory popup when admin publishes 5.0 and student only acknowledged 4.0', () => {
      const studentD = {
        privacy_notice_version: '4.0',
        privacy_acknowledged_at: '2026-11-17T12:00:00Z'
      };

      // Before publish (Current is 4.0): allowed
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: studentD,
        expectedVersion: '4.0'
      })).toBe(false);

      // After admin publishes 5.0: mandatory prompt triggered immediately
      expect(isPrivacyNoticeAcknowledged(studentD, '5.0')).toBe(false);
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: studentD,
        expectedVersion: '5.0'
      })).toBe(true);
    });
  });

  describe('Section 4 & 5: Lifecycle & Transition Safety', () => {
    it('does not flash or prompt while authentication is initializing or resolving', () => {
      const unacknowledged = {
        privacy_notice_version: null,
        privacy_acknowledged_at: null
      };

      // Loading state
      expect(shouldPromptPrivacyNotice({
        isLoading: true,
        isAuthenticated: true,
        profile: unacknowledged,
        expectedVersion: '4.0'
      })).toBe(false);

      // Auth transitioning state
      expect(shouldPromptPrivacyNotice({
        isAuthTransitioning: true,
        isAuthenticated: true,
        profile: unacknowledged,
        expectedVersion: '4.0'
      })).toBe(false);
    });

    it('does not prompt unauthenticated guests', () => {
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: false,
        profile: null,
        expectedVersion: '4.0'
      })).toBe(false);
    });

    it('immediately restores access once student acknowledges new version (v5.0)', () => {
      let student = {
        privacy_notice_version: '4.0',
        privacy_acknowledged_at: '2026-11-17T10:00:00Z'
      };

      // Blocked under 5.0
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: student,
        expectedVersion: '5.0'
      })).toBe(true);

      // Student acknowledges 5.0
      student = {
        privacy_notice_version: '5.0',
        privacy_acknowledged_at: '2026-11-17T14:30:00Z'
      };

      // Access restored immediately
      expect(shouldPromptPrivacyNotice({
        isAuthenticated: true,
        profile: student,
        expectedVersion: '5.0'
      })).toBe(false);
    });
  });

  describe('Fallback Notice Content', () => {
    it('provides comprehensive, non-empty institutional notice content as fallback', () => {
      expect(FALLBACK_PRIVACY_NOTICE.version).toBe('4.0');
      expect(FALLBACK_PRIVACY_NOTICE.effective_date).toContain('2026–2027');
      expect(FALLBACK_PRIVACY_NOTICE.content).toContain('1. Institutional Data Fiduciary Identity');
      expect(FALLBACK_PRIVACY_NOTICE.content).toContain('11. Grievance Redressal');
    });
  });
});
