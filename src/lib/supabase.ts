import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';
import { withTimeout } from './network';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && publishableKey);

export const supabase = createClient(url ?? 'https://missing.supabase.co', publishableKey ?? 'missing-publishable-key', {
  global: { fetch: withTimeout(fetch) },
  auth: {
    flowType: 'pkce',
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
