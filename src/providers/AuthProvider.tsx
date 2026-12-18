import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, AppState, StyleSheet, Text, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

export type Profile = {
  id: string;
  full_name: string;
  role: 'HR_ADMIN' | 'HR_SPECIALIST' | 'HR_VIEWER';
  organization_id: string;
  employee_id: string | null;
};

type AuthState = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileIssue: string;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileIssue, setProfileIssue] = useState('');
  const [revision, setRevision] = useState(0);

  const [covered, setCovered] = useState(AppState.currentState === 'background');
  const [checking, setChecking] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    let account: string | undefined;
    // INITIAL_SESSION restores storage. A second getSession call can race sign-out.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next || account !== next.user.id) {
        account = next?.user.id;
        setProfile(null);
        setProfileIssue('');
        setChecking(false);
        setLoading(Boolean(next));
      }
    });
    const lifecycle = AppState.addEventListener('change', state => {
      setCovered(state !== 'active');
      if (state !== 'active') {
        void supabase.auth.stopAutoRefresh();
        return;
      }
      void supabase.auth.startAutoRefresh();
      if (account) {
        setChecking(true);
        setRevision(value => value + 1);
      }
    });
    return () => { subscription.unsubscribe(); lifecycle.remove(); };
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    async function checkProfile(id: string) {
      try {
        const { data, error } = await supabase.from('profiles')
          .select('id,full_name,role,organization_id,employee_id')
          .eq('id', id).eq('active', true).abortSignal(controller.signal).maybeSingle();
        if (controller.signal.aborted) return;
        if (error) throw error;
        if (!data?.organization_id || !['HR_ADMIN', 'HR_SPECIALIST', 'HR_VIEWER'].includes(data.role)) {
          setProfileIssue('No active company access was found. Ask HR to check your work email and company link, then try again.');
          setProfile(null);
        } else {
          setProfile(data as Profile);
          setProfileIssue('');
        }
      } catch {
        if (controller.signal.aborted) return;
        setProfile(null);
        setProfileIssue('We could not verify your access. Check your connection and try again, or sign out and sign in.');
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false);
          setLoading(false);
        }
      }
    }
    void checkProfile(userId);
    return () => controller.abort();
  }, [userId, revision]);

  const refreshProfile = useCallback(async () => {
    setLoading(true);
    setRevision(value => value + 1);
  }, []);
  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (!error) return;
      const local = await supabase.auth.signOut({ scope: 'local' });
      if (local.error && (await supabase.auth.getSession()).data.session) throw local.error;
      Alert.alert('Signed out on this device', 'We could not confirm sign-out on other devices.');
    } catch {
      Alert.alert('Could not confirm sign-out', 'Check your connection and try again before sharing this device.');
    }
  }, []);
  const value = useMemo(() => ({ session, profile, loading, profileIssue, refreshProfile, signOut }), [session, profile, loading, profileIssue, refreshProfile, signOut]);

  // Keep drafts mounted while access is rechecked. Hide private content from
  // the app switcher and assistive technologies while the app is inactive.
  const hidden = covered || checking;
  return <AuthContext.Provider value={value}>
    <View style={{ flex: 1 }} pointerEvents={hidden ? 'none' : 'auto'} accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
    {hidden ? <View style={[StyleSheet.absoluteFill, { backgroundColor: '#F6F6FA', alignItems: 'center', justifyContent: 'center' }]}>
      <Text accessibilityLiveRegion="polite">{covered ? 'LOA GPT' : 'Checking your company access…'}</Text>
    </View> : null}
  </AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
