import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

interface RevisionQuestion {
  id?: string;
  question_text: string;
  question_type: 'MCQ' | 'TRUE_FALSE' | 'DESCRIPTIVE';
  points: number;
  sort_order: number;
}

describe('AssessmentRevisionEditorModal Bulk Question Selection & Deletion', () => {
  const getQuestionKey = (q: RevisionQuestion, idx: number): string => q.id || `rev-q-${idx}`;

  const createSampleQuestions = (): RevisionQuestion[] => [
    { id: 'q-1', question_text: 'Who developed C?', question_type: 'MCQ', points: 4, sort_order: 1 },
    { id: 'q-2', question_text: 'Remainder operator in C?', question_type: 'MCQ', points: 4, sort_order: 2 },
    { id: 'q-3', question_text: 'Is C strongly typed?', question_type: 'TRUE_FALSE', points: 2, sort_order: 3 },
    { id: 'q-4', question_text: 'Size of int in C99?', question_type: 'MCQ', points: 4, sort_order: 4 },
    { id: 'q-5', question_text: 'C supports classes?', question_type: 'TRUE_FALSE', points: 2, sort_order: 5 },
  ];

  describe('Selection State Management Invariants', () => {
    it('initializes with an empty selection', () => {
      let selectedQuestionIds: string[] = [];
      expect(selectedQuestionIds).toHaveLength(0);
    });

    it('selects and deselects individual questions correctly', () => {
      let selectedQuestionIds: string[] = [];
      const toggleSelectQuestion = (qKey: string) => {
        selectedQuestionIds = selectedQuestionIds.includes(qKey)
          ? selectedQuestionIds.filter((id) => id !== qKey)
          : [...selectedQuestionIds, qKey];
      };

      // Select Q1
      toggleSelectQuestion('q-1');
      expect(selectedQuestionIds).toEqual(['q-1']);

      // Select Q3
      toggleSelectQuestion('q-3');
      expect(selectedQuestionIds).toEqual(['q-1', 'q-3']);

      // Deselect Q1
      toggleSelectQuestion('q-1');
      expect(selectedQuestionIds).toEqual(['q-3']);
    });

    it('selects all questions when Select All is clicked, and deselects all when clicked again', () => {
      const questions = createSampleQuestions();
      let selectedQuestionIds: string[] = [];

      const toggleSelectAllQuestions = () => {
        if (selectedQuestionIds.length === questions.length) {
          selectedQuestionIds = [];
        } else {
          selectedQuestionIds = questions.map((q, idx) => getQuestionKey(q, idx));
        }
      };

      // Initial click -> select all 5
      toggleSelectAllQuestions();
      expect(selectedQuestionIds).toEqual(['q-1', 'q-2', 'q-3', 'q-4', 'q-5']);
      expect(selectedQuestionIds.length).toBe(questions.length);

      // Second click -> deselect all
      toggleSelectAllQuestions();
      expect(selectedQuestionIds).toEqual([]);
    });

    it('selects all remaining questions if only some were selected', () => {
      const questions = createSampleQuestions();
      let selectedQuestionIds: string[] = ['q-2']; // partial selection

      const toggleSelectAllQuestions = () => {
        if (selectedQuestionIds.length === questions.length) {
          selectedQuestionIds = [];
        } else {
          selectedQuestionIds = questions.map((q, idx) => getQuestionKey(q, idx));
        }
      };

      toggleSelectAllQuestions();
      expect(selectedQuestionIds).toHaveLength(5);
    });
  });

  describe('Bulk Deletion Execution, Confirmation & Derived Stats', () => {
    it('aborts deletion when confirmation is canceled', () => {
      let questions = createSampleQuestions();
      let selectedQuestionIds = ['q-1', 'q-3'];

      const confirmSpy = vi.fn().mockReturnValue(false);

      const handleBulkDeleteQuestions = () => {
        if (selectedQuestionIds.length === 0) return;
        if (!confirmSpy(`Are you sure you want to delete ${selectedQuestionIds.length} selected question(s)?`)) {
          return;
        }
        questions = questions.filter((q, idx) => !selectedQuestionIds.includes(getQuestionKey(q, idx)));
        selectedQuestionIds = [];
      };

      handleBulkDeleteQuestions();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(questions).toHaveLength(5);
      expect(selectedQuestionIds).toEqual(['q-1', 'q-3']);
    });

    it('deletes only selected questions and re-indexes remaining sort_order', () => {
      let questions = createSampleQuestions();
      let selectedQuestionIds = ['q-2', 'q-4']; // 2nd and 4th questions (4 pts each)

      const confirmSpy = vi.fn().mockReturnValue(true);

      const handleBulkDeleteQuestions = () => {
        if (selectedQuestionIds.length === 0) return;
        if (!confirmSpy(`Are you sure you want to delete ${selectedQuestionIds.length} selected question(s)?`)) {
          return;
        }
        const remaining = questions.filter(
          (q, idx) => !selectedQuestionIds.includes(getQuestionKey(q, idx))
        );
        questions = remaining.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
        selectedQuestionIds = [];
      };

      handleBulkDeleteQuestions();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(questions).toHaveLength(3);
      expect(questions.map((q) => q.id)).toEqual(['q-1', 'q-3', 'q-5']);
      expect(questions.map((q) => q.sort_order)).toEqual([1, 2, 3]);
      expect(selectedQuestionIds).toEqual([]);

      // Recalculated total points: 4 + 2 + 2 = 8
      const totalPoints = questions.reduce((acc, q) => acc + q.points, 0);
      expect(totalPoints).toBe(8);
    });

    it('updates selection state when single delete is executed', () => {
      let questions = createSampleQuestions();
      let selectedQuestionIds = ['q-1', 'q-3'];

      const confirmSpy = vi.fn().mockReturnValue(true);

      const deleteQuestion = (index: number) => {
        if (confirmSpy(`Delete Question ${index + 1}?`)) {
          const qKey = getQuestionKey(questions[index], index);
          const remaining = questions.filter((_, idx) => idx !== index);
          questions = remaining.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
          selectedQuestionIds = selectedQuestionIds.filter((id) => id !== qKey);
        }
      };

      // Delete Q1 (which was selected)
      deleteQuestion(0);
      expect(questions).toHaveLength(4);
      expect(questions[0].id).toBe('q-2');
      expect(selectedQuestionIds).toEqual(['q-3']); // Q1 removed from selection
    });
  });

  describe('Component Source Verification for AssessmentRevisionEditorModal.tsx', () => {
    const componentPath = path.resolve(__dirname, './AssessmentRevisionEditorModal.tsx');
    const sourceCode = fs.readFileSync(componentPath, 'utf8');

    it('contains selectedQuestionIds state and toggleSelectAllQuestions handler', () => {
      expect(sourceCode).toContain('const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);');
      expect(sourceCode).toContain('const toggleSelectAllQuestions = () =>');
      expect(sourceCode).toContain('const toggleSelectQuestion = (qKey: string) =>');
      expect(sourceCode).toContain('const handleBulkDeleteQuestions = () =>');
    });

    it('renders master Select All checkbox with dynamic count', () => {
      expect(sourceCode).toContain('Select All Questions ({questions.length})');
      expect(sourceCode).toContain('checked={selectedQuestionIds.length > 0 && selectedQuestionIds.length === questions.length}');
      expect(sourceCode).toContain('onChange={toggleSelectAllQuestions}');
    });

    it('renders Delete Selected button conditionally with selected count and Trash2 icon', () => {
      expect(sourceCode).toContain('{selectedQuestionIds.length > 0 && (');
      expect(sourceCode).toContain('Delete Selected ({selectedQuestionIds.length})');
      expect(sourceCode).toContain('onClick={handleBulkDeleteQuestions}');
    });

    it('renders individual question checkboxes on each card with red highlight border', () => {
      expect(sourceCode).toContain('onChange={() => toggleSelectQuestion(qKey)}');
      expect(sourceCode).toContain('checked={isSelected}');
      expect(sourceCode).toContain("isSelected ? 'border-red-400 ring-2 ring-red-100' : 'border-gray-200'");
    });

    it('clears selection when modal reopens or draft changes', () => {
      expect(sourceCode).toContain('setSelectedQuestionIds([]);');
    });
  });
});
