import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseConfig } from '@kits-eos/shared/src/config/supabaseConfig';

const config = resolveSupabaseConfig();

export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: {
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    storageKey: 'kits_eos_auth_token',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
