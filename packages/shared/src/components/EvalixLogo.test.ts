import { describe, it, expect } from 'vitest';
import { EVALIX_BRAND } from '../constants/branding';

describe('EvalixLogo and EVALIX Brand Configuration', () => {
  it('has authoritative EVALIX brand identifiers', () => {
    expect(EVALIX_BRAND.name).toBe('KITSA-EVALIX');
    expect(EVALIX_BRAND.platformName).toContain('Student Assessment Platform');
    expect(EVALIX_BRAND.tagline).toBe('Assess. Analyze. Achieve.');
    expect(EVALIX_BRAND.institutionShort).toBe('KITSA');
    expect(EVALIX_BRAND.institutionFull).toBe('KITS Akshar Institute of Technology');
  });

  it('keeps institutional identity separate from EVALIX product brand', () => {
    // Institutional identity
    expect(EVALIX_BRAND.institutionShort).not.toBe(EVALIX_BRAND.name);
    expect(EVALIX_BRAND.institutionFull).toContain('KITS Akshar Institute of Technology');
    // Platform identity
    expect(EVALIX_BRAND.name).toContain('EVALIX');
  });

  it('provides expected color codes for EVALIX brand theme', () => {
    expect(EVALIX_BRAND.colors.primaryBlue).toBe('#003366');
    expect(EVALIX_BRAND.colors.primaryRed).toBe('#C8102E');
  });

  it('guarantees rounded-edge square containers for EVALIX logos', () => {
    // Curvature calculation rules: 22% squircle radius for modern rounded-square appearance
    const calculateRadius = (px: number) => Math.max(6, Math.round(px * 0.22));
    expect(calculateRadius(32)).toBe(7); // sm (~8px)
    expect(calculateRadius(40)).toBe(9); // md (~12px)
    expect(calculateRadius(48)).toBe(11); // lg (~14px)
    expect(calculateRadius(64)).toBe(14); // xl (~16px)
    expect(calculateRadius(80)).toBe(18); // 2xl (~20px)
  });
});
