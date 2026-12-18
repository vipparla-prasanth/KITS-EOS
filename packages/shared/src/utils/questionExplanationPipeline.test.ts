import { describe, it, expect } from 'vitest';
import { parseQuestionBankCsv } from './questionBankCsv';

describe('Question Explanations Pipeline', () => {
  it('parses question explanation from CSV correctly', () => {
    const csvContent = `sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,time_limit_seconds,explanation
1,MCQ,What is the capital of France?,Paris,London,Berlin,Madrid,,1,5,60,Paris has been the capital of France since 987.
2,TRUE_FALSE,The earth is flat.,True,False,,,,False,5,30,Earth is an oblate spheroid.
3,MCQ,Which are primary colors?,Red,Green,Blue,Yellow,,1;3,5,60,In additive RGB color model Red and Blue are primary.`;

    const result = parseQuestionBankCsv(csvContent);

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.validQuestions).toHaveLength(3);

    expect(result.validQuestions[0].explanation).toBe('Paris has been the capital of France since 987.');
    expect(result.validQuestions[1].explanation).toBe('Earth is an oblate spheroid.');
    expect(result.validQuestions[2].explanation).toBe('In additive RGB color model Red and Blue are primary.');
  });

  it('handles questions without explanation safely (null / empty)', () => {
    const csvContent = `sort_order,question_type,question_text,option_1,option_2,correct_answer,marks,explanation
1,MCQ,What is 2+2?,4,5,1,5,
2,TRUE_FALSE,Water boils at 100C.,True,False,True,5,`;

    const result = parseQuestionBankCsv(csvContent);

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.validQuestions).toHaveLength(2);
    expect(result.validQuestions[0].explanation).toBeUndefined();
    expect(result.validQuestions[1].explanation).toBeUndefined();
  });

  it('preserves multiline explanations and trims whitespace', () => {
    const csvContent = `sort_order,question_type,question_text,option_1,option_2,correct_answer,marks,explanation
1,MCQ,What is recursion?,Self-referential function,Iteration,1,5,"Recursion is a method where the solution depends on solutions to smaller instances.
It requires a base case."`;

    const result = parseQuestionBankCsv(csvContent);

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.validQuestions[0].explanation).toContain('Recursion is a method');
    expect(result.validQuestions[0].explanation).toContain('It requires a base case.');
  });
});
