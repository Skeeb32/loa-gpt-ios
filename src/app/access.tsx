import { Redirect } from 'expo-router';
import { AccessScreen, ConfigurationScreen, LoadingScreen } from '../components/PortalScreens';
import { supabaseConfigured } from '../lib/supabase';
import { useAuth } from '../providers/AuthProvider';

export default function AccessRoute() {
  const { session, profile, loading, profileIssue, refreshProfile, signOut } = useAuth();
  if (!supabaseConfigured) return <ConfigurationScreen/>;
  if (loading) return <LoadingScreen label="Checking your company access…"/>;
  if (!session) return <Redirect href="/"/>;
  if (profile) return <Redirect href={profile.employee_id ? '/employee' : '/admin'}/>;
  return <AccessScreen email={session.user.email ?? ''} message={profileIssue} onRetry={() => void refreshProfile()} onSignOut={() => void signOut()}/>;
}
