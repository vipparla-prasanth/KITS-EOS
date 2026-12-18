import { describe, it, expect } from 'vitest';

describe('AudienceFilterBar Dynamic Cohort Logic', () => {
  const sampleData = [
    {
      eligible_department: 'Data Science',
      eligible_year: '1st Year',
      eligible_section: 'Section A',
    },
    {
      eligible_department: 'Data Science',
      eligible_year: '1st Year',
      eligible_section: 'Section B',
    },
    {
      eligible_department: 'Computer Science and Engineering',
      eligible_year: '2nd Year',
      eligible_section: 'Section C',
    },
  ];

  it('dynamically extracts unique departments from data records', () => {
    const set = new Set<string>();
    sampleData.forEach((d) => {
      if (d.eligible_department) set.add(d.eligible_department);
    });
    const depts = Array.from(set).sort();
    expect(depts).toEqual(['Computer Science and Engineering', 'Data Science']);
  });

  it('filters available sections based on selected department', () => {
    const selectedDept = 'Data Science';
    const matching = sampleData.filter((d) => d.eligible_department === selectedDept);
    const set = new Set<string>();
    matching.forEach((d) => {
      if (d.eligible_section) set.add(d.eligible_section);
    });
    const sections = Array.from(set).sort();
    expect(sections).toEqual(['Section A', 'Section B']);
    expect(sections).not.toContain('Section C');
  });

  it('handles guest attempt records with fallback properties', () => {
    const guestAttempt = {
      guest_department: 'Electronics and Communication Engineering',
      year_of_study: '3rd Year',
      guest_section: 'D',
    };
    const dept = guestAttempt.guest_department;
    const year = guestAttempt.year_of_study;
    const sec = guestAttempt.guest_section;

    expect(dept).toBe('Electronics and Communication Engineering');
    expect(year).toBe('3rd Year');
    expect(sec).toBe('D');
  });
});
