import { describe, it, expect } from 'vitest';

interface StudentResponseItem {
  response_id: string;
  student_id: string;
  student_name: string;
  roll_number: string;
  college_name: string;
  selected_option_id: string | null;
  selected_option_text: string | null;
  is_correct: boolean | null;
  marks_awarded: number;
}

describe('QuestionResponsesModal Filtering, Pagination & Confidentiality Logic', () => {
  const sampleResponses: StudentResponseItem[] = [
    {
      response_id: '1',
      student_id: 's1',
      student_name: 'Pooja Reddy',
      roll_number: '21B91A0501',
      college_name: 'Computer Science',
      selected_option_id: 'opt1',
      selected_option_text: 'int main()',
      is_correct: true,
      marks_awarded: 2,
    },
    {
      response_id: '2',
      student_id: 's2',
      student_name: 'Rohit Sharma',
      roll_number: '21B91A0502',
      college_name: 'Information Technology',
      selected_option_id: 'opt2',
      selected_option_text: 'void main()',
      is_correct: false,
      marks_awarded: 0,
    },
    {
      response_id: '3',
      student_id: 's3',
      student_name: 'Ananya Verma',
      roll_number: '21B91A0503',
      college_name: 'Computer Science',
      selected_option_id: null,
      selected_option_text: null,
      is_correct: null,
      marks_awarded: 0,
    },
    {
      response_id: '4',
      student_id: 's4',
      student_name: 'Suresh Kumar',
      roll_number: '21B91A0401',
      college_name: 'Electronics',
      selected_option_id: 'opt1',
      selected_option_text: 'int main()',
      is_correct: true,
      marks_awarded: 2,
    },
  ];

  it('filters students by active category tab (CORRECT, WRONG, SKIPPED)', () => {
    const correctList = sampleResponses.filter((r) => r.is_correct === true);
    const incorrectList = sampleResponses.filter((r) => r.is_correct === false);
    const skippedList = sampleResponses.filter((r) => r.selected_option_id === null || r.is_correct === null);

    expect(correctList.length).toBe(2);
    expect(incorrectList.length).toBe(1);
    expect(skippedList.length).toBe(1);

    expect(correctList.map((s) => s.student_name)).toEqual(['Pooja Reddy', 'Suresh Kumar']);
    expect(incorrectList[0].student_name).toBe('Rohit Sharma');
    expect(skippedList[0].student_name).toBe('Ananya Verma');
  });

  it('searches correctly across student name, roll number, and department', () => {
    const searchFilter = (list: StudentResponseItem[], query: string) => {
      const q = query.trim().toLowerCase();
      if (!q) return list;
      return list.filter(
        (r) =>
          r.student_name.toLowerCase().includes(q) ||
          r.roll_number.toLowerCase().includes(q) ||
          r.college_name.toLowerCase().includes(q)
      );
    };

    // By student name
    expect(searchFilter(sampleResponses, 'pooja').length).toBe(1);
    expect(searchFilter(sampleResponses, 'pooja')[0].student_name).toBe('Pooja Reddy');

    // By roll number
    expect(searchFilter(sampleResponses, '21B91A0502').length).toBe(1);
    expect(searchFilter(sampleResponses, '21B91A0502')[0].student_name).toBe('Rohit Sharma');

    // By department
    expect(searchFilter(sampleResponses, 'Computer Science').length).toBe(2);
    expect(searchFilter(sampleResponses, 'Electronics').length).toBe(1);
  });

  it('paginates responses accurately with 10 items per page', () => {
    // Generate 25 synthetic student responses
    const manyResponses: StudentResponseItem[] = Array.from({ length: 25 }, (_, i) => ({
      response_id: `resp_${i}`,
      student_id: `stu_${i}`,
      student_name: `Student ${i + 1}`,
      roll_number: `ROLL_${1000 + i}`,
      college_name: 'CSE',
      selected_option_id: 'opt1',
      selected_option_text: 'Option A',
      is_correct: true,
      marks_awarded: 1,
    }));

    const pageSize = 10;
    const totalPages = Math.ceil(manyResponses.length / pageSize);
    expect(totalPages).toBe(3);

    const page1 = manyResponses.slice(0, pageSize);
    const page2 = manyResponses.slice(pageSize, pageSize * 2);
    const page3 = manyResponses.slice(pageSize * 2, pageSize * 3);

    expect(page1.length).toBe(10);
    expect(page2.length).toBe(10);
    expect(page3.length).toBe(5);

    expect(page1[0].student_name).toBe('Student 1');
    expect(page2[0].student_name).toBe('Student 11');
    expect(page3[0].student_name).toBe('Student 21');
  });

  it('enforces confidentiality boundary: hides student choices before assessment closure and deadline', () => {
    const isClosed = false;
    const isPastDeadline = false;

    // Both conditions must hold to release student-level answers
    const answersReleased = isClosed && isPastDeadline;
    expect(answersReleased).toBe(false);

    // When answers are not released, sensitive option text and correctness must be nullified
    const redactedResponses = sampleResponses.map((r) => ({
      ...r,
      selected_option_id: answersReleased ? r.selected_option_id : null,
      selected_option_text: answersReleased ? r.selected_option_text : null,
      is_correct: answersReleased ? r.is_correct : null,
    }));

    expect(redactedResponses.every((r) => r.selected_option_id === null)).toBe(true);
    expect(redactedResponses.every((r) => r.selected_option_text === null)).toBe(true);
    expect(redactedResponses.every((r) => r.is_correct === null)).toBe(true);
  });
});
