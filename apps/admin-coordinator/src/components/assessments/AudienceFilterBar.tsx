import React, { useMemo } from 'react';
import {
  Building2,
  Calendar,
  Users,
  RotateCcw,
  Filter,
} from 'lucide-react';
import {
  DEPARTMENTS,
  ACADEMIC_YEARS,
  VALID_SECTION_LETTERS,
  ALL_DEPARTMENTS_OPTION,
  ALL_YEARS_OPTION,
  ALL_SECTIONS_OPTION,
  normalizeAcademicYear,
  normalizeSection,
  matchesCohortDepartment,
  matchesCohortYear,
} from '@kits-eos/shared';

export interface AudienceFilterValues {
  department: string; // 'ALL' or department name
  year: string;       // 'ALL' or year string ('1st Year', etc.)
  section: string;    // 'ALL' or section name ('Section A', 'A', etc.)
}

export interface AudienceFilterDataRecord {
  department?: string | null;
  guest_department?: string | null;
  eligible_department?: string | null;
  year?: string | number | null;
  academic_year?: string | number | null;
  year_of_study?: string | number | null;
  eligible_year?: string | null;
  section?: string | null;
  guest_section?: string | null;
  eligible_section?: string | null;
  eligible_sections?: readonly string[] | null;
  students?: {
    department?: string | null;
    year_of_study?: string | number | null;
    section?: string | null;
  } | null;
}

export interface AudienceFilterBarProps {
  values: AudienceFilterValues;
  onChange: (newValues: AudienceFilterValues) => void;
  onReset?: () => void;
  data?: AudienceFilterDataRecord[];
  // Explicit option overrides if available
  departmentsList?: string[];
  yearsList?: string[];
  sectionsList?: string[];
  totalFilteredCount?: number;
  totalCount?: number;
  compact?: boolean;
  className?: string;
  showCounts?: boolean;
}

/**
 * Normalizes any section string (e.g. 'Section A', 'A', 'sec a') into canonical 'A' or 'Section A'
 */
function cleanSectionToken(raw: string): string {
  const norm = normalizeSection(raw);
  if (!norm || norm === ALL_SECTIONS_OPTION) return ALL_SECTIONS_OPTION;
  return norm.startsWith('Section ') ? norm : `Section ${norm}`;
}

