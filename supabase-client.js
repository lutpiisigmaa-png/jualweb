import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const SUPABASE_URL = 'https://pzlxsizsxkatrsqclepy.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_qkpRIqFnjrd4MS7ziWLDTA_nuv5_Mpz';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'pkce'
  },
  global: {
    headers: {'X-Client-Info': 'markaz-at-taallum-web'}
  }
});
