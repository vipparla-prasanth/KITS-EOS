import type { ParsedImportQuestion } from '@kits-eos/shared';

interface QuestionBankImportPreviewCardProps {
  question: ParsedImportQuestion;
  index: number;
}

/**
 * Renders an accurate Question Bank CSV import preview card for MCQ, TRUE_FALSE, and DESCRIPTIVE rows.
 * Descriptive questions display a distinct badge and maximum marks without empty option placeholders or answer keys.
 */
export function QuestionBankImportPreviewCard({
  question: q,
  index: idx,
}: QuestionBankImportPreviewCardProps) {
  const isDescriptive = q.question_type === 'DESCRIPTIVE';
  const badgeLabel =
    q.question_type === 'MCQ' && q.answer_mode === 'MULTIPLE' ? 'MCQ (MULTIPLE)' : q.question_type;

  return (
    <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-1.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <span className="px-2 py-0.5 rounded-md font-bold bg-gray-200 text-gray-800 text-[10px]">
            #{idx + 1}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
              isDescriptive
                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                : 'bg-blue-100 text-blue-800'
            }`}
          >
            {badgeLabel}
          </span>
          <span className="font-bold text-emerald-700 text-[10px]">
            {isDescriptive ? `Max Marks: ${q.points}` : `${q.points} pts`}{' '}
            {q.marks_was_defaulted && '(default applied)'}
          </span>
        </div>
      </div>

      <div className="font-semibold text-gray-900 whitespace-pre-wrap">{q.question_text}</div>

      {q.question_type === 'MCQ' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-gray-600 pt-1">
          {q.options.map((opt, oIdx) => (
            <div
              key={oIdx}
              className={`px-2 py-1 rounded-lg border ${
                opt.is_correct
                  ? 'bg-emerald-50 border-emerald-200 font-bold text-emerald-900'
                  : 'bg-white border-gray-100'
              }`}
            >
              {String.fromCharCode(65 + oIdx)}. {opt.option_text} {opt.is_correct && '✓ (Correct)'}
            </div>
          ))}
        </div>
      )}

      {q.question_type === 'TRUE_FALSE' && (
        <div className="text-[11px] text-emerald-800 font-bold">
          Correct Answer: {q.correct_boolean ? 'True' : 'False'}
        </div>
      )}

      {isDescriptive && (
        <div className="p-2 rounded-lg bg-purple-50/70 border border-purple-200 text-[11px] text-purple-900 flex items-center justify-between">
          <span>Descriptive Question — Manual Coordinator Evaluation (No Options / Answer Key)</span>
          <span className="font-bold">Max Marks: {q.points}</span>
        </div>
      )}

      {q.explanation && (
        <div className="text-[11px] text-gray-600 bg-amber-50/60 p-2 rounded-lg border border-amber-200/60 space-x-1">
          <span className="font-bold text-amber-900">
            {isDescriptive ? 'Optional Reference Note:' : 'Explanation:'}
          </span>{' '}
          <span className="text-gray-700">{q.explanation}</span>
        </div>
      )}
    </div>
  );
}