export const AudienceFilterBar: React.FC<AudienceFilterBarProps> = ({
  values,
  onChange,
  onReset,
  data = [],
  departmentsList,
  yearsList,
  sectionsList,
  totalFilteredCount,
  totalCount,
  compact = false,
  className = '',
  showCounts = true,
}) => {
  // Dynamically resolve available departments from data
  const availableDepartments = useMemo(() => {
    if (departmentsList && departmentsList.length > 0) {
      return departmentsList;
    }
    const set = new Set<string>();
    data.forEach((item) => {
      const d =
        item.eligible_department ||
        item.department ||
        item.guest_department ||
        item.students?.department;
      if (
        d &&
        typeof d === 'string' &&
        d.trim() !== '' &&
        d.trim() !== 'N/A' &&
        d !== ALL_DEPARTMENTS_OPTION &&
        d.toUpperCase() !== 'ALL'
      ) {
        set.add(d.trim());
      }
    });

    if (set.size === 0) {
      // Fallback to official academic department list
      return [...DEPARTMENTS];
    }
    return Array.from(set).sort();
  }, [data, departmentsList]);

  // Dynamically resolve available academic years from data (optionally filtered by department)
  const availableYears = useMemo(() => {
    if (yearsList && yearsList.length > 0) {
      return yearsList;
    }
    const set = new Set<string>();
    const filteredByDept =
      values.department === 'ALL'
        ? data
        : data.filter((item) => {
            const d =
              item.eligible_department ||
              item.department ||
              item.guest_department ||
              item.students?.department;
            return matchesCohortDepartment(d, values.department);
          });

    filteredByDept.forEach((item) => {
      const rawYear =
        item.eligible_year ??
        item.academic_year ??
        item.year_of_study ??
        item.year ??
        item.students?.year_of_study;
      if (rawYear !== null && rawYear !== undefined) {
        const str = String(rawYear).trim();
        if (
          str !== '' &&
          str.toUpperCase() !== 'N/A' &&
          str !== ALL_YEARS_OPTION &&
          str.toUpperCase() !== 'ALL'
        ) {
          set.add(normalizeAcademicYear(str) || str);
        }
      }
    });

    if (set.size === 0) {
      return data.length === 0 ? [...ACADEMIC_YEARS] : [];
    }
    return Array.from(set).sort();
  }, [data, yearsList, values.department]);

  // Dynamically resolve available sections from data (cascading from selected dept & year)
  const availableSections = useMemo(() => {
    if (sectionsList && sectionsList.length > 0) {
      return sectionsList;
    }
    const set = new Set<string>();

    const matchingData = data.filter((item) => {
      if (values.department !== 'ALL') {
        const d =
          item.eligible_department ||
          item.department ||
          item.guest_department ||
          item.students?.department;
        if (!matchesCohortDepartment(d, values.department)) {
          return false;
        }
      }
      if (values.year !== 'ALL') {
        const y =
          item.eligible_year ??
          item.academic_year ??
          item.year_of_study ??
          item.year ??
          item.students?.year_of_study;
        if (!matchesCohortYear(y, values.year)) {
          return false;
        }
      }
      return true;
    });

    matchingData.forEach((item) => {
      // Check multiple sections array
      if (Array.isArray(item.eligible_sections) && item.eligible_sections.length > 0) {
        item.eligible_sections.forEach((s) => {
          const clean = cleanSectionToken(s);
          if (clean && clean !== ALL_SECTIONS_OPTION && clean.toUpperCase() !== 'N/A') {
            set.add(clean);
          }
        });
      }
      // Check single section string
      const sec =
        item.eligible_section ||
        item.section ||
        item.guest_section ||
        item.students?.section;
      if (sec && typeof sec === 'string' && sec.trim().toUpperCase() !== 'N/A') {
        const parts = sec.split(',');
        parts.forEach((p) => {
          const trimmed = p.trim();
          if (!trimmed || trimmed.toUpperCase() === 'N/A') return;
          const clean = cleanSectionToken(trimmed);
          if (clean && clean !== ALL_SECTIONS_OPTION) set.add(clean);
        });
      }
    });

    if (set.size === 0) {
      return data.length === 0 ? VALID_SECTION_LETTERS.map((letter) => `Section ${letter}`) : [];
    }
    return Array.from(set).sort();
  }, [data, sectionsList, values.department, values.year]);

  const hasActiveFilters =
    values.department !== 'ALL' || values.year !== 'ALL' || values.section !== 'ALL';

  const handleDepartmentChange = (dept: string) => {
    // If section is not available under new department, reset section
    onChange({
      department: dept,
      year: values.year,
      section: 'ALL',
    });
  };

  const handleYearChange = (yr: string) => {
    onChange({
      ...values,
      year: yr,
      section: 'ALL',
    });
  };

  const handleSectionChange = (sec: string) => {
    onChange({
      ...values,
      section: sec,
    });
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      onChange({ department: 'ALL', year: 'ALL', section: 'ALL' });
    }
  };

  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200/90 shadow-2xs ${
        compact ? 'p-3' : 'p-4'
      } ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Filter Title & Active Indicator */}
        <div className="flex items-center space-x-2 text-slate-700">
          <Filter className="w-4 h-4 text-[#003366] flex-shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Cohort Filters:
          </span>
          {showCounts && totalCount !== undefined && totalFilteredCount !== undefined && (
            <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              Showing {totalFilteredCount} of {totalCount}
            </span>
          )}
        </div>

        {/* Dropdowns Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:items-center gap-2.5 flex-1 lg:max-w-3xl lg:justify-end">
          {/* Department Filter */}
          <div className="relative min-w-[160px] flex-1">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Building2 className="w-3.5 h-3.5" />
            </div>
            <select
              value={values.department}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366] transition cursor-pointer"
              aria-label="Filter by department"
            >
              <option value="ALL">All Departments</option>
              {availableDepartments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          {/* Academic Year Filter */}
          <div className="relative min-w-[130px] flex-1">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Calendar className="w-3.5 h-3.5" />
            </div>
            <select
              value={values.year}
              onChange={(e) => handleYearChange(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366] transition cursor-pointer"
              aria-label="Filter by academic year"
            >
              <option value="ALL">All Years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {/* Section Filter */}
          <div className="relative min-w-[130px] flex-1">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Users className="w-3.5 h-3.5" />
            </div>
            <select
              value={values.section}
              onChange={(e) => handleSectionChange(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#003366]/20 focus:border-[#003366] transition cursor-pointer"
              aria-label="Filter by section"
            >
              <option value="ALL">All Sections</option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>

          {/* Clear Filters Button */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center px-3 py-1.5 bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-[#C8102E] text-xs font-bold rounded-xl border border-slate-200 hover:border-red-200 transition cursor-pointer gap-1 whitespace-nowrap"
              title="Clear all active cohort filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
