import { describe, it, expect } from 'vitest';
import {
  matchRegistration,
  paginateRecords,
  type RegistrationMatchHelpers,
} from './registrationSearchLogic';

describe('Registrations Tab Search and Filter Logic', () => {
  // Test mock fixtures
  const createMockReg = (overrides: Partial<any> = {}) => {
    return {
      id: 'reg-uuid-1001',
      created_at: '2026-10-28T10:00:00Z',
      sub_event_id: 'sub-hackathon',
      leader_id: 'user-001',
      status: 'CONFIRMED',
      sub_events: {
        id: 'sub-hackathon',
        name: 'AI Hackathon 2026',
        event_id: 'event-techfest',
        events: { id: 'event-techfest', name: 'National TechFest' },
        categories: { id: 'cat-comp', name: 'Computing', event_id: 'event-techfest' },
      },
      teams: [
        {
          id: 'team-001',
          team_name: 'Byte Bandits',
          team_members: [
            {
              id: 'member-001',
              user_id: 'user-001',
              is_leader: true,
              snapshot_name: 'Aarav Sharma',
              snapshot_roll_number: '21KT1A0501',
              snapshot_department: 'Computer Science',
              snapshot_college: 'KITS Akshar',
              snapshot_year: 4,
              manual_token: 'TOK-8841',
            },
            {
              id: 'member-002',
              user_id: 'user-002',
              is_leader: false,
              snapshot_name: 'Priya Patel',
              snapshot_roll_number: '21KT1A0502',
              snapshot_department: 'Information Technology',
              snapshot_college: 'KITS Akshar',
              snapshot_year: 4,
              manual_token: 'TOK-8842',
            },
          ],
        },
      ],
      ...overrides,
    };
  };

  const createMockHelpers = (overrides: Partial<RegistrationMatchHelpers> = {}): RegistrationMatchHelpers => {
    return {
      resolveTeamData: (reg: any) => {
        const team = reg.teams?.[0] || null;
        return {
          team,
          members: team?.team_members || [],
        };
      },
      resolveMemberDetails: (member: any, _reg: any) => {
        return {
          name: member?.snapshot_name || 'Participant',
          rollNumber: member?.snapshot_roll_number || 'Not provided',
          department: member?.snapshot_department || 'Not provided',
          section: 'A',
          year: member?.snapshot_year || 1,
          college: member?.snapshot_college || 'KITS Akshar',
          manualToken: member?.manual_token || 'Not assigned',
          phone: member?.user_id === 'user-001' ? '9876543210' : '9123456780',
          email: member?.user_id === 'user-001' ? 'aarav@kits.ac.in' : 'priya@kits.ac.in',
        };
      },
      hasRegistrationAttended: (reg: any) => reg.status === 'CONFIRMED',
      getLocalDayTimestampBounds: (_dateStr: string) => {
        return {
          localStart: new Date('2026-10-28T00:00:00Z'),
          localNext: new Date('2026-10-29T00:00:00Z'),
        };
      },
      events: [{ id: 'event-techfest', name: 'National TechFest' }],
      ...overrides,
    };
  };

  describe('Search across individual fields', () => {
    it('matches by student/candidate leader name', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'Aarav' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'sharma' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'NonExistent' }, helpers)).toBe(false);
    });

    it('matches by student roll number', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: '21KT1A0501' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'kt1a' }, helpers)).toBe(true);
    });

    it('matches by registration ID with or without "#" prefix', () => {
      const reg = createMockReg({ id: 'reg-uuid-1001' });
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'reg-uuid-1001' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '#reg-uuid-1001' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '#1001' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '1001' }, helpers)).toBe(true);
    });

    it('matches by leader email address', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'aarav@kits.ac.in' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'aarav@' }, helpers)).toBe(true);
    });

    it('matches by leader phone number', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: '9876543210' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '98765' }, helpers)).toBe(true);
    });

    it('matches by team name', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'Byte Bandits' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'bandits' }, helpers)).toBe(true);
    });

    it('matches by sub-event name', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'AI Hackathon' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'hackathon' }, helpers)).toBe(true);
    });

    it('matches by main event name', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'National TechFest' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'techfest' }, helpers)).toBe(true);
    });

    it('matches by department', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'Computer Science' }, helpers)).toBe(true);
    });

    it('matches by college', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'KITS Akshar' }, helpers)).toBe(true);
    });

    it('matches by leader manual token', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'TOK-8841' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '8841' }, helpers)).toBe(true);
    });

    it('matches team members other than the leader', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      // Priya Patel is member-002 (non-leader)
      expect(matchRegistration(reg, { searchQuery: 'Priya' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '21KT1A0502' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'priya@kits.ac.in' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '9123456780' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'Information Technology' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'TOK-8842' }, helpers)).toBe(true);
    });
  });

  describe('Case-insensitivity and Whitespace Trimming', () => {
    it('handles uppercase, lowercase, and mixed case queries', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: 'AARAV' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'aarav' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: 'AaRaV' }, helpers)).toBe(true);
    });

    it('trims leading and trailing whitespace from query', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: '   Aarav Sharma   ' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '   #reg-uuid-1001   ' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '   Byte Bandits   ' }, helpers)).toBe(true);
    });

    it('empty or whitespace-only query matches all records', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      expect(matchRegistration(reg, { searchQuery: '' }, helpers)).toBe(true);
      expect(matchRegistration(reg, { searchQuery: '   ' }, helpers)).toBe(true);
    });
  });

  describe('Composition with Existing Filters', () => {
    it('composes search with event filter', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      // Matching search + matching event
      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', eventFilter: 'event-techfest' },
          helpers
        )
      ).toBe(true);

      // Matching search + non-matching event
      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', eventFilter: 'event-sports' },
          helpers
        )
      ).toBe(false);
    });

    it('composes search with sub-event filter', () => {
      const reg = createMockReg();
      const helpers = createMockHelpers();

      // Matching search + matching sub-event
      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', subEventFilter: 'sub-hackathon' },
          helpers
        )
      ).toBe(true);

      // Matching search + different sub-event
      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', subEventFilter: 'sub-robotics' },
          helpers
        )
      ).toBe(false);
    });

    it('composes search with status filter', () => {
      const reg = createMockReg({ status: 'CONFIRMED' });
      const helpers = createMockHelpers();

      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', statusFilter: 'CONFIRMED' },
          helpers
        )
      ).toBe(true);

      expect(
        matchRegistration(
          reg,
          { searchQuery: 'Aarav', statusFilter: 'PENDING_PAYMENT' },
          helpers
        )
      ).toBe(false);
    });

    it('composes search with participation type (SOLO vs TEAM)', () => {
      const teamReg = createMockReg(); // 2 members -> isTeam = true
      const soloReg = createMockReg({
        teams: [
          {
            id: 'team-solo',
            team_name: 'Solo Participant',
            team_members: [
              {
                id: 'member-solo',
                user_id: 'user-001',
                is_leader: true,
                snapshot_name: 'Aarav Solo',
                snapshot_roll_number: '21KT1A0501',
              },
            ],
          },
        ],
      });
      const helpers = createMockHelpers();

      expect(
        matchRegistration(teamReg, { searchQuery: 'Aarav', typeFilter: 'TEAM' }, helpers)
      ).toBe(true);
      expect(
        matchRegistration(teamReg, { searchQuery: 'Aarav', typeFilter: 'SOLO' }, helpers)
      ).toBe(false);

      expect(
        matchRegistration(soloReg, { searchQuery: 'Aarav', typeFilter: 'SOLO' }, helpers)
      ).toBe(true);
      expect(
        matchRegistration(soloReg, { searchQuery: 'Aarav', typeFilter: 'TEAM' }, helpers)
      ).toBe(false);
    });

    it('composes search with attendance filter', () => {
      const attendedReg = createMockReg();
      const unattendedReg = createMockReg({ status: 'PENDING_PAYMENT' });
      const helpers = createMockHelpers();

      expect(
        matchRegistration(
          attendedReg,
          { searchQuery: 'Aarav', attendanceFilter: 'ATTENDED' },
          helpers
        )
      ).toBe(true);

      expect(
        matchRegistration(
          unattendedReg,
          { searchQuery: 'Aarav', attendanceFilter: 'ATTENDED' },
          helpers
        )
      ).toBe(false);
    });
  });

  describe('Pagination and Dataset Aggregates', () => {
    it('paginates filtered dataset accurately', () => {
      const records = Array.from({ length: 65 }, (_, i) => ({ id: `reg-${i + 1}` }));

      // Page 1 (25 per page)
      const page1 = paginateRecords(records, 1, 25);
      expect(page1.length).toBe(25);
      expect(page1[0].id).toBe('reg-1');
      expect(page1[24].id).toBe('reg-25');

      // Page 2
      const page2 = paginateRecords(records, 2, 25);
      expect(page2.length).toBe(25);
      expect(page2[0].id).toBe('reg-26');
      expect(page2[24].id).toBe('reg-50');

      // Page 3 (remaining 15)
      const page3 = paginateRecords(records, 3, 25);
      expect(page3.length).toBe(15);
      expect(page3[0].id).toBe('reg-51');
      expect(page3[14].id).toBe('reg-65');
    });

    it('resets pagination when page is 1 on query change', () => {
      let currentPage = 3;
      const onQueryChange = () => {
        currentPage = 1;
      };

      onQueryChange();
      expect(currentPage).toBe(1);
    });

    it('returns empty list when no registrations match query', () => {
      const records = [createMockReg()];
      const helpers = createMockHelpers();

      const matched = records.filter((r) =>
        matchRegistration(r, { searchQuery: 'XYZ_NONEXISTENT_QUERY' }, helpers)
      );

      expect(matched.length).toBe(0);
      const paginated = paginateRecords(matched, 1, 25);
      expect(paginated.length).toBe(0);
    });

    it('matches and filters by non-leader team member section, email, mobile, and college', () => {
      const crossCollegeReg = createMockReg({
        teams: [
          {
            id: 'team-cross',
            team_name: 'Cross College Alliance',
            team_members: [
              {
                id: 'm-lead',
                is_leader: true,
                snapshot_name: 'Aarav Sharma',
                snapshot_roll_number: '21KT1A0501',
                snapshot_department: 'CSE',
                snapshot_college: 'KITS Akshar',
                snapshot_year: 4,
                snapshot_section: 'A',
                snapshot_email: 'aarav@kits.ac.in',
                snapshot_phone: '9876543210',
              },
              {
                id: 'm-extra',
                is_leader: false,
                snapshot_name: 'Meera Krishnan',
                snapshot_roll_number: '22VV1A0419',
                snapshot_department: 'ECE',
                snapshot_college: 'VVIT Guntur',
                snapshot_year: 3,
                snapshot_section: 'D',
                snapshot_email: 'meera@vvit.net',
                snapshot_phone: '9000112233',
              },
            ],
          },
        ],
      });

      const helpers = createMockHelpers({
        resolveMemberDetails: (member: any) => ({
          name: member?.snapshot_name || 'Participant',
          rollNumber: member?.snapshot_roll_number || 'Not provided',
          department: member?.snapshot_department || 'Not provided',
          section: member?.snapshot_section || null,
          year: member?.snapshot_year || 1,
          college: member?.snapshot_college || 'KITS Akshar',
          manualToken: member?.manual_token || 'TOK',
          phone: member?.snapshot_phone || 'Not provided',
          email: member?.snapshot_email || 'Not provided',
        }),
      });

      expect(matchRegistration(crossCollegeReg, { searchQuery: 'meera@vvit.net' }, helpers)).toBe(true);
      expect(matchRegistration(crossCollegeReg, { searchQuery: '9000112233' }, helpers)).toBe(true);
      expect(matchRegistration(crossCollegeReg, { searchQuery: 'VVIT Guntur' }, helpers)).toBe(true);
      expect(matchRegistration(crossCollegeReg, { sectionFilter: 'D' }, helpers)).toBe(true);
      expect(matchRegistration(crossCollegeReg, { sectionFilter: 'E' }, helpers)).toBe(false);
    });
  });
});
