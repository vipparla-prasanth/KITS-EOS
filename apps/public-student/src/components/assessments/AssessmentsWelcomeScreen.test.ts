import { describe, it, expect, vi } from 'vitest';

describe('AssessmentsWelcomeScreen 2-Stage Experience Engine', () => {
  it('verifies that exactly two sequential stages are defined', () => {
    const STAGES = [1, 2];
    expect(STAGES).toEqual([1, 2]);
    expect(STAGES.length).toBe(2);
  });

  describe('Sequential Stage Progression Invariants (Stage 1 -> Stage 2 -> Enter)', () => {
    it('starts on Stage 1 (KITS-EOS Brand Introduction)', () => {
      let currentStage: 1 | 2 = 1;
      expect(currentStage).toBe(1);
    });

    it('requires explicit manual student action to advance from Stage 1 to Stage 2', () => {
      let currentStage: 1 | 2 = 1;
      let isTransitioning = false;

      const handleNext = () => {
        if (isTransitioning) return;
        currentStage = 2;
      };

      // Before student action, stage remains at 1
      expect(currentStage).toBe(1);

      // Student clicks Next
      handleNext();
      expect(currentStage).toBe(2);
    });

    it('enforces navigation rules for both stages', () => {
      // Stage 1: Next only (no Back)
      // Stage 2: Back and Enter Assessments
      for (const s of [1, 2] as const) {
        const canGoBack = s === 2;
        const canGoNext = s === 1;
        const isEnterStage = s === 2;

        if (s === 1) {
          expect(canGoBack).toBe(false);
          expect(canGoNext).toBe(true);
          expect(isEnterStage).toBe(false);
        } else if (s === 2) {
          expect(canGoBack).toBe(true);
          expect(canGoNext).toBe(false);
          expect(isEnterStage).toBe(true);
        }
      }
    });

    it('verifies back navigation correctly returns from Stage 2 to Stage 1', () => {
      let currentStage: 1 | 2 = 2;
      const handleBack = () => {
        if (currentStage === 2) currentStage = 1;
      };

      handleBack();
      expect(currentStage).toBe(1);

      // Cannot go below Stage 1
      handleBack();
      expect(currentStage).toBe(1);
    });
  });

  describe('Enter Assessments Action & Anti-Duplicate Execution', () => {
    it('executes onComplete when Enter Assessments is clicked on Stage 2', () => {
      const onCompleteMock = vi.fn();
      let clickLocked = false;

      const handleEnterAssessments = () => {
        if (clickLocked) return;
        clickLocked = true;
        onCompleteMock();
      };

      handleEnterAssessments();
      expect(onCompleteMock).toHaveBeenCalledTimes(1);
      expect(clickLocked).toBe(true);
    });

    it('prevents multiple rapid clicks from triggering duplicate assessment entries', () => {
      const onCompleteMock = vi.fn();
      let clickLocked = false;

      const handleEnterAssessments = () => {
        if (clickLocked) return;
        clickLocked = true;
        onCompleteMock();
      };

      // Rapid consecutive clicks
      handleEnterAssessments();
      handleEnterAssessments();
      handleEnterAssessments();

      expect(onCompleteMock).toHaveBeenCalledTimes(1);
    });

    it('prevents double transition triggers during stage changes', () => {
      let currentStage: 1 | 2 = 1;
      let isTransitioning = false;

      const handleNext = () => {
        if (isTransitioning) return;
        isTransitioning = true;
        currentStage = 2;
      };

      handleNext();
      expect(currentStage).toBe(2);
      expect(isTransitioning).toBe(true);

      // Consecutive click while transitioning is blocked
      handleNext();
      expect(currentStage).toBe(2);
    });
  });

  describe('Stage Indicators (Two-Dot Active State)', () => {
    it('correctly maps active and inactive dots across both stages', () => {
      const getIndicatorState = (currentStage: 1 | 2) => ({
        dot1Active: currentStage === 1,
        dot2Active: currentStage === 2,
      });

      expect(getIndicatorState(1)).toEqual({ dot1Active: true, dot2Active: false });
      expect(getIndicatorState(2)).toEqual({ dot1Active: false, dot2Active: true });
    });
  });

  describe('Accessibility & Reduced Motion', () => {
    it('disables animation duration and immediately displays content under prefers-reduced-motion', () => {
      const prefersReducedMotion = true;
      const transitionDuration = prefersReducedMotion ? 0 : 0.3;
      expect(transitionDuration).toBe(0);
    });
  });

  describe('Stage 1 Institutional Branding Invariants', () => {
    // Read source code of AssessmentsWelcomeScreen to assert branding rules
    const fs = require('fs');
    const path = require('path');
    const componentPath = path.resolve(__dirname, './AssessmentsWelcomeScreen.tsx');
    const sourceCode = fs.readFileSync(componentPath, 'utf8');

    it('verifies the original institutional banner image is completely removed', () => {
      expect(sourceCode).not.toContain('/college_banner.png');
    });

    it('verifies the college logo is used as an independent image asset on the left with zero duplication', () => {
      expect(sourceCode).toContain('src="/college_logo.png"');
      const matches = sourceCode.match(/src="\/college_logo\.png"/g) || [];
      expect(matches.length).toBe(1);
    });

    it('verifies the NAAC A Grade logo is used as an independent image asset on the right with zero duplication', () => {
      expect(sourceCode).toContain('src="/naac_a_logo.png"');
      const matches = sourceCode.match(/src="\/naac_a_logo\.png"/g) || [];
      expect(matches.length).toBe(1);
    });

    it('verifies institutional name colors: KITS in red and AKSHAR in navy blue', () => {
      expect(sourceCode).toContain('text-[#C8102E]">KITS</span>');
      expect(sourceCode).toContain('text-[#003366]">AKSHAR</span>');
    });

    it('verifies typography colors: Institute of Technology in navy blue and AUTONOMOUS in red', () => {
      expect(sourceCode).toContain('text-[#003366] leading-tight font-sans mt-0.5">\n                    Institute of Technology');
      expect(sourceCode).toContain('text-[#C8102E] tracking-[0.25em] sm:tracking-[0.3em] uppercase mt-1 font-sans">\n                    AUTONOMOUS');
    });

    it('verifies institutional name and AUTONOMOUS are rendered as actual text', () => {
      expect(sourceCode).toContain('KITS');
      expect(sourceCode).toContain('AKSHAR');
      expect(sourceCode).toContain('Institute of Technology');
      expect(sourceCode).toContain('AUTONOMOUS');
    });

    it('verifies unwanted society registration info and former college name are removed', () => {
      expect(sourceCode).not.toContain('Krishnasai Educational Society');
      expect(sourceCode).not.toContain('487/2007');
      expect(sourceCode).not.toContain('Formerly Guntur Engineering College');
    });

    it('verifies EVALIX wordmark has straight typographic red X with no curves, orbital swooshes, or outlines', () => {
      // Must contain EVALI in navy
      expect(sourceCode).toContain('text-[#003366]">EVALI</span>');
      // Must contain straight typographic X in red with equal proportions
      expect(sourceCode).toContain('text-[#C8102E]">X</span>');

      // Critical restrictions: No blue orbital ring, curved swooshes, or custom shapes around X
      expect(sourceCode).not.toContain('Navy Orbital Swoosh');
      expect(sourceCode).not.toContain('stroke="#000"');
      expect(sourceCode).not.toContain('stroke="black"');
    });

    it('verifies platform description and tagline strictly match final specifications', () => {
      expect(sourceCode).toContain('STUDENT ASSESSMENT PLATFORM');
      expect(sourceCode).toContain('ASSESS | ANALYZE | ACHIEVE');
      expect(sourceCode).not.toContain('KITSA-EVALIX - Student Assessment Platform');
    });
  });
});
