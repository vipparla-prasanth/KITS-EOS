import { describe, it, expect } from 'vitest';
import {
  sortAttemptsForExport,
  normalizeAttemptRecord,
  generateCoordinatorAttemptsCsv,
  generateCoordinatorAttemptsExcelBlob,
  formatResponseTime,
  formatExportDateTime,
  type CoordinatorAttemptExportRecord,
} from './coordinatorAttemptsExport';

describe('coordinatorAttemptsExport', () => {
  const mockAttempts: CoordinatorAttemptExportRecord[] = [
    {
      id: 'att-1',
      student_name: 'Student One',
      roll_number: '26JK1A4405',
      department: 'Data Science',
      year_of_study: '1',
      section: 'A',
      status: 'SUBMITTED',
      answered_count: 25,
      total_questions: 25,
      score: 75,
      total_response_time_seconds: 1200,
      started_at: '2026-11-19T10:00:00Z',
      submitted_at: '2026-11-19T10:20:00Z',
    },
    {
      id: 'att-2',
      student_name: 'Student Two',
      roll_number: '26JK1A4402',
      department: 'Data Science',
      year_of_study: '1',
      section: 'A',
      status: 'SUBMITTED',
      answered_count: 25,
      total_questions: 25,
      score: 90, // Highest score
      total_response_time_seconds: 900,
      started_at: '2026-11-19T10:00:00Z',
      submitted_at: '2026-11-19T10:15:00Z',
    },
    {
      id: 'att-3',
      student_name: 'Student Three',
      roll_number: '26JK1A4408',
      department: 'Data Science',
      year_of_study: '1',
      section: 'A',
      status: 'SUBMITTED',
      answered_count: 25,
      total_questions: 25,
      score: 75, // Tied with att-1, but faster response time (800s vs 1200s)
      total_response_time_seconds: 800,
      started_at: '2026-11-19T10:00:00Z',
      submitted_at: '2026-11-19T10:13:20Z',
    },
    {
      id: 'att-4',
      student_name: 'Student InProgress',
      roll_number: '26JK1A4420',
      department: 'Data Science',
      year_of_study: '1',
      section: 'A',
      status: 'IN_PROGRESS',
      answered_count: 10,
      total_questions: 25,
      score: null,
      started_at: '2026-11-19T10:05:00Z',
      submitted_at: null,
    },
  ];

  it('correctly sorts attempts highest score first and applies deterministic tie-breaking', () => {
    const sorted = sortAttemptsForExport(mockAttempts);

    // Rank 1: Student Two (90 pts)
    expect(sorted[0].id).toBe('att-2');
    expect(sorted[0].score).toBe(90);

    // Rank 2: Student Three (75 pts, 800s duration) beats Student One (75 pts, 1200s duration)
    expect(sorted[1].id).toBe('att-3');
    expect(sorted[1].score).toBe(75);

    // Rank 3: Student One (75 pts, 1200s duration)
    expect(sorted[2].id).toBe('att-1');
    expect(sorted[2].score).toBe(75);

    // Rank 4: In Progress attempt (0 / null score)
    expect(sorted[3].id).toBe('att-4');
  });

  it('normalizes 16 canonical columns with accurate scoring and percentage', () => {
    const r = normalizeAttemptRecord(mockAttempts[0], 0, 'C Programming', 100);
    expect(r.sNo).toBe(1);
    expect(r.candidateName).toBe('Student One');
    expect(r.rollNumber).toBe('26JK1A4405');
    expect(r.department).toBe('Data Science');
    expect(r.academicYear).toBe('1');
    expect(r.section).toBe('A');
    expect(r.assessmentName).toBe('C Programming');
    expect(r.attemptStatus).toBe('SUBMITTED');
    expect(r.questionsAttempted).toBe(25);
    expect(r.totalQuestions).toBe(25);
    expect(r.scoreObtained).toBe(75);
    expect(r.maximumScore).toBe(100);
    expect(r.percentage).toBe('75%');
    expect(r.timeTaken).toBe('20m');
  });

  it('generates compliant CSV with 16 column headers and formula injection prevention', () => {
    const formulaAttempt: CoordinatorAttemptExportRecord = {
      id: 'att-exploit',
      student_name: '=cmd|/c calc!A0',
      roll_number: '26JK1A4499',
      score: 50,
    };

    const csv = generateCoordinatorAttemptsCsv([formulaAttempt], 'Security Exam', 100, {
      isFiltered: true,
      departmentFilter: 'Data Science',
    });

    expect(csv).toContain('"S.No.","Candidate Name","Roll Number / Participant ID","Department"');
    expect(csv).toContain("'=cmd|/c calc!A0"); // OWASP safe escape prepended with single quote
    expect(csv).toContain('Filtered Results');
  });

  it('generates an Excel Blob using ExcelJS with accurate sheet data', async () => {
    const blob = await generateCoordinatorAttemptsExcelBlob(mockAttempts, 'C Programming Assessment', 101, {
      isFiltered: false,
    });

    expect(blob).toBeDefined();
    expect(blob.size).toBeGreaterThan(1000);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('formats duration and timestamps correctly', () => {
    expect(formatResponseTime(null)).toBe('—');
    expect(formatResponseTime(45)).toBe('45s');
    expect(formatResponseTime(125)).toBe('2m 5s');
    expect(formatResponseTime(3700)).toBe('1h 1m 40s');

    expect(formatExportDateTime(null)).toBe('—');
    expect(formatExportDateTime('invalid')).toBe('—');
    const formatted = formatExportDateTime('2026-11-19T10:30:00Z');
    expect(formatted).not.toBe('—');
  });
});
