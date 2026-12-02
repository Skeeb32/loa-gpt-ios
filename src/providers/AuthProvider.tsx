import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setProfileIssue('Your secure session could not be restored. Sign in again.');
      setSession(data.session);
      setLoading(Boolean(data.session));
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setProfile(null);
      setProfileIssue('');
      setLoading(Boolean(nextSession));
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    let current = true;
    if (!session) {
      return () => { current = false; };
    }
    void supabase.from('profiles')
      .select('id,full_name,role,organization_id,employee_id')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        if (error) {
          setProfileIssue('We could not load your organization access. Refresh the page or contact your HR administrator.');
          setProfile(null);
        } else if (!data) {
          setProfileIssue('This account is not linked to an organization yet. Ask HR to add your work email to an employee profile, then link your account in the web portal.');
          setProfile(null);
        } else {
          setProfile(data as Profile);
          setProfileIssue('');
        }
        setLoading(false);
      });
    return () => { current = false; };
  }, [session, revision]);

  const refreshProfile = useCallback(async () => {
    setLoading(true);
    setRevision(value => value + 1);
  }, []);
  const signOut = useCallback(async () => { await supabase.auth.signOut(); }, []);
  const value = useMemo(() => ({ session, profile, loading, profileIssue, refreshProfile, signOut }), [session, profile, loading, profileIssue, refreshProfile, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
