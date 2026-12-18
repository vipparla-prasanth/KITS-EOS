/**
 * KITS-EOS Coordinator Assessment Attempts Export Utility
 * 
 * Provides institutional-grade Excel (.xlsx) and CSV exports for Candidate Attempts & Participants
 * within the Coordinator Assessment Portal.
 * 
 * Columns (16 Standard Fields):
 * 1. S.No.
 * 2. Candidate Name
 * 3. Roll Number / Participant ID
 * 4. Department
 * 5. Academic Year
 * 6. Section
 * 7. Assessment Name
 * 8. Attempt Status
 * 9. Questions Attempted
 * 10. Total Questions
 * 11. Score Obtained
 * 12. Maximum Score
 * 13. Percentage
 * 14. Start Time
 * 15. Submission Time
 * 16. Time Taken
 * 
 * Deterministic Sorting:
 * 1. Highest score to lowest score (descending)
 * 2. Shortest response time (fastest first)
 * 3. Earliest submission timestamp
 * 4. Natural roll number comparison
 */

// Dynamic import('exceljs') inside generateCoordinatorAttemptsExcelBlob avoids pulling ExcelJS into initial app bundles

export interface CoordinatorAttemptExportRecord {
  id: string;
  student_name?: string | null;
  guest_full_name?: string | null;
  roll_number?: string | null;
  guest_roll_number?: string | null;
  department?: string | null;
  guest_department?: string | null;
  academic_year?: string | number | null;
  year_of_study?: string | number | null;
  section?: string | null;
  guest_section?: string | null;
  assessment_title?: string | null;
  status?: string | null;
  answered_count?: number | null;
  total_questions?: number | null;
  total_questions_count?: number | null;
  score?: number | null;
  question_score?: number | null;
  started_at?: string | null;
  submitted_at?: string | null;
  total_response_time_seconds?: number | null;
  duration_seconds?: number | null;
  students?: {
    full_name?: string | null;
    roll_number?: string | null;
    department?: string | null;
    year_of_study?: string | number | null;
    section?: string | null;
  } | null;
  answers?: Record<string, any> | null;
}

export interface CoordinatorExportFilterOptions {
  isFiltered?: boolean;
  departmentFilter?: string;
  yearFilter?: string;
  sectionFilter?: string;
  statusFilter?: string;
  searchQuery?: string;
}

// Institutional Theme ARGB Colors
const EXCEL_THEME = {
  AKSHAR_BLUE: 'FF003366',
  KITS_RED: 'FFC8102E',
  WHITE: 'FFFFFFFF',
  DARK_SLATE: 'FF0F172A',
  SLATE_BODY: 'FF1E293B',
  SLATE_MUTED: 'FF475569',
  LIGHT_BG: 'FFF8FAFC',
  TITLE_BG: 'FFF1F5F9',
  BORDER_HEADER: 'FFCBD5E1',
  BORDER_BODY: 'FFE2E8F0',
  PASS_BG: 'FFDCFCE7',
  PASS_TEXT: 'FF166534',
  FAIL_BG: 'FFFEE2E2',
  FAIL_TEXT: 'FF991B1B',
  WARN_BG: 'FFFEF3C7',
  WARN_TEXT: 'FF92400E',
} as const;

/**
 * Format duration in seconds to readable time (e.g., "16m 43s" or "1h 12m")
 */
