/**
 * KITS-EOS Assessment Results Excel (.xlsx) Export Utility
 * 
 * Generates an authoritative, institutional-grade Excel spreadsheet for
 * assessment results compliant with KITS Akshar Institute of Technology standards.
 * 
 * Columns (Strict Order):
 * | S.No | Roll No | Name | Dept | Year | Section | Marks Obtained | Pass/Fail |
 * 
 * Strict Confidentiality Enforcement:
 * - Assessment must be CLOSED.
 * - end_time must not be NULL.
 * - Database / system timestamp must be >= end_time.
 */

import type { AssessmentReportData, AssessmentReportStudent } from '../types/models';

export interface AssessmentResultsExcelExportOptions {
  sectionLookup?: Map<string, string>;
  currentTime?: Date;
}

// Institutional Theme ARGB Colors
export const EXCEL_RESULTS_THEME = {
  KITS_RED: 'FFC8102E',
  AKSHAR_BLUE: 'FF003366',
  WHITE: 'FFFFFFFF',
  DARK_SLATE: 'FF0F172A',
  SLATE_BODY: 'FF1E293B',
  SLATE_MUTED: 'FF475569',
  LIGHT_BG: 'FFF8FAFC',
  TITLE_BG: 'FFF1F5F9',
  BORDER_HEADER: 'FFCBD5E1',
  BORDER_BODY: 'FFE2E8F0',
  PASS_BG: 'FFDCFCE7', // Soft emerald green
  PASS_TEXT: 'FF166534', // Dark emerald
  FAIL_BG: 'FFFEE2E2', // Soft crimson red
  FAIL_TEXT: 'FF991B1B', // Dark crimson
} as const;

/**
 * Strict Confidentiality & Release Validation
 * Results can only be released when:
 * 1. Status is exactly 'CLOSED' (or is_closed === true)
 * 2. end_time is NOT null
 * 3. current time >= end_time
 */
export function isAssessmentResultsReleased(
  assessment: {
    status?: string;
    end_time?: string | null;
    is_closed?: boolean;
  } | null | undefined,
  currentTime: Date = new Date()
): boolean {
  if (!assessment) return false;

  const isClosed = assessment.status === 'CLOSED' || assessment.is_closed === true;
  if (!isClosed) return false;

  if (!assessment.end_time) return false;

  const endTimestamp = new Date(assessment.end_time).getTime();
  if (isNaN(endTimestamp)) return false;

  return currentTime.getTime() >= endTimestamp;
}

/**
 * Sanitize filename according to KITS-EOS convention:
 * Format: KITS-EOS_[Assessment_Title]_Results.xlsx
 */
export function getAssessmentResultsExcelFilename(title?: string): string {
  const safeTitle = (title || 'Assessment')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'Assessment';

  return `KITS-EOS_${safeTitle}_Results.xlsx`;
}

/**
 * Natural alphanumeric comparison for student roll numbers.
 * Correctly sorts e.g. 22AK1A0501, 22AK1A0502, 22AK1A0510.
 */
