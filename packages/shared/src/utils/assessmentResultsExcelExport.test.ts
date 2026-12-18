import { describe, it, expect } from 'vitest';
import {
  isAssessmentResultsReleased,
  getAssessmentResultsExcelFilename,
  naturalCompareRollNumbers,
  prepareEligibleStudentsForExport,
  createAssessmentResultsWorkbook,
} from './assessmentResultsExcelExport';
import type { AssessmentReportData, AssessmentReportStudent } from '../types/models';

function getMockAssessmentReport(overrides?: Partial<AssessmentReportData['assessment']>): AssessmentReportData {
  return {
    assessment: {
      id: 'mock-assessment-uuid-1',
      title: 'Operating Systems & Concurrency Final',
      description: 'Official end-of-semester examination',
      instructions: 'Strict proctoring active',
      status: 'CLOSED',
      duration_minutes: 60,
      start_time: '2026-10-31T09:00:00.000Z',
      end_time: '2026-10-31T10:00:00.000Z',
      actual_start_time: '2026-10-31T09:00:00.000Z',
      actual_end_time: '2026-10-31T10:00:00.000Z',
      passing_percentage: 40,
      total_questions_count: 25,
      total_points: 100,
      report_finalized_at: '2026-10-31T10:00:05.000Z',
      closed_at: '2026-10-31T10:00:00.000Z',
      closed_by: 'COORDINATOR',
      is_closed: true,
      ...overrides,
    },
    summary: {
      total_eligible: 100,
      total_participants: 4,
      completed_attempts: 3,
      expired_attempts: 1,
      terminated_attempts: 0,
      in_progress_attempts: 0,
      completion_rate: 100,
      avg_academic_score: 65,
      avg_academic_percentage: 65,
      highest_academic_score: 90,
      lowest_academic_score: 35,
      avg_eos_points: 0,
      highest_eos_points: 0,
      avg_response_time_seconds: 45,
      total_answers_submitted: 100,
      total_correct_answers: 65,
      avg_accuracy_percentage: 65,
    },
    students: [
      {
        rank: 1,
        student_id: 'std-uuid-3',
        student_name: 'Carol Danvers',
        roll_number: '22AK1A0510',
        college_name: 'KITS Akshar Institute of Technology',
        email: 'carol@kitsakshar.ac.in',
        attempt_id: 'att-3',
        attempt_status: 'SUBMITTED',
        academic_score: 90,
        max_score: 100,
        academic_percentage: 90,
        eos_points: 0,
        correct_count: 22,
        incorrect_count: 3,
        unanswered_count: 0,
        total_response_time_seconds: 500,
        started_at: '2026-10-31T09:02:00.000Z',
        submitted_at: '2026-10-31T09:50:00.000Z',
        is_passed: true,
        department: 'CSE',
        year_of_study: '3',
        section: 'A',
      },
      {
        rank: 2,
        student_id: 'std-uuid-1',
        student_name: 'Alice Smith',
        roll_number: '022AK1A0501', // Leading zero test
        college_name: 'KITS Akshar Institute of Technology',
        email: 'alice@kitsakshar.ac.in',
        attempt_id: 'att-1',
        attempt_status: 'SUBMITTED',
        academic_score: 75.5,
        max_score: 100,
        academic_percentage: 75.5,
        eos_points: 0,
        correct_count: 18,
        incorrect_count: 7,
        unanswered_count: 0,
        total_response_time_seconds: 600,
        started_at: '2026-10-31T09:01:00.000Z',
        submitted_at: '2026-10-31T09:55:00.000Z',
        is_passed: true,
        department: 'CSE',
        year_of_study: '3',
        section: 'B',
      },
      {
        rank: 3,
        student_id: 'std-uuid-2',
        student_name: 'Bob Jones',
        roll_number: '22AK1A0502',
        college_name: 'KITS Akshar Institute of Technology',
        email: 'bob@kitsakshar.ac.in',
        attempt_id: 'att-2',
        attempt_status: 'EXPIRED',
        academic_score: 35.0, // Below 40 -> FAIL
        max_score: 100,
        academic_percentage: 35.0,
        eos_points: 0,
        correct_count: 8,
        incorrect_count: 17,
        unanswered_count: 0,
        total_response_time_seconds: 700,
        started_at: '2026-10-31T09:00:00.000Z',
        submitted_at: '2026-10-31T10:00:00.000Z',
        is_passed: false,
        department: 'ECE',
        year_of_study: '3',
        section: 'C',
      },
      {
        rank: 4,
        student_id: 'std-uuid-4',
        student_name: 'Dave Miller',
        roll_number: '22AK1A0505',
        college_name: 'KITS Akshar Institute of Technology',
        email: 'dave@kitsakshar.ac.in',
        attempt_id: 'att-4',
        attempt_status: 'SUBMITTED',
        academic_score: 40.0, // Exactly 40 -> PASS
        max_score: 100,
        academic_percentage: 40.0,
        eos_points: 0,
        correct_count: 10,
        incorrect_count: 15,
        unanswered_count: 0,
        total_response_time_seconds: 650,
        started_at: '2026-10-31T09:03:00.000Z',
        submitted_at: '2026-10-31T09:58:00.000Z',
        is_passed: true,
        department: 'IT',
        year_of_study: '3',
        section: 'A',
      },
    ],
    questions: [],
    feedback: null,
    generated_at: '2026-10-31T10:05:00.000Z',
  };
}

