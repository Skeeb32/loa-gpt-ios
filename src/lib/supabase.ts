import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';
import { withTimeout } from './network';
import { createAuthStorage } from './auth-storage';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && publishableKey);
const authStorage = createAuthStorage(
  {
    getItemAsync: SecureStore.getItemAsync,
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
    deleteItemAsync: SecureStore.deleteItemAsync,
  },
  localStorage,
  Platform.OS === 'web',
);

export const supabase = createClient(url ?? 'https://missing.supabase.co', publishableKey ?? 'missing-publishable-key', {
  global: { fetch: withTimeout(fetch) },
  auth: {
    flowType: 'pkce',
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
