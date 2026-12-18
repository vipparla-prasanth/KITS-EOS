import { describe, it, expect } from 'vitest';
import {
  validateTeamSubmission,
  getParticipantIdentityKey,
  getEffectiveTeamSizeBounds,
  normalizeParticipantRoll,
  normalizeParticipantCollege,
} from './participantValidation';
import {
  buildCsvContent,
  TEAM_REGISTRATION_SUMMARY_HEADERS,
  COMPLETE_TEAM_MEMBER_HEADERS,
  REGISTRATION_ROSTER_HEADERS,
} from './export';

const validLeader = {
  name: 'Aarav Sharma',
  roll_number: '23JR1A0501',
  department: 'CSE',
  year_of_study: 3,
  section: 'A',
  email: 'aarav@kits.edu.in',
  phone: '9876543210',
  college: 'KITS Akshar Institute of Technology',
  is_leader: true,
};

const validMember2 = {
  name: 'Priya Nair',
  roll_number: '23EC1A0412',
  department: 'ECE',
  year_of_study: 2,
  section: 'B',
  email: 'priya@jntuk.edu.in',
  phone: '+91 9123456789',
  college: 'JNTUK University College of Engineering',
  is_leader: false,
};

const validMember3 = {
  name: 'Rohan Verma',
  roll_number: '23ME1A0322',
  department: 'MECH',
  year_of_study: 4,
  section: 'C',
  email: 'rohan@kits.edu.in',
  phone: '9988776655',
  college: 'KITS Akshar Institute of Technology',
  is_leader: false,
};

