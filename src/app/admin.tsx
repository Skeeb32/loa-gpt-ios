import { Redirect } from 'expo-router';
import { AdminPortal, ConfigurationScreen, LoadingScreen } from '../components/PortalScreens';
import { supabaseConfigured } from '../lib/supabase';
import { useAuth } from '../providers/AuthProvider';

export default function AdminRoute() {
  const { session, profile, loading, signOut } = useAuth();
  if (!supabaseConfigured) return <ConfigurationScreen/>;
  if (loading) return <LoadingScreen label="Loading the HR workspace…"/>;
  if (!session) return <Redirect href="/"/>;
  if (!profile) return <Redirect href="/access"/>;
  if (profile.employee_id) return <Redirect href="/employee"/>;
  return <AdminPortal profile={profile} onSignOut={() => void signOut()}/>;
}
