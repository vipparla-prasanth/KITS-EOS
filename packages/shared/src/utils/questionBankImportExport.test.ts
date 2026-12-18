import { describe, it, expect } from 'vitest';
import {
  generateQuestionBankTemplateCsv,
  exportQuestionsToCsv,
  parseQuestionBankCsv,
  sanitizeCsvFormula,
  desanitizeCsvFormula,
  QUESTION_BANK_CSV_HEADERS,
} from './questionBankCsv';
import type { AssessmentQuestion } from '../types/models';

describe('Question Bank CSV Import / Export Suite', () => {
  describe('1. Canonical CSV Template Generation', () => {
    it('generates a valid CSV template containing the exact documented headers', () => {
      const template = generateQuestionBankTemplateCsv();
      expect(template.charCodeAt(0)).toBe(0xfeff); // UTF-8 Byte Order Mark

      const cleanTemplate = template.slice(1);
      const lines = cleanTemplate.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const headerLine = lines[0];

      QUESTION_BANK_CSV_HEADERS.forEach((h) => {
        expect(headerLine).toContain(h);
      });
    });

    it('English template contains pure English questions with zero Telugu characters', () => {
      const enTemplate = generateQuestionBankTemplateCsv();
      // Telugu Unicode range: \u0C00 - \u0C7F
      const containsTelugu = /[\u0C00-\u0C7F]/.test(enTemplate);
      expect(containsTelugu).toBe(false);

      const parsed = parseQuestionBankCsv(enTemplate);
      expect(parsed.isValid).toBe(true);
      expect(parsed.errors.length).toBe(0);
      expect(parsed.validQuestions.length).toBe(6);
      expect(parsed.validQuestions.some((q) => q.question_type === 'MCQ')).toBe(true);
      expect(parsed.validQuestions.some((q) => q.question_type === 'TRUE_FALSE')).toBe(true);
      expect(parsed.validQuestions.some((q) => q.question_type === 'DESCRIPTIVE')).toBe(true);
      expect(parsed.validQuestions.some((q) => q.answer_mode === 'MULTIPLE')).toBe(true);
      expect(parsed.validQuestions.every((q) => typeof q.explanation === 'string' && q.explanation.length > 0)).toBe(true);
    });

    it('includes sample rows for every supported question type (MCQ, TRUE_FALSE, and DESCRIPTIVE)', () => {
      const template = generateQuestionBankTemplateCsv();
      const parsed = parseQuestionBankCsv(template, { defaultMarks: 5 });

      expect(parsed.totalRows).toBeGreaterThanOrEqual(4);
      expect(parsed.errors.length).toBe(0);
      expect(parsed.isValid).toBe(true);

      const hasMcq = parsed.validQuestions.some((q) => q.question_type === 'MCQ');
      const hasTf = parsed.validQuestions.some((q) => q.question_type === 'TRUE_FALSE');
      const hasDesc = parsed.validQuestions.some((q) => q.question_type === 'DESCRIPTIVE');
      expect(hasMcq).toBe(true);
      expect(hasTf).toBe(true);
      expect(hasDesc).toBe(true);
    });

    it('correctly applies configurable default marks to template rows with empty marks', () => {
      const template = generateQuestionBankTemplateCsv();
      const parsedWith5 = parseQuestionBankCsv(template, { defaultMarks: 5 });
      const rowWithBlankMarks5 = parsedWith5.validQuestions.find((q) => q.marks_was_defaulted);
      expect(rowWithBlankMarks5).toBeDefined();
      expect(rowWithBlankMarks5?.points).toBe(5);

      const parsedWith10 = parseQuestionBankCsv(template, { defaultMarks: 10 });
      const rowWithBlankMarks10 = parsedWith10.validQuestions.find((q) => q.marks_was_defaulted);
      expect(rowWithBlankMarks10).toBeDefined();
      expect(rowWithBlankMarks10?.points).toBe(10);
    });
  });

  describe('2. OWASP Formula Injection Protection', () => {
    it('prepends single quote to cells beginning with =, +, -, @, \\t, \\r', () => {
      expect(sanitizeCsvFormula('=SUM(1+1)')).toBe("'=SUM(1+1)");
      expect(sanitizeCsvFormula('+100 points')).toBe("'+100 points");
      expect(sanitizeCsvFormula('-5 penalty')).toBe("'-5 penalty");
      expect(sanitizeCsvFormula('@username')).toBe("'@username");
      expect(sanitizeCsvFormula('Regular question')).toBe('Regular question');
    });

    it('strips leading quote on import when followed by formula trigger characters', () => {
      expect(desanitizeCsvFormula("'=SUM(1+1)")).toBe('=SUM(1+1)');
      expect(desanitizeCsvFormula("'+100 points")).toBe('+100 points');
      expect(desanitizeCsvFormula("'-5 penalty")).toBe('-5 penalty');
      expect(desanitizeCsvFormula("'@username")).toBe('@username');
      expect(desanitizeCsvFormula("'Regular text")).toBe("'Regular text");
    });
  });

  describe('3. Export Questions to CSV & Roundtrip Fidelity', () => {
    const mockQuestions: AssessmentQuestion[] = [
      {
        id: 'q1',
        assessment_id: 'asm-1',
        sort_order: 1,
        question_type: 'MCQ',
        question_text: 'Which algorithm finds the shortest path in a weighted graph without negative cycles?',
        points: 4,
        time_limit_seconds: 40,
        options: [
          { id: 'opt1', option_text: "Dijkstra's Algorithm", sort_order: 1, is_correct: true },
          { id: 'opt2', option_text: 'Depth First Search', sort_order: 2, is_correct: false },
          { id: 'opt3', option_text: 'Breadth First Search', sort_order: 3, is_correct: false },
          { id: 'opt4', option_text: "Kruskal's Algorithm", sort_order: 4, is_correct: false },
        ],
      },
      {
        id: 'q2',
        assessment_id: 'asm-1',
        sort_order: 2,
        question_type: 'TRUE_FALSE',
        question_text: 'HTTP/2 supports header compression using HPACK.',
        points: 2,
        time_limit_seconds: 25,
        correct_boolean: true,
      },
      {
        id: 'q3',
        assessment_id: 'asm-1',
        sort_order: 3,
        question_type: 'MCQ',
        question_text: 'భారత రాజ్యాంగం ఎప్పుడు అమలులోకి వచ్చింది? (When did the Constitution of India come into effect?)',
        points: 5,
        time_limit_seconds: 30,
        options: [
          { id: 'opt5', option_text: '15 ఆగస్టు 1947', sort_order: 1, is_correct: false },
          { id: 'opt6', option_text: '26 జనవరి 1950', sort_order: 2, is_correct: true },
          { id: 'opt7', option_text: '26 నవంబర్ 1949', sort_order: 3, is_correct: false },
        ],
      },
      {
        id: 'q4',
        assessment_id: 'asm-1',
        sort_order: 4,
        question_type: 'MCQ',
        question_text: 'What is printed by:\nint x = 10;\nprintf("%d", x);',
        points: 3,
        time_limit_seconds: 35,
        options: [
          { id: 'opt8', option_text: '10', sort_order: 1, is_correct: true },
          { id: 'opt9', option_text: '0', sort_order: 2, is_correct: false },
          { id: 'opt10', option_text: 'Garbage', sort_order: 3, is_correct: false },
        ],
      },
      {
        id: 'q5',
        assessment_id: 'asm-1',
        sort_order: 5,
        question_type: 'DESCRIPTIVE',
        question_text: 'Explain the working principle of virtual memory and demand paging in modern OS.',
        points: 10,
        time_limit_seconds: 60,
      },
    ];

    it('exports assessment questions including correct answer keys for administrators', () => {
      const { filename, csvContent } = exportQuestionsToCsv(mockQuestions, 'Data Structures & Algorithms Final');
      expect(filename).toContain('data_structures');
      expect(filename).toContain('.csv');
      expect(csvContent.charCodeAt(0)).toBe(0xfeff); // BOM

      expect(csvContent).toContain("Dijkstra's Algorithm");
      expect(csvContent).toContain('26 జనవరి 1950');
      expect(csvContent).toContain('printf(""%d"", x);');
    });

    it('re-imports exported CSV with 100% preservation of types, options, keys, and points', () => {
      const { csvContent } = exportQuestionsToCsv(mockQuestions, 'Midterm Exam');
      const parsed = parseQuestionBankCsv(csvContent);

      expect(parsed.isValid).toBe(true);
      expect(parsed.errors.length).toBe(0);
      expect(parsed.validQuestions.length).toBe(mockQuestions.length);

      // Verify Question 1 (MCQ)
      const q1 = parsed.validQuestions[0];
      expect(q1.question_type).toBe('MCQ');
      expect(q1.points).toBe(4);
      expect(q1.time_limit_seconds).toBe(30); // Default applied since per-question time limit was removed
      expect(q1.options.length).toBe(4);
      expect(q1.options[0].is_correct).toBe(true);
      expect(q1.options[0].option_text).toBe("Dijkstra's Algorithm");
      expect(q1.options[1].is_correct).toBe(false);

      // Verify Question 2 (TRUE_FALSE)
      const q2 = parsed.validQuestions[1];
      expect(q2.question_type).toBe('TRUE_FALSE');
      expect(q2.points).toBe(2);
      expect(q2.time_limit_seconds).toBe(30); // Default applied since per-question time limit was removed
      expect(q2.correct_boolean).toBe(true);

      // Verify Question 3 (Telugu Unicode)
      const q3 = parsed.validQuestions[2];
      expect(q3.question_text).toContain('భారత రాజ్యాంగం');
      expect(q3.options[1].option_text).toBe('26 జనవరి 1950');
      expect(q3.options[1].is_correct).toBe(true);

      // Verify Question 4 (Multiline Code with Quotes)
      const q4 = parsed.validQuestions[3];
      expect(q4.question_text).toContain('printf("%d", x);');
      expect(q4.options[0].option_text).toBe('10');
      expect(q4.options[0].is_correct).toBe(true);

      // Verify Question 5 (DESCRIPTIVE)
      const q5 = parsed.validQuestions[4];
      expect(q5.question_type).toBe('DESCRIPTIVE');
      expect(q5.points).toBe(10);
      expect(q5.options.length).toBe(0);
      expect(q5.correct_boolean).toBeNull();
      expect(q5.question_text).toContain('virtual memory and demand paging');
    });
  });

  describe('4. Parser Validation & Error Handling', () => {
    it('rejects CSV with missing required headers with clear message', () => {
      const invalidCsv = 'random_column,another_column\nval1,val2';
      const result = parseQuestionBankCsv(invalidCsv);
      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].message).toContain('Missing required header');
    });

    it('rejects unsupported question types with actionable row number', () => {
      const csv = `question_type,question_text,option_1,option_2,correct_answer,marks\nFILL_IN_BLANKS,The capital of India is ___,New Delhi,Mumbai,1,5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.rowNumber === 2 && e.message.includes('Unsupported question type'))).toBe(true);
    });

    it('rejects MCQ with fewer than 2 non-empty options', () => {
      const csv = `question_type,question_text,option_1,option_2,correct_answer,marks\nMCQ,Single option question,Only Option,,1,5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.rowNumber === 2 && e.message.includes('at least 2 non-empty options'))).toBe(true);
    });

    it('rejects invalid correct answer indices or letters for MCQ', () => {
      const csv = `question_type,question_text,option_1,option_2,correct_answer,marks\nMCQ,Which is correct?,Alpha,Beta,9,5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.rowNumber === 2 && e.field === 'correct_answer')).toBe(true);
    });

    it('detects duplicate question text within the uploaded CSV', () => {
      const csv = `question_type,question_text,option_1,option_2,correct_answer,marks\nMCQ,Duplicate Question?,A,B,1,5\nMCQ,Duplicate Question?,C,D,2,5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.rowNumber === 3 && e.message.includes('Duplicate question text'))).toBe(true);
      expect(result.validQuestions.length).toBe(1); // First occurrence is accepted
    });

    it('accepts option letters (A, B, C, D) and exact text matches for MCQ correct answer', () => {
      const csv = `question_type,question_text,option_1,option_2,option_3,correct_answer,marks\nMCQ,Test by letter,Red,Green,Blue,B,5\nMCQ,Test by text,Red,Green,Blue,Blue,5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(true);
      expect(result.validQuestions.length).toBe(2);
      expect(result.validQuestions[0].options[1].is_correct).toBe(true); // Green (B)
      expect(result.validQuestions[1].options[2].is_correct).toBe(true); // Blue (Text)
    });

    it('correctly parses multiple-answer MCQ questions with comma-separated indices or letters', () => {
      const csv = `question_type,question_text,option_1,option_2,option_3,option_4,correct_answer,marks\nMCQ,Select Prime Numbers,Two,Four,Five,Six,"1, 3",5\nMCQ,Select Primary Colors,Red,Green,Blue,Yellow,"A, C",5`;
      const result = parseQuestionBankCsv(csv);
      expect(result.isValid).toBe(true);
      expect(result.validQuestions.length).toBe(2);

      const q1 = result.validQuestions[0];
      expect(q1.answer_mode).toBe('MULTIPLE');
      expect(q1.options[0].is_correct).toBe(true);  // Option 1: Two
      expect(q1.options[1].is_correct).toBe(false); // Option 2: Four
      expect(q1.options[2].is_correct).toBe(true);  // Option 3: Five
      expect(q1.options[3].is_correct).toBe(false); // Option 4: Six

      const q2 = result.validQuestions[1];
      expect(q2.answer_mode).toBe('MULTIPLE');
      expect(q2.options[0].is_correct).toBe(true);  // Option A: Red
      expect(q2.options[1].is_correct).toBe(false); // Option B: Green
      expect(q2.options[2].is_correct).toBe(true);  // Option C: Blue
      expect(q2.options[3].is_correct).toBe(false); // Option D: Yellow
    });

    it('exports multiple-answer MCQ with comma-separated indices and roundtrips with 100% fidelity', () => {
      const multiQ: AssessmentQuestion = {
        id: 'q-multi-1',
        assessment_id: 'asm-test',
        sort_order: 1,
        question_type: 'MCQ',
        answer_mode: 'MULTIPLE',
        question_text: 'Select all vowels',
        points: 4,
        time_limit_seconds: 30,
        options: [
          { id: 'opt-a', option_text: 'A', sort_order: 1, is_correct: true },
          { id: 'opt-b', option_text: 'B', sort_order: 2, is_correct: false },
          { id: 'opt-c', option_text: 'E', sort_order: 3, is_correct: true },
          { id: 'opt-d', option_text: 'D', sort_order: 4, is_correct: false },
        ],
      };

      const { csvContent } = exportQuestionsToCsv([multiQ], 'Vowels Test');
      expect(csvContent).toContain('1, 3');

      const reimported = parseQuestionBankCsv(csvContent);
      expect(reimported.isValid).toBe(true);
      expect(reimported.validQuestions.length).toBe(1);
      expect(reimported.validQuestions[0].answer_mode).toBe('MULTIPLE');
      expect(reimported.validQuestions[0].options[0].is_correct).toBe(true);
      expect(reimported.validQuestions[0].options[1].is_correct).toBe(false);
      expect(reimported.validQuestions[0].options[2].is_correct).toBe(true);
      expect(reimported.validQuestions[0].options[3].is_correct).toBe(false);
    });
  });

  describe('5. Descriptive Question CSV Import, Validation & Template Compliance', () => {
    it('retains exact 11 canonical columns and descriptive sample format matching existing template structure', () => {
      const template = generateQuestionBankTemplateCsv();
      const lines = template.slice(1).split(/\r?\n/).filter((l) => l.trim().length > 0);
      expect(lines[0]).toBe(
        'sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,explanation'
      );

      const parsed = parseQuestionBankCsv(template);
      expect(parsed.isValid).toBe(true);
      expect(parsed.errors).toHaveLength(0);
      const descSample = parsed.validQuestions.find((q) => q.question_type === 'DESCRIPTIVE');
      expect(descSample).toBeDefined();
      expect(descSample?.points).toBe(10);
      expect(descSample?.options).toEqual([]);
      expect(descSample?.correct_boolean).toBeNull();
    });

    it('imports a valid DESCRIPTIVE-only CSV with empty options, empty correct_answer, decimal max marks, and optional explanation', () => {
      const descriptiveOnlyCsv = [
        'sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,explanation',
        '1,DESCRIPTIVE,"Explain normalization forms 1NF, 2NF, and 3NF with examples.",,,,,,,12.5,',
        '2,descriptive,"Describe Dijkstra shortest path algorithm and its limitations.",,,,,,,7.5,"Greedy relaxation for non-negative edge weights."',
      ].join('\n');

      const result = parseQuestionBankCsv(descriptiveOnlyCsv);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.validQuestions).toHaveLength(2);

      const [d1, d2] = result.validQuestions;
      expect(d1.question_type).toBe('DESCRIPTIVE');
      expect(d1.points).toBe(12.5);
      expect(d1.options).toEqual([]);
      expect(d1.correct_boolean).toBeNull();
      expect(d1.explanation).toBeUndefined();

      expect(d2.question_type).toBe('DESCRIPTIVE');
      expect(d2.points).toBe(7.5);
      expect(d2.options).toEqual([]);
      expect(d2.correct_boolean).toBeNull();
      expect(d2.explanation).toBe('Greedy relaxation for non-negative edge weights.');
    });

    it('supports DESCRIPTIVE-only CSV files that omit correct_answer header while still requiring it for MCQ/TRUE_FALSE CSVs', () => {
      const descSubsetHeadersCsv = [
        'sort_order,question_type,question_text,marks',
        '1,DESCRIPTIVE,"Discuss deadlock prevention strategies.",10',
      ].join('\n');

      const descResult = parseQuestionBankCsv(descSubsetHeadersCsv);
      expect(descResult.isValid).toBe(true);
      expect(descResult.validQuestions).toHaveLength(1);
      expect(descResult.validQuestions[0].points).toBe(10);

      const mcqMissingAnswerHeaderCsv = [
        'question_type,question_text,option_1,option_2,marks',
        'MCQ,"2+2?",3,4,2',
      ].join('\n');
      const mcqResult = parseQuestionBankCsv(mcqMissingAnswerHeaderCsv);
      expect(mcqResult.isValid).toBe(false);
      expect(mcqResult.errors[0].message).toContain('correct_answer');
    });

    it('imports mixed CSV with MCQ, TRUE_FALSE, and DESCRIPTIVE preserving sort_order and decimal marks cleanly', () => {
      const mixedCsv = [
        'sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,explanation',
        '3,DESCRIPTIVE,"Design a URL shortener architecture.",,,,,,,15,',
        '1,MCQ,"Which protocols operate at Transport Layer?",TCP,HTTP,UDP,ARP,,"1, 3",2.5,"TCP and UDP are Layer 4."',
        '2,TRUE_FALSE,"HTTPS encrypts traffic using TLS.",True,False,,,,True,1.5,',
      ].join('\n');

      const result = parseQuestionBankCsv(mixedCsv);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.validQuestions).toHaveLength(3);

      // Sorted stably by sort_order
      expect(result.validQuestions.map((q) => q.sort_order)).toEqual([1, 2, 3]);
      expect(result.validQuestions.map((q) => q.question_type)).toEqual(['MCQ', 'TRUE_FALSE', 'DESCRIPTIVE']);

      const [q1, q2, q3] = result.validQuestions;
      expect(q1.answer_mode).toBe('MULTIPLE');
      expect(q1.points).toBe(2.5);
      expect(q2.correct_boolean).toBe(true);
      expect(q2.points).toBe(1.5);
      expect(q3.points).toBe(15);
      expect(q3.options).toEqual([]);
      expect(q3.correct_boolean).toBeNull();
    });

    it('exports and re-imports DESCRIPTIVE questions with decimal marks and empty explanation with zero data loss', () => {
      const descriptiveQ: AssessmentQuestion = {
        id: 'q-desc-dec',
        assessment_id: 'asm-desc',
        sort_order: 1,
        question_type: 'DESCRIPTIVE',
        question_text: 'Explain B+ Tree indexing in databases.',
        points: 7.5,
        time_limit_seconds: 60,
      };

      const { csvContent } = exportQuestionsToCsv([descriptiveQ], 'DBMS Exam');
      const reparsed = parseQuestionBankCsv(csvContent);
      expect(reparsed.isValid).toBe(true);
      expect(reparsed.validQuestions).toHaveLength(1);
      expect(reparsed.validQuestions[0].question_type).toBe('DESCRIPTIVE');
      expect(reparsed.validQuestions[0].points).toBe(7.5);
      expect(reparsed.validQuestions[0].options).toEqual([]);
      expect(reparsed.validQuestions[0].correct_boolean).toBeNull();
      expect(reparsed.validQuestions[0].explanation).toBeUndefined();
    });

    it('reports actionable row-specific errors for invalid DESCRIPTIVE rows and invalid types', () => {
      const invalidMixedCsv = [
        'sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,explanation',
        '1,MCQ,"Valid MCQ?",Yes,No,,,,1,2,',
        '2,DESCRIPTIVE,"Valid Descriptive?",,,,,,,5,',
        '3,DESCRIPTIVE,"",,,,,,,5,', // Row 4: missing descriptive question text
        '4,DESCRIPTIVE,"Negative marks question?",,,,,,,-3,', // Row 5: negative marks
        '5,DESCRIPTIVE,"Zero marks question?",,,,,,,0,', // Row 6: zero marks
        '6,DESCRIPTIVE,"Non-numeric marks question?",,,,,,,10pts,', // Row 7: non-numeric marks
        '7,DESCRIPTIVE,"Descriptive with MCQ options?",Opt A,Opt B,,,,,5,', // Row 8: options populated
        '8,DESCRIPTIVE,"Descriptive with answer key?",,,,,,1,5,', // Row 9: correct_answer populated
        '9,ESSAY,"Unsupported type question?",,,,,,1,5,', // Row 10: invalid question type
      ].join('\n');

      const result = parseQuestionBankCsv(invalidMixedCsv);
      expect(result.isValid).toBe(false);
      expect(result.validQuestions).toHaveLength(2);
      expect(result.errors).toHaveLength(7);

      const errByRow = Object.fromEntries(result.errors.map((e) => [e.rowNumber, e]));
      expect(errByRow[4].field).toBe('question_text');
      expect(errByRow[4].message).toContain('Descriptive question text is missing');

      expect(errByRow[5].field).toBe('marks');
      expect(errByRow[5].message).toContain('Descriptive maximum marks must be greater than zero');

      expect(errByRow[6].field).toBe('marks');
      expect(errByRow[6].message).toContain('Descriptive maximum marks must be greater than zero');

      expect(errByRow[7].field).toBe('marks');
      expect(errByRow[7].message).toContain('Invalid descriptive maximum marks');

      expect(errByRow[8].field).toBe('options');
      expect(errByRow[8].message).toContain('Descriptive questions must not contain MCQ options');

      expect(errByRow[9].field).toBe('correct_answer');
      expect(errByRow[9].message).toContain('Descriptive questions must not have a correct_answer value');

      expect(errByRow[10].field).toBe('question_type');
      expect(errByRow[10].message).toContain('Invalid question type');
    });

    it('rejects descriptive rows when defaultMarks is zero or negative and CSV marks cell is blank', () => {
      const csv = [
        'sort_order,question_type,question_text,option_1,option_2,correct_answer,marks',
        '1,DESCRIPTIVE,"Explain deadlock.",,,,',
      ].join('\n');

      const result = parseQuestionBankCsv(csv, { defaultMarks: 0 });
      expect(result.isValid).toBe(false);
      expect(result.errors[0].rowNumber).toBe(2);
      expect(result.errors[0].message).toContain('Descriptive maximum marks must be greater than zero');
    });

    it('rejects extra unused options (option_3..5) on TRUE_FALSE while allowing standard True/False columns', () => {
      const badTfCsv = [
        'sort_order,question_type,question_text,option_1,option_2,option_3,correct_answer,marks',
        '1,TRUE_FALSE,"HTTP is stateless.",True,False,Maybe,True,2',
      ].join('\n');

      const result = parseQuestionBankCsv(badTfCsv);
      expect(result.isValid).toBe(false);
      expect(result.errors[0].rowNumber).toBe(2);
      expect(result.errors[0].field).toBe('options');
    });
  });
});