describe('assessmentResultsExcelExport: Confidentiality & Release Validation', () => {
  const pastTime = new Date('2026-11-01T12:00:00.000Z');

  it('denies export if assessment status is PUBLISHED even if scheduled end_time has passed', () => {
    const asm = {
      status: 'PUBLISHED',
      end_time: '2026-10-31T10:00:00.000Z',
    };
    expect(isAssessmentResultsReleased(asm, pastTime)).toBe(false);
  });

  it('denies export if assessment end_time is NULL', () => {
    const asm = {
      status: 'CLOSED',
      end_time: null,
    };
    expect(isAssessmentResultsReleased(asm, pastTime)).toBe(false);
  });

  it('denies export if assessment is CLOSED but end_time is in the future', () => {
    const asm = {
      status: 'CLOSED',
      end_time: '2026-11-05T10:00:00.000Z',
    };
    const currentTime = new Date('2026-11-02T10:00:00.000Z');
    expect(isAssessmentResultsReleased(asm, currentTime)).toBe(false);
  });

  it('allows export when assessment is CLOSED and end_time has elapsed', () => {
    const asm = {
      status: 'CLOSED',
      end_time: '2026-10-31T10:00:00.000Z',
    };
    expect(isAssessmentResultsReleased(asm, pastTime)).toBe(true);
  });
});

describe('assessmentResultsExcelExport: Filename Sanitization', () => {
  it('formats filename as KITS-EOS_[Assessment_Title]_Results.xlsx and sanitizes invalid characters', () => {
    const filename = getAssessmentResultsExcelFilename('Final Exam: C++ / OOP & Systems (2026)');
    expect(filename).toBe('KITS-EOS_Final_Exam_C_OOP_Systems_2026_Results.xlsx');
    expect(filename.startsWith('KITS-EOS_')).toBe(true);
    expect(filename.endsWith('_Results.xlsx')).toBe(true);
  });
});