export function formatResponseTime(seconds?: number | null): string {
  if (seconds === null || seconds === undefined || isNaN(seconds) || seconds <= 0) {
    return '—';
  }
  const totalSec = Math.round(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hrs > 0) {
    if (mins > 0 && secs > 0) return `${hrs}h ${mins}m ${secs}s`;
    if (mins > 0) return `${hrs}h ${mins}m`;
    if (secs > 0) return `${hrs}h ${secs}s`;
    return `${hrs}h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

/**
 * Format ISO datetime string to 12-hour institutional format
 */
export function formatExportDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Natural comparison for roll numbers (e.g., 26JK1A4401 before 26JK1A4410)
 */
function naturalCompare(a?: string | null, b?: string | null): number {
  return (a || '').trim().localeCompare((b || '').trim(), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Sorts attempts according to the official deterministic leaderboard ranking policy:
 * 1. Score DESC (highest first)
 * 2. Total Response Time ASC (fastest first)
 * 3. Submission Timestamp ASC (earliest first)
 * 4. Roll Number ASC (natural alphabetical)
 */
export function sortAttemptsForExport<T extends CoordinatorAttemptExportRecord>(attempts: T[]): T[] {
  return [...attempts].sort((a, b) => {
    const rawScoreA = a.score ?? a.question_score ?? 0;
    const rawScoreB = b.score ?? b.question_score ?? 0;
    const scoreA = typeof rawScoreA === 'number' && !isNaN(rawScoreA) ? rawScoreA : Number(rawScoreA) || 0;
    const scoreB = typeof rawScoreB === 'number' && !isNaN(rawScoreB) ? rawScoreB : Number(rawScoreB) || 0;

    if (Math.abs(scoreB - scoreA) > 1e-6) {
      return scoreB - scoreA;
    }

    const timeA = Number(a.total_response_time_seconds ?? a.duration_seconds ?? 0);
    const timeB = Number(b.total_response_time_seconds ?? b.duration_seconds ?? 0);
    if (Math.abs(timeA - timeB) > 1e-4) {
      return timeA - timeB;
    }

    const subA = new Date(a.submitted_at || a.started_at || 0).getTime();
    const subB = new Date(b.submitted_at || b.started_at || 0).getTime();
    if (subA !== subB) {
      return subA - subB;
    }

    const rollA = a.roll_number || a.guest_roll_number || a.students?.roll_number || '';
    const rollB = b.roll_number || b.guest_roll_number || b.students?.roll_number || '';
    return naturalCompare(rollA, rollB);
  });
}

/**
 * Extracts normalized candidate details from an attempt record
 */
export function normalizeAttemptRecord(
  att: CoordinatorAttemptExportRecord,
  index: number,
  assessmentTitle: string,
  totalPossiblePoints: number
) {
  const candidateName =
    att.student_name ||
    att.guest_full_name ||
    att.students?.full_name ||
    'Candidate';
  const rollNumber =
    att.roll_number ||
    att.guest_roll_number ||
    att.students?.roll_number ||
    'N/A';
  const department =
    att.department ||
    att.guest_department ||
    att.students?.department ||
    '—';
  const academicYear =
    att.academic_year ||
    att.year_of_study ||
    att.students?.year_of_study ||
    '—';
  const section =
    att.section ||
    att.guest_section ||
    att.students?.section ||
    '—';

  const status = att.status || 'UNKNOWN';
  const answeredCount =
    att.answered_count ??
    (att.answers ? Object.keys(att.answers).length : 0);
  const totalQuestions =
    att.total_questions ||
    att.total_questions_count ||
    0;

  const scoreObtained =
    att.score !== null && att.score !== undefined
      ? Number(att.score)
      : att.question_score !== null && att.question_score !== undefined
      ? Number(att.question_score)
      : 0;

  const maxPoints = totalPossiblePoints > 0 ? totalPossiblePoints : 100;
  const percentage = maxPoints > 0 ? Number(((scoreObtained / maxPoints) * 100).toFixed(1)) : 0;

  const startTime = formatExportDateTime(att.started_at);
  const submissionTime = formatExportDateTime(att.submitted_at);
  const timeTaken = formatResponseTime(att.total_response_time_seconds ?? att.duration_seconds);

  return {
    sNo: index + 1,
    candidateName,
    rollNumber,
    department,
    academicYear,
    section,
    assessmentName: assessmentTitle,
    attemptStatus: status,
    questionsAttempted: answeredCount,
    totalQuestions,
    scoreObtained,
    maximumScore: maxPoints,
    percentage: `${percentage}%`,
    percentageNum: percentage,
    startTime,
    submissionTime,
    timeTaken,
  };
}

// OWASP CSV Injection Sanitizer
const FORMULA_CHARS = ['=', '+', '-', '@', '\t', '\r'];
function sanitizeCsvValue(val: any): string {
  if (val === null || val === undefined) return '""';
  let s = String(val);
  if (s.length > 0 && FORMULA_CHARS.some((c) => s.startsWith(c))) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Generates CSV string for Coordinator Assessment Attempts
 */
export function generateCoordinatorAttemptsCsv(
  attempts: CoordinatorAttemptExportRecord[],
  assessmentTitle: string,
  totalPossiblePoints: number = 100,
  filterOptions?: CoordinatorExportFilterOptions
): string {
  const sorted = sortAttemptsForExport(attempts);

  const headers = [
    'S.No.',
    'Candidate Name',
    'Roll Number / Participant ID',
    'Department',
    'Academic Year',
    'Section',
    'Assessment Name',
    'Attempt Status',
    'Questions Attempted',
    'Total Questions',
    'Score Obtained',
    'Maximum Score',
    'Percentage',
    'Start Time',
    'Submission Time',
    'Time Taken',
  ];

  const lines: string[] = [];

  // Metadata comments in CSV header
  lines.push(`# EVALIX Institutional Assessment Attempts Export`);
  lines.push(`# Assessment: ${assessmentTitle}`);
  lines.push(`# Export Type: ${filterOptions?.isFiltered ? 'Filtered Results' : 'Overall Results'}`);
  lines.push(`# Total Candidates Exported: ${sorted.length}`);
  lines.push(`# Generated At: ${new Date().toISOString()}`);

  lines.push(headers.map(sanitizeCsvValue).join(','));

  sorted.forEach((att, idx) => {
    const row = normalizeAttemptRecord(att, idx, assessmentTitle, totalPossiblePoints);
    const cells = [
      row.sNo,
      row.candidateName,
      row.rollNumber,
      row.department,
      row.academicYear,
      row.section,
      row.assessmentName,
      row.attemptStatus,
      row.questionsAttempted,
      row.totalQuestions,
      row.scoreObtained,
      row.maximumScore,
      row.percentage,
      row.startTime,
      row.submissionTime,
      row.timeTaken,
    ];
    lines.push(cells.map(sanitizeCsvValue).join(','));
  });

  return lines.join('\r\n');
}

/**
 * Generates an institutional Excel (.xlsx) file as a Blob using ExcelJS
 */
export async function generateCoordinatorAttemptsExcelBlob(
  attempts: CoordinatorAttemptExportRecord[],
  assessmentTitle: string,
  totalPossiblePoints: number = 100,
  filterOptions?: CoordinatorExportFilterOptions
): Promise<Blob> {
  const sorted = sortAttemptsForExport(attempts);
  const ExcelJSModule: any = await import('exceljs');
  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KITS-EOS EVALIX Assessment Platform';
  workbook.lastModifiedBy = 'Institutional Assessment Coordinator';
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet('Candidate Attempts', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  // 16 Columns Configuration
  worksheet.columns = [
    { key: 'sNo', width: 8 },
    { key: 'candidateName', width: 26 },
    { key: 'rollNumber', width: 18 },
    { key: 'department', width: 18 },
    { key: 'academicYear', width: 14 },
    { key: 'section', width: 12 },
    { key: 'assessmentName', width: 28 },
    { key: 'attemptStatus', width: 16 },
    { key: 'questionsAttempted', width: 16 },
    { key: 'totalQuestions', width: 14 },
    { key: 'scoreObtained', width: 15 },
    { key: 'maximumScore', width: 14 },
    { key: 'percentage', width: 14 },
    { key: 'startTime', width: 22 },
    { key: 'submissionTime', width: 22 },
    { key: 'timeTaken', width: 16 },
  ];

  const totalCols = 16;

  // Title Banner (Row 1)
  worksheet.mergeCells(1, 1, 1, totalCols);
  const titleCell = worksheet.getCell(1, 1);
  titleCell.value = `${assessmentTitle} — Candidate Attempts & Results`;
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_THEME.AKSHAR_BLUE },
  };
  titleCell.font = {
    name: 'Segoe UI',
    size: 14,
    bold: true,
    color: { argb: EXCEL_THEME.WHITE },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 32;

  // Metadata Sub-banner (Row 2)
  worksheet.mergeCells(2, 1, 2, totalCols);
  const metaCell = worksheet.getCell(2, 1);
  const filterDesc = filterOptions?.isFiltered
    ? `Filtered Cohort [Dept: ${filterOptions.departmentFilter || 'ALL'}, Year: ${filterOptions.yearFilter || 'ALL'}, Sec: ${filterOptions.sectionFilter || 'ALL'}, Status: ${filterOptions.statusFilter || 'ALL'}]`
    : `Overall Authorized Results (All Cohorts)`;
  metaCell.value = `Export Mode: ${filterDesc}   |   Total Candidates: ${sorted.length}   |   Max Points: ${totalPossiblePoints}   |   Generated: ${new Date().toLocaleString('en-IN')}`;
  metaCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_THEME.TITLE_BG },
  };
  metaCell.font = {
    name: 'Segoe UI',
    size: 10,
    italic: true,
    color: { argb: EXCEL_THEME.SLATE_MUTED },
  };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 22;

  // Empty Spacer Row (Row 3)
  worksheet.getRow(3).height = 6;

  // Header Row (Row 4)
  const headerTitles = [
    'S.No.',
    'Candidate Name',
    'Roll Number / ID',
    'Department',
    'Academic Year',
    'Section',
    'Assessment Name',
    'Attempt Status',
    'Questions Attempted',
    'Total Questions',
    'Score Obtained',
    'Maximum Score',
    'Percentage',
    'Start Time',
    'Submission Time',
    'Time Taken',
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.height = 26;
  headerTitles.forEach((title, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = title;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
    cell.font = {
      name: 'Segoe UI',
      size: 10,
      bold: true,
      color: { argb: EXCEL_THEME.DARK_SLATE },
    };
    cell.alignment = {
      horizontal: idx === 0 || idx >= 7 ? 'center' : 'left',
      vertical: 'middle',
    };
    cell.border = {
      top: { style: 'medium', color: { argb: EXCEL_THEME.BORDER_HEADER } },
      bottom: { style: 'medium', color: { argb: EXCEL_THEME.BORDER_HEADER } },
      left: { style: 'thin', color: { argb: EXCEL_THEME.BORDER_BODY } },
      right: { style: 'thin', color: { argb: EXCEL_THEME.BORDER_BODY } },
    };
  });

  // Data Rows (Row 5+)
  sorted.forEach((att, idx) => {
    const rowNum = idx + 5;
    const r = normalizeAttemptRecord(att, idx, assessmentTitle, totalPossiblePoints);
    const row = worksheet.getRow(rowNum);
    row.height = 22;

    const values = [
      r.sNo,
      r.candidateName,
      r.rollNumber,
      r.department,
      r.academicYear,
      r.section,
      r.assessmentName,
      r.attemptStatus,
      r.questionsAttempted,
      r.totalQuestions,
      r.scoreObtained,
      r.maximumScore,
      r.percentage,
      r.startTime,
      r.submissionTime,
      r.timeTaken,
    ];

    values.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.font = {
        name: 'Segoe UI',
        size: 9.5,
        color: { argb: EXCEL_THEME.SLATE_BODY },
        bold: colIdx === 0 || colIdx === 2 || colIdx === 10, // Bold S.No, Roll, Score
      };
      cell.alignment = {
        horizontal: colIdx === 0 || colIdx >= 7 ? 'center' : 'left',
        vertical: 'middle',
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: EXCEL_THEME.BORDER_BODY } },
        left: { style: 'thin', color: { argb: EXCEL_THEME.BORDER_BODY } },
        right: { style: 'thin', color: { argb: EXCEL_THEME.BORDER_BODY } },
      };

      // Alternating row background for enhanced readability
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: EXCEL_THEME.LIGHT_BG },
        };
      }

      // Status pill coloring (Column 8: Attempt Status)
      if (colIdx === 7) {
        if (val === 'SUBMITTED') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_THEME.PASS_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: EXCEL_THEME.PASS_TEXT } };
        } else if (val === 'IN_PROGRESS') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF1D4ED8' } };
        } else if (val === 'TERMINATED' || val === 'EXPIRED') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_THEME.FAIL_BG } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: EXCEL_THEME.FAIL_TEXT } };
        }
      }
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Triggers a browser download of the generated file
 */
export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