export function naturalCompareRollNumbers(a?: string | null, b?: string | null): number {
  const valA = (a || '').trim();
  const valB = (b || '').trim();
  return valA.localeCompare(valB, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Filter, deduplicate, and naturally sort student attempts for official results.
 */
export function prepareEligibleStudentsForExport(
  students: AssessmentReportStudent[] | undefined | null
): AssessmentReportStudent[] {
  if (!students || !Array.isArray(students)) return [];

  // 1. Only include finalized attempts (SUBMITTED or EXPIRED)
  const eligible = students.filter(
    (st) => st.attempt_status === 'SUBMITTED' || st.attempt_status === 'EXPIRED'
  );

  // 2. Deduplicate by student_id or roll_number (preserving highest score if duplicate exists)
  const dedupMap = new Map<string, AssessmentReportStudent>();
  for (const st of eligible) {
    const key = st.student_id || st.roll_number;
    if (!key) continue;

    const existing = dedupMap.get(key);
    if (!existing) {
      dedupMap.set(key, st);
    } else {
      // Keep higher score or finalized attempt
      if ((st.academic_score ?? 0) > (existing.academic_score ?? 0)) {
        dedupMap.set(key, st);
      }
    }
  }

  // 3. Authoritative sort: Highest score -> Lowest score with stable tie-breaking
  const uniqueList = Array.from(dedupMap.values());
  uniqueList.sort((a, b) => {
    const rawA = (a as any).academic_score ?? (a as any).score;
    const rawB = (b as any).academic_score ?? (b as any).score;
    const scoreA = typeof rawA === 'number' && !isNaN(rawA) ? rawA : Number(rawA) || 0;
    const scoreB = typeof rawB === 'number' && !isNaN(rawB) ? rawB : Number(rawB) || 0;

    // Primary sort: Total obtained score descending
    if (Math.abs(scoreB - scoreA) > 1e-6) {
      return scoreB - scoreA;
    }

    // Secondary sort: Official tie-breaker (fastest total response time)
    const timeA = Number(a.total_response_time_seconds || 0);
    const timeB = Number(b.total_response_time_seconds || 0);
    if (Math.abs(timeA - timeB) > 1e-4) {
      return timeA - timeB;
    }

    // Tertiary sort: Submission timestamp ascending (earlier submission first)
    const submitA = a.submitted_at ? new Date(a.submitted_at).getTime() : 0;
    const submitB = b.submitted_at ? new Date(b.submitted_at).getTime() : 0;
    if (submitA !== submitB) {
      return submitA - submitB;
    }

    // Quaternary sort: Candidate registration / roll number
    const rollCmp = naturalCompareRollNumbers(a.roll_number, b.roll_number);
    if (rollCmp !== 0) return rollCmp;

    // Quinary sort: Candidate name
    return (a.student_name || '').localeCompare(b.student_name || '');
  });

  return uniqueList;
}

/**
 * Builds an authentic ExcelJS Workbook containing the 8-column assessment results.
 */
export async function createAssessmentResultsWorkbook(
  report: AssessmentReportData,
  options?: AssessmentResultsExcelExportOptions
): Promise<{ workbook: any; filename: string }> {
  const now = options?.currentTime || new Date();

  // 1. Strict Server-Authoritative Confidentiality Check
  if (!isAssessmentResultsReleased(report.assessment, now)) {
    throw new Error(
      'Assessment results remain confidential until the examination is closed and the official deadline has elapsed.'
    );
  }

  let ExcelJSModule: any;
  try {
    ExcelJSModule = await import('exceljs');
  } catch (err) {
    console.error('Failed to load exceljs library dynamically:', err);
    throw new Error('Excel generation library failed to load.');
  }

  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KITS-EOS Central Platform (KITS Akshar Institute of Technology)';
  workbook.created = now;
  workbook.modified = now;

  const worksheet = workbook.addWorksheet('Assessment Results', {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 4 }],
    properties: { defaultRowHeight: 22 },
  });

  const assessment = report.assessment || ({} as any);
  const totalPoints = Number(assessment.total_points) || 100;
  const passingPercentage = Number(assessment.passing_percentage) || 40;
  const passingThresholdMarks = totalPoints > 0 ? (passingPercentage / 100) * totalPoints : 0;

  const applyCellBorder = (cell: any, borderColor: string, isThin = true) => {
    cell.border = {
      top: { style: isThin ? 'thin' : 'medium', color: { argb: borderColor } },
      bottom: { style: isThin ? 'thin' : 'medium', color: { argb: borderColor } },
      left: { style: isThin ? 'thin' : 'medium', color: { argb: borderColor } },
      right: { style: isThin ? 'thin' : 'medium', color: { argb: borderColor } },
    };
  };

  // ==========================================================================
  // ROW 1: Assessment Title Banner (Merged across all 8 columns)
  // ==========================================================================
  worksheet.mergeCells(1, 1, 1, 8);
  const row1Cell = worksheet.getCell(1, 1);
  row1Cell.value = assessment.title || 'Assessment Results';
  row1Cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_RESULTS_THEME.AKSHAR_BLUE },
  };
  row1Cell.font = {
    name: 'Segoe UI',
    size: 13,
    bold: true,
    color: { argb: EXCEL_RESULTS_THEME.WHITE },
  };
  row1Cell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 30;

  // ==========================================================================
  // ROW 2: Assessment Details Metadata Bar (Total marks & Passing criteria)
  // ==========================================================================
  worksheet.mergeCells(2, 1, 2, 8);
  const row2Cell = worksheet.getCell(2, 1);
  const formattedEndTime = assessment.end_time
    ? new Date(assessment.end_time).toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : 'N/A';

  const accessModeLabel =
    assessment.access_mode === 'GUEST'
      ? assessment.guest_validation_mode === 'ROSTER_VALIDATED'
        ? 'Guest / Public (Roster-Validated)'
        : 'Guest / Public (Open Access)'
      : 'Authenticated';
  row2Cell.value = `Status: ${assessment.status || 'CLOSED'}   |   Total Marks: ${totalPoints}   |   Passing Criteria: ${passingPercentage}% (≥ ${passingThresholdMarks.toFixed(2)} Marks)   |   Concluded: ${formattedEndTime}   |   Access Mode: ${accessModeLabel}`;
  row2Cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_RESULTS_THEME.TITLE_BG },
  };
  row2Cell.font = {
    name: 'Segoe UI',
    size: 10,
    bold: true,
    color: { argb: EXCEL_RESULTS_THEME.DARK_SLATE },
  };
  row2Cell.alignment = { horizontal: 'center', vertical: 'middle' };
  applyCellBorder(row2Cell, EXCEL_RESULTS_THEME.BORDER_HEADER, true);
  worksheet.getRow(2).height = 24;

  // ==========================================================================
  // ROW 3: Clean Separation Row
  // ==========================================================================
  worksheet.getRow(3).height = 10;

  // ==========================================================================
  // ROW 4: Column Headers (Exact requested 8 columns in exact requested order)
  // ==========================================================================
  const headers = [
    'S.No',
    'Roll No',
    'Name',
    'Dept',
    'Year',
    'Section',
    'Marks Obtained',
    'Pass/Fail',
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.height = 28;

  headers.forEach((headerText, colIdx) => {
    const colNumber = colIdx + 1;
    const cell = headerRow.getCell(colNumber);
    cell.value = headerText;

    const isRed = colIdx % 2 === 0;
    const headerBg = isRed ? EXCEL_RESULTS_THEME.KITS_RED : EXCEL_RESULTS_THEME.AKSHAR_BLUE;

    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: headerBg },
    };
    cell.font = {
      name: 'Segoe UI',
      size: 10,
      bold: true,
      color: { argb: EXCEL_RESULTS_THEME.WHITE },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: EXCEL_RESULTS_THEME.BORDER_HEADER } },
      bottom: { style: 'medium', color: { argb: EXCEL_RESULTS_THEME.DARK_SLATE } },
      left: { style: 'thin', color: { argb: EXCEL_RESULTS_THEME.BORDER_HEADER } },
      right: { style: 'thin', color: { argb: EXCEL_RESULTS_THEME.BORDER_HEADER } },
    };
  });

  // Enable filters on all 8 columns on Row 4
  worksheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4, column: 8 },
  };

  // ==========================================================================
  // ROWS 5+: Student Data Rows
  // ==========================================================================
  const eligibleStudents = prepareEligibleStudentsForExport(report.students);
  let passCount = 0;
  let failCount = 0;

  if (eligibleStudents.length === 0) {
    // Graceful empty state
    worksheet.mergeCells(5, 1, 5, 8);
    const emptyCell = worksheet.getCell(5, 1);
    emptyCell.value = 'No finalized candidate attempt records available for this assessment.';
    emptyCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_RESULTS_THEME.WHITE },
    };
    emptyCell.font = {
      name: 'Segoe UI',
      size: 10,
      italic: true,
      color: { argb: EXCEL_RESULTS_THEME.SLATE_MUTED },
    };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    applyCellBorder(emptyCell, EXCEL_RESULTS_THEME.BORDER_BODY, true);
    worksheet.getRow(5).height = 32;
  } else {
    eligibleStudents.forEach((st, idx) => {
      const rowNumber = idx + 5;
      const dataRow = worksheet.getRow(rowNumber);
      dataRow.height = 22;

      const isZebra = idx % 2 !== 0;
      const rowBg = isZebra ? EXCEL_RESULTS_THEME.LIGHT_BG : EXCEL_RESULTS_THEME.WHITE;

      // Extract & sanitize student fields
      const sno = idx + 1;
      const rollNo = st.roll_number ? String(st.roll_number).trim() : '—';
      const name = st.student_name ? String(st.student_name).trim() : 'Anonymous Candidate';
      const dept = (st as any).department ? String((st as any).department).trim() : '—';
      const year = (st as any).year_of_study ? String((st as any).year_of_study).trim() : '—';

      // Section resolution: options lookup -> student record -> fallback
      let section = '—';
      if ((st as any).section && (st as any).section !== 'N/A') {
        section = String((st as any).section).trim();
      } else if (options?.sectionLookup && st.student_id && options.sectionLookup.has(st.student_id)) {
        section = options.sectionLookup.get(st.student_id) || '—';
      }

      // Marks calculation (strict numeric handling with decimal preservation)
      const rawScore = (st as any).academic_score ?? (st as any).score;
      const marksObtained = typeof rawScore === 'number' && !isNaN(rawScore)
        ? rawScore
        : Number(rawScore) || 0;

      // Pass/Fail evaluation based on assessment configuration
      let isPass: boolean;
      if (typeof st.is_passed === 'boolean') {
        isPass = st.is_passed;
      } else if (totalPoints > 0) {
        // Safe floating-point threshold check
        isPass = marksObtained + 1e-9 >= passingThresholdMarks;
      } else {
        isPass = false;
      }

      if (isPass) {
        passCount++;
      } else {
        failCount++;
      }

      const passFailText = isPass ? 'PASS' : 'FAIL';

      // Helper to style generic data cell
      const setupCell = (cell: any, align: 'left' | 'center' | 'right') => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: rowBg },
        };
        cell.font = {
          name: 'Segoe UI',
          size: 9.5,
          color: { argb: EXCEL_RESULTS_THEME.SLATE_BODY },
        };
        cell.alignment = { horizontal: align, vertical: 'middle' };
        applyCellBorder(cell, EXCEL_RESULTS_THEME.BORDER_BODY, true);
      };

      // Col 1: S.No (Numeric, centered)
      const cellSno = dataRow.getCell(1);
      setupCell(cellSno, 'center');
      cellSno.value = sno;
      cellSno.numFmt = '0';
      cellSno.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: EXCEL_RESULTS_THEME.SLATE_MUTED } };

      // Col 2: Roll No (Strictly text cell to preserve leading zeros)
      const cellRoll = dataRow.getCell(2);
      setupCell(cellRoll, 'center');
      cellRoll.value = rollNo;
      cellRoll.numFmt = '@';

      // Col 3: Name (Text, left aligned)
      const cellName = dataRow.getCell(3);
      setupCell(cellName, 'left');
      cellName.value = name;

      // Col 4: Dept (Text, centered)
      const cellDept = dataRow.getCell(4);
      setupCell(cellDept, 'center');
      cellDept.value = dept;

      // Col 5: Year (Text, centered)
      const cellYear = dataRow.getCell(5);
      setupCell(cellYear, 'center');
      cellYear.value = year;

      // Col 6: Section (Text, centered)
      const cellSection = dataRow.getCell(6);
      setupCell(cellSection, 'center');
      cellSection.value = section;

      // Col 7: Marks Obtained (Strict numeric cell)
      const cellMarks = dataRow.getCell(7);
      setupCell(cellMarks, 'right');
      cellMarks.value = marksObtained;
      cellMarks.numFmt = marksObtained % 1 === 0 ? '0' : '0.00';
      cellMarks.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: EXCEL_RESULTS_THEME.DARK_SLATE } };

      // Col 8: Pass/Fail (Semantic badge styling)
      const cellPassFail = dataRow.getCell(8);
      setupCell(cellPassFail, 'center');
      cellPassFail.value = passFailText;
      cellPassFail.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isPass ? EXCEL_RESULTS_THEME.PASS_BG : EXCEL_RESULTS_THEME.FAIL_BG },
      };
      cellPassFail.font = {
        name: 'Segoe UI',
        size: 9.5,
        bold: true,
        color: { argb: isPass ? EXCEL_RESULTS_THEME.PASS_TEXT : EXCEL_RESULTS_THEME.FAIL_TEXT },
      };
    });
  }

  // ==========================================================================
  // FINAL SUMMARY BLOCK (Total candidate count & pass/fail summary below data)
  // Does NOT add extra columns to the main 8-column table.
  // ==========================================================================
  const totalCount = eligibleStudents.length;
  const startSummaryRow = Math.max(eligibleStudents.length + 5, 6);

  // Spacing row
  worksheet.getRow(startSummaryRow).height = 14;

  const summaryItems = [
    {
      label: 'Total Candidates Evaluated:',
      val: totalCount,
      color: EXCEL_RESULTS_THEME.DARK_SLATE,
    },
    {
      label: 'Candidates Passed:',
      val: `${passCount} (${totalCount > 0 ? ((passCount / totalCount) * 100).toFixed(1) : '0.0'}%)`,
      color: EXCEL_RESULTS_THEME.PASS_TEXT,
    },
    {
      label: 'Candidates Failed:',
      val: `${failCount} (${totalCount > 0 ? ((failCount / totalCount) * 100).toFixed(1) : '0.0'}%)`,
      color: EXCEL_RESULTS_THEME.FAIL_TEXT,
    },
    {
      label: 'Passing Requirement:',
      val: `≥ ${passingThresholdMarks.toFixed(2)} / ${totalPoints} Marks (${passingPercentage}%)`,
      color: EXCEL_RESULTS_THEME.SLATE_MUTED,
    },
  ];

  summaryItems.forEach((item, sIdx) => {
    const sRowNumber = startSummaryRow + 1 + sIdx;
    const sRow = worksheet.getRow(sRowNumber);
    sRow.height = 20;

    // Label in column 2
    const labelCell = sRow.getCell(2);
    labelCell.value = item.label;
    labelCell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: EXCEL_RESULTS_THEME.SLATE_MUTED } };
    labelCell.alignment = { horizontal: 'right', vertical: 'middle' };

    // Value in column 3
    const valCell = sRow.getCell(3);
    valCell.value = item.val;
    valCell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: item.color } };
    valCell.alignment = { horizontal: 'left', vertical: 'middle' };
  });

  // ==========================================================================
  // COLUMN WIDTHS (Optimized human-centric readability)
  // ==========================================================================
  const colWidths = [
    10, // 1. S.No
    20, // 2. Roll No
    32, // 3. Name
    18, // 4. Dept
    12, // 5. Year
    14, // 6. Section
    18, // 7. Marks Obtained
    14, // 8. Pass/Fail
  ];

  colWidths.forEach((w, idx) => {
    worksheet.getColumn(idx + 1).width = w;
  });

  const filename = getAssessmentResultsExcelFilename(assessment.title);

  return { workbook, filename };
}

/**
 * Downloads the Assessment Results Excel file in the client browser.
 */
export async function exportAssessmentResultsExcel(
  report: AssessmentReportData,
  options?: AssessmentResultsExcelExportOptions
): Promise<string> {
  const { workbook, filename } = await createAssessmentResultsWorkbook(report, options);

  try {
    const buffer = await workbook.xlsx.writeBuffer();

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();

      setTimeout(() => {
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      }, 300);
    }

    return filename;
  } catch (err) {
    console.error('Failed to generate or download Assessment Results Excel file:', err);
    throw err;
  }
}