describe('assessmentResultsExcelExport: Roll Number Sorting & Deduplication', () => {
  it('correctly sorts roll numbers alphanumerically with natural ordering', () => {
    const rolls = ['22AK1A0510', '22AK1A0502', '22AK1A0501', '022AK1A0500'];
    rolls.sort(naturalCompareRollNumbers);
    expect(rolls).toEqual(['022AK1A0500', '22AK1A0501', '22AK1A0502', '22AK1A0510']);
  });

  it('deduplicates multiple attempts for the same candidate keeping highest score', () => {
    const students: AssessmentReportStudent[] = [
      {
        rank: 1,
        student_id: 'std-1',
        student_name: 'John Doe',
        roll_number: '22AK1A0501',
        college_name: 'KITS',
        attempt_id: 'att-1a',
        attempt_status: 'SUBMITTED',
        academic_score: 50,
        max_score: 100,
        academic_percentage: 50,
        eos_points: 0,
        correct_count: 10,
        incorrect_count: 10,
        unanswered_count: 0,
        total_response_time_seconds: 300,
        started_at: '2026-10-31T09:00:00Z',
        is_passed: true,
      },
      {
        rank: 2,
        student_id: 'std-1',
        student_name: 'John Doe',
        roll_number: '22AK1A0501',
        college_name: 'KITS',
        attempt_id: 'att-1b',
        attempt_status: 'SUBMITTED',
        academic_score: 75,
        max_score: 100,
        academic_percentage: 75,
        eos_points: 0,
        correct_count: 15,
        incorrect_count: 5,
        unanswered_count: 0,
        total_response_time_seconds: 280,
        started_at: '2026-10-31T09:15:00Z',
        is_passed: true,
      },
    ];

    const prepared = prepareEligibleStudentsForExport(students);
    expect(prepared.length).toBe(1);
    expect(prepared[0].academic_score).toBe(75);
  });

  it('excludes non-finalized attempts (e.g. IN_PROGRESS)', () => {
    const students: any[] = [
      {
        student_id: 'std-active',
        roll_number: '22AK1A0599',
        attempt_status: 'IN_PROGRESS',
        academic_score: 0,
      },
      {
        student_id: 'std-closed',
        roll_number: '22AK1A0598',
        attempt_status: 'SUBMITTED',
        academic_score: 80,
      },
    ];

    const prepared = prepareEligibleStudentsForExport(students);
    expect(prepared.length).toBe(1);
    expect(prepared[0].student_id).toBe('std-closed');
  });
});

