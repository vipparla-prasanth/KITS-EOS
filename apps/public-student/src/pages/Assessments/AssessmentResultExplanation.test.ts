import { describe, it, expect } from 'vitest';

describe('Assessment Result Explanation Visibility Rules', () => {
  // Test explanation visibility policy
  function getExplanationDisplayState(params: {
    isClosed: boolean;
    hasSolutionExplanation: string | null;
    hasQuestionExplanation: string | null;
  }) {
    const explanation = params.hasSolutionExplanation || params.hasQuestionExplanation || null;

    if (!params.isClosed) {
      return {
        showExplanation: false,
        text: null,
        status: 'HIDDEN_UNTIL_CONCLUDED',
      };
    }

    if (explanation) {
      return {
        showExplanation: true,
        text: explanation,
        status: 'DISPLAYED',
      };
    }

    return {
      showExplanation: true,
      text: 'No explanation available.',
      status: 'FALLBACK_DISPLAYED',
    };
  }

  it('strictly hides explanations when examination is still active (!isClosed)', () => {
    const state = getExplanationDisplayState({
      isClosed: false,
      hasSolutionExplanation: 'Secret explanation',
      hasQuestionExplanation: 'Question explanation',
    });

    expect(state.showExplanation).toBe(false);
    expect(state.status).toBe('HIDDEN_UNTIL_CONCLUDED');
    expect(state.text).toBeNull();
  });

  it('displays the explanation when assessment is closed and explanation exists', () => {
    const state = getExplanationDisplayState({
      isClosed: true,
      hasSolutionExplanation: 'Detailed solution explanation',
      hasQuestionExplanation: null,
    });

    expect(state.showExplanation).toBe(true);
    expect(state.status).toBe('DISPLAYED');
    expect(state.text).toBe('Detailed solution explanation');
  });

  it('displays fallback "No explanation available." when assessment is closed and question has no explanation', () => {
    const state = getExplanationDisplayState({
      isClosed: true,
      hasSolutionExplanation: null,
      hasQuestionExplanation: null,
    });

    expect(state.showExplanation).toBe(true);
    expect(state.status).toBe('FALLBACK_DISPLAYED');
    expect(state.text).toBe('No explanation available.');
  });
});