describe('Complete Participant Validation & Eligibility Rules', () => {
  it('supports individual registration retaining all 7 fields + college', () => {
    const res = validateTeamSubmission({
      mode: 'SOLO',
      subEvent: { participation_type: 'BOTH', min_team_size: 2, max_team_size: 4 },
      members: [validLeader],
    });
    expect(res.valid).toBe(true);
  });

  it('supports cross-college teams when restriction mode is OPEN', () => {
    const res = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Quantum Builders',
      subEvent: {
        participation_type: 'TEAM',
        min_team_size: 2,
        max_team_size: 4,
        college_restriction_mode: 'OPEN',
      },
      members: [validLeader, validMember2],
    });
    expect(res.valid).toBe(true);
  });

  it('rejects additional team member missing section, email, or mobile number', () => {
    const missingSection = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Alpha',
      subEvent: { participation_type: 'TEAM', min_team_size: 2, max_team_size: 4 },
      members: [validLeader, { ...validMember2, section: '' }],
    });
    expect(missingSection.valid).toBe(false);
    expect(missingSection.code).toBe('INVALID_SECTION');

    const invalidEmail = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Alpha',
      subEvent: { participation_type: 'TEAM', min_team_size: 2, max_team_size: 4 },
      members: [validLeader, { ...validMember2, email: 'bad-email' }],
    });
    expect(invalidEmail.valid).toBe(false);
    expect(invalidEmail.code).toBe('INVALID_EMAIL');

    const invalidPhone = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Alpha',
      subEvent: { participation_type: 'TEAM', min_team_size: 2, max_team_size: 4 },
      members: [validLeader, { ...validMember2, phone: '12345' }],
    });
    expect(invalidPhone.valid).toBe(false);
    expect(invalidPhone.code).toBe('INVALID_PHONE');
  });

  it('enforces dynamic sub-event min_team_size and max_team_size limits', () => {
    const subEvent = { participation_type: 'TEAM' as const, min_team_size: 3, max_team_size: 3 };
    expect(getEffectiveTeamSizeBounds(subEvent)).toEqual({ minTeamSize: 3, maxTeamSize: 3 });

    const tooSmall = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Triad',
      subEvent,
      members: [validLeader, validMember2],
    });
    expect(tooSmall.valid).toBe(false);
    expect(tooSmall.code).toBe('TEAM_TOO_SMALL');

    const exactFit = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Triad',
      subEvent,
      members: [validLeader, validMember2, validMember3],
    });
    expect(exactFit.valid).toBe(true);

    const tooLarge = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Triad',
      subEvent,
      members: [
        validLeader,
        validMember2,
        validMember3,
        { ...validMember2, roll_number: '23EC1A0999', email: 'm4@test.edu' },
      ],
    });
    expect(tooLarge.valid).toBe(false);
    expect(tooLarge.code).toBe('TEAM_TOO_LARGE');
  });

  it('prevents duplicate membership within the same team using normalized college + roll', () => {
    expect(normalizeParticipantRoll(' 23jr1a 0501 ')).toBe('23JR1A0501');
    expect(normalizeParticipantCollege('  kits  akshar   institute of technology ')).toBe(
      'KITS AKSHAR INSTITUTE OF TECHNOLOGY'
    );
    expect(getParticipantIdentityKey('KITS Akshar Institute of Technology', '23jr1a0501')).toBe(
      getParticipantIdentityKey('  kits akshar institute of technology ', '23JR1A 0501')
    );

    const dupInTeam = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Dup Squad',
      subEvent: { participation_type: 'TEAM', min_team_size: 2, max_team_size: 4 },
      members: [
        validLeader,
        {
          ...validLeader,
          name: 'Aarav S.', // Slight spelling difference must still be blocked
          roll_number: ' 23jr1a 0501 ',
          is_leader: false,
        },
      ],
    });
    expect(dupInTeam.valid).toBe(false);
    expect(dupInTeam.code).toBe('DUPLICATE_TEAMMATE_ROLL');
  });

  it('enforces HOME_ONLY and CUSTOM college restriction policies when configured', () => {
    const homeOnlyRes = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Campus Squad',
      subEvent: {
        participation_type: 'TEAM',
        min_team_size: 2,
        max_team_size: 4,
        college_restriction_mode: 'HOME_ONLY',
      },
      members: [validLeader, validMember2],
    });
    expect(homeOnlyRes.valid).toBe(false);
    expect(homeOnlyRes.code).toBe('COLLEGE_NOT_ELIGIBLE');

    const customRes = validateTeamSubmission({
      mode: 'TEAM',
      teamName: 'Allowed Duo',
      subEvent: {
        participation_type: 'TEAM',
        min_team_size: 2,
        max_team_size: 4,
        college_restriction_mode: 'CUSTOM',
        allowed_colleges: [
          'KITS Akshar Institute of Technology',
          'JNTUK University College of Engineering',
        ],
      },
      members: [validLeader, validMember2],
    });
    expect(customRes.valid).toBe(true);
  });
});

describe('Export A / Export B Headers & CSV Formatting', () => {
  it('defines all required columns in Team Summary, Complete Members, and Roster headers', () => {
    expect(TEAM_REGISTRATION_SUMMARY_HEADERS).toContain('Team Leader');
    expect(TEAM_REGISTRATION_SUMMARY_HEADERS).toContain('Leader Roll Number');
    expect(TEAM_REGISTRATION_SUMMARY_HEADERS).toContain('Total Team Members');

    expect(COMPLETE_TEAM_MEMBER_HEADERS).toContain('Is Team Leader');
    expect(COMPLETE_TEAM_MEMBER_HEADERS).toContain('Section');
    expect(COMPLETE_TEAM_MEMBER_HEADERS).toContain('Email Address');
    expect(COMPLETE_TEAM_MEMBER_HEADERS).toContain('Mobile Number');
    expect(COMPLETE_TEAM_MEMBER_HEADERS).toContain('College / Institution');

    expect(REGISTRATION_ROSTER_HEADERS).toContain('Section');
  });

  it('generates RFC-4180 CSV content escaping commas and quotes cleanly', () => {
    const csv = buildCsvContent(
      ['Full Name', 'College / Institution'],
      [['Aarav, S.', 'KITS "Akshar" College']]
    );
    expect(csv.startsWith('\uFEFFFull Name,College / Institution\r\n')).toBe(true);
    expect(csv).toContain('"Aarav, S.","KITS ""Akshar"" College"');
  });
});
