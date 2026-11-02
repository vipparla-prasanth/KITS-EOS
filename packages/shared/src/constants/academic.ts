/**
 * Authoritative Academic Constants for KITS-EOS
 * 
 * Single source of truth for:
 * - Departments
 * - College directory (pinned and approved institutions)
 * - Helper utilities for college/department validation and normalization
 */

export const DEPARTMENTS = [
  'Computer Science and Engineering',
  'Data Science',
  'Artificial Intelligence and Data Science',
  'Artificial Intelligence & Machine Learning',
  'Information Technology',
  'Electronics and Communication Engineering',
  'Electrical and Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Aerospace Engineering',
  'Biomedical Engineering',
  'Biotechnology',
  'Robotics and Automation',
  'Management Studies (MBA)',
  'Commerce (B.Com)',
  'Science and Humanities',
  'OTHER'
] as const;

export type Department = (typeof DEPARTMENTS)[number] | string;

/**
 * Pinned Top Colleges (must always appear first and retain exact order)
 */
export const PINNED_COLLEGES = [
  'KITS Akshar Institute of Technology',
  'KKR & KSR Institute of Technology and Sciences'
] as const;

/**
 * Approved Colleges in strictly preserved order
 */
export const APPROVED_COLLEGES = [
  'A.S.N. Women’s Engineering College',
  'Acharya Nagarjuna University College of Engineering',
  'A.M. Reddy Memorial College of Engineering & Technology',
  'Amara Institute of Engineering & Technology',
  'Bapatla Engineering College',
  'Bapatla Women’s Engineering College',
  'Chalapathi Institute of Engineering and Technology',
  'Chebrolu Engineering College',
  'Eshwar College of Engineering',
  'GVR & S College of Engineering & Technology',
  'Hindu College of Engineering and Technology',
  'K L Deemed to be University',
  'Kallam Haranadhareddy Institute of Technology',
  'Loyola Institute of Technology and Management',
  'Malineni Lakshmaiah Women’s Engineering College',
  'Malineni Perumallu Educational Society’s Group of Institutions',
  'Nalanda Institute of Engineering & Technology',
  'Narasaraopeta Engineering College',
  'Newton’s Institute of Engineering',
  'NRI Institute of Technology',
  'Priyadarshini Institute of Technology & Management',
  'Priyadarshini Institute of Technology & Science',
  'R.V.R. & J.C. College of Engineering',
  'Sai Tirumala NVR Engineering College',
  'Sri Mittapalli College of Engineering',
  'SRM University AP',
  'St. Mary\'s Group of Institutions',
  'St. Mary\'s Women’s Engineering College',
  'Universal College of Engineering and Technology',
  'University College of Engineering JNTUK',
  'Vasireddy Venkatadri Institute of Technology',
  'Vignan\'s Foundation for Science, Technology & Research',
  'Vignan\'s LARA Institute of Technology & Science',
  'Vignan’s Nirula Institute of Technology and Science for Women',
  'VIT-AP University',
  'VRIT Engineering College'
] as const;

export const OTHER_COLLEGE_OPTION = 'Other' as const;

export const DEFAULT_COLLEGE = 'KITS Akshar Institute of Technology';

/**
 * Standard list of all 38 predefined colleges (pinned + approved)
 */
export const STANDARD_COLLEGES: readonly string[] = [
  ...PINNED_COLLEGES,
  ...APPROVED_COLLEGES
];

/**
 * Full options array including 'Other'
 */
export const ALL_COLLEGE_OPTIONS: readonly string[] = [
  ...PINNED_COLLEGES,
  ...APPROVED_COLLEGES,
  OTHER_COLLEGE_OPTION
];

/**
 * Checks if a given college name is one of the standard predefined colleges
 */
export function isStandardCollege(collegeName: string | null | undefined): boolean {
  if (!collegeName || typeof collegeName !== 'string') return false;
  const trimmed = collegeName.trim().toLowerCase();
  return STANDARD_COLLEGES.some(c => c.toLowerCase() === trimmed);
}

/**
 * Standard Academic Years
 */
export const ACADEMIC_YEARS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year'
] as const;

export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export const ALL_DEPARTMENTS_OPTION = 'All Departments';
export const ALL_SECTIONS_OPTION = 'All Sections';

/**
 * Standard Allowed Academic Section Letters (A through F)
 * Section F is the final allowed institutional section label.
 */
export const VALID_SECTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type SectionLetter = (typeof VALID_SECTION_LETTERS)[number];

export const VALID_SECTION_NAMES = [
  'Section A',
  'Section B',
  'Section C',
  'Section D',
  'Section E',
  'Section F',
] as const;

/**
 * Sections available across departments (supporting Section A through Section F)
 */
export function getSectionsForDepartment(_department?: string | null): string[] {
  // Section A through Section F are supported across all departments
  return [
    ALL_SECTIONS_OPTION,
    'Section A',
    'Section B',
    'Section C',
    'Section D',
    'Section E',
    'Section F',
  ];
}

