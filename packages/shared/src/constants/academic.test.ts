import { describe, it, expect } from 'vitest';
import {
  ACADEMIC_YEARS,
  ASSESSMENT_DEPARTMENTS,
  ASSESSMENT_DEPARTMENT_CANONICAL_MAP,
  DEPARTMENTS,
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  VALID_SECTION_LETTERS,
  VALID_SECTION_NAMES,
  getSectionsForDepartment,
  isAllowedAssessmentDepartment,
  mapAssessmentDepartmentToCanonical,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  toAssessmentDepartmentLabel,
  normalizeAcademicYear,
  normalizeDepartment,
  normalizeSection,
  normalizeSectionLetter,
  isValidSection,
  isValidCustomSection,
  formatSectionDisplay,
  formatDepartmentDisplay,
  checkAssessmentEligibility,
  formatTargetAudience,
} from './academic';
import type { Assessment, StudentProfile } from '../types/models';

describe('Academic Constants and Dependent Sections', () => {
  it('supports all 4 academic years: 1st Year, 2nd Year, 3rd Year, 4th Year', () => {
    expect(ACADEMIC_YEARS).toEqual(['1st Year', '2nd Year', '3rd Year', '4th Year']);
  });

  it('provides default options for All Departments and All Sections', () => {
    expect(ALL_DEPARTMENTS_OPTION).toBe('All Departments');
    expect(ALL_SECTIONS_OPTION).toBe('All Sections');
  });

  it('supports sections A through F consistently across all departments', () => {
    expect(VALID_SECTION_LETTERS).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(VALID_SECTION_NAMES).toEqual([
      'Section A',
      'Section B',
      'Section C',
      'Section D',
      'Section E',
      'Section F',
    ]);

    const cseSections = getSectionsForDepartment('Computer Science and Engineering (CSE)');
    expect(cseSections).toEqual([
      'All Sections',
      'Section A',
      'Section B',
      'Section C',
      'Section D',
      'Section E',
      'Section F',
    ]);

    const eceSections = getSectionsForDepartment('Electronics and Communication Engineering (ECE)');
    expect(eceSections).toEqual([
      'All Sections',
      'Section A',
      'Section B',
      'Section C',
      'Section D',
      'Section E',
      'Section F',
    ]);

    const allDeptSections = getSectionsForDepartment(ALL_DEPARTMENTS_OPTION);
    expect(allDeptSections).toContain('Section E');
    expect(allDeptSections).toContain('Section F');

    const unknownDeptSections = getSectionsForDepartment('Unknown Department');
    expect(unknownDeptSections).toContain('Section F');
  });
});

describe('Normalization Utilities', () => {
  it('normalizes academic years accurately from numbers or labels', () => {
    expect(normalizeAcademicYear('1')).toBe('1st Year');
    expect(normalizeAcademicYear('1st Year')).toBe('1st Year');
    expect(normalizeAcademicYear('2')).toBe('2nd Year');
    expect(normalizeAcademicYear('3rd')).toBe('3rd Year');
    expect(normalizeAcademicYear('4th Year')).toBe('4th Year');
    expect(normalizeAcademicYear('')).toBeNull();
    expect(normalizeAcademicYear(null)).toBeNull();
  });

  it('normalizes department names ignoring case and whitespace', () => {
    expect(normalizeDepartment('  Computer Science and Engineering (CSE)  ')).toBe('Computer Science and Engineering');
    expect(normalizeDepartment('All Departments')).toBe('All Departments');
    expect(normalizeDepartment('')).toBe('');
    expect(normalizeDepartment(undefined)).toBe('');
  });

  it('normalizes section strings to standard section labels A through F', () => {
    expect(normalizeSection('  a  ')).toBe('Section A');
    expect(normalizeSection('Section B')).toBe('Section B');
    expect(normalizeSection('e')).toBe('Section E');
    expect(normalizeSection('Section F')).toBe('Section F');
    expect(normalizeSection('All Sections')).toBe('All Sections');
    expect(normalizeSection(null)).toBe('');
  });

  it('normalizes section strings to single-letter uppercase A through F', () => {
    expect(normalizeSectionLetter('a')).toBe('A');
    expect(normalizeSectionLetter('Section B')).toBe('B');
    expect(normalizeSectionLetter('  e  ')).toBe('E');
    expect(normalizeSectionLetter('SECTION F')).toBe('F');
    expect(normalizeSectionLetter('All Sections')).toBeNull();
    expect(normalizeSectionLetter(null)).toBeNull();
  });

  it('validates single-letter sections strictly for A through F', () => {
    expect(isValidSection('A')).toBe(true);
    expect(isValidSection('B')).toBe(true);
    expect(isValidSection('C')).toBe(true);
    expect(isValidSection('D')).toBe(true);
    expect(isValidSection('E')).toBe(true);
    expect(isValidSection('F')).toBe(true);
    expect(isValidSection('G')).toBe(false);
    expect(isValidSection('Z')).toBe(false);
    expect(isValidSection('1')).toBe(false);
    expect(isValidSection('')).toBe(false);
    expect(isValidSection(null)).toBe(false);
    expect(isValidSection(undefined)).toBe(false);
  });
});

