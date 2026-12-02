import { Redirect } from 'expo-router';
import { ConfigurationScreen, LoadingScreen, SignInScreen } from '../components/PortalScreens';
import { supabaseConfigured } from '../lib/supabase';
import { useAuth } from '../providers/AuthProvider';

export default function IndexRoute() {
  const { session, profile, loading } = useAuth();
  if (!supabaseConfigured) return <ConfigurationScreen/>;
  if (loading) return <LoadingScreen label="Opening your secure workspace…"/>;
  if (!session) return <SignInScreen/>;
  if (!profile) return <Redirect href="/access"/>;
  return <Redirect href={profile.employee_id ? '/employee' : '/admin'}/>;
}