export function normalizeAcademicYear(year: number | string | null | undefined): string | null {
  if (year == null) return null;
  const str = String(year).trim().toLowerCase();
  if (str === '1' || str.startsWith('1st') || str.includes('first')) return '1st Year';
  if (str === '2' || str.startsWith('2nd') || str.includes('second')) return '2nd Year';
  if (str === '3' || str.startsWith('3rd') || str.includes('third')) return '3rd Year';
  if (str === '4' || str.startsWith('4th') || str.includes('fourth')) return '4th Year';
  return null;
}

export function normalizeDepartment(dept?: string | null): string {
  if (!dept) return '';
  const d = dept.trim().toLowerCase();
  if (d === 'all' || d === 'all departments') return ALL_DEPARTMENTS_OPTION;
  if (d.includes('computer science') || d === 'cse' || d === 'computer_science') return 'Computer Science and Engineering';
  if (d.includes('data science') && !d.includes('artificial')) return 'Data Science';
  if (d.includes('artificial intelligence') && d.includes('data science')) return 'Artificial Intelligence and Data Science';
  if (d.includes('artificial intelligence') && (d.includes('machine learning') || d.includes('aiml'))) return 'Artificial Intelligence & Machine Learning';
  if (d.includes('information technology') || d === 'it') return 'Information Technology';
  if (d.includes('electronics and communication') || d === 'ece') return 'Electronics and Communication Engineering';
  if (d.includes('electrical and electronics') || d === 'eee') return 'Electrical and Electronics Engineering';
  if (d.includes('mechanical') || d === 'mech') return 'Mechanical Engineering';
  if (d.includes('civil')) return 'Civil Engineering';
  return dept.trim();
}

export function normalizeSection(sec?: string | null): string {
  if (!sec) return '';
  const s = sec.trim().toUpperCase();
  if (s === 'ALL' || s === 'ALL SECTIONS') return ALL_SECTIONS_OPTION;
  if (s === 'A' || s === 'SECTION A') return 'Section A';
  if (s === 'B' || s === 'SECTION B') return 'Section B';
  if (s === 'C' || s === 'SECTION C') return 'Section C';
  if (s === 'D' || s === 'SECTION D') return 'Section D';
  if (s === 'E' || s === 'SECTION E') return 'Section E';
  if (s === 'F' || s === 'SECTION F') return 'Section F';
  return sec.trim();
}

export function normalizeSectionLetter(sec?: string | null): string | null {
  if (!sec) return null;
  const s = sec.trim().toUpperCase();
  if (s === 'A' || s === 'SECTION A') return 'A';
  if (s === 'B' || s === 'SECTION B') return 'B';
  if (s === 'C' || s === 'SECTION C') return 'C';
  if (s === 'D' || s === 'SECTION D') return 'D';
  if (s === 'E' || s === 'SECTION E') return 'E';
  if (s === 'F' || s === 'SECTION F') return 'F';
  return null;
}

export const OTHER_SECTION_OPTION = 'OTHER' as const;
export const SECTION_OTHER_LABEL = 'Other (Custom Section)' as const;

/**
 * Validates custom section string:
 * - Must be a non-empty string after trimming
 * - Length between 1 and 50 characters
 */
export function isValidCustomSection(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length >= 1 && trimmed.length <= 50;
}

/**
 * Validates section:
 * - Standard section letters (A through F) are valid.
 * - 'OTHER' is valid if otherSec is provided and valid, or if checking section code alone without otherSec parameter.
 */
export function isValidSection(sec?: string | null, otherSec?: string | null): boolean {
  if (!sec || typeof sec !== 'string') return false;
  const s = sec.trim().toUpperCase();
  if (normalizeSectionLetter(s) !== null) return true;
  if (s === 'OTHER') {
    return otherSec !== undefined ? isValidCustomSection(otherSec) : true;
  }
  return false;
}

/**
 * Formats section for UI display, tables, directory, and exports:
 * - "Unassigned" if null/empty
 * - "Sec {A..F}" if standard letter
 * - Actual custom name if 'OTHER'
 */
export function formatSectionDisplay(section?: string | null, otherSection?: string | null): string {
  if (!section || typeof section !== 'string' || !section.trim()) return 'Unassigned';
  const s = section.trim().toUpperCase();
  if (s === 'OTHER') {
    return otherSection && typeof otherSection === 'string' && otherSection.trim()
      ? otherSection.trim()
      : 'Other';
  }
  if (VALID_SECTION_LETTERS.includes(s as any)) {
    return `Sec ${s}`;
  }
  if (s.startsWith('SECTION ') && VALID_SECTION_LETTERS.includes(s.replace('SECTION ', '') as any)) {
    return `Sec ${s.replace('SECTION ', '')}`;
  }
  return section.trim();
}

/**
 * Formats department for UI display, tables, directory, and exports:
 * - "Unassigned" if null/empty
 * - Actual custom department name if 'OTHER'
 * - Normalized department name otherwise
 */
