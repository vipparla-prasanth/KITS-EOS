import { describe, it, expect } from 'vitest';
import {
  filterComboboxCandidates,
  isCandidateDisabled,
  getCandidateId,
  getCandidateName,
  getIsTeam,
  getLeaderName,
  type ComboboxCandidate,
} from './CandidateCombobox';

describe('CandidateCombobox logic & multi-rank selection', () => {
  // Test fixture of mock candidates
  const mockCandidates: ComboboxCandidate[] = [
    {
      teamId: 'team-alpha',
      teamName: 'Alpha Innovators',
      isTeam: true,
      leaderName: 'Aarav Sharma',
      leaderRoll: '21KT1A0501',
      leaderCollege: 'KITS Akshar Institute of Technology',
      leaderDept: 'CSE',
      totalMembers: 4,
      attendedMembers: 4,
      members: [
        { name: 'Aarav Sharma', rollNumber: '21KT1A0501' },
        { name: 'Deepak Verma', rollNumber: '21KT1A0502' },
        { name: 'Kavita Reddy', rollNumber: '21KT1A0503' },
        { name: 'Rohan Gupta', rollNumber: '21KT1A0504' },
      ],
    },
    {
      teamId: 'team-beta',
      teamName: 'Beta Testers',
      isTeam: true,
      leaderName: 'Bhavna Joshi',
      leaderRoll: '21KT1A0401',
      leaderCollege: 'Vasavi College of Engineering',
      leaderDept: 'ECE',
      totalMembers: 3,
      attendedMembers: 3,
      members: [
        { name: 'Bhavna Joshi', rollNumber: '21KT1A0401' },
        { name: 'Siddharth Rao', rollNumber: '21KT1A0402' },
        { name: 'Meera Nair', rollNumber: '21KT1A0403' },
      ],
    },
    {
      teamId: 'team-gamma',
      teamName: 'Gamma Coders',
      isTeam: true,
      leaderName: 'Gaurav Sen',
      leaderRoll: '21KT1A1201',
      leaderCollege: 'CBIT Hyderabad',
      leaderDept: 'IT',
      totalMembers: 2,
      attendedMembers: 2,
      members: [
        { name: 'Gaurav Sen', rollNumber: '21KT1A1201' },
        { name: 'Ananya Roy', rollNumber: '21KT1A1202' },
      ],
    },
    {
      teamId: 'team-delta',
      teamName: 'Delta Solo',
      isTeam: false,
      leaderName: 'Divya Prakash',
      leaderRoll: '21KT1A0201',
      leaderCollege: 'KITS Akshar Institute of Technology',
      leaderDept: 'EEE',
      totalMembers: 1,
      attendedMembers: 1,
      members: [{ name: 'Divya Prakash', rollNumber: '21KT1A0201' }],
    },
    // Generate additional candidates to test result limit (top 15)
    ...Array.from({ length: 25 }, (_, i) => ({
      teamId: `team-extra-${i + 1}`,
      teamName: `Extra Team ${i + 1}`,
      isTeam: true,
      leaderName: `Leader ${i + 1}`,
      leaderRoll: `21KT1A05${10 + i}`,
      leaderCollege: 'KITS Akshar Institute of Technology',
      leaderDept: 'CSE',
      totalMembers: 2,
      attendedMembers: 2,
    })),
  ];

  describe('Candidate Search & Matching', () => {
    it('matches by team name case-insensitively', () => {
      const results = filterComboboxCandidates(mockCandidates, 'alpha');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-alpha');

      const resultsCaps = filterComboboxCandidates(mockCandidates, 'BETA');
      expect(resultsCaps.length).toBe(1);
      expect(resultsCaps[0].teamId).toBe('team-beta');
    });

    it('matches by leader name', () => {
      const results = filterComboboxCandidates(mockCandidates, 'Gaurav');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-gamma');
    });

    it('matches by leader roll number', () => {
      const results = filterComboboxCandidates(mockCandidates, '21KT1A0201');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-delta');
    });

    it('matches by college name', () => {
      const results = filterComboboxCandidates(mockCandidates, 'Vasavi');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-beta');
    });

    it('matches by department', () => {
      const results = filterComboboxCandidates(mockCandidates, 'ECE');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-beta');
    });

    it('matches team members other than the leader', () => {
      // Rohan Gupta is a member of Alpha Innovators
      const results = filterComboboxCandidates(mockCandidates, 'Rohan');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-alpha');

      // Ananya Roy is a member of Gamma Coders
      const resultsAnanya = filterComboboxCandidates(mockCandidates, 'Ananya');
      expect(resultsAnanya.length).toBe(1);
      expect(resultsAnanya[0].teamId).toBe('team-gamma');
    });

    it('trims leading and trailing whitespace', () => {
      const results = filterComboboxCandidates(mockCandidates, '   Alpha   ');
      expect(results.length).toBe(1);
      expect(results[0].teamId).toBe('team-alpha');
    });

    it('limits dropdown results to top 15 matches to maintain high performance', () => {
      // Query "Extra" matches 25 extra teams
      const results = filterComboboxCandidates(mockCandidates, 'Extra', 15);
      expect(results.length).toBe(15);
    });

    it('returns empty array when no candidates match query', () => {
      const results = filterComboboxCandidates(mockCandidates, 'NonExistentCandidate');
      expect(results.length).toBe(0);
    });
  });

  describe('Independent Query and State across Winner, Runner-Up, and Third Place', () => {
    it('manages three independent query states without interference', () => {
      // Simulate state across three distinct combobox instances
      const state = {
        rank1Winner: { query: 'Alpha', selectedId: 'team-alpha' },
        rank2Runner: { query: 'Beta', selectedId: 'team-beta' },
        rank3Third: { query: '', selectedId: '' },
      };

      // Modifying Rank 3 Third Place query does not affect Rank 1 or Rank 2
      state.rank3Third.query = 'Gamma';
      expect(state.rank1Winner.query).toBe('Alpha');
      expect(state.rank2Runner.query).toBe('Beta');
      expect(state.rank3Third.query).toBe('Gamma');

      // Independent candidate filtering for each rank
      const winnerMatches = filterComboboxCandidates(mockCandidates, state.rank1Winner.query);
      const runnerMatches = filterComboboxCandidates(mockCandidates, state.rank2Runner.query);
      const thirdMatches = filterComboboxCandidates(mockCandidates, state.rank3Third.query);

      expect(winnerMatches[0].teamId).toBe('team-alpha');
      expect(runnerMatches[0].teamId).toBe('team-beta');
      expect(thirdMatches[0].teamId).toBe('team-gamma');
    });
  });

  describe('Duplicate Candidate Prevention Across Ranks', () => {
    it('disables candidates that are already selected in another rank', () => {
      // Assume Winner has selected team-alpha, and Runner-Up has selected team-beta
      const assignedTeamIds = new Set(['team-alpha', 'team-beta']);

      // In Third Place combobox (selectedId = ''):
      // team-alpha and team-beta must be disabled
      expect(isCandidateDisabled('team-alpha', '', assignedTeamIds)).toBe(true);
      expect(isCandidateDisabled('team-beta', '', assignedTeamIds)).toBe(true);
      // team-gamma is not assigned, so it must be selectable (not disabled)
      expect(isCandidateDisabled('team-gamma', '', assignedTeamIds)).toBe(false);
    });

    it('allows a rank to keep its own current selection without disabling itself', () => {
      const assignedTeamIds = new Set(['team-alpha', 'team-beta']);

      // In Winner combobox (selectedId = 'team-alpha'):
      // team-alpha is the current selection of this combobox, so it is NOT disabled
      expect(isCandidateDisabled('team-alpha', 'team-alpha', assignedTeamIds)).toBe(false);

      // But team-beta (selected in Runner-Up) IS disabled in Winner combobox
      expect(isCandidateDisabled('team-beta', 'team-alpha', assignedTeamIds)).toBe(true);
    });

    it('clearing one rank frees up the candidate without resetting other ranks', () => {
      // Initial: Winner = team-alpha, Runner = team-beta, Third = team-gamma
      let ranks = [
        { rank: 1, teamId: 'team-alpha' },
        { rank: 2, teamId: 'team-beta' },
        { rank: 3, teamId: 'team-gamma' },
      ];

      // Clear Runner-Up (Rank 2)
      ranks = ranks.map((r) => (r.rank === 2 ? { ...r, teamId: '' } : r));

      expect(ranks[0].teamId).toBe('team-alpha'); // Winner preserved
      expect(ranks[1].teamId).toBe('');           // Runner cleared
      expect(ranks[2].teamId).toBe('team-gamma'); // Third preserved

      // Recompute assigned IDs after clearing Rank 2
      const updatedAssigned = new Set(ranks.map((r) => r.teamId).filter(Boolean));
      expect(updatedAssigned.has('team-beta')).toBe(false);
      expect(updatedAssigned.has('team-alpha')).toBe(true);
      expect(updatedAssigned.has('team-gamma')).toBe(true);

      // Now team-beta is immediately selectable for any rank
      expect(isCandidateDisabled('team-beta', '', updatedAssigned)).toBe(false);
    });

    it('changing selection in one rank updates that rank while leaving other ranks untouched', () => {
      let ranks = [
        { rank: 1, teamId: 'team-alpha' },
        { rank: 2, teamId: 'team-beta' },
        { rank: 3, teamId: '' },
      ];

      // Change Rank 1 Winner from team-alpha to team-gamma
      ranks = ranks.map((r) => (r.rank === 1 ? { ...r, teamId: 'team-gamma' } : r));

      expect(ranks[0].teamId).toBe('team-gamma'); // Changed
      expect(ranks[1].teamId).toBe('team-beta');  // Untouched
      expect(ranks[2].teamId).toBe('');           // Untouched

      // team-alpha is now freed
      const updatedAssigned = new Set(ranks.map((r) => r.teamId).filter(Boolean));
      expect(isCandidateDisabled('team-alpha', '', updatedAssigned)).toBe(false);
      expect(isCandidateDisabled('team-gamma', '', updatedAssigned)).toBe(true);
    });
  });

  describe('Compatibility with both camelCase and snake_case models', () => {
    it('normalizes snake_case candidates from RPC payloads seamlessly', () => {
      const snakeCandidate: ComboboxCandidate = {
        team_id: 'team-snake-1',
        team_name: 'Snake Team',
        is_team: true,
        leader_name: 'Vikas Rao',
        leader_roll: '21KT1A0599',
        leader_college: 'KITS Akshar',
        leader_dept: 'ECE',
        attended_members_count: 3,
        totalMembers: 3,
      };

      expect(getCandidateId(snakeCandidate)).toBe('team-snake-1');
      expect(getCandidateName(snakeCandidate)).toBe('Snake Team');
      expect(getIsTeam(snakeCandidate)).toBe(true);
      expect(getLeaderName(snakeCandidate)).toBe('Vikas Rao');

      const filtered = filterComboboxCandidates([snakeCandidate], 'Vikas');
      expect(filtered.length).toBe(1);
      expect(getCandidateId(filtered[0])).toBe('team-snake-1');
    });
  });
});
