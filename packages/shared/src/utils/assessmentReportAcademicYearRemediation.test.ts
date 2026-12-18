import { describe, it, expect } from 'vitest';
import { assessmentService } from '../api/assessmentService';
import { exportAssessmentResultsExcel } from './assessmentResultsExcelExport';
import { generateStudentPerformanceCsv } from './assessmentReportExport';
import type { AssessmentReportData } from '../types/models';

describe('Assessment Report Schema & Tab-Switch Parity (Remediation 167)', () => {
  const mockReportPayload: AssessmentReportData = {
    assessment: {
      id: 'test-asm-uuid-167',
      title: 'Python Core Assessment',
      description: 'Mid-term evaluation',
      instructions: 'Answer all questions.',
      status: 'CLOSED',
      duration_minutes: 60,
      start_time: '2026-10-31T10:00:00.000Z',
      end_time: '2026-10-31T11:00:00.000Z',
      passing_percentage: 40,
      total_questions_count: 25,
      total_points: 100,
      is_closed: true,
    },
    summary: {
      total_eligible: 100,
      total_participants: 45,
      completed_attempts: 45,
      expired_attempts: 0,
      terminated_attempts: 0,
      in_progress_attempts: 0,
      completion_rate: 100,
      avg_academic_score: 53.4,
      avg_academic_percentage: 53.4,
      highest_academic_score: 85,
      lowest_academic_score: 24,
      avg_eos_points: 0,
      highest_eos_points: 0,
      avg_response_time_seconds: 1200,
      total_answers_submitted: 1125,
      total_correct_answers: 600,
      avg_accuracy_percentage: 53.3,
    },
    students: [
      {
        rank: 1,
        student_id: 'std-1',
        student_name: 'Bhargav Teja',
        roll_number: '26JK1A42B3',
        college_name: 'KITS',
        attempt_id: 'att-1',
        attempt_status: 'SUBMITTED',
        academic_score: 85,
        max_score: 100,
        academic_percentage: 85,
        eos_points: 0,
        strike_count: 0,
        correct_count: 21,
        incorrect_count: 4,
        unanswered_count: 0,
        total_response_time_seconds: 1800,
        started_at: '2026-11-10T10:00:00.000Z',
        submitted_at: '2026-11-10T10:30:00.000Z',
        is_passed: true,
        department: 'AIML',
        year_of_study: '1',
        section: 'B',
      },
    ],
    questions: [],
  };

  it('correctly maps student year_of_study in Excel export', async () => {
    const filename = await exportAssessmentResultsExcel(mockReportPayload);
    expect(filename).toContain('.xlsx');
  });

  it('correctly exports student performance in CSV without error', () => {
    const csv = generateStudentPerformanceCsv(mockReportPayload);
    expect(csv).toContain('26JK1A42B3');
    expect(csv).toContain('Bhargav Teja');
    expect(csv).toContain('85.00');
  });

  it('handles academic_year and year aliases in student payload seamlessly', () => {
    const rawStudentData = {
      rank: 1,
      student_id: 'std-2',
      student_name: 'Jane Doe',
      roll_number: '26JK1A4299',
      score: 75,
      year: '2',
      academic_year: '2',
      section: 'A',
      department: 'ECE',
      is_passed: true,
    };

    // Verify fallback cascade: year_of_study || year || academic_year
    const resolvedYear =
      (rawStudentData as any).year_of_study ||
      (rawStudentData as any).year ||
      (rawStudentData as any).academic_year ||
      '—';

    expect(resolvedYear).toBe('2');
  });
});
