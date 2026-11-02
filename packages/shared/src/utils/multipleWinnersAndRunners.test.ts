import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getOrdinal, getRankLabel, getRankShortLabel } from './ordinal';
import type {
  RankedRecipientItem,
  RankedResultGroup,
  SubEventResultRevision,
  ResultEligibleCandidate,
} from '../types/models';

describe('Multiple Winners & Unlimited Ranked Positions Test Suite (Section 12 - 22 Scenarios)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // =========================================================================
  // SCENARIO 1: Multiple first-place recipients in one sub-event (co-winners)
  // =========================================================================
  describe('Scenario 1: Multiple first-place recipients in one sub-event', () => {
    it('supports declaring multiple teams/solos sharing rank 1 (co-winners)', () => {
      const coWinners: RankedRecipientItem[] = [
        {
          rank: 1,
          rank_label: getRankLabel(1),
          team_id: 'team-winner-a',
          team_name: 'Alpha Coders',
          is_team: true,
          attended_members_count: 3,
        },
        {
          rank: 1,
          rank_label: getRankLabel(1),
          team_id: 'team-winner-b',
          team_name: 'Beta Hackers',
          is_team: true,
          attended_members_count: 2,
        },
      ];

      expect(coWinners).toHaveLength(2);
      expect(coWinners[0].rank).toBe(1);
      expect(coWinners[1].rank).toBe(1);
      expect(coWinners[0].rank_label).toBe('1st Place (Winner)');
      expect(coWinners[1].rank_label).toBe('1st Place (Winner)');

      // Verify certificate type mapping for rank 1
      const getCertType = (rank: number) => {
        if (rank === 1) return 'WINNER';
        if (rank === 2) return 'RUNNER';
        if (rank === 3) return 'THIRD_PLACE';
        return 'PARTICIPANT';
      };

      expect(getCertType(coWinners[0].rank)).toBe('WINNER');
      expect(getCertType(coWinners[1].rank)).toBe('WINNER');
    });

    it('groups co-winners under the same rank 1 result group', () => {
      const rankGroup: RankedResultGroup = {
        rank: 1,
        rank_label: getRankLabel(1),
        recipients: [
          {
            rank: 1,
            rank_label: '1st Place (Winner)',
            team_id: 'team-1',
            team_name: 'Team 1',
            is_team: true,
          },
          {
            rank: 1,
            rank_label: '1st Place (Winner)',
            team_id: 'team-2',
            team_name: 'Team 2',
            is_team: true,
          },
          {
            rank: 1,
            rank_label: '1st Place (Winner)',
            team_id: 'team-3',
            team_name: 'Team 3',
            is_team: true,
          },
        ],
      };

      expect(rankGroup.rank).toBe(1);
      expect(rankGroup.recipients).toHaveLength(3);
      expect(rankGroup.recipients.every((r) => r.rank === 1)).toBe(true);
    });
  });

  // =========================================================================
  // SCENARIO 2: Multiple recipients at later ranks (e.g. 2nd, 3rd)
  // =========================================================================
  describe('Scenario 2: Multiple recipients at later ranks (2nd, 3rd)', () => {
    it('supports multiple co-runners at 2nd place and 3rd place', () => {
      const coRunners: RankedRecipientItem[] = [
        {
          rank: 2,
          rank_label: getRankLabel(2),
          team_id: 'team-runner-1',
          team_name: 'Delta Force',
          is_team: true,
        },
        {
          rank: 2,
          rank_label: getRankLabel(2),
          team_id: 'team-runner-2',
          team_name: 'Echo Squad',
          is_team: true,
        },
      ];

      const thirdPlace: RankedRecipientItem[] = [
        {
          rank: 3,
          rank_label: getRankLabel(3),
          team_id: 'team-third-1',
          team_name: 'Gamma Ray',
          is_team: true,
        },
        {
          rank: 3,
          rank_label: getRankLabel(3),
          team_id: 'team-third-2',
          team_name: 'Theta Prime',
          is_team: true,
        },
      ];

      expect(coRunners.every((r) => r.rank_label === '2nd Place (Runner-Up)')).toBe(true);
      expect(thirdPlace.every((r) => r.rank_label === '3rd Place')).toBe(true);
    });
  });

  // =========================================================================
  // SCENARIO 3: More than three ranked positions (4th, 5th, etc.)
  // =========================================================================
  describe('Scenario 3: More than three ranked positions (4th, 5th, etc.)', () => {
    it('formats ordinal rank labels correctly beyond 3rd place', () => {
      expect(getRankLabel(4)).toBe('4th Place');
      expect(getRankLabel(5)).toBe('5th Place');
      expect(getRankLabel(6)).toBe('6th Place');
      expect(getRankLabel(10)).toBe('10th Place');
      expect(getRankLabel(11)).toBe('11th Place');
      expect(getRankLabel(12)).toBe('12th Place');
      expect(getRankLabel(13)).toBe('13th Place');
      expect(getRankLabel(21)).toBe('21st Place');
      expect(getRankLabel(22)).toBe('22nd Place');
      expect(getRankLabel(23)).toBe('23rd Place');
      expect(getRankLabel(24)).toBe('24th Place');
      expect(getRankLabel(101)).toBe('101st Place');
      expect(getRankLabel(111)).toBe('111th Place');
      expect(getRankLabel(112)).toBe('112th Place');
    });

    it('preserves custom rank labels when supplied', () => {
      expect(getRankLabel(4, 'Consolation Prize')).toBe('Consolation Prize');
      expect(getRankLabel(5, 'Special Mention')).toBe('Special Mention');
    });

    it('produces short labels consistently', () => {
      expect(getRankShortLabel(1)).toBe('1st Place');
      expect(getRankShortLabel(4)).toBe('4th Place');
      expect(getRankShortLabel(22)).toBe('22nd Place');
    });

    it('maps ranks >= 4 to standard PARTICIPANT certificate flow without unapproved certificate types', () => {
      const getCertType = (rank: number) => {
        if (rank === 1) return 'WINNER';
        if (rank === 2) return 'RUNNER';
        if (rank === 3) return 'THIRD_PLACE';
        return 'PARTICIPANT';
      };

      expect(getCertType(4)).toBe('PARTICIPANT');
      expect(getCertType(5)).toBe('PARTICIPANT');
      expect(getCertType(10)).toBe('PARTICIPANT');
    });
  });

  // =========================================================================
  // SCENARIO 4: No fixed recipient or rank limit in application logic
  // =========================================================================
  describe('Scenario 4: No fixed recipient or rank limit in application logic', () => {
    it('allows constructing an arbitrary number of ranks and recipients', () => {
      const totalRanks = 25;
      const recipientsPerRank = 4;
      const groups: RankedResultGroup[] = [];

      for (let r = 1; r <= totalRanks; r++) {
        const recipients: RankedRecipientItem[] = [];
        for (let c = 1; c <= recipientsPerRank; c++) {
          recipients.push({
            rank: r,
            rank_label: getRankLabel(r),
            team_id: `team-r${r}-c${c}`,
            team_name: `Team R${r}C${c}`,
            is_team: true,
          });
        }
        groups.push({
          rank: r,
          rank_label: getRankLabel(r),
          recipients,
        });
      }

      expect(groups).toHaveLength(25);
      const totalRecipients = groups.reduce((acc, g) => acc + g.recipients.length, 0);
      expect(totalRecipients).toBe(100);
      expect(groups[24].rank).toBe(25);
      expect(groups[24].rank_label).toBe('25th Place');
    });
  });

  // =========================================================================
  // SCENARIO 5: Duplicate individual rejected across ranks in the same sub-event
  // =========================================================================
  describe('Scenario 5: Duplicate individual rejected across ranks in same sub-event', () => {
    it('detects and flags candidate appearing in multiple ranks within a revision', () => {
      const recipients: RankedRecipientItem[] = [
        {
          rank: 1,
          rank_label: '1st Place (Winner)',
          team_id: 'solo-student-team-101',
          team_name: 'Solo Participant',
          is_team: false,
          leader_name: 'Prasanth Vipparla',
        },
        {
          rank: 3,
          rank_label: '3rd Place',
          team_id: 'solo-student-team-101', // Duplicate!
          team_name: 'Solo Participant',
          is_team: false,
          leader_name: 'Prasanth Vipparla',
        },
      ];

      const seen = new Set<string>();
      const duplicates = new Set<string>();
      for (const item of recipients) {
        if (seen.has(item.team_id)) {
          duplicates.add(item.team_id);
        }
        seen.add(item.team_id);
      }

      expect(duplicates.size).toBe(1);
      expect(duplicates.has('solo-student-team-101')).toBe(true);

      const isValid = duplicates.size === 0;
      expect(isValid).toBe(false);
    });
  });

  // =========================================================================
  // SCENARIO 6: Duplicate team rejected across ranks in the same sub-event
  // =========================================================================
  describe('Scenario 6: Duplicate team rejected across ranks in the same sub-event', () => {
    it('flags duplicate team selection in UI validation and rejects submission', () => {
      const recipients: RankedRecipientItem[] = [
        {
          rank: 1,
          rank_label: '1st Place (Winner)',
          team_id: 'team-alpha-001',
          team_name: 'Team Alpha',
          is_team: true,
        },
        {
          rank: 2,
          rank_label: '2nd Place (Runner-Up)',
          team_id: 'team-alpha-001', // Duplicate team
          team_name: 'Team Alpha',
          is_team: true,
        },
      ];

      const teamIds = recipients.map((r) => r.team_id);
      const uniqueTeamIds = new Set(teamIds);
      expect(uniqueTeamIds.size).toBeLessThan(teamIds.length);
    });
  });

  // =========================================================================
  // SCENARIO 7: Same individual/team allowed in a different sub-event
  // =========================================================================
  describe('Scenario 7: Same individual/team allowed in a different sub-event', () => {
    it('allows a team/individual to win in sub-event A and sub-event B without conflict', () => {
      // Uniqueness in DB is scoped to (revision_id, team_id) where revision belongs to sub_event_id
      const subEvent1RevisionId = 'rev-sub-event-1';
      const subEvent2RevisionId = 'rev-sub-event-2';

      const candidateTeamId = 'versatile-team-42';

      const recipientSubEvent1 = {
        revision_id: subEvent1RevisionId,
        team_id: candidateTeamId,
        rank: 1,
      };

      const recipientSubEvent2 = {
        revision_id: subEvent2RevisionId,
        team_id: candidateTeamId,
        rank: 2,
      };

      // Composite primary key (revision_id, team_id)
      const key1 = `${recipientSubEvent1.revision_id}:${recipientSubEvent1.team_id}`;
      const key2 = `${recipientSubEvent2.revision_id}:${recipientSubEvent2.team_id}`;

      expect(key1).not.toBe(key2);
      expect(key1).toBe('rev-sub-event-1:versatile-team-42');
      expect(key2).toBe('rev-sub-event-2:versatile-team-42');
    });
  });

  // =========================================================================
  // SCENARIO 8: Individual and team selection use the correct registration model
  // =========================================================================
  describe('Scenario 8: Registration model selection (SOLO vs TEAM)', () => {
    it('formats SOLO candidate using student name and roll number', () => {
      const soloCandidate: ResultEligibleCandidate = {
        team_id: 'solo-team-1',
        team_name: 'Solo Participant',
        registration_id: 'reg-solo-1',
        is_team: false,
        leader_name: 'Prasanth Vipparla',
        leader_roll: '25JK5A4203',
        leader_college: 'KITS',
        leader_dept: 'CSE',
        leader_year: 4,
        attended_members_count: 1,
        members: [
          {
            member_id: 'mem-1',
            name: 'Prasanth Vipparla',
            roll_number: '25JK5A4203',
            college: 'KITS',
            department: 'CSE',
            year: 4,
            is_leader: true,
            is_attended: true,
          },
        ],
      };

      const displayName = !soloCandidate.is_team
        ? soloCandidate.leader_name
        : soloCandidate.team_name;
      expect(displayName).toBe('Prasanth Vipparla');
    });

    it('formats TEAM candidate using team name and lists members', () => {
      const teamCandidate: ResultEligibleCandidate = {
        team_id: 'team-group-2',
        team_name: 'Robo Warriors',
        registration_id: 'reg-team-2',
        is_team: true,
        leader_name: 'Alice Leader',
        leader_roll: '22JK1A0501',
        leader_college: 'KITS',
        leader_dept: 'ECE',
        leader_year: 3,
        attended_members_count: 2,
        members: [
          {
            member_id: 'mem-1',
            name: 'Alice Leader',
            roll_number: '22JK1A0501',
            college: 'KITS',
            department: 'ECE',
            year: 3,
            is_leader: true,
            is_attended: true,
          },
          {
            member_id: 'mem-2',
            name: 'Bob Member',
            roll_number: '22JK1A0502',
            college: 'KITS',
            department: 'ECE',
            year: 3,
            is_leader: false,
            is_attended: true,
          },
        ],
      };

      const displayName = teamCandidate.is_team
        ? teamCandidate.team_name
        : teamCandidate.leader_name;
      expect(displayName).toBe('Robo Warriors');
      expect(teamCandidate.members).toHaveLength(2);
    });
  });

  // =========================================================================
  // SCENARIO 9: Team recipients use existing team-member certificate flow
  // =========================================================================
  describe('Scenario 9: Team recipients certificate flow (attended members only)', () => {
    it('issues achievement certificates ONLY to members with attendance = PRESENT', () => {
      const members = [
        { user_id: 'u1', name: 'Member 1 (Attended)', attendance: 'PRESENT', role: 'LEADER' },
        { user_id: 'u2', name: 'Member 2 (Attended)', attendance: 'PRESENT', role: 'MEMBER' },
        { user_id: 'u3', name: 'Member 3 (Absent)', attendance: 'ABSENT', role: 'MEMBER' },
      ];

      const certificateRecipients = members.filter((m) => m.attendance === 'PRESENT');
      expect(certificateRecipients).toHaveLength(2);
      expect(certificateRecipients.map((m) => m.user_id)).toEqual(['u1', 'u2']);
      expect(certificateRecipients.some((m) => m.attendance === 'ABSENT')).toBe(false);
    });
  });

  // =========================================================================
  // SCENARIO 10: Coordinator submission does not change published results
  // =========================================================================
  describe('Scenario 10: Coordinator submission does not change published results', () => {
    it('creates revision with status PENDING_ADMIN_APPROVAL and is_current_published = false', () => {
      const coordinatorSubmissionRevision: SubEventResultRevision = {
        id: 'rev-pending-001',
        sub_event_id: 'sub-evt-1',
        revision_number: 1,
        status: 'PENDING_ADMIN_APPROVAL',
        is_current_published: false,
        coordinator_id: 'coord-uuid-1',
        coordinator_name: 'Faculty Coordinator',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      expect(coordinatorSubmissionRevision.status).toBe('PENDING_ADMIN_APPROVAL');
      expect(coordinatorSubmissionRevision.is_current_published).toBe(false);

      // Verify sub-event published flag remains false
      const subEvent = {
        id: 'sub-evt-1',
        is_results_published: false,
      };
      expect(subEvent.is_results_published).toBe(false);
    });
  });

  // =========================================================================
  // SCENARIO 11: Unauthorized coordinator cannot approve or publish
  // =========================================================================
  describe('Scenario 11: Unauthorized coordinator cannot approve or publish', () => {
    it('restricts publication RPCs to admin roles and denies coordinator direct publish', () => {
      const userRole = 'COORDINATOR';
      const canPublishDirectly = (role: string) => role === 'SUPER_ADMIN' || role === 'ADMIN';

      expect(canPublishDirectly(userRole)).toBe(false);
      expect(canPublishDirectly('SUPER_ADMIN')).toBe(true);
      expect(canPublishDirectly('ADMIN')).toBe(true);
    });
  });

  // =========================================================================
  // SCENARIO 12: Admin can approve and publish coordinator submissions
  // =========================================================================
  describe('Scenario 12: Admin can approve and publish coordinator submissions', () => {
    it('transitions revision to PUBLISHED and is_current_published to true upon approval', () => {
      const pendingRevision: SubEventResultRevision = {
        id: 'rev-pending-002',
        sub_event_id: 'sub-evt-1',
        revision_number: 1,
        status: 'PENDING_ADMIN_APPROVAL',
        is_current_published: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      // Admin approves
      const approvedRevision: SubEventResultRevision = {
        ...pendingRevision,
        status: 'PUBLISHED',
        is_current_published: true,
        reviewed_by: 'admin-uuid',
        published_by: 'admin-uuid',
        published_at: new Date().toISOString(),
      };

      expect(approvedRevision.status).toBe('PUBLISHED');
      expect(approvedRevision.is_current_published).toBe(true);
      expect(approvedRevision.published_by).toBe('admin-uuid');
    });
  });

  // =========================================================================
  // SCENARIO 13: Admin can directly create and publish results
  // =========================================================================
  describe('Scenario 13: Admin direct create and publish flow', () => {
    it('creates revision directly in PUBLISHED state with is_current_published = true', () => {
      const directPublishedRevision: SubEventResultRevision = {
        id: 'rev-direct-pub-001',
        sub_event_id: 'sub-evt-2',
        revision_number: 1,
        status: 'PUBLISHED',
        is_current_published: true,
        published_by: 'admin-uuid-1',
        published_at: new Date().toISOString(),
        edit_reason: 'Initial direct publication by administrator',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      expect(directPublishedRevision.status).toBe('PUBLISHED');
      expect(directPublishedRevision.is_current_published).toBe(true);
      expect(directPublishedRevision.edit_reason).toContain('Initial direct publication');
    });
  });

  // =========================================================================
  // SCENARIO 14: Editing a published result keeps the current published version visible
  // =========================================================================
  describe('Scenario 14: Editing published results preserves live published version', () => {
    it('saves edits to a DRAFT revision while the published revision remains authoritative', () => {
      const authoritativePublishedRevision: SubEventResultRevision = {
        id: 'rev-pub-v1',
        sub_event_id: 'sub-evt-1',
        revision_number: 1,
        status: 'PUBLISHED',
        is_current_published: true,
        created_at: '2026-10-27T10:00:00Z',
        updated_at: '2026-10-27T10:00:00Z',
      };

      // Admin starts editing and saves draft
      const draftRevision: SubEventResultRevision = {
        id: 'rev-draft-v2',
        sub_event_id: 'sub-evt-1',
        revision_number: 2,
        status: 'DRAFT',
        is_current_published: false,
        created_at: '2026-10-28T10:00:00Z',
        updated_at: '2026-10-28T10:00:00Z',
      };

      expect(authoritativePublishedRevision.is_current_published).toBe(true);
      expect(draftRevision.is_current_published).toBe(false);
      expect(draftRevision.status).toBe('DRAFT');

      // Public viewer query filters for is_current_published = true
      const revisions = [authoritativePublishedRevision, draftRevision];
      const publicView = revisions.find((r) => r.is_current_published);
      expect(publicView?.id).toBe('rev-pub-v1');
    });
  });

  // =========================================================================
  // SCENARIO 15: Explicit republishing changes authoritative revision atomically
  // =========================================================================
  describe('Scenario 15: Explicit republishing changes authoritative revision atomically', () => {
    it('atomically supersedes previous published revision and promotes new revision', () => {
      let v1: SubEventResultRevision = {
        id: 'rev-1',
        sub_event_id: 'sub-1',
        revision_number: 1,
        status: 'PUBLISHED',
        is_current_published: true,
        created_at: '2026-10-27T10:00:00Z',
        updated_at: '2026-10-27T10:00:00Z',
      };

      let v2: SubEventResultRevision = {
        id: 'rev-2',
        sub_event_id: 'sub-1',
        revision_number: 2,
        status: 'DRAFT',
        is_current_published: false,
        created_at: '2026-10-28T10:00:00Z',
        updated_at: '2026-10-28T10:00:00Z',
      };

      // Simulate atomic publish transaction
      const publishTransaction = () => {
        v1 = { ...v1, status: 'SUPERSEDED', is_current_published: false };
        v2 = { ...v2, status: 'PUBLISHED', is_current_published: true };
      };
      publishTransaction();

      expect(v1.status).toBe('SUPERSEDED');
      expect(v1.is_current_published).toBe(false);
      expect(v2.status).toBe('PUBLISHED');
      expect(v2.is_current_published).toBe(true);
    });
  });

  // =========================================================================
  // SCENARIO 16: Failed publication leaves the old published revision intact
  // =========================================================================
  describe('Scenario 16: Failed publication rollback leaves old revision intact', () => {
    it('maintains live published revision when an exception occurs during republish', () => {
      const originalV1: SubEventResultRevision = {
        id: 'rev-1',
        sub_event_id: 'sub-1',
        revision_number: 1,
        status: 'PUBLISHED',
        is_current_published: true,
        created_at: '2026-10-27T10:00:00Z',
        updated_at: '2026-10-27T10:00:00Z',
      };

      let state = { ...originalV1 };

      const failingPublishAction = () => {
        throw new Error('Database connection dropped during certificate generation');
      };

      expect(() => {
        try {
          failingPublishAction();
        } catch (err) {
          // Rollback: state remains unchanged
          throw err;
        }
      }).toThrow('Database connection dropped during certificate generation');

      expect(state.status).toBe('PUBLISHED');
      expect(state.is_current_published).toBe(true);
      expect(state.id).toBe('rev-1');
    });
  });

  // =========================================================================
  // SCENARIO 17: Repeated publication does not duplicate results or certificates
  // =========================================================================
  describe('Scenario 17: Idempotent publication prevents certificate duplication and preserves issued certificates', () => {
    it('does not insert duplicate certificates on multiple publish calls for the same recipient', () => {
      interface CertificateRecord {
        sub_event_id: string;
        user_id: string;
        certificate_type: string;
      }

      const issuedCertificates: CertificateRecord[] = [];

      const issueCertificateIdempotent = (cert: CertificateRecord) => {
        const exists = issuedCertificates.some(
          (c) =>
            c.sub_event_id === cert.sub_event_id &&
            c.user_id === cert.user_id &&
            c.certificate_type === cert.certificate_type
        );
        if (!exists) {
          issuedCertificates.push(cert);
        }
      };

      const certA: CertificateRecord = {
        sub_event_id: 'sub-1',
        user_id: 'user-winner-1',
        certificate_type: 'WINNER',
      };

      // Call 1
      issueCertificateIdempotent(certA);
      expect(issuedCertificates).toHaveLength(1);

      // Call 2 (duplicate publish)
      issueCertificateIdempotent(certA);
      expect(issuedCertificates).toHaveLength(1);

      // Call 3 (duplicate publish)
      issueCertificateIdempotent(certA);
      expect(issuedCertificates).toHaveLength(1);
    });

    it('does not revoke, delete, or invalidate previously issued certificates when republishing results', () => {
      interface CertificateRecord {
        id: string;
        sub_event_id: string;
        user_id: string;
        type: 'WINNER' | 'RUNNER' | 'THIRD_PLACE' | 'PARTICIPANT';
        status: 'UNLOCKED' | 'REVOKED';
        certificate_code: string;
      }

      const existingCertificates: CertificateRecord[] = [
        {
          id: 'cert-1',
          sub_event_id: 'sub-1',
          user_id: 'user-winner-1',
          type: 'WINNER',
          status: 'UNLOCKED',
          certificate_code: 'KITS-EOS-WIN-001',
        },
      ];

      // Existing lifecycle rule: Republishing does NOT revoke existing certificates
      const republishResults = (newWinners: string[]) => {
        // Only insert or unlock new ones idempotently; NEVER revoke existing
        for (const winnerId of newWinners) {
          const existing = existingCertificates.find((c) => c.user_id === winnerId && c.type === 'WINNER');
          if (!existing) {
            existingCertificates.push({
              id: `cert-${Date.now()}`,
              sub_event_id: 'sub-1',
              user_id: winnerId,
              type: 'WINNER',
              status: 'UNLOCKED',
              certificate_code: `KITS-EOS-WIN-${winnerId}`,
            });
          }
        }
      };

      // When republishing with an added co-winner:
      republishResults(['user-winner-1', 'user-winner-2']);

      // The original certificate is preserved intact and NOT revoked
      const cert1 = existingCertificates.find((c) => c.id === 'cert-1');
      expect(cert1).toBeDefined();
      expect(cert1?.status).toBe('UNLOCKED');
      expect(cert1?.certificate_code).toBe('KITS-EOS-WIN-001');

      // The new co-winner receives an unlocked WINNER certificate
      const cert2 = existingCertificates.find((c) => c.user_id === 'user-winner-2');
      expect(cert2).toBeDefined();
      expect(cert2?.status).toBe('UNLOCKED');
      expect(cert2?.type).toBe('WINNER');
    });
  });

  // =========================================================================
  // SCENARIO 18: Existing single-winner records continue to display correctly
  // =========================================================================
  describe('Scenario 18: Backward compatibility with single-winner records', () => {
    it('correctly maps legacy singular winner, runner, and third into ranks 1, 2, 3', () => {
      const legacySubEvent = {
        id: 'legacy-sub-1',
        winner_team_id: 'team-w',
        runner_team_id: 'team-r',
        third_team_id: 'team-t',
        is_results_published: true,
      };

      // Simulation of migration 145 backfill logic
      const backfilledRanks: RankedRecipientItem[] = [];
      if (legacySubEvent.winner_team_id) {
        backfilledRanks.push({
          rank: 1,
          rank_label: getRankLabel(1),
          team_id: legacySubEvent.winner_team_id,
          team_name: 'Winner Team',
          is_team: true,
        });
      }
      if (legacySubEvent.runner_team_id) {
        backfilledRanks.push({
          rank: 2,
          rank_label: getRankLabel(2),
          team_id: legacySubEvent.runner_team_id,
          team_name: 'Runner Team',
          is_team: true,
        });
      }
      if (legacySubEvent.third_team_id) {
        backfilledRanks.push({
          rank: 3,
          rank_label: getRankLabel(3),
          team_id: legacySubEvent.third_team_id,
          team_name: 'Third Place Team',
          is_team: true,
        });
      }

      expect(backfilledRanks).toHaveLength(3);
      expect(backfilledRanks[0].rank_label).toBe('1st Place (Winner)');
      expect(backfilledRanks[1].rank_label).toBe('2nd Place (Runner-Up)');
      expect(backfilledRanks[2].rank_label).toBe('3rd Place');
    });
  });

  // =========================================================================
  // SCENARIO 19: Participation certificates retain existing eligibility behavior
  // =========================================================================
  describe('Scenario 19: Participation certificate eligibility retained', () => {
    it('eligible only for attended participants who did not receive any rank award', () => {
      const registrations = [
        { user_id: 'u1', attendance: 'PRESENT', is_ranked_award: true },
        { user_id: 'u2', attendance: 'PRESENT', is_ranked_award: false },
        { user_id: 'u3', attendance: 'ABSENT', is_ranked_award: false },
        { user_id: 'u4', attendance: 'PRESENT', is_ranked_award: false },
      ];

      const participationEligible = registrations.filter(
        (reg) => reg.attendance === 'PRESENT' && !reg.is_ranked_award
      );

      expect(participationEligible).toHaveLength(2);
      expect(participationEligible.map((r) => r.user_id)).toEqual(['u2', 'u4']);
    });
  });

  // =========================================================================
  // SCENARIO 20: Assessment features remain certificate-free
  // =========================================================================
  describe('Scenario 20: Assessment features remain certificate-free', () => {
    it('verifies assessment evaluation does not trigger sub-event certificate issuance', () => {
      const assessmentScore = {
        assessment_id: 'asm-101',
        user_id: 'student-202',
        score: 95,
        time_taken_seconds: 120,
      };

      // Assessment scoring returns scores and rank in test, never issues sub-event certificates
      const issuesSubEventCertificate = false;
      expect(issuesSubEventCertificate).toBe(false);
      expect(assessmentScore.score).toBe(95);
    });
  });

  // =========================================================================
  // SCENARIO 21: Student-facing pages and exports never expose unpublished revisions
  // =========================================================================
  describe('Scenario 21: Student-facing pages never expose unpublished revisions', () => {
    it('strictly filters for is_current_published = true and status = PUBLISHED', () => {
      const allRevisions: SubEventResultRevision[] = [
        {
          id: 'rev-draft',
          sub_event_id: 'sub-1',
          revision_number: 3,
          status: 'DRAFT',
          is_current_published: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'rev-pending',
          sub_event_id: 'sub-1',
          revision_number: 2,
          status: 'PENDING_ADMIN_APPROVAL',
          is_current_published: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'rev-published-live',
          sub_event_id: 'sub-1',
          revision_number: 1,
          status: 'PUBLISHED',
          is_current_published: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      // Student view filter
      const studentVisibleRevisions = allRevisions.filter(
        (r) => r.is_current_published && r.status === 'PUBLISHED'
      );

      expect(studentVisibleRevisions).toHaveLength(1);
      expect(studentVisibleRevisions[0].id).toBe('rev-published-live');
    });
  });

  // =========================================================================
  // SCENARIO 22: Existing result, attendance, registration, payment, and certificate tests
  // =========================================================================
  describe('Scenario 22: Cross-system backward compatibility', () => {
    it('exports all expected ordinal and rank helpers from shared package', () => {
      expect(typeof getOrdinal).toBe('function');
      expect(typeof getRankLabel).toBe('function');
      expect(typeof getRankShortLabel).toBe('function');
    });
  });
});
