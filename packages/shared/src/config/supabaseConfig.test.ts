import { describe, it, expect } from 'vitest';
import {
  extractProjectIdFromUrl,
  resolveSupabaseConfig,
  PRODUCTION_SUPABASE_PROJECT_ID,
  LOADTEST_SUPABASE_PROJECT_ID,
} from './supabaseConfig';

describe('supabaseConfig', () => {
  describe('extractProjectIdFromUrl', () => {
    it('correctly extracts project id from production supabase.co URL', () => {
      const url = `https://${PRODUCTION_SUPABASE_PROJECT_ID}.supabase.co`;
      expect(extractProjectIdFromUrl(url)).toBe(PRODUCTION_SUPABASE_PROJECT_ID);
    });

    it('correctly extracts project id from loadtest supabase.co URL', () => {
      const url = `https://${LOADTEST_SUPABASE_PROJECT_ID}.supabase.co`;
      expect(extractProjectIdFromUrl(url)).toBe(LOADTEST_SUPABASE_PROJECT_ID);
    });

    it('handles regional supabase domains (.in)', () => {
      expect(extractProjectIdFromUrl('https://xyzregion123.supabase.in')).toBe('xyzregion123');
    });

    it('returns null for invalid or non-supabase URLs', () => {
      expect(extractProjectIdFromUrl('')).toBeNull();
      expect(extractProjectIdFromUrl('https://example.com')).toBeNull();
      expect(extractProjectIdFromUrl('invalid-url')).toBeNull();
    });
  });

  describe('resolveSupabaseConfig', () => {
    const prodUrl = `https://${PRODUCTION_SUPABASE_PROJECT_ID}.supabase.co`;
    const loadtestUrl = `https://${LOADTEST_SUPABASE_PROJECT_ID}.supabase.co`;
    const validKey = 'sb_publishable_test_token_1234567890';

    it('resolves production configuration in production mode', () => {
      const config = resolveSupabaseConfig({
        rawUrl: prodUrl,
        rawAnonKey: validKey,
        mode: 'production',
        appEnv: 'production',
      });

      expect(config.supabaseUrl).toBe(prodUrl);
      expect(config.environment).toBe('production');
      expect(config.projectId).toBe(PRODUCTION_SUPABASE_PROJECT_ID);
    });

    it('resolves loadtest configuration in loadtest mode', () => {
      const config = resolveSupabaseConfig({
        rawUrl: loadtestUrl,
        rawAnonKey: validKey,
        mode: 'loadtest',
        appEnv: 'loadtest',
      });

      expect(config.supabaseUrl).toBe(loadtestUrl);
      expect(config.environment).toBe('loadtest');
      expect(config.projectId).toBe(LOADTEST_SUPABASE_PROJECT_ID);
    });

    it('blocks production mode targeting loadtest project (security guard)', () => {
      expect(() =>
        resolveSupabaseConfig({
          rawUrl: loadtestUrl,
          rawAnonKey: validKey,
          mode: 'production',
          appEnv: 'production',
        })
      ).toThrowError(/CRITICAL VIOLATION.*Production.*cannot target the isolated load-testing project/);
    });

    it('blocks loadtest mode targeting production project (security guard)', () => {
      expect(() =>
        resolveSupabaseConfig({
          rawUrl: prodUrl,
          rawAnonKey: validKey,
          mode: 'loadtest',
          appEnv: 'loadtest',
        })
      ).toThrowError(/CRITICAL VIOLATION.*Load-testing mode cannot target the production project/);
    });

    it('throws when URL is malformed in production', () => {
      expect(() =>
        resolveSupabaseConfig({
          rawUrl: 'https://malformed-url.com',
          rawAnonKey: validKey,
          mode: 'production',
        })
      ).toThrowError(/Invalid Supabase URL format/);
    });
  });
});