describe('assessmentResultsExcelExport: Workbook Structure & Content', () => {
  const testTime = new Date('2026-11-01T12:00:00.000Z');

  it('generates an authentic Excel workbook with exact 8 columns in exact requested order', async () => {
    const report = getMockAssessmentReport();
    const { workbook, filename } = await createAssessmentResultsWorkbook(report, {
      currentTime: testTime,
    });

    expect(filename).toBe('KITS-EOS_Operating_Systems_Concurrency_Final_Results.xlsx');

    const ws = workbook.getWorksheet('Assessment Results');
    expect(ws).toBeDefined();

    // Check Row 1: Title
    const row1 = ws.getRow(1);
    expect(row1.getCell(1).value).toBe('Operating Systems & Concurrency Final');

    // Check Row 2: Metadata (Total marks & Passing criteria)
    const row2 = ws.getRow(2);
    const metaText = String(row2.getCell(1).value);
    expect(metaText).toContain('Total Marks: 100');
    expect(metaText).toContain('Passing Criteria: 40%');
    expect(metaText).toContain('Status: CLOSED');

    // Check Row 4: Exact 8 Headers
    const expectedHeaders = [
      'S.No',
      'Roll No',
      'Name',
      'Dept',
      'Year',
      'Section',
      'Marks Obtained',
      'Pass/Fail',
    ];

    const headerRow = ws.getRow(4);
    expectedHeaders.forEach((expected, idx) => {
      expect(headerRow.getCell(idx + 1).value).toBe(expected);
    });

    // Check Data Rows: Sorted by Highest Score -> Lowest Score (Phase 3 Requirement)
    // Carol (90) -> Alice (75.5) -> Dave (40) -> Bob (35)
    // Row 5: Carol Danvers (Score 90 -> PASS, Rank 1)
    expect(ws.getRow(5).getCell(1).value).toBe(1); // S.No
    expect(ws.getRow(5).getCell(2).value).toBe('22AK1A0510');
    expect(ws.getRow(5).getCell(3).value).toBe('Carol Danvers');
    expect(ws.getRow(5).getCell(7).value).toBe(90);
    expect(ws.getRow(5).getCell(8).value).toBe('PASS');

    // Row 6: Alice Smith (Score 75.5 -> PASS, Rank 2)
    expect(ws.getRow(6).getCell(1).value).toBe(2);
    expect(ws.getRow(6).getCell(2).value).toBe('022AK1A0501'); // Roll with preserved leading zero
    expect(ws.getRow(6).getCell(2).numFmt).toBe('@'); // Text cell format
    expect(ws.getRow(6).getCell(3).value).toBe('Alice Smith');
    expect(ws.getRow(6).getCell(4).value).toBe('CSE');
    expect(ws.getRow(6).getCell(5).value).toBe('3');
    expect(ws.getRow(6).getCell(6).value).toBe('B');
    expect(ws.getRow(6).getCell(7).value).toBe(75.5); // Numeric marks
    expect(ws.getRow(6).getCell(8).value).toBe('PASS');

    // Row 7: Dave Miller (Score 40 == 40 -> PASS threshold boundary, Rank 3)
    expect(ws.getRow(7).getCell(1).value).toBe(3);
    expect(ws.getRow(7).getCell(2).value).toBe('22AK1A0505');
    expect(ws.getRow(7).getCell(7).value).toBe(40);
    expect(ws.getRow(7).getCell(8).value).toBe('PASS');

    // Row 8: Bob Jones (Score 35 < 40 -> FAIL, Rank 4)
    expect(ws.getRow(8).getCell(1).value).toBe(4);
    expect(ws.getRow(8).getCell(2).value).toBe('22AK1A0502');
    expect(ws.getRow(8).getCell(3).value).toBe('Bob Jones');
    expect(ws.getRow(8).getCell(7).value).toBe(35);
    expect(ws.getRow(8).getCell(8).value).toBe('FAIL');

    // Check Summary Block below table
    // 4 data rows (5, 6, 7, 8), spacing on 9, summary on 10..13
    const sumTotalRow = ws.getRow(10);
    expect(sumTotalRow.getCell(2).value).toBe('Total Candidates Evaluated:');
    expect(sumTotalRow.getCell(3).value).toBe(4);

    const sumPassedRow = ws.getRow(11);
    expect(sumPassedRow.getCell(2).value).toBe('Candidates Passed:');
    expect(String(sumPassedRow.getCell(3).value)).toContain('3 (75.0%)');

    const sumFailedRow = ws.getRow(12);
    expect(sumFailedRow.getCell(2).value).toBe('Candidates Failed:');
    expect(String(sumFailedRow.getCell(3).value)).toContain('1 (25.0%)');

    // Verify AutoFilter is set on columns 1-8
    expect(ws.autoFilter).toEqual({
      from: { row: 4, column: 1 },
      to: { row: 4, column: 8 },
    });
  }, 30000);

  it('throws confidentiality error if assessment is unreleased', async () => {
    const report = getMockAssessmentReport({
      status: 'PUBLISHED',
      end_time: '2026-11-05T10:00:00.000Z',
    });

    await expect(
      createAssessmentResultsWorkbook(report, { currentTime: testTime })
    ).rejects.toThrow(/Assessment results remain confidential/);
  });

  it('handles empty student list gracefully without crash', async () => {
    const report = getMockAssessmentReport();
    report.students = [];

    const { workbook } = await createAssessmentResultsWorkbook(report, {
      currentTime: testTime,
    });

    const ws = workbook.getWorksheet('Assessment Results');
    expect(ws).toBeDefined();

    const emptyCell = ws.getRow(5).getCell(1);
    expect(String(emptyCell.value)).toContain('No finalized candidate attempt records');
  });
});
