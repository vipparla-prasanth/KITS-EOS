/**
 * Question Bank CSV Import / Export Utilities
 * 
 * Provides canonical CSV template generation, RFC-4180 compliant parsing,
 * schema validation, formula injection protection, Unicode/Telugu preservation,
 * and seamless roundtrip export for KITS-EOS assessments.
 */

import type { AssessmentQuestion, QuestionType, AnswerMode } from '../types/models';

export const QUESTION_BANK_CSV_HEADERS = [
  'sort_order',
  'question_type',
  'question_text',
  'option_1',
  'option_2',
  'option_3',
  'option_4',
  'option_5',
  'correct_answer',
  'marks',
  'explanation',
] as const;

export type QuestionBankCsvHeader = typeof QUESTION_BANK_CSV_HEADERS[number];

export interface ParsedImportQuestion {
  sort_order: number;
  question_type: QuestionType;
  answer_mode?: AnswerMode;
  question_text: string;
  points: number;
  time_limit_seconds: number;
  explanation?: string;
  options: Array<{
    option_text: string;
    is_correct: boolean;
    sort_order: number;
  }>;
  correct_boolean?: boolean | null;
  marks_was_defaulted: boolean;
}

export interface QuestionBankImportRowError {
  rowNumber: number;
  questionTextSnippet?: string;
  field?: string;
  message: string;
}

export interface QuestionBankImportResult {
  isValid: boolean;
  totalRows: number;
  validQuestions: ParsedImportQuestion[];
  errors: QuestionBankImportRowError[];
  summary: {
    total: number;
    valid: number;
    invalid: number;
    defaultMarksAppliedCount: number;
  };
}

/**
 * Sanitizes a string for CSV formula injection (OWASP standard).
 * If the string starts with =, +, -, or @, prefix with a single quote.
 */
