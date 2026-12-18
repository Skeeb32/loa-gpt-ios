import { Redirect } from 'expo-router';
import { ConfigurationScreen, EmployeePortal, LoadingScreen } from '../components/PortalScreens';
import { supabaseConfigured } from '../lib/supabase';
import { useAuth } from '../providers/AuthProvider';

export default function EmployeeRoute() {
  const { session, profile, loading, signOut } = useAuth();
  if (!supabaseConfigured) return <ConfigurationScreen/>;
  if (loading) return <LoadingScreen label="Loading your employee workspace…"/>;
  if (!session) return <Redirect href="/"/>;
  if (!profile) return <Redirect href="/access"/>;
  if (!profile.employee_id) return <Redirect href="/admin"/>;
  return <EmployeePortal key={[profile.id, profile.organization_id, profile.employee_id, profile.role].join("/") } profile={profile} onSignOut={() => void signOut()}/>;
}
