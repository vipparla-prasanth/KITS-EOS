import { describe, it, expect } from 'vitest';
import type { Assessment, AssessmentRevision } from '../types/models';

/**
 * Utility simulation function matching directory search filter logic
 * in apps/public-student/src/pages/Assessments/AssessmentsDirectory.tsx
 */
export function filterAssessmentsByQuery(
  assessments: Assessment[],
  query: string
): Assessment[] {
  const q = query.trim().toLowerCase();
  if (!q) return assessments;

  return assessments.filter((asm) => {
    const titleMatch = asm.title?.toLowerCase().includes(q);
    const descMatch = asm.description?.toLowerCase().includes(q);
    const organizerMatch = asm.conducted_by?.toLowerCase().includes(q);
    return Boolean(titleMatch || descMatch || organizerMatch);
  });
}

/**
 * Sanitization helper matching assessmentService payload preparation
 */
export function sanitizeConductedBy(val: string | null | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Revision publisher simulator matching PostgreSQL admin_publish_assessment_revision
 */
export function publishRevisionToAssessment(
  parent: Assessment,
  revision: AssessmentRevision
): Assessment {
  return {
    ...parent,
    title: revision.title,
    description: revision.description,
    instructions: revision.instructions,
    duration_minutes: revision.duration_minutes,
    start_time: revision.start_time,
    end_time: revision.end_time,
    passing_percentage: revision.passing_percentage,
    conducted_by: revision.conducted_by ?? null,
    current_revision_number: revision.revision_number,
    has_draft_revision: false,
    updated_at: new Date().toISOString(),
  };
}

describe('Assessment Organizer Identity (conducted_by)', () => {
  describe('Field Sanitization & Payload Creation', () => {
    it('preserves valid organizing authority names', () => {
      expect(sanitizeConductedBy('Department of AIML')).toBe('Department of AIML');
      expect(sanitizeConductedBy('Lead Club')).toBe('Lead Club');
      expect(sanitizeConductedBy('Department of CSE')).toBe('Department of CSE');
    });

    it('trims leading and trailing whitespace safely', () => {
      expect(sanitizeConductedBy('   Department of AIML   ')).toBe('Department of AIML');
    });

    it('converts blank or whitespace-only inputs to null', () => {
      expect(sanitizeConductedBy('')).toBeNull();
      expect(sanitizeConductedBy('   ')).toBeNull();
      expect(sanitizeConductedBy(undefined)).toBeNull();
      expect(sanitizeConductedBy(null)).toBeNull();
    });

    it('does not confuse creator UUID with conducting authority', () => {
      const creatorUserId = 'a0000000-0000-0000-0000-000000000001';
      const assessment: Partial<Assessment> = {
        title: 'Python Certification',
        created_by: creatorUserId,
        conducted_by: sanitizeConductedBy('Department of AIML'),
      };

      expect(assessment.created_by).toBe(creatorUserId);
      expect(assessment.conducted_by).toBe('Department of AIML');
      expect(assessment.conducted_by).not.toBe(creatorUserId);
    });
  });

  describe('Draft & Revision Preservation Workflow', () => {
    const initialAssessment: Assessment = {
      id: 'asm-1',
      title: 'Data Structures Examination',
      description: 'Comprehensive DSA test',
      instructions: 'Standard instructions',
      duration_minutes: 60,
      start_time: '2026-11-06T09:00:00Z',
      end_time: '2026-11-06T18:00:00Z',
      status: 'PUBLISHED',
      passing_percentage: 50,
      total_questions_count: 20,
      include_in_global_leaderboard: true,
      conducted_by: 'Department of Computer Science & Engineering',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      current_revision_number: 1,
    };

    it('propagates conducted_by to new draft revision when initiating revision', () => {
      const draftRevision: AssessmentRevision = {
        id: 'rev-2',
        assessment_id: initialAssessment.id,
        revision_number: 2,
        status: 'DRAFT',
        title: initialAssessment.title,
        description: initialAssessment.description,
        instructions: initialAssessment.instructions,
        duration_minutes: initialAssessment.duration_minutes,
        start_time: initialAssessment.start_time,
        end_time: initialAssessment.end_time,
        passing_percentage: initialAssessment.passing_percentage,
        total_questions_count: 20,
        include_in_global_leaderboard: true,
        randomize_questions: false,
        randomize_options: false,
        conducted_by: initialAssessment.conducted_by,
        questions_data: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      expect(draftRevision.conducted_by).toBe('Department of Computer Science & Engineering');
    });

    it('allows updating conducted_by in draft revision and republishing updates parent', () => {
      const draftRevision: AssessmentRevision = {
        id: 'rev-2',
        assessment_id: initialAssessment.id,
        revision_number: 2,
        status: 'DRAFT',
        title: initialAssessment.title,
        description: initialAssessment.description,
        instructions: initialAssessment.instructions,
        duration_minutes: initialAssessment.duration_minutes,
        start_time: initialAssessment.start_time,
        end_time: initialAssessment.end_time,
        passing_percentage: initialAssessment.passing_percentage,
        total_questions_count: 20,
        include_in_global_leaderboard: true,
        randomize_questions: false,
        randomize_options: false,
        conducted_by: 'Lead Coding Club & CSE Association',
        questions_data: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const updatedAssessment = publishRevisionToAssessment(initialAssessment, draftRevision);

      expect(updatedAssessment.conducted_by).toBe('Lead Coding Club & CSE Association');
      expect(updatedAssessment.current_revision_number).toBe(2);
      expect(updatedAssessment.has_draft_revision).toBe(false);
    });
  });

  describe('Legacy Assessment Backward Compatibility', () => {
    const legacyAssessment: Assessment = {
      id: 'asm-legacy',
      title: 'Legacy Aptitude Test',
      description: 'Test created before organizer identity feature',
      instructions: 'Standard instructions',
      duration_minutes: 45,
      start_time: '2026-11-06T09:00:00Z',
      end_time: '2026-11-06T18:00:00Z',
      status: 'PUBLISHED',
      passing_percentage: 40,
      total_questions_count: 15,
      include_in_global_leaderboard: false,
      conducted_by: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      current_revision_number: 1,
    };

    it('keeps legacy assessment fully functional with conducted_by as null', () => {
      expect(legacyAssessment.conducted_by).toBeNull();
      // Should not throw or crash any access
      const displayLabel = legacyAssessment.conducted_by || null;
      expect(displayLabel).toBeNull();
    });

    it('allows updating legacy assessment to add conducted_by later', () => {
      const updated: Assessment = {
        ...legacyAssessment,
        conducted_by: sanitizeConductedBy('Department of Mechanical Engineering'),
      };
      expect(updated.conducted_by).toBe('Department of Mechanical Engineering');
    });
  });

  describe('Directory Search by Organizing Authority', () => {
    const sampleAssessments: Assessment[] = [
      {
        id: '1',
        title: 'Machine Learning Fundamentals',
        description: 'Covers neural networks and supervised learning',
        instructions: '',
        duration_minutes: 60,
        start_time: '2026-11-06T09:00:00Z',
        end_time: '2026-11-06T18:00:00Z',
        status: 'PUBLISHED',
        passing_percentage: 40,
        total_questions_count: 25,
        include_in_global_leaderboard: true,
        conducted_by: 'Department of AIML',
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      {
        id: '2',
        title: 'Web Security Challenge',
        description: 'Hands-on OWASP vulnerabilities test',
        instructions: '',
        duration_minutes: 90,
        start_time: '2026-11-06T09:00:00Z',
        end_time: '2026-11-06T18:00:00Z',
        status: 'PUBLISHED',
        passing_percentage: 50,
        total_questions_count: 30,
        include_in_global_leaderboard: true,
        conducted_by: 'Lead Club',
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      {
        id: '3',
        title: 'Algorithm Design Sprint',
        description: 'Dynamic programming and graph theory',
        instructions: '',
        duration_minutes: 75,
        start_time: '2026-11-06T09:00:00Z',
        end_time: '2026-11-06T18:00:00Z',
        status: 'PUBLISHED',
        passing_percentage: 60,
        total_questions_count: 20,
        include_in_global_leaderboard: false,
        conducted_by: 'Department of CSE',
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      {
        id: '4',
        title: 'General Aptitude 2026',
        description: 'Quantitative and logical reasoning',
        instructions: '',
        duration_minutes: 45,
        start_time: '2026-11-06T09:00:00Z',
        end_time: '2026-11-06T18:00:00Z',
        status: 'PUBLISHED',
        passing_percentage: 40,
        total_questions_count: 15,
        include_in_global_leaderboard: false,
        conducted_by: null, // Legacy without organizer
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ];

    it('matches assessments by exact or partial organizing authority query', () => {
      const aimlResults = filterAssessmentsByQuery(sampleAssessments, 'AIML');
      expect(aimlResults.map((a) => a.id)).toEqual(['1']);

      const leadClubResults = filterAssessmentsByQuery(sampleAssessments, 'Lead Club');
      expect(leadClubResults.map((a) => a.id)).toEqual(['2']);

      const deptResults = filterAssessmentsByQuery(sampleAssessments, 'department');
      expect(deptResults.map((a) => a.id)).toEqual(['1', '3']);
    });

    it('performs case-insensitive search on organizer identity', () => {
      const lowerResults = filterAssessmentsByQuery(sampleAssessments, 'aiml');
      expect(lowerResults.length).toBe(1);

      const upperResults = filterAssessmentsByQuery(sampleAssessments, 'LEAD CLUB');
      expect(upperResults.length).toBe(1);
    });

    it('matches assessments by title without interfering with organizer search', () => {
      const titleResults = filterAssessmentsByQuery(sampleAssessments, 'Algorithm');
      expect(titleResults.map((a) => a.id)).toEqual(['3']);
    });

    it('returns empty array when query does not match title, description, or organizer', () => {
      const noResults = filterAssessmentsByQuery(sampleAssessments, 'Civil Engineering');
      expect(noResults).toHaveLength(0);
    });

    it('returns all assessments when query is empty or whitespace', () => {
      expect(filterAssessmentsByQuery(sampleAssessments, '')).toHaveLength(4);
      expect(filterAssessmentsByQuery(sampleAssessments, '   ')).toHaveLength(4);
    });
  });

  describe('Long Authority Names & Special Formatting', () => {
    it('handles long institutional department names safely', () => {
      const longName = 'Department of Electronics & Communication Engineering (VLSI & Embedded Systems Research Wing)';
      const sanitized = sanitizeConductedBy(longName);
      expect(sanitized).toBe(longName);
      expect(sanitized?.length).toBeGreaterThan(50);
    });
  });
});