describe('Authoritative Student Assessment Eligibility Evaluation', () => {
  const baseAssessment: Assessment = {
    id: 'asm-101',
    title: 'Data Structures Midterm',
    description: 'CSE 2nd Year Evaluation',
    instructions: 'No tabs',
    duration_minutes: 60,
    start_time: '2026-10-27T10:00:00Z',
    end_time: '2026-10-27T11:00:00Z',
    status: 'PUBLISHED',
    include_in_global_leaderboard: true,
    passing_percentage: 40,
    total_questions_count: 10,
    created_at: '2026-10-27T08:00:00Z',
    updated_at: '2026-10-27T08:00:00Z',
    eligible_year: '2nd Year',
    eligible_department: 'Computer Science and Engineering (CSE)',
    eligible_section: 'Section A',
  };

  const eligibleProfile: StudentProfile = {
    user_id: 'usr-1',
    full_name: 'Ananya Sharma',
    roll_number: '23AK1A0501',
    college: 'KITS Akshar Institute of Technology',
    department: 'Computer Science and Engineering (CSE)',
    year_of_study: 2,
    phone: '9876543210',
    section: 'A',
  };

  it('permits an eligible student matching configured year, department, and section', () => {
    const evalResult = checkAssessmentEligibility(eligibleProfile, baseAssessment);
    expect(evalResult.eligible).toBe(true);
    expect(evalResult.incompleteProfile).toBeFalsy();
    expect(evalResult.reason).toBeUndefined();
  });

  it('rejects a student with an incompatible academic year', () => {
    const wrongYearProfile: StudentProfile = {
      ...eligibleProfile,
      year_of_study: 3, // 3rd Year attempting 2nd Year exam
    };
    const evalResult = checkAssessmentEligibility(wrongYearProfile, baseAssessment);
    expect(evalResult.eligible).toBe(false);
    expect(evalResult.reason).toContain('2nd Year');
  });

  it('rejects a student with an incompatible department', () => {
    const wrongDeptProfile: StudentProfile = {
      ...eligibleProfile,
      department: 'Mechanical Engineering (ME)',
    };
    const evalResult = checkAssessmentEligibility(wrongDeptProfile, baseAssessment);
    expect(evalResult.eligible).toBe(false);
    expect(evalResult.reason).toContain('department');
  });

  it('rejects a student with an incompatible section when specific section is required', () => {
    const wrongSectionProfile: StudentProfile = {
      ...eligibleProfile,
      section: 'B', // Exam requires section A
    };
    const evalResult = checkAssessmentEligibility(wrongSectionProfile, baseAssessment);
    expect(evalResult.eligible).toBe(false);
    expect(evalResult.reason).toContain('Section');
  });

  it('permits any department when assessment department is All Departments', () => {
    const openDeptAssessment: Assessment = {
      ...baseAssessment,
      eligible_department: ALL_DEPARTMENTS_OPTION,
      eligible_section: ALL_SECTIONS_OPTION,
    };
    const mechProfile: StudentProfile = {
      ...eligibleProfile,
      department: 'Mechanical Engineering (ME)',
      section: 'C',
    };
    const evalResult = checkAssessmentEligibility(mechProfile, openDeptAssessment);
    expect(evalResult.eligible).toBe(true);
  });

  it('permits any section when assessment section is All Sections', () => {
    const openSectionAssessment: Assessment = {
      ...baseAssessment,
      eligible_section: ALL_SECTIONS_OPTION,
    };
    const sectionCProfile: StudentProfile = {
      ...eligibleProfile,
      section: 'C',
    };
    const evalResult = checkAssessmentEligibility(sectionCProfile, openSectionAssessment);
    expect(evalResult.eligible).toBe(true);
  });

  it('safely handles missing or incomplete student profile attributes', () => {
    const incompleteProfile: StudentProfile = {
      user_id: 'usr-2',
      full_name: 'Incomplete Candidate',
      roll_number: '23AK1A0599',
      college: 'KITS Akshar Institute of Technology',
      department: '', // Missing
      year_of_study: null as any, // Missing
      phone: '9876543210',
      section: undefined,
    };
    const evalResult = checkAssessmentEligibility(incompleteProfile, baseAssessment);
    expect(evalResult.eligible).toBe(false);
    expect(evalResult.incompleteProfile).toBe(true);
    expect(evalResult.reason).toContain('profile');
  });

  it('maintains safe compatibility for legacy assessments without eligibility rules', () => {
    const legacyAssessment: Assessment = {
      ...baseAssessment,
      eligible_year: null,
      eligible_department: null,
      eligible_section: null,
    };
    const evalResult = checkAssessmentEligibility(eligibleProfile, legacyAssessment);
    expect(evalResult.eligible).toBe(true);
    expect(evalResult.reason).toBeUndefined();
  });

  it('supports all 4 academic years across multiple student cohorts', () => {
    const cohorts = [
      { year: 1, label: '1st Year' },
      { year: 2, label: '2nd Year' },
      { year: 3, label: '3rd Year' },
      { year: 4, label: '4th Year' },
    ];

    for (const cohort of cohorts) {
      const cohortAssessment: Assessment = {
        ...baseAssessment,
        eligible_year: cohort.label,
        eligible_department: ALL_DEPARTMENTS_OPTION,
        eligible_section: ALL_SECTIONS_OPTION,
      };

      const student: StudentProfile = {
        ...eligibleProfile,
        year_of_study: cohort.year,
      };

      const result = checkAssessmentEligibility(student, cohortAssessment);
      expect(result.eligible).toBe(true);
    }
  });

  describe('Custom Section & Department ("OTHER") Invariants', () => {
    it('validates custom sections via isValidCustomSection', () => {
      expect(isValidCustomSection('AI-1')).toBe(true);
      expect(isValidCustomSection('CSBS-B')).toBe(true);
      expect(isValidCustomSection('  A1  ')).toBe(true);
      expect(isValidCustomSection('')).toBe(false);
      expect(isValidCustomSection('   ')).toBe(false);
      expect(isValidCustomSection(null)).toBe(false);
      expect(isValidCustomSection(undefined)).toBe(false);
      // 50 characters allowed
      expect(isValidCustomSection('A'.repeat(50))).toBe(true);
      // > 50 characters rejected
      expect(isValidCustomSection('A'.repeat(51))).toBe(false);
    });

    it('validates section with OTHER sentinel using isValidSection', () => {
      // Standard sections
      expect(isValidSection('A')).toBe(true);
      expect(isValidSection('F')).toBe(true);
      expect(isValidSection('G')).toBe(false);

      // OTHER without otherSec parameter returns true (checking section code)
      expect(isValidSection('OTHER')).toBe(true);

      // OTHER with valid otherSec
      expect(isValidSection('OTHER', 'AI-Batch-1')).toBe(true);

      // OTHER with invalid otherSec
      expect(isValidSection('OTHER', '')).toBe(false);
      expect(isValidSection('OTHER', '   ')).toBe(false);
      expect(isValidSection('OTHER', null)).toBe(false);
      expect(isValidSection('OTHER', 'A'.repeat(51))).toBe(false);
    });

    it('formats section display appropriately for standard, custom, and historical records', () => {
      // Standard A-F
      expect(formatSectionDisplay('A')).toBe('Sec A');
      expect(formatSectionDisplay('F')).toBe('Sec F');
      expect(formatSectionDisplay('Section B')).toBe('Sec B');

      // Custom section OTHER
      expect(formatSectionDisplay('OTHER', 'AI-1')).toBe('AI-1');
      expect(formatSectionDisplay('OTHER', '  CyberSec-Alpha  ')).toBe('CyberSec-Alpha');
      expect(formatSectionDisplay('OTHER', '')).toBe('Other');
      expect(formatSectionDisplay('OTHER', null)).toBe('Other');

      // Historical unassigned records (MUST display Unassigned, never Other)
      expect(formatSectionDisplay(null)).toBe('Unassigned');
      expect(formatSectionDisplay(undefined)).toBe('Unassigned');
      expect(formatSectionDisplay('')).toBe('Unassigned');
      expect(formatSectionDisplay('   ')).toBe('Unassigned');
    });

    it('formats department display appropriately for standard and custom departments', () => {
      expect(formatDepartmentDisplay('Data Science')).toBe('Data Science');
      expect(formatDepartmentDisplay('OTHER', 'Robotics and Automation Special')).toBe('Robotics and Automation Special');
      expect(formatDepartmentDisplay('OTHER', '')).toBe('Other');
      expect(formatDepartmentDisplay('OTHER', null)).toBe('Other');
      expect(formatDepartmentDisplay(null)).toBe('Unassigned');
      expect(formatDepartmentDisplay('')).toBe('Unassigned');
    });

    it('distinguishes custom section students from standard A-F targeting in assessments', () => {
      const assessmentForSecA: Assessment = {
        ...baseAssessment,
        eligible_section: 'Section A',
      };

      const customStudent: StudentProfile = {
        ...eligibleProfile,
        section: 'OTHER',
        other_section: 'AI-1',
      };

      // Custom student must NEVER be mistaken for Section A
      const evalForA = checkAssessmentEligibility(customStudent, assessmentForSecA);
      expect(evalForA.eligible).toBe(false);
      expect(evalForA.reason).toContain('Section A');

      // Custom student is eligible for All Sections
      const assessmentForAll: Assessment = {
        ...baseAssessment,
        eligible_section: 'All Sections',
      };
      const evalForAll = checkAssessmentEligibility(customStudent, assessmentForAll);
      expect(evalForAll.eligible).toBe(true);

      // Custom student is eligible when assessment explicitly targets their custom section
      const assessmentForCustomSec: Assessment = {
        ...baseAssessment,
        eligible_section: 'AI-1',
      };
      const evalForCustom = checkAssessmentEligibility(customStudent, assessmentForCustomSec);
      expect(evalForCustom.eligible).toBe(true);
    });

    it('distinguishes custom department students in assessment targeting', () => {
      const assessmentForCSE: Assessment = {
        ...baseAssessment,
        eligible_department: 'Computer Science and Engineering',
      };

      const customDeptStudent: StudentProfile = {
        ...eligibleProfile,
        department: 'OTHER',
        other_department: 'Quantum Computing',
      };

      // Custom dept student does not match standard CSE
      const evalCSE = checkAssessmentEligibility(customDeptStudent, assessmentForCSE);
      expect(evalCSE.eligible).toBe(false);

      // Eligible for All Departments
      const assessmentForAllDept: Assessment = {
        ...baseAssessment,
        eligible_department: 'All Departments',
      };
      const evalAllDept = checkAssessmentEligibility(customDeptStudent, assessmentForAllDept);
      expect(evalAllDept.eligible).toBe(true);

      // Eligible when assessment targets their custom department
      const assessmentForQuantum: Assessment = {
        ...baseAssessment,
        eligible_department: 'Quantum Computing',
      };
      const evalQuantum = checkAssessmentEligibility(customDeptStudent, assessmentForQuantum);
      expect(evalQuantum.eligible).toBe(true);
    });
  });

  describe('formatTargetAudience Helper', () => {
    it('formats default All Years, All Departments, All Sections when omitted', () => {
      const formatted = formatTargetAudience(null);
      expect(formatted.yearText).toBe('All Years');
      expect(formatted.departmentText).toBe('All Departments');
      expect(formatted.sectionText).toBe('All Sections');
      expect(formatted.fullLabel).toBe('All Years • All Departments • All Sections');
    });

    it('formats specific year, specific department, and specific sections array', () => {
      const formatted = formatTargetAudience({
        eligible_year: '3rd Year',
        eligible_department: 'Computer Science and Engineering',
        eligible_sections: ['Section A', 'Section B'],
      });
      expect(formatted.yearText).toBe('3rd Year');
      expect(formatted.departmentText).toBe('Computer Science and Engineering');
      expect(formatted.sectionText).toBe('Section A, Section B');
      expect(formatted.fullLabel).toBe('3rd Year • Computer Science and Engineering • Section A, Section B');
    });

    it('handles ALL sentinels correctly', () => {
      const formatted = formatTargetAudience({
        eligible_year: '2nd Year',
        eligible_department: 'ALL',
        eligible_section: 'ALL',
      });
      expect(formatted.yearText).toBe('2nd Year');
      expect(formatted.departmentText).toBe('All Departments');
      expect(formatted.sectionText).toBe('All Sections');
      expect(formatted.fullLabel).toBe('2nd Year • All Departments • All Sections');
    });
  });

  describe('EVALIX Assessment Department Restrictions & Cohort Filter Matching', () => {
    it('restricts ASSESSMENT_DEPARTMENTS strictly to the 5 required branches without mutating Event Management DEPARTMENTS', () => {
      expect(ASSESSMENT_DEPARTMENTS).toEqual([
        'Information Technology',
        'Data Science',
        'Artificial Intelligence and Machine Learning',
        'Electronics and Communication Engineering',
        'Computer Science Engineering',
      ]);
      // General Event Management list retains full campus departments
      expect(DEPARTMENTS).toContain('Mechanical Engineering');
      expect(DEPARTMENTS).toContain('Civil Engineering');
      expect(DEPARTMENTS.length).toBeGreaterThan(5);
    });

    it('maps displayed assessment department labels to canonical DB values and rejects unsupported values', () => {
      expect(mapAssessmentDepartmentToCanonical('Information Technology')).toBe('Information Technology');
      expect(mapAssessmentDepartmentToCanonical('Data Science')).toBe('Data Science');
      expect(mapAssessmentDepartmentToCanonical('Artificial Intelligence and Machine Learning')).toBe(
        'Artificial Intelligence & Machine Learning'
      );
      expect(mapAssessmentDepartmentToCanonical('Electronics and Communication Engineering')).toBe(
        'Electronics and Communication Engineering'
      );
      expect(mapAssessmentDepartmentToCanonical('Computer Science Engineering')).toBe(
        'Computer Science and Engineering'
      );
      expect(ASSESSMENT_DEPARTMENT_CANONICAL_MAP['Computer Science Engineering']).toBe(
        'Computer Science and Engineering'
      );

      // Reverse & alias resolution
      expect(toAssessmentDepartmentLabel('CSE')).toBe('Computer Science Engineering');
      expect(toAssessmentDepartmentLabel('COMPUTER SCIENCE AND ENGINEERING')).toBe(
        'Computer Science Engineering'
      );
      expect(toAssessmentDepartmentLabel('AIML')).toBe('Artificial Intelligence and Machine Learning');
      expect(toAssessmentDepartmentLabel('DATA_SCIENCE')).toBe('Data Science');

      // Non-assessment departments rejected
      expect(isAllowedAssessmentDepartment('Mechanical Engineering')).toBe(false);
      expect(isAllowedAssessmentDepartment('Civil Engineering')).toBe(false);
      expect(isAllowedAssessmentDepartment('Artificial Intelligence and Data Science')).toBe(false);
      expect(mapAssessmentDepartmentToCanonical('Mechanical Engineering')).toBeNull();
    });

    it('matches cohort departments, years, and sections consistently across legacy formats', () => {
      expect(matchesCohortDepartment('COMPUTER SCIENCE AND ENGINEERING', 'Computer Science Engineering')).toBe(true);
      expect(matchesCohortDepartment('CSE', 'Computer Science Engineering')).toBe(true);
      expect(matchesCohortDepartment('Artificial Intelligence & Machine Learning', 'Artificial Intelligence and Machine Learning')).toBe(true);
      expect(matchesCohortDepartment('Mechanical Engineering', 'Computer Science Engineering')).toBe(false);

      expect(matchesCohortYear('2', '2nd Year')).toBe(true);
      expect(matchesCohortYear(2, '2nd Year')).toBe(true);
      expect(matchesCohortYear('3', '2nd Year')).toBe(false);

      expect(matchesCohortSection('B', 'Section B')).toBe(true);
      expect(matchesCohortSection('Section A, Section B', 'Section B')).toBe(true);
      expect(matchesCohortSection('A', 'Section B')).toBe(false);
    });
  });
});