export function formatDepartmentDisplay(department?: string | null, otherDepartment?: string | null): string {
  if (!department || typeof department !== 'string' || !department.trim()) return 'Unassigned';
  const d = department.trim();
  if (d.toUpperCase() === 'OTHER') {
    return otherDepartment && typeof otherDepartment === 'string' && otherDepartment.trim()
      ? otherDepartment.trim()
      : 'Other';
  }
  return d;
}

export interface EligibilityEvaluation {
  eligible: boolean;
  reason?: string;
  incompleteProfile?: boolean;
  studentYear?: string | null;
  studentDept?: string | null;
  studentSection?: string | null;
}

export function checkAssessmentEligibility(
  profile: {
    year_of_study?: number | string | null;
    department?: string | null;
    other_department?: string | null;
    section?: string | null;
    other_section?: string | null;
    roll_number?: string | null;
  } | null | undefined,
  assessment?: {
    eligible_year?: string | null;
    eligible_department?: string | null;
    eligible_section?: string | null;
  } | null
): EligibilityEvaluation {
  const profileYear = normalizeAcademicYear(profile?.year_of_study);
  const studentDept = profile?.department ? (
    profile.department === 'OTHER' && profile.other_department?.trim() 
      ? profile.other_department.trim() 
      : normalizeDepartment(profile.department)
  ) : null;
  const rawStudentSection = profile?.section ? profile.section.trim().toUpperCase() : null;
  const studentSectionDisplay = formatSectionDisplay(profile?.section, profile?.other_section);
  const studentSection = rawStudentSection === 'OTHER'
    ? (profile?.other_section?.trim() || 'OTHER')
    : (rawStudentSection ? normalizeSection(rawStudentSection) : null);

  // Legacy assessment compatibility: if no assessment or no eligible_year is configured, open to all
  if (!assessment || !assessment.eligible_year) {
    return {
      eligible: true,
      studentYear: profileYear,
      studentDept,
      studentSection: studentSectionDisplay,
    };
  }

  // Profile completeness check
  const hasValidSec = isValidSection(profile?.section, profile?.other_section);
  if (!profile || !profileYear || !studentDept || !hasValidSec) {
    return {
      eligible: false,
      incompleteProfile: true,
      reason: 'Please complete your student profile (academic year, department, and section) before starting an assessment.',
      studentYear: profileYear,
      studentDept,
      studentSection: studentSectionDisplay,
    };
  }

  // 1. Check Year
  const targetYear = normalizeAcademicYear(assessment.eligible_year);
  if (targetYear && profileYear !== targetYear) {
    return {
      eligible: false,
      reason: `This assessment is restricted to ${targetYear} students (your profile indicates ${profileYear || 'Unspecified'}).`,
      studentYear: profileYear,
      studentDept,
      studentSection: studentSectionDisplay,
    };
  }

  // 2. Check Department
  if (
    assessment.eligible_department &&
    assessment.eligible_department !== ALL_DEPARTMENTS_OPTION &&
    assessment.eligible_department.toUpperCase() !== 'ALL'
  ) {
    const targetDept = normalizeDepartment(assessment.eligible_department).toLowerCase();
    const cleanStudentDept = (profile?.department === 'OTHER' && profile.other_department?.trim())
      ? profile.other_department.trim().toLowerCase()
      : (studentDept ? studentDept.toLowerCase() : '');
    
    // A student with OTHER matches if targetDept is 'other' or exact custom name matches targetDept
    const isDeptMatch = (profile?.department === 'OTHER')
      ? (targetDept === 'other' || cleanStudentDept === targetDept)
      : (cleanStudentDept === targetDept);

    if (!isDeptMatch) {
      return {
        eligible: false,
        reason: `This assessment is restricted to the ${assessment.eligible_department} department.`,
        studentYear: profileYear,
        studentDept,
        studentSection: studentSectionDisplay,
      };
    }
  }

  // 3. Check Section
  if (
    assessment.eligible_section &&
    assessment.eligible_section !== ALL_SECTIONS_OPTION &&
    assessment.eligible_section.toUpperCase() !== 'ALL'
  ) {
    const targetSection = normalizeSection(assessment.eligible_section);
    let isSecMatch = false;

    if (rawStudentSection === 'OTHER') {
      const customSec = profile?.other_section ? profile.other_section.trim().toUpperCase() : '';
      const targetSecUpper = assessment.eligible_section.trim().toUpperCase();
      // Custom section student matches if target is 'OTHER', 'Other', or exact custom section name
      isSecMatch = (targetSecUpper === 'OTHER' || (customSec.length > 0 && customSec === targetSecUpper));
    } else if (rawStudentSection && VALID_SECTION_LETTERS.includes(rawStudentSection as any)) {
      isSecMatch = (studentSection === targetSection);
    }

    if (!isSecMatch) {
      return {
        eligible: false,
        reason: `This assessment is restricted to ${targetSection} (your profile indicates ${studentSectionDisplay || 'No section assigned'}).`,
        studentYear: profileYear,
        studentDept,
        studentSection: studentSectionDisplay,
      };
    }
  }

  return {
    eligible: true,
    studentYear: profileYear,
    studentDept,
    studentSection: studentSectionDisplay,
  };
}

