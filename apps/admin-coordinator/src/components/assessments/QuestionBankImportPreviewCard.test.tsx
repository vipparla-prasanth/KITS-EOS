import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateQuestionBankTemplateCsv, parseQuestionBankCsv } from '@kits-eos/shared';
import { QuestionBankImportPreviewCard } from './QuestionBankImportPreviewCard';

describe('QuestionBankImportPreviewCard (Mixed MCQ / TRUE_FALSE / DESCRIPTIVE CSV Preview)', () => {
  it('renders MCQ, TRUE_FALSE, and DESCRIPTIVE preview cards cleanly without empty option placeholders or answer keys on DESCRIPTIVE', () => {
    const csv = [
      'sort_order,question_type,question_text,option_1,option_2,option_3,option_4,option_5,correct_answer,marks,explanation',
      '1,MCQ,"Select primary colors.",Red,Green,Blue,Yellow,,1,2,"RGB model."',
      '2,TRUE_FALSE,"TCP is connection-oriented.",True,False,,,,True,1,"Three-way handshake."',
      '3,DESCRIPTIVE,"Compare paging and segmentation in virtual memory.",,,,,,,7.5,',
    ].join('\n');

    const parsed = parseQuestionBankCsv(csv);
    expect(parsed.isValid).toBe(true);
    expect(parsed.validQuestions).toHaveLength(3);

    const mcqHtml = renderToStaticMarkup(
      <QuestionBankImportPreviewCard question={parsed.validQuestions[0]} index={0} />
    );
    expect(mcqHtml).toContain('MCQ');
    expect(mcqHtml).toContain('2 pts');
    expect(mcqHtml).toContain('A. Red');
    expect(mcqHtml).toContain('✓ (Correct)');

    const tfHtml = renderToStaticMarkup(
      <QuestionBankImportPreviewCard question={parsed.validQuestions[1]} index={1} />
    );
    expect(tfHtml).toContain('TRUE_FALSE');
    expect(tfHtml).toContain('Correct Answer: True');

    const descHtml = renderToStaticMarkup(
      <QuestionBankImportPreviewCard question={parsed.validQuestions[2]} index={2} />
    );
    expect(descHtml).toContain('DESCRIPTIVE');
    expect(descHtml).toContain('Max Marks: 7.5');
    expect(descHtml).toContain('Compare paging and segmentation in virtual memory.');
    expect(descHtml).not.toContain('A. ');
    expect(descHtml).not.toContain('Correct Answer:');
    expect(descHtml).not.toContain('Optional Reference Note:');
  });

  it('renders every question from the downloaded canonical CSV template including Row #6 DESCRIPTIVE', () => {
    const templateCsv = generateQuestionBankTemplateCsv();
    const parsed = parseQuestionBankCsv(templateCsv);

    expect(parsed.isValid).toBe(true);
    expect(parsed.validQuestions).toHaveLength(6);

    const descQuestion = parsed.validQuestions[5];
    expect(descQuestion.question_type).toBe('DESCRIPTIVE');

    const descHtml = renderToStaticMarkup(
      <QuestionBankImportPreviewCard question={descQuestion} index={5} />
    );
    expect(descHtml).toContain('#6');
    expect(descHtml).toContain('DESCRIPTIVE');
    expect(descHtml).toContain('Max Marks: 10');
    expect(descHtml).toContain('Explain the difference between a process and a thread in operating systems.');
    expect(descHtml).not.toContain('Correct Answer:');
    expect(descHtml).toContain('Optional Reference Note:');
  });
});