export function sanitizeCsvFormula(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Strips prepended formula sanitization character on import if present.
 */
export function desanitizeCsvFormula(value: string): string {
  if (value.startsWith("'") && /^[=+\-@\t\r]/.test(value.slice(1))) {
    return value.slice(1);
  }
  return value;
}

/**
 * Escapes a cell according to RFC 4180 rules.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Parses raw CSV text into a 2D array of strings respecting RFC 4180.
 * Handles multiline quoted cells, escaped quotes, Windows and Unix line endings.
 */
export function parseCsvRows(csvText: string): string[][] {
  // Strip UTF-8 BOM if present
  let cleanText = csvText;
  if (cleanText.charCodeAt(0) === 0xfeff) {
    cleanText = cleanText.slice(1);
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let i = 0;
  const len = cleanText.length;

  while (i < len) {
    const char = cleanText[i];

    if (inQuotes) {
      if (char === '"') {
        if (i + 1 < len && cleanText[i + 1] === '"') {
          // Escaped quote
          currentCell += '"';
          i += 2;
          continue;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        currentCell += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      } else if (char === ',') {
        currentRow.push(currentCell);
        currentCell = '';
        i++;
        continue;
      } else if (char === '\r') {
        if (i + 1 < len && cleanText[i + 1] === '\n') {
          i++;
        }
        currentRow.push(currentCell);
        currentCell = '';
        if (currentRow.some((c) => c.trim().length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      } else if (char === '\n') {
        currentRow.push(currentCell);
        currentCell = '';
        if (currentRow.some((c) => c.trim().length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      } else {
        currentCell += char;
        i++;
        continue;
      }
    }
  }

  // Push final cell and row if non-empty
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    if (currentRow.some((c) => c.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Generates the canonical Question Bank CSV template.
 * Includes column documentation and exemplary rows for all supported question types (MCQ, TRUE_FALSE, and DESCRIPTIVE).
 * Contains pure English-language questions only, with correct answer keys for objective items and optional explanation.
 */
export function generateQuestionBankTemplateCsv(): string {
  const header = QUESTION_BANK_CSV_HEADERS.join(',');

  const sampleRows: (string | number)[][] = [
    // 1. Standard 4-option MCQ
    [
      1,
      'MCQ',
      'What is the worst-case time complexity of binary search on a sorted array of size n?',
      'O(1)',
      'O(log n)',
      'O(n)',
      'O(n log n)',
      '',
      2, // Option 2 (B) is correct
      5,
      'Binary search divides the search space in half at each logarithmic step.',
    ],
    // 2. 5-option MCQ with code snippet and quotation
    [
      2,
      'MCQ',
      'What is the output of the following C code snippet?\n#include <stdio.h>\nint main() {\n    int a = 5;\n    printf("%d", a++ + ++a);\n    return 0;\n}',
      '10',
      '11',
      '12',
      'Undefined behavior in C standard',
      'Compilation error',
      4,
      5,
      'Modifying a variable multiple times without an intervening sequence point invokes undefined behavior in standard C.',
    ],
    // 3. True / False question
    [
      3,
      'TRUE_FALSE',
      'In JavaScript, primitive strings and numbers are passed by value, not by reference.',
      'True',
      'False',
      '',
      '',
      '',
      'True',
      2,
      'Primitives in JavaScript are immutable and passed by value.',
    ],
    // 4. Question with empty marks (illustrating automatic default marks application)
    [
      4,
      'MCQ',
      'Which SQL clause is used to filter records after aggregation with the GROUP BY clause?',
      'WHERE',
      'ORDER BY',
      'HAVING',
      'DISTINCT',
      '',
      3,
      '', // Empty marks -> configurable default marks applied automatically on import!
      'The HAVING clause filters groups after the aggregate functions have been computed.',
    ],
    // 5. Multiple-answer MCQ with multiple correct options (comma-separated indices e.g. 1, 3, 4)
    [
      5,
      'MCQ',
      'Which of the following are ACID properties in database management systems? (Select all that apply)',
      'Atomicity',
      'Concurrency',
      'Isolation',
      'Durability',
      '',
      '1, 3, 4', // Multiple correct options: A, C, D
      5,
      'ACID properties are Atomicity, Consistency, Isolation, and Durability.',
    ],
    // 6. Descriptive question (requires manual evaluation by coordinator)
    [
      6,
      'DESCRIPTIVE',
      'Explain the difference between a process and a thread in operating systems.',
      '',
      '',
      '',
      '',
      '',
      '', // No predefined correct answer
      10,
      'A process is an executing program with independent address space; a thread is a lightweight execution unit sharing process resources.',
    ],
  ];

  const serializedRows = sampleRows.map((row) =>
    row.map((val) => escapeCsvCell(sanitizeCsvFormula(val))).join(',')
  );

  // Prepend UTF-8 Byte Order Mark (\uFEFF) for Microsoft Excel compatibility
  return '\uFEFF' + [header, ...serializedRows].join('\r\n') + '\r\n';
}

/**
 * Exports assessment questions to a canonical CSV string.
 * Includes correct answers and points for authorized administrators.
 */
export function exportQuestionsToCsv(
  questions: AssessmentQuestion[],
  assessmentTitle: string
): { filename: string; csvContent: string } {
  const header = QUESTION_BANK_CSV_HEADERS.join(',');

  const rows: string[] = [];

  const sortedQuestions = [...questions].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
  );

  sortedQuestions.forEach((q, index) => {
    const sortOrder = q.sort_order || index + 1;
    const qType: QuestionType = q.question_type || 'MCQ';
    const qText = q.question_text || '';
    const marks = q.points ?? 5;
    const explanation = (q as any).explanation || '';

    let opt1 = '';
    let opt2 = '';
    let opt3 = '';
    let opt4 = '';
    let opt5 = '';
    let correctAnswerStr = '';

    if (qType === 'MCQ') {
      const opts = (q.options || []).slice(0, 5);
      const correctIndices: number[] = [];
      opts.forEach((opt, idx) => {
        const text = opt.option_text || '';
        if (idx === 0) opt1 = text;
        else if (idx === 1) opt2 = text;
        else if (idx === 2) opt3 = text;
        else if (idx === 3) opt4 = text;
        else if (idx === 4) opt5 = text;

        if (opt.is_correct) {
          correctIndices.push(idx + 1);
        }
      });
      correctAnswerStr = correctIndices.join(', ');
    } else if (qType === 'TRUE_FALSE') {
      opt1 = 'True';
      opt2 = 'False';
      if (q.correct_boolean === true) {
        correctAnswerStr = 'True';
      } else if (q.correct_boolean === false) {
        correctAnswerStr = 'False';
      } else {
        // Fallback: check options array if boolean key was stored in options
        const trueOpt = (q.options || []).find(
          (o) => o.option_text.trim().toLowerCase() === 'true' && o.is_correct
        );
        correctAnswerStr = trueOpt ? 'True' : 'False';
      }
    } else if (qType === 'DESCRIPTIVE') {
      opt1 = '';
      opt2 = '';
      opt3 = '';
      opt4 = '';
      opt5 = '';
      correctAnswerStr = '';
    }

    const rowCells = [
      sortOrder,
      qType,
      qText,
      opt1,
      opt2,
      opt3,
      opt4,
      opt5,
      correctAnswerStr,
      marks,
      explanation,
    ];

    rows.push(rowCells.map((val) => escapeCsvCell(sanitizeCsvFormula(val))).join(','));
  });

  const cleanTitle = (assessmentTitle || 'assessment')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40);
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `${cleanTitle}_question_bank_${dateStr}.csv`;

  const csvContent = '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';

  return { filename, csvContent };
}

/**
 * Reads a File or Blob object as UTF-8 text reliably across all desktop and mobile browsers.
 * Uses FileReader.readAsText with an explicit UTF-8 encoding, falling back to File.text()
 * or ArrayBuffer decoding if FileReader fails.
 * Includes a timeout guard (default 10s) and automatically strips UTF-8 BOM.
 */
export async function readTextFromFile(file: File | Blob, timeoutMs = 10000): Promise<string> {
  if (!file) {
    throw new Error('No file provided for reading.');
  }

  const readContent = async (): Promise<string> => {
    // 1. Try FileReader.readAsText first (most universal on iOS WebKit and Android WebView)
    const readWithFileReader = (): Promise<string> => {
      return new Promise((resolve, reject) => {
        if (typeof FileReader === 'undefined') {
          reject(new Error('FileReader is not defined in this environment.'));
          return;
        }
        const reader = new FileReader();

        reader.onload = () => {
          resolve(typeof reader.result === 'string' ? reader.result : '');
        };
        reader.onerror = () => {
          reject(reader.error || new Error('FileReader encountered an error reading the file.'));
        };
        reader.onabort = () => {
          reject(new Error('File read operation was aborted.'));
        };

        try {
          reader.readAsText(file, 'utf-8');
        } catch (err) {
          reject(err);
        }
      });
    };

    // 2. Fallback: file.text()
    const readWithFileText = async (): Promise<string> => {
      if (typeof (file as any).text !== 'function') {
        throw new Error('file.text() is not available on this object.');
      }
      return await (file as any).text();
    };

    // 3. Fallback: arrayBuffer() with TextDecoder
    const readWithArrayBuffer = async (): Promise<string> => {
      if (typeof (file as any).arrayBuffer !== 'function' || typeof TextDecoder === 'undefined') {
        throw new Error('ArrayBuffer or TextDecoder is not available.');
      }
      const buffer = await (file as any).arrayBuffer();
      const decoder = new TextDecoder('utf-8', { fatal: false });
      return decoder.decode(buffer);
    };

    try {
      return await readWithFileReader();
    } catch (err1) {
      try {
        return await readWithFileText();
      } catch (err2) {
        try {
          return await readWithArrayBuffer();
        } catch (err3) {
          throw new Error(
            (err1 as Error)?.message || (err2 as Error)?.message || (err3 as Error)?.message || 'Failed to read file contents.'
          );
        }
      }
    }
  };

  // Enforce overall timeout guard on entire read pipeline
  let timer: any;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`File reading timed out after ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);
  });

  try {
    let raw = await Promise.race([readContent(), timeoutPromise]);

    // Strip UTF-8 Byte Order Mark (\uFEFF) if present
    if (raw.charCodeAt(0) === 0xfeff) {
      raw = raw.slice(1);
    }

    return raw;
  } finally {
    clearTimeout(timer);
  }
}

export const QUESTION_BANK_HEADER_ALIASES: Record<QuestionBankCsvHeader | 'time_limit_seconds', string[]> = {
  sort_order: ['sort_order', 'sortorder', 'sl_no', 's_no', 'sno', 'order', 'question_number', 'q_no', 'qno'],
  question_type: ['question_type', 'questiontype', 'type', 'q_type', 'qtype'],
  question_text: ['question_text', 'questiontext', 'question', 'question_title', 'q_text', 'prompt'],
  option_1: ['option_1', 'option1', 'option_a', 'optiona', 'opt1', 'opt_1', 'op1', 'a'],
  option_2: ['option_2', 'option2', 'option_b', 'optionb', 'opt2', 'opt_2', 'op2', 'b'],
  option_3: ['option_3', 'option3', 'option_c', 'optionc', 'opt3', 'opt_3', 'op3', 'c'],
  option_4: ['option_4', 'option4', 'option_d', 'optiond', 'opt4', 'opt_4', 'op4', 'd'],
  option_5: ['option_5', 'option5', 'option_e', 'optione', 'opt5', 'opt_5', 'op5', 'e'],
  correct_answer: ['correct_answer', 'correctanswer', 'correct_option', 'correctoption', 'answer', 'correct_ans', 'correct', 'key'],
  marks: ['marks', 'points', 'mark', 'score', 'weight'],
  time_limit_seconds: ['time_limit_seconds', 'timelimitseconds', 'time_limit', 'timelimit', 'time_seconds', 'duration_seconds', 'duration'],
  explanation: ['explanation', 'solution', 'rationale', 'notes'],
};

/**
 * Parses and validates an uploaded question bank CSV text.
 */
export function parseQuestionBankCsv(
  csvText: string,
  options?: { defaultMarks?: number }
): QuestionBankImportResult {
  const configuredDefaultMarks = options?.defaultMarks ?? 5;
  const rawRows = parseCsvRows(csvText);

  if (rawRows.length === 0) {
    return {
      isValid: false,
      totalRows: 0,
      validQuestions: [],
      errors: [{ rowNumber: 0, message: 'The uploaded file is empty.' }],
      summary: { total: 0, valid: 0, invalid: 0, defaultMarksAppliedCount: 0 },
    };
  }

  // 1. Map and validate header row with alias resilience and BOM strip
  const rawHeader = rawRows[0].map((h) =>
    desanitizeCsvFormula(h.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, '_'))
  );

  const findHeaderIdx = (canonical: QuestionBankCsvHeader | 'time_limit_seconds'): number => {
    const aliases = QUESTION_BANK_HEADER_ALIASES[canonical] || [canonical];
    for (const alias of aliases) {
      const idx = rawHeader.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colIdx = {
    sort_order: findHeaderIdx('sort_order'),
    question_type: findHeaderIdx('question_type'),
    question_text: findHeaderIdx('question_text'),
    option_1: findHeaderIdx('option_1'),
    option_2: findHeaderIdx('option_2'),
    option_3: findHeaderIdx('option_3'),
    option_4: findHeaderIdx('option_4'),
    option_5: findHeaderIdx('option_5'),
    correct_answer: findHeaderIdx('correct_answer'),
    marks: findHeaderIdx('marks'),
    time_limit_seconds: findHeaderIdx('time_limit_seconds'),
    explanation: findHeaderIdx('explanation'),
  };

  // Check required header columns
  const hasObjectiveRows =
    colIdx.question_type === -1 ||
    rawRows.slice(1).some((row) => {
      const typeCell =
        colIdx.question_type >= 0 && colIdx.question_type < row.length
          ? desanitizeCsvFormula(row[colIdx.question_type].trim()).toUpperCase()
          : '';
      return typeCell !== 'DESCRIPTIVE';
    });

  const missingHeaders: string[] = [];
  if (colIdx.question_type === -1) missingHeaders.push('question_type');
  if (colIdx.question_text === -1) missingHeaders.push('question_text');
  if (colIdx.correct_answer === -1 && hasObjectiveRows) missingHeaders.push('correct_answer');

  if (missingHeaders.length > 0) {
    return {
      isValid: false,
      totalRows: rawRows.length - 1,
      validQuestions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Missing required header column(s): ${missingHeaders.join(', ')}. Please use the canonical template format.`,
        },
      ],
      summary: { total: 0, valid: 0, invalid: 0, defaultMarksAppliedCount: 0 },
    };
  }

  const validQuestions: ParsedImportQuestion[] = [];
  const errors: QuestionBankImportRowError[] = [];
  let defaultMarksAppliedCount = 0;
  const seenQuestionTexts = new Set<string>();

  // Process data rows
  for (let r = 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    const rowNum = r + 1; // 1-indexed spreadsheet row number

    const getCell = (idx: number): string => {
      if (idx === -1 || idx >= row.length) return '';
      return desanitizeCsvFormula(row[idx].trim());
    };

    const rawType = getCell(colIdx.question_type).toUpperCase();
    const qText = getCell(colIdx.question_text);
    const rawSortOrder = getCell(colIdx.sort_order);
    const rawMarks = getCell(colIdx.marks);
    const rawTimeLimit = getCell(colIdx.time_limit_seconds);
    const explanation = getCell(colIdx.explanation);
    const rawCorrect = getCell(colIdx.correct_answer);

    const textSnippet = qText.length > 40 ? `${qText.slice(0, 40)}...` : qText;

    // Validate Question Text
    if (!qText) {
      errors.push({
        rowNumber: rowNum,
        field: 'question_text',
        message:
          rawType === 'DESCRIPTIVE'
            ? 'Descriptive question text is missing and cannot be empty.'
            : 'Question text cannot be empty.',
      });
      continue;
    }

    // Check duplicate in file
    const normalizedTextKey = qText.toLowerCase().replace(/\s+/g, ' ');
    if (seenQuestionTexts.has(normalizedTextKey)) {
      errors.push({
        rowNumber: rowNum,
        questionTextSnippet: textSnippet,
        field: 'question_text',
        message: 'Duplicate question text detected within the imported CSV file.',
      });
      continue;
    }
    seenQuestionTexts.add(normalizedTextKey);

    // Validate Question Type
    if (rawType !== 'MCQ' && rawType !== 'TRUE_FALSE' && rawType !== 'DESCRIPTIVE') {
      errors.push({
        rowNumber: rowNum,
        questionTextSnippet: textSnippet,
        field: 'question_type',
        message: `Unsupported question type "${rawType}". Invalid question type; supported types are "MCQ", "TRUE_FALSE", and "DESCRIPTIVE".`,
      });
      continue;
    }

    // Validate Marks (strict positive finite decimal up to NUMERIC(8,2))
    let points = configuredDefaultMarks;
    let marksWasDefaulted = false;
    if (rawMarks === '') {
      if (!Number.isFinite(configuredDefaultMarks) || configuredDefaultMarks <= 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'marks',
          message:
            rawType === 'DESCRIPTIVE'
              ? 'Descriptive maximum marks must be greater than zero.'
              : 'Default marks must be greater than zero.',
        });
        continue;
      }
      points = Number(configuredDefaultMarks.toFixed(2));
      marksWasDefaulted = true;
      defaultMarksAppliedCount++;
    } else {
      const isStrictDecimal = /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(rawMarks);
      const parsedMarks = isStrictDecimal ? Number(rawMarks) : Number(rawMarks);
      const roundedMarks = Number.isFinite(parsedMarks) ? Number(parsedMarks.toFixed(2)) : NaN;
      if (
        !isStrictDecimal ||
        !Number.isFinite(parsedMarks) ||
        parsedMarks <= 0 ||
        roundedMarks <= 0 ||
        roundedMarks > 999999.99
      ) {
        const isZeroOrNegative =
          /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(rawMarks) && Number(rawMarks) <= 0;
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'marks',
          message:
            rawType === 'DESCRIPTIVE'
              ? isZeroOrNegative
                ? 'Descriptive maximum marks must be greater than zero.'
                : `Invalid descriptive maximum marks "${rawMarks}". Maximum marks must be a positive number greater than zero.`
              : isZeroOrNegative
              ? `Invalid marks value "${rawMarks}". Marks must be greater than zero.`
              : `Invalid marks value "${rawMarks}". Marks must be a positive number greater than zero, or left empty to use the default.`,
        });
        continue;
      }
      points = roundedMarks;
    }

    // Validate Time Limit Seconds
    let timeLimit = 30;
    if (rawTimeLimit !== '') {
      const parsedTime = parseInt(rawTimeLimit, 10);
      if (isNaN(parsedTime) || parsedTime <= 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'time_limit_seconds',
          message: `Invalid time limit "${rawTimeLimit}". Must be a positive integer in seconds.`,
        });
        continue;
      }
      timeLimit = parsedTime;
    }

    // Validate Sort Order
    let sortOrder = validQuestions.length + 1;
    if (rawSortOrder !== '') {
      const parsedSort = parseInt(rawSortOrder, 10);
      if (!isNaN(parsedSort) && parsedSort > 0) {
        sortOrder = parsedSort;
      }
    }

    // Validate Options and Correct Answer according to Question Type
    if (rawType === 'MCQ') {
      const rawOptions = [
        getCell(colIdx.option_1),
        getCell(colIdx.option_2),
        getCell(colIdx.option_3),
        getCell(colIdx.option_4),
        getCell(colIdx.option_5),
      ].filter((opt) => opt.length > 0);

      if (rawOptions.length < 2) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'options',
          message: 'MCQ questions require at least 2 non-empty options (option_1 and option_2).',
        });
        continue;
      }

      if (!rawCorrect) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'correct_answer',
          message: 'Missing correct answer for MCQ question.',
        });
        continue;
      }

      // Resolve correct answer index or indices (e.g., "2", "B", "1, 3", "A, C", "1;3", or matching option texts)
      const tokens = rawCorrect.split(/[,;]/).map((t) => t.trim()).filter((t) => t.length > 0);
      const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
      const correctIndicesSet = new Set<number>();
      let hasTokenError = false;

      for (const token of tokens) {
        let tokenIndex = -1;
        const parsedIndex = parseInt(token, 10);
        if (!isNaN(parsedIndex) && parsedIndex >= 1 && parsedIndex <= rawOptions.length) {
          tokenIndex = parsedIndex - 1;
        } else {
          const letterMatch = token.toUpperCase();
          if (letterMap[letterMatch] !== undefined && letterMap[letterMatch] < rawOptions.length) {
            tokenIndex = letterMap[letterMatch];
          } else {
            const matchIdx = rawOptions.findIndex(
              (opt) => opt.toLowerCase() === token.toLowerCase()
            );
            if (matchIdx !== -1) {
              tokenIndex = matchIdx;
            }
          }
        }

        if (tokenIndex === -1) {
          errors.push({
            rowNumber: rowNum,
            questionTextSnippet: textSnippet,
            field: 'correct_answer',
            message: `Invalid correct answer token "${token}". Must be an option number (1-${rawOptions.length}), letter (A-${String.fromCharCode(64 + rawOptions.length)}), or exact option text.`,
          });
          hasTokenError = true;
          break;
        }

        correctIndicesSet.add(tokenIndex);
      }

      if (hasTokenError) {
        continue;
      }

      if (correctIndicesSet.size === 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'correct_answer',
          message: 'No valid correct options found for MCQ question.',
        });
        continue;
      }

      const isMultiCorrect = correctIndicesSet.size > 1;
      const formattedOptions = rawOptions.map((optText, idx) => ({
        option_text: optText,
        is_correct: correctIndicesSet.has(idx),
        sort_order: idx + 1,
      }));

      validQuestions.push({
        sort_order: sortOrder,
        question_type: 'MCQ',
        answer_mode: isMultiCorrect ? 'MULTIPLE' : 'SINGLE',
        question_text: qText,
        points,
        time_limit_seconds: timeLimit,
        explanation: explanation || undefined,
        options: formattedOptions,
        correct_boolean: null,
        marks_was_defaulted: marksWasDefaulted,
      });
    } else if (rawType === 'TRUE_FALSE') {
      const extraTfOptions = [
        getCell(colIdx.option_3),
        getCell(colIdx.option_4),
        getCell(colIdx.option_5),
      ].filter((opt) => opt.length > 0);

      if (extraTfOptions.length > 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'options',
          message: 'True/False questions must not contain unused options in option_3 through option_5.',
        });
        continue;
      }

      if (!rawCorrect) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'correct_answer',
          message: 'Missing correct answer for True/False question.',
        });
        continue;
      }

      const cleanBool = rawCorrect.toLowerCase();
      let boolValue: boolean | null = null;
      if (['true', 't', 'yes', 'y', '1'].includes(cleanBool)) {
        boolValue = true;
      } else if (['false', 'f', 'no', 'n', '0'].includes(cleanBool)) {
        boolValue = false;
      }

      if (boolValue === null) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'correct_answer',
          message: `Invalid True/False correct answer "${rawCorrect}". Use "True" or "False".`,
        });
        continue;
      }

      const tfOptions = [
        { option_text: 'True', is_correct: boolValue === true, sort_order: 1 },
        { option_text: 'False', is_correct: boolValue === false, sort_order: 2 },
      ];

      validQuestions.push({
        sort_order: sortOrder,
        question_type: 'TRUE_FALSE',
        question_text: qText,
        points,
        time_limit_seconds: timeLimit,
        explanation: explanation || undefined,
        options: tfOptions,
        correct_boolean: boolValue,
        marks_was_defaulted: marksWasDefaulted,
      });
    } else if (rawType === 'DESCRIPTIVE') {
      const populatedDescriptiveOptions = [
        getCell(colIdx.option_1),
        getCell(colIdx.option_2),
        getCell(colIdx.option_3),
        getCell(colIdx.option_4),
        getCell(colIdx.option_5),
      ].filter((opt) => opt.length > 0);

      if (populatedDescriptiveOptions.length > 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'options',
          message: 'Descriptive questions must not contain MCQ options. Leave option_1 through option_5 empty.',
        });
        continue;
      }

      if (rawCorrect.length > 0) {
        errors.push({
          rowNumber: rowNum,
          questionTextSnippet: textSnippet,
          field: 'correct_answer',
          message: 'Descriptive questions must not have a correct_answer value. Leave correct_answer empty.',
        });
        continue;
      }

      validQuestions.push({
        sort_order: sortOrder,
        question_type: 'DESCRIPTIVE',
        answer_mode: 'SINGLE',
        question_text: qText,
        points,
        time_limit_seconds: timeLimit,
        explanation: explanation || undefined,
        options: [],
        correct_boolean: null,
        marks_was_defaulted: marksWasDefaulted,
      });
    }
  }

  validQuestions.sort((a, b) => a.sort_order - b.sort_order);

  const totalEvaluated = rawRows.length - 1;
  const isAllValid = errors.length === 0 && validQuestions.length > 0;

  return {
    isValid: isAllValid,
    totalRows: totalEvaluated,
    validQuestions,
    errors,
    summary: {
      total: totalEvaluated,
      valid: validQuestions.length,
      invalid: errors.length,
      defaultMarksAppliedCount,
    },
  };
}
