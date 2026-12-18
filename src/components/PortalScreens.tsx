import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import DateTimePicker from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import type { Profile } from '../providers/AuthProvider';
import { StatusBar } from 'expo-status-bar';
import { allRows, approvedDays, createSubmission, directoryTotals, draftIssue, localDay as iso, receipt } from '../lib/leave';
import { supabase } from '../lib/supabase';

type Employee = { id: string; full_name: string; employee_number: string; department: string | null; expected_annual_leave_days?: number | null; residence_state?: string | null; work_state?: string | null };
type LeaveCase = { employee_id: string; status: string; start_date: string; actual_return_date: string | null; approved_leave_days: number | null };
type LeaveRequest = { id: string; employee_id: string; leave_type: string; other_details: string | null; start_date: string; end_date: string; day_part: 'FULL_DAY' | 'MORNING' | 'AFTERNOON'; notes: string | null; status: string; created_at: string; review_note: string | null; employee: Pick<Employee, 'full_name' | 'employee_number' | 'department'> | null };
type MobileFmlaEntitlement = { id: string; period_start: string; period_end: string; eligibility_status: string; weekly_scheduled_hours: number; entitlement_hours: number };
type MobileFmlaBalance = { as_of_date: string; window_start: string; window_end: string; calculation_method: string; total_entitlement_hours: number; used_hours: number; planned_hours: number; remaining_hours: number };
type PortalData = { employee: Employee; companyName: string; requests: LeaveRequest[]; fmla: MobileFmlaEntitlement[]; fmlaBalances: Record<string, MobileFmlaBalance> };
type AdminData = { companyName: string; employees: Employee[]; cases: LeaveCase[]; requests: LeaveRequest[] };

const colors = {
  ink: '#20212B', muted: '#51566B', soft: '#5F6479', line: '#E8E8EF', canvas: '#F6F6FA', white: '#FFFFFF',
  purple: '#6754D5', purpleDark: '#4E3BC0', lavender: '#F0EEFF', green: '#136049', greenBg: '#E9F6EF', amber: '#80500F', amberBg: '#FFF4E3', red: '#9A3044', redBg: '#FFF0F2', navy: '#20223A',
};
const leaveTypes = ['Vacation', 'Sick Leave', 'Personal Day', 'Unpaid Leave', 'Personal Medical Leave — FMLA', 'Parental Bonding Leave — FMLA', 'Family Medical Leave — FMLA', 'Military Qualifying Leave — FMLA', 'CFRA Leave — California', 'Pregnancy Disability Leave (PDL) — California', 'Other'];
const fromISO = (value: string) => new Date(`${value}T12:00:00`);
const prettyDate = (value: string, year = true) => fromISO(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
const startOfToday = () => { const date = new Date(); date.setHours(12, 0, 0, 0); return date; };

export function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState('');
  const [error, setError] = useState('');

  const passwordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const authLock = useRef(false);

  async function submit() {
    if (authLock.current) return;
    if (!email.trim() || !password) { setError('Enter your work email and password.'); return; }
    authLock.current = true;
    setBusy(true);
    setError('');
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (authError?.code === 'email_not_confirmed') setError('Confirm your work email first. If no email arrived, contact HR.');
      else if (authError?.code === 'invalid_credentials') setError('Check your work email and password, then try again.');
      else if (authError?.status === 429) setError('Too many sign-in attempts. Wait a few minutes and try again.');
      else if (authError || !data.session) setError('We could not sign you in. Check your connection and try again.');
      else setPassword('');
    } catch {
      setError('Sign-in was interrupted. Check your connection and try again.');
    } finally {
      authLock.current = false;
      setBusy(false);
    }
  }

  async function finishBrowserAuth(url: string, redirectTo: string) {
    const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
    if (result.type === 'cancel' || result.type === 'dismiss') return;
    if (result.type !== 'success' || !result.url) throw new Error('Sign-in interrupted');
    const callback = new URL(result.url);
    const target = new URL(redirectTo);
    if (callback.protocol !== target.protocol || callback.host !== target.host || callback.pathname !== target.pathname) {
      throw new Error('Unexpected callback');
    }
    const code = callback.searchParams.get('code');
    if (!code || callback.searchParams.has('error')) throw new Error('Missing sign-in code');
    const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError || !data.session) throw new Error('Session unavailable');
  }

  async function signInWithProvider(provider: 'google' | 'azure' | 'apple') {
    const providerName = provider === 'azure' ? 'Microsoft' : provider[0].toUpperCase() + provider.slice(1);
    const redirectTo = Linking.createURL('auth/callback');
    if (authLock.current) return;
    authLock.current = true;
    setError(''); setAuthBusy(provider); setBusy(true);
    try {
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true, ...(provider === 'azure' ? { scopes: 'email' } : {}) },
      });
      if (oauthError) throw oauthError;
      if (!data.url) throw new Error(`${providerName} sign-in could not be started.`);
      await finishBrowserAuth(data.url, redirectTo);
    } catch {
      setError(`Could not sign in with ${providerName}. Try again or use your work email and password.`);
    } finally { authLock.current = false; setBusy(false); setAuthBusy(''); }
  }

  async function signInWithCompanySSO() {
    const normalizedEmail = email.trim().toLowerCase();
    const domain = normalizedEmail.split('@')[1];
    if (!normalizedEmail.includes('@') || !domain || !domain.includes('.')) {
      setError('Enter your company work email first so we can find its SSO provider.'); return;
    }
    const redirectTo = Linking.createURL('auth/callback');
    if (authLock.current) return;
    authLock.current = true;
    setError(''); setAuthBusy('sso'); setBusy(true);
    try {
      const { data, error: ssoError } = await supabase.auth.signInWithSSO({ domain, options: { redirectTo, skipBrowserRedirect: true } });
      if (ssoError) throw ssoError;
      if (!data.url) throw new Error(`No company SSO provider is configured for ${domain}. Ask your HR administrator to set up SSO.`);
      await finishBrowserAuth(data.url, redirectTo);
    } catch {
      setError('Could not start company SSO. Check your work email or ask HR about SSO access.');
    } finally { authLock.current = false; setBusy(false); setAuthBusy(''); }
  }

  return <SafeAreaView style={styles.safe}>
    <StatusBar style="dark"/>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.authKeyboard}>
    <ScrollView contentContainerStyle={styles.authLayout} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={styles.brandLine}><BrandMark/><Text style={styles.brandName}>LOA GPT<Text style={styles.brandSub}>  ·  LEAVE, ORGANIZED</Text></Text></View>
      <View style={styles.authHero}><Text style={styles.eyebrow}>SECURE EMPLOYEE & HR ACCESS</Text><Text accessibilityRole="header" style={styles.heroTitle}>Time away,<Text style={styles.heroEm}> with clarity.</Text></Text><Text style={styles.heroCopy}>Sign in to request time off or manage your organization’s leave.</Text></View>
      <View style={styles.authCard}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Welcome back</Text><Text style={styles.muted}>Use your company-linked account.</Text>
        <Text style={styles.fieldLabel}>Work email</Text><TextInput accessibilityLabel="Work email" editable={!busy} onSubmitEditing={() => passwordInput.current?.focus()} style={styles.input} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="you@company.com" placeholderTextColor={colors.soft} returnKeyType="next"/>
        <Text style={styles.fieldLabel}>Password</Text><TextInput accessibilityLabel="Password" editable={!busy} ref={passwordInput} style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="Your password" placeholderTextColor={colors.soft} onSubmitEditing={submit} returnKeyType="go"/>
        {error ? <InlineMessage tone="error" text={error}/> : null}
        <PrimaryButton title={busy && !authBusy ? 'Signing in…' : 'Sign in'} onPress={submit} disabled={busy} loading={busy && !authBusy}/>
        <View style={styles.socialDivider}><View style={styles.socialRule}/><Text style={styles.socialDividerText}>OR CONTINUE WITH</Text><View style={styles.socialRule}/></View>
        <View style={styles.socialButtons}>
          <SocialButton mark="G" label="Continue with Google" onPress={() => void signInWithProvider('google')} disabled={busy} loading={authBusy === 'google'} />
          <SocialButton mark="▦" label="Continue with Microsoft" onPress={() => void signInWithProvider('azure')} disabled={busy} loading={authBusy === 'azure'} />
          <SocialButton mark="●" label="Continue with Apple" onPress={() => void signInWithProvider('apple')} disabled={busy} loading={authBusy === 'apple'} />
          <Pressable accessibilityRole="button" accessibilityLabel="Continue with company SSO" accessibilityState={{ disabled: busy, busy: authBusy === "sso" }} style={({ pressed }) => [styles.companySSOButton, busy && styles.disabledButton, pressed && styles.pressed]} onPress={() => void signInWithCompanySSO()} disabled={busy}>
            {authBusy === 'sso' ? <ActivityIndicator color={colors.purple} size="small"/> : <Text style={styles.companySSOMark}>↗</Text>}
            <Text style={styles.companySSOText}>Continue with company SSO</Text>
          </Pressable>
        </View>
        <View style={styles.authFoot}><Text style={styles.authFootText}>New employee? Ask your HR admin to add your work email, then register and link your account in the web portal.</Text></View>
      </View>
      <Text style={styles.privacyNote}>Your records are handled through your organization’s LOA GPT workspace.</Text>
      <View style={styles.legalLinks}>
        <Link href="/terms" style={styles.legalLink}>Terms of Service</Link>
        <Text style={styles.legalDivider}>·</Text>
        <Link href="/privacy" style={styles.legalLink}>Privacy Policy</Link>
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function AdminPortal({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [issue, setIssue] = useState('');
  const [filter, setFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const canReview = profile.role === 'HR_ADMIN' || profile.role === 'HR_SPECIALIST';

  const [reviewing, setReviewing] = useState(false);
  const [employeesShown, setEmployeesShown] = useState(20);
  const [requestsShown, setRequestsShown] = useState(20);
  const working = useRef(false);
  const currentYear = new Date().getFullYear();
  const totals = useMemo(() => directoryTotals(data?.cases ?? [], currentYear), [data?.cases, currentYear]);

  const refresh = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setRefreshing(true);
    setIssue('');
    const company = profile.organization_id;
    try {
      const [organization, employees, cases, requests] = await Promise.all([
        supabase.from('organizations').select('name').eq('id', company).single(),
        allRows((start, end) => supabase.from('employees')
          .select('id,full_name,employee_number,department,expected_annual_leave_days', { count: 'exact' })
          .eq('organization_id', company).eq('active', true).order('full_name').order('id').range(start, end)),
        allRows((start, end) => supabase.from('leave_cases')
          .select('employee_id,status,start_date,actual_return_date,approved_leave_days', { count: 'exact' })
          .eq('organization_id', company).order('id').range(start, end)),
        allRows((start, end) => supabase.from('leave_requests')
          .select('id,employee_id,leave_type,other_details,start_date,end_date,day_part,notes,status,created_at,review_note,employee:employees(full_name,employee_number)', { count: 'exact' })
          .eq('organization_id', company).order('created_at', { ascending: false }).order('id').range(start, end)),
      ]);
      if (organization.error) throw organization.error;
      setData({ companyName: organization.data.name, employees, cases, requests: requests as unknown as LeaveRequest[] });
    } catch {
      setData(null);
      setIssue('We could not load the full workspace. Check your connection and refresh before reviewing requests.');
    } finally {
      working.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile.organization_id]);

  useEffect(() => { void Promise.resolve().then(() => refresh()); }, [refresh]);

  async function review(request: LeaveRequest, decision: 'APPROVED' | 'DECLINED', note: string | null = null) {
    if (!canReview || working.current || request.status !== 'SUBMITTED') return;
    working.current = true;
    setReviewing(true);
    try {
      const { error } = await supabase.rpc('review_leave_request', {
        p_request_id: request.id, p_decision: decision, p_review_note: note,
      });
      if (error) throw error;
      Alert.alert(decision === 'APPROVED' ? 'Request approved' : 'Request declined',
        decision === 'APPROVED' ? 'A leave case was added to the HR tracker.' : 'The employee will see the updated status.');
    } catch {
      Alert.alert('Decision unconfirmed', 'Check the refreshed status before trying again. Another reviewer may have updated the request.');
    } finally {
      working.current = false;
      setReviewing(false);
      await refresh();
    }
  }

  function approve(request: LeaveRequest) {
    Alert.alert('Approve this request?', prettyDate(request.start_date) + ' – ' + prettyDate(request.end_date) + '. This adds a leave case to the HR tracker.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => void review(request, 'APPROVED') },
    ]);
  }

  const pending = data?.requests.filter(request => request.status === 'SUBMITTED') ?? [];
  const visible = filter === 'PENDING' ? pending : data?.requests ?? [];
  const today = iso(new Date());
  const active = data?.cases.filter(item => !item.actual_return_date && item.status !== 'CLOSED' && item.start_date <= today) ?? [];

  if (loading) return <LoadingScreen label="Loading the HR dashboard…"/>;
  return <SafeAreaView style={styles.safe}><StatusBar style="dark"/>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pageContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} enabled={!reviewing}/>}>
      <View style={styles.adminHero}>
        <View style={styles.topline}><BrandMark inverse/><Text style={styles.adminCompany}>{data?.companyName ?? 'HR workspace'}</Text><Pressable accessibilityRole="button" onPress={onSignOut} style={styles.signOutButton}><Text style={styles.signOutText}>Sign out</Text></Pressable></View>
        <Text style={styles.eyebrowLight}>HR WORKSPACE</Text><Text accessibilityRole="header" style={styles.adminTitle}>Welcome, {profile.full_name.split(' ')[0]}.</Text><Text style={styles.adminHeroCopy}>Leave activity and employee requests, together.</Text>
        <Pressable accessibilityRole="button" disabled={refreshing || reviewing} onPress={() => void refresh()} style={styles.refreshChip}><Text style={styles.refreshChipText}>{refreshing ? 'Refreshing…' : '↻ Refresh workspace'}</Text></Pressable>
      </View>
      {issue ? <InlineMessage tone="error" text={issue}/> : null}
      {data ? <>
      <View style={styles.statGrid}>
        <StatCard label="ACTIVE CASES" value={String(active.length)} accent="lavender" foot="Currently away"/>
        <StatCard label="AWAITING REVIEW" value={String(pending.length)} accent="amber" foot="Employee requests"/>
        <StatCard label="EMPLOYEES" value={String(data?.employees.length ?? 0)} accent="green" foot="Active profiles"/>
      </View>
      <View style={styles.sectionHeader}><View style={styles.personInfo}><Text accessibilityRole="header" style={styles.sectionTitle}>Employee requests</Text><Text style={styles.muted}>Submissions are tied to this organization.</Text></View></View>
      <View style={styles.filterRow}><FilterChip label="Awaiting review" active={filter === 'PENDING'} onPress={() => setFilter('PENDING')}/><FilterChip label="All requests" active={filter === 'ALL'} onPress={() => setFilter('ALL')}/></View>
      {visible.length ? visible.slice(0, requestsShown).map(request => <RequestCard key={request.id} request={request} canReview={canReview} disabled={reviewing || refreshing} onApprove={() => approve(request)} onDecline={note => void review(request, 'DECLINED', note)}/>) : <EmptyCard title={filter === 'PENDING' ? 'No requests waiting' : 'No requests yet'} detail="New employee submissions will appear here."/>}
      {visible.length > requestsShown && <SecondaryButton title="Show more requests" onPress={() => setRequestsShown(n => n + 20)}/>}
      <View style={styles.sectionHeader}><View style={styles.personInfo}><Text accessibilityRole="header" style={styles.sectionTitle}>Employee directory</Text><Text style={styles.muted}>{data?.employees.length ?? 0} active profiles in this company</Text></View></View>
      {data?.employees.length ? data.employees.slice(0, employeesShown).map(employee => {
        const employeeDays = totals.get(employee.id) ?? 0;
        return <View key={employee.id} style={styles.personCard}><Avatar name={employee.full_name}/><View style={styles.personInfo}><Text style={styles.personName}>{employee.full_name}</Text><Text style={styles.personMeta}>{employee.department ?? 'Department not set'} · {employee.employee_number}</Text></View><View style={styles.personDays}><Text style={styles.personDaysValue}>{employeeDays}/{employee.expected_annual_leave_days ?? '—'}</Text><Text style={styles.personDaysCaption}>days · annual</Text></View></View>;
      }) : <EmptyCard title="No employees added" detail="Add employee profiles in the HR web portal before employees sign in."/>}
      {data.employees.length > employeesShown && <SecondaryButton title="Show more employees" onPress={() => setEmployeesShown(n => n + 20)}/>}
      </> : null}
      <Text style={styles.footerNote}>Your workspace is private to your organization.</Text>
    </ScrollView>
  </SafeAreaView>;
}

export function EmployeePortal({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState('');
  const [sent, setSent] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [loadIssue, setLoadIssue] = useState('');
  const [requestsShown, setRequestsShown] = useState(20);
  const working = useRef(false);
  const [submission] = useState(() => createSubmission(randomUUID));
  const [type, setType] = useState('');
  const [otherType, setOtherType] = useState('');
  const [startDate, setStartDate] = useState(startOfToday());
  const [endDate, setEndDate] = useState(startOfToday());
  const [dayPart, setDayPart] = useState<'FULL_DAY' | 'MORNING' | 'AFTERNOON'>('FULL_DAY');
  const [notes, setNotes] = useState('');
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);

  const refresh = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setRefreshing(true);
    setLoadIssue('');
    const company = profile.organization_id;
    const employee = profile.employee_id!;
    try {
      const [employeeResult, companyResult, requests, periods] = await Promise.all([
        supabase.from('employees').select('id,full_name,employee_number,department,expected_annual_leave_days,residence_state,work_state')
          .eq('id', employee).eq('organization_id', company).eq('active', true).single(),
        supabase.from('organizations').select('name').eq('id', company).single(),
        allRows((start, end) => supabase.from('leave_requests')
          .select('id,employee_id,leave_type,other_details,start_date,end_date,day_part,status,created_at,review_note', { count: 'exact' })
          .eq('organization_id', company).eq('employee_id', employee).order('created_at', { ascending: false }).order('id').range(start, end)),
        allRows((start, end) => supabase.from('fmla_entitlements')
          .select('id,period_start,period_end,eligibility_status,weekly_scheduled_hours,entitlement_hours', { count: 'exact' })
          .eq('organization_id', company).eq('employee_id', employee).order('period_start', { ascending: false }).order('id').range(start, end)),
      ]);
      if (employeeResult.error || companyResult.error) throw new Error('Profile unavailable');
      const balances = await Promise.all(periods.map(async period => {
        const { data, error } = await supabase.rpc('calculate_fmla_balance', { p_entitlement_id: period.id });
        const rows = Array.isArray(data) ? data as MobileFmlaBalance[] : [];
        return { id: period.id, balance: rows[0], error };
      }));
      if (balances.some(result => result.error || !result.balance)) setLoadIssue('Some balances are unavailable. Pull down to refresh or contact HR.');
      setData({ employee: employeeResult.data, companyName: companyResult.data.name, requests: requests as LeaveRequest[],
        fmla: periods, fmlaBalances: Object.fromEntries(balances.filter(result => result.balance).map(result => [result.id, result.balance])) });
    } catch {
      setLoadIssue('We could not load your company profile or requests. Check your connection and try again.');
      setData(null);
    } finally {
      working.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, [profile.employee_id, profile.organization_id]);

  useEffect(() => { void Promise.resolve().then(() => refresh()); }, [refresh]);

  async function submit() {
    if (!data || working.current) return;
    setSent('');
    const draft = {
      p_leave_type: type, p_other_details: type === 'Other' ? otherType.trim() : null,
      p_start_date: iso(startDate), p_end_date: iso(endDate), p_day_part: dayPart, p_notes: notes.trim() || null,
    };
    const validation = draftIssue(draft);
    if (validation) { setIssue(validation); return; }
    working.current = true;
    setSaving(true);
    setIssue('');
    let confirmed = false;
    try {
      const payload = submission.start(draft);
      if (!payload) return;
      const { data: result, error } = await supabase.rpc('submit_time_off_request', payload);
      const record = Array.isArray(result) ? result[0] : result;
      if (error || !record?.request_id || !receipt(record.request_status)) throw new Error('No confirmation');
      confirmed = true;
      const saved: LeaveRequest = {
        id: record.request_id, employee_id: data.employee.id, leave_type: type, other_details: draft.p_other_details,
        start_date: draft.p_start_date, end_date: draft.p_end_date, day_part: dayPart, notes: null, status: record.request_status,
        created_at: new Date().toISOString(), review_note: null, employee: null,
      };
      setData(current => current ? { ...current, requests: [saved, ...current.requests.filter(item => item.id !== saved.id)] } : current);
      setSent(receipt(record.request_status));
      setType(''); setOtherType(''); setNotes(''); setDayPart('FULL_DAY'); setPicker(null);
    } catch {
      setIssue('We could not confirm submission. Check Your requests below. Retrying here with the same details reuses this request.');
    } finally {
      submission.finish(confirmed);
      working.current = false;
      setSaving(false);
    }
  }

  function changeDate(selected: Date) {
    if (picker === 'start') {
      setStartDate(selected);
      if (dayPart !== 'FULL_DAY' || iso(selected) > iso(endDate)) setEndDate(selected);
    } else if (picker === 'end') setEndDate(selected);
    if (Platform.OS !== 'ios') setPicker(null);
  }

  const currentYear = new Date().getFullYear();
  const yearDays = useMemo(() => approvedDays(data?.requests ?? [], currentYear), [data?.requests, currentYear]);
  if (loading) return <LoadingScreen label="Loading your employee portal…"/>;
  if (!data) return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.pageContent}><TopBar title="Employee portal" subtitle={profile.full_name} onSignOut={onSignOut}/>{loadIssue ? <InlineMessage tone="error" text={loadIssue}/> : null}<PrimaryButton disabled={refreshing} title="Try again" onPress={() => { setLoading(true); void refresh(); }}/></ScrollView></SafeAreaView>;

  return <SafeAreaView style={styles.safe}><StatusBar style="dark"/>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} enabled={!saving}/>}>
      <View style={styles.employeeHero}><TopBar title="LOA GPT" subtitle={data.companyName} onSignOut={onSignOut} light/><Text style={styles.eyebrowLight}>EMPLOYEE SELF-SERVICE</Text><Text accessibilityRole="header" style={styles.adminTitle}>Your time,<Text style={styles.heroEmLight}> your way.</Text></Text><Text style={styles.adminHeroCopy}>Send a time-off request to your HR team and track its status here.</Text></View>
      <View style={styles.employeeSummary}><View style={styles.personInfo}><Text style={styles.summaryLabel}>{currentYear} APPROVED DAYS</Text><Text style={styles.summaryValue}>{yearDays}<Text style={styles.summaryExpected}> / {data.employee.expected_annual_leave_days ?? '—'} expected</Text></Text><Text style={styles.summaryExpected}>Residence: {data.employee.residence_state ?? 'Not set'} · Work: {data.employee.work_state ?? 'Not set'}</Text></View><View style={styles.summaryIcon}><Text accessible={false} allowFontScaling={false} style={styles.summaryIconText}>↗</Text></View></View>
      {loadIssue ? <InlineMessage tone="error" text={loadIssue}/> : null}
      {data.fmla.map(period => {
        const balance = data.fmlaBalances[period.id];
        const status = period.eligibility_status === 'ELIGIBLE' ? 'HR reviewed as eligible' : period.eligibility_status === 'NOT_ELIGIBLE' ? 'HR reviewed as not eligible' : 'Pending HR review';
        return <View key={period.id} style={styles.employeeSummary}><View style={styles.personInfo}><Text style={styles.summaryLabel}>FMLA HOURS · {status.toUpperCase()}</Text><Text style={styles.summaryValue}>{period.eligibility_status === 'ELIGIBLE' && balance ? Number(balance.remaining_hours).toLocaleString() : '—'}<Text style={styles.summaryExpected}>{period.eligibility_status === 'ELIGIBLE' && balance ? ' hours left' : ' balance unavailable'}</Text></Text><Text style={styles.summaryExpected}>{balance ? `${Number(balance.used_hours).toLocaleString()} used · ${Number(balance.planned_hours).toLocaleString()} planned of ${Number(balance.total_entitlement_hours).toLocaleString()} · as of ${prettyDate(balance.as_of_date)}` : 'Ask HR to refresh the balance.'}</Text></View><View style={styles.summaryIcon}><Text accessible={false} allowFontScaling={false} style={styles.summaryIconText}>◷</Text></View></View>;
      })}
      <View style={styles.formCard}>
        <View style={styles.sectionHeader}><View style={styles.personInfo}><Text accessibilityRole="header" style={styles.sectionTitle}>Request time off</Text><Text style={styles.muted}>Your request is not approved until HR reviews it.</Text></View></View>
        <View pointerEvents={saving ? 'none' : 'auto'} accessibilityElementsHidden={saving} importantForAccessibility={saving ? 'no-hide-descendants' : 'auto'}>
        <Text style={styles.fieldLabel}>REQUEST TYPE</Text><View style={styles.chipWrap}>{leaveTypes.map(item => <FilterChip key={item} label={item} active={type === item} onPress={() => { setType(item); setSent(''); setIssue(''); }}/>)}</View>
        {type === 'Other' ? <><Text style={styles.fieldLabel}>DESCRIBE THE REQUEST</Text><TextInput accessibilityLabel="Describe the request" maxLength={200} editable={!saving} value={otherType} onChangeText={setOtherType} style={styles.input} placeholder="Request type" placeholderTextColor={colors.soft}/></> : null}
        <Text style={styles.fieldLabel}>DATES AWAY</Text>
        <View style={styles.dateRow}>
          <DateField label={dayPart === 'FULL_DAY' ? 'FIRST DAY' : 'DAY AWAY'} value={startDate} onPress={() => setPicker('start')}/>
          {dayPart === 'FULL_DAY' && <DateField label="LAST DAY" value={endDate} onPress={() => setPicker('end')}/>}
        </View>
        {picker && <>
          <DateTimePicker key={picker} value={picker === 'start' ? startDate : endDate} mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'} minimumDate={picker === 'start' ? undefined : startDate}
            onValueChange={(_, selected) => changeDate(selected)} onDismiss={() => setPicker(null)}/>
          {Platform.OS === 'ios' && <SecondaryButton title="Done" onPress={() => setPicker(null)}/>}
        </>}
        <Text style={styles.fieldLabel}>DURATION</Text>
        <View style={styles.segmentRow}>
          <SegmentButton title="Full day" selected={dayPart === 'FULL_DAY'} onPress={() => setDayPart('FULL_DAY')}/>
          <SegmentButton title="Partial day" selected={dayPart !== 'FULL_DAY'} onPress={() => {
            setPicker(null); setDayPart('MORNING'); setEndDate(startDate);
          }}/>
        </View>
        {dayPart !== 'FULL_DAY' ? <View style={styles.segmentRow}><SegmentButton title="Morning" selected={dayPart === 'MORNING'} onPress={() => setDayPart('MORNING')}/><SegmentButton title="Afternoon" selected={dayPart === 'AFTERNOON'} onPress={() => setDayPart('AFTERNOON')}/></View> : null}
        <Text style={styles.fieldLabel}>NOTES · OPTIONAL</Text><TextInput accessibilityLabel="Optional scheduling notes" editable={!saving} value={notes} onChangeText={setNotes} style={[styles.input, styles.notesInput]} multiline maxLength={2000} placeholder="Share scheduling details. Please don't include diagnoses or unnecessary medical details." placeholderTextColor={colors.soft} textAlignVertical="top"/>
        </View>
        {sent ? <InlineMessage tone="success" text={sent}/> : null}
        {issue ? <InlineMessage tone="error" text={issue}/> : null}
        <PrimaryButton title={saving ? 'Sending request…' : 'Submit request'} onPress={() => void submit()} disabled={saving || refreshing} loading={saving}/>
        <Text style={styles.helperText}>Only your organization’s authorized HR team can review your request.</Text>
      </View>
      <View style={styles.sectionHeader}><View style={styles.personInfo}><Text accessibilityRole="header" style={styles.sectionTitle}>Your requests</Text><Text style={styles.muted}>Status updates from HR appear here.</Text></View><Pressable accessibilityRole="button" style={styles.refreshTarget} disabled={saving || refreshing} onPress={() => void refresh()}><Text style={styles.refreshLink}>{refreshing ? "Refreshing…" : "Refresh"}</Text></Pressable></View>
      {data.requests.length ? data.requests.slice(0, requestsShown).map(request => <EmployeeRequestCard key={request.id} request={request}/>) : <EmptyCard title="No requests yet" detail="Submitted time off requests will show up here."/>}
      {data.requests.length > requestsShown && <SecondaryButton title="Show more requests" onPress={() => setRequestsShown(n => n + 20)}/>}
      <Text style={styles.footerNote}>Requests stay pending until HR confirms a decision.</Text>
    </ScrollView>
  </SafeAreaView>;
}

function RequestCard({ request, canReview, disabled, onApprove, onDecline }: {
  request: LeaveRequest; canReview: boolean; disabled: boolean; onApprove: () => void; onDecline: (note: string) => void;
}) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  return <View style={styles.requestCard}><View style={styles.requestTop}><Avatar name={request.employee?.full_name ?? 'Employee'}/><View style={styles.requestPerson}><Text style={styles.personName}>{request.employee?.full_name ?? 'Employee'}</Text><Text style={styles.personMeta}>{request.employee?.employee_number ?? 'Company employee'}</Text></View><StatusPill status={request.status}/></View>
    <Text style={styles.requestType}>{request.leave_type}{request.other_details ? ` · ${request.other_details}` : ''}</Text><Text style={styles.requestDates}>{prettyDate(request.start_date)} – {prettyDate(request.end_date)} · {request.day_part === 'FULL_DAY' ? 'Full day' : request.day_part === 'MORNING' ? 'Morning' : 'Afternoon'}</Text>
    {request.notes ? <Text style={styles.requestNotes}>{request.notes}</Text> : null}{request.review_note ? <Text style={styles.reviewNote}>HR note: {request.review_note}</Text> : null}
    {canReview && request.status === 'SUBMITTED' && <>
      {declining && <>
        <Text style={styles.fieldLabel}>Reason for declining · visible to the employee</Text>
        <TextInput accessibilityLabel="Reason for declining, visible to the employee" style={[styles.input, styles.notesInput]}
          multiline maxLength={1000} value={note} onChangeText={setNote} editable={!disabled} textAlignVertical="top"/>
      </>}
      <View style={styles.actionRow}>
        <SecondaryButton title={declining ? 'Cancel' : 'Decline'} disabled={disabled} onPress={() => setDeclining(!declining)}/>
        <PrimaryButton title={declining ? 'Confirm decline' : 'Approve'} disabled={disabled || (declining && !note.trim())}
          onPress={declining ? () => onDecline(note.trim()) : onApprove} compact/>
      </View>
    </>}
  </View>;
}

function EmployeeRequestCard({ request }: { request: LeaveRequest }) {
  return <View style={styles.employeeRequestCard}><View style={styles.requestCardTop}><Text style={styles.personName}>{request.leave_type}{request.other_details ? ` · ${request.other_details}` : ''}</Text><StatusPill status={request.status}/></View><Text style={styles.requestDates}>{prettyDate(request.start_date)} – {prettyDate(request.end_date)} · {request.day_part === 'FULL_DAY' ? 'Full day' : request.day_part === 'MORNING' ? 'Morning' : 'Afternoon'}</Text>{request.review_note ? <Text style={styles.reviewNote}>HR note: {request.review_note}</Text> : null}</View>;
}

function TopBar({ title, subtitle, onSignOut, light = false }: { title: string; subtitle: string; onSignOut: () => void; light?: boolean }) {
  return <View style={styles.topline}><View style={styles.topTitleGroup}><BrandMark inverse={light}/><View style={styles.personInfo}><Text style={[styles.topTitle, light && styles.topTitleLight]}>{title}</Text><Text style={[styles.topSubtitle, light && styles.topSubtitleLight]}>{subtitle}</Text></View></View><Pressable accessibilityRole="button" onPress={onSignOut} style={[styles.signOutButton, light && styles.signOutLight]}><Text style={[styles.signOutText, light && styles.signOutTextLight]}>Sign out</Text></Pressable></View>;
}

function BrandMark({ inverse = false }: { inverse?: boolean }) {
  return <View style={[styles.brandMark, inverse && styles.brandMarkInverse]}><Text accessible={false} allowFontScaling={false} style={[styles.brandMarkText, inverse && styles.brandMarkTextInverse]}>L</Text></View>;
}

function DateField({ label, value, onPress }: { label: string; value: Date; onPress: () => void }) {
  return <Pressable accessibilityRole="button" style={({ pressed }) => [styles.dateField, pressed && styles.pressed]} onPress={onPress}><Text style={styles.dateLabel}>{label}</Text><Text style={styles.dateValue}>{value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</Text></Pressable>;
}

function StatCard({ label, value, foot, accent }: { label: string; value: string; foot: string; accent: 'lavender' | 'amber' | 'green' }) {
  return <View style={styles.statCard}><View style={[styles.statAccent, accent === 'amber' && styles.statAccentAmber, accent === 'green' && styles.statAccentGreen]}/><Text style={styles.statLabel}>{label}</Text><Text style={styles.statValue}>{value}</Text><Text style={styles.statFoot}>{foot}</Text></View>;
}

function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <View style={styles.avatar}><Text accessible={false} allowFontScaling={false} style={styles.avatarText}>{initials || 'E'}</Text></View>;
}

function StatusPill({ status }: { status: string }) {
  const pending = status === 'SUBMITTED';
  const approved = status === 'APPROVED';
  return <View style={[styles.statusPill, pending && styles.statusPending, approved && styles.statusApproved, status === 'DECLINED' && styles.statusDeclined]}><Text style={[styles.statusText, pending && styles.statusPendingText, approved && styles.statusApprovedText, status === 'DECLINED' && styles.statusDeclinedText]}>{pending ? 'Awaiting review' : status[0] + status.slice(1).toLowerCase()}</Text></View>;
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={({ pressed }) => [styles.filterChip, active && styles.filterChipActive, pressed && styles.pressed]}><Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text></Pressable>;
}

function SegmentButton({ title, selected, onPress }: { title: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={({ pressed }) => [styles.segmentButton, selected && styles.segmentButtonSelected, pressed && styles.pressed]}><Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{title}</Text></Pressable>;
}

function PrimaryButton({ title, onPress, disabled = false, loading = false, compact = false }: { title: string; onPress: () => void; disabled?: boolean; loading?: boolean; compact?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: loading }} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, compact && styles.primaryButtonCompact, disabled && styles.disabledButton]}>{loading ? <ActivityIndicator color={colors.white} size="small"/> : null}<Text style={styles.primaryButtonText}>{title}</Text></Pressable>;
}

function SocialButton({ mark, label, onPress, disabled, loading }: { mark: string; label: string; onPress: () => void; disabled: boolean; loading: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, busy: loading }} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.socialButton, pressed && styles.pressed, disabled && styles.disabledButton]}>
    {loading ? <ActivityIndicator color={colors.purple} size="small"/> : <Text style={[styles.socialMark, mark === 'G' && styles.googleMark, mark === '▦' && styles.microsoftMark, mark === '●' && styles.appleMark]}>{mark}</Text>}
    <Text style={styles.socialButtonText}>{label}</Text>
  </Pressable>;
}

function SecondaryButton({ title, onPress, disabled = false }: { title: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.secondaryButton, disabled && styles.disabledButton, pressed && styles.pressed]}><Text style={styles.secondaryButtonText}>{title}</Text></Pressable>;
}

function InlineMessage({ tone, text }: { tone: 'error' | 'success'; text: string }) {
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.inlineMessage, tone === 'success' ? styles.inlineSuccess : styles.inlineError]}><Text style={[styles.inlineMessageText, tone === 'success' ? styles.inlineSuccessText : styles.inlineErrorText]}>{text}</Text></View>;
}

function EmptyCard({ title, detail }: { title: string; detail: string }) {
  return <View style={styles.emptyCard}><Text style={styles.emptyIcon}>✓</Text><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyDetail}>{detail}</Text></View>;
}

export function LoadingScreen({ label }: { label: string }) {
  return <SafeAreaView style={styles.safe}><View style={styles.loadingScreen}><ActivityIndicator color={colors.purple} size="large"/><Text style={styles.muted}>{label}</Text></View></SafeAreaView>;
}

export function ConfigurationScreen() {
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.accessScreen}><BrandMark/><Text accessibilityRole="header" style={styles.sectionTitle}>Connect the mobile app</Text><Text style={styles.accessCopy}>This app is missing its connection settings. Please contact your HR administrator.</Text></ScrollView></SafeAreaView>;
}

export function AccessScreen({ email, message, onRetry, onSignOut }: { email: string; message: string; onRetry: () => void; onSignOut: () => void }) {
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.accessScreen}><BrandMark/><Text style={styles.eyebrow}>ACCOUNT ACCESS</Text><Text accessibilityRole="header" style={styles.sectionTitle}>Check company access</Text><Text style={styles.accessCopy}>{message}</Text><Text style={styles.accessEmail}>{email}</Text><PrimaryButton title="Check access again" onPress={onRetry}/><SecondaryButton title="Sign out" onPress={onSignOut}/></ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  pageContent: { paddingBottom: 30, width: '100%', maxWidth: 760, alignSelf: 'center' },
  pressed: { opacity: 0.75 },
  refreshTarget: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  authLayout: { width: '100%', maxWidth: 540, alignSelf: 'center', flexGrow: 1, justifyContent: 'center', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 20 },
  authKeyboard: { flex: 1 },
  brandLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center', shadowColor: colors.purple, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 9, elevation: 5 },
  brandMarkInverse: { backgroundColor: '#FFFFFF20', borderWidth: 1, borderColor: '#FFFFFF45', shadowOpacity: 0 },
  brandMarkText: { color: colors.white, fontSize: 21, fontWeight: '800' },
  brandMarkTextInverse: { color: colors.white },
  brandName: { flexShrink: 1, color: colors.ink, fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  brandSub: { color: colors.soft, fontSize: 12, letterSpacing: 0.6 },
  authHero: { marginTop: 25, marginBottom: 19 },
  eyebrow: { color: colors.purple, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  heroTitle: { marginTop: 12, color: colors.ink, fontSize: 31, lineHeight: 38, fontWeight: '800', letterSpacing: -1.4 },
  heroEm: { color: colors.purple, fontWeight: '500' },
  heroCopy: { maxWidth: 310, marginTop: 10, color: colors.muted, fontSize: 16, lineHeight: 21 },
  authCard: { padding: 18, borderRadius: 19, borderWidth: 1, borderColor: '#FFFFFF', backgroundColor: colors.white, shadowColor: colors.navy, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.07, shadowRadius: 22, elevation: 4 },
  sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 4 },
  fieldLabel: { marginTop: 18, marginBottom: 7, color: colors.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.9 },
  input: { paddingVertical: 8, minHeight: 47, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: '#85899D', backgroundColor: colors.white, color: colors.ink, fontSize: 16 },
  authFoot: { marginTop: 15, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line },
  authFootText: { color: colors.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' },
  socialDivider: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 17, marginBottom: 10 },
  socialRule: { height: 1, flex: 1, backgroundColor: colors.line },
  socialDividerText: { flexShrink: 1, color: colors.soft, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  socialButtons: { gap: 7 },
  socialButton: { paddingVertical: 8, minHeight: 44, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: '#85899D', backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  socialMark: { textAlign: 'center', color: colors.navy, fontSize: 14, fontWeight: '800' },
  googleMark: { color: '#4285F4' },
  microsoftMark: { color: '#1683D8', fontSize: 15 },
  appleMark: { color: colors.navy, fontSize: 12 },
  socialButtonText: { flexShrink: 1, color: colors.muted, fontSize: 12, fontWeight: '700' },
  companySSOButton: { paddingVertical: 8, minHeight: 44, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: '#7362C8', backgroundColor: colors.lavender, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  companySSOMark: { color: colors.purple, fontSize: 16, fontWeight: '800' },
  companySSOText: { flexShrink: 1, color: colors.purpleDark, fontSize: 12, fontWeight: '700' },
  privacyNote: { marginTop: 22, color: colors.soft, fontSize: 12, textAlign: 'center' },
  legalLinks: { flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 10, paddingBottom: 12 },
  legalLink: { paddingVertical: 14, color: colors.muted, fontSize: 12, textDecorationLine: 'underline' },
  legalDivider: { color: colors.soft, fontSize: 12 },
  primaryButton: { paddingVertical: 8, minHeight: 47, marginTop: 18, paddingHorizontal: 16, borderRadius: 11, backgroundColor: colors.purple, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: colors.purple, shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.19, shadowRadius: 12, elevation: 3 },
  primaryButtonCompact: { paddingVertical: 8, minHeight: 44, marginTop: 0, paddingHorizontal: 14, borderRadius: 9, shadowOpacity: 0 },
  primaryButtonText: { flexShrink: 1, color: colors.white, fontSize: 16, fontWeight: '700' },
  disabledButton: { opacity: 0.62 },
  secondaryButton: { paddingVertical: 8, minHeight: 44, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: '#85899D', backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { flexShrink: 1, color: colors.muted, fontSize: 12, fontWeight: '700' },
  inlineMessage: { marginTop: 13, padding: 11, borderRadius: 10, borderWidth: 1 },
  inlineError: { borderColor: '#F0CED3', backgroundColor: colors.redBg },
  inlineSuccess: { borderColor: '#C8E8DA', backgroundColor: colors.greenBg },
  inlineMessageText: { fontSize: 12, lineHeight: 20 },
  inlineErrorText: { color: colors.red },
  inlineSuccessText: { color: colors.green },
  adminHero: { paddingTop: 13, paddingHorizontal: 20, paddingBottom: 22, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, backgroundColor: colors.navy },
  employeeHero: { paddingTop: 13, paddingHorizontal: 20, paddingBottom: 24, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, backgroundColor: colors.navy },
  topline: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topTitleGroup: { minWidth: 126, flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 },
  topTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  topTitleLight: { color: colors.white },
  topSubtitle: { marginTop: 2, color: colors.muted, fontSize: 12 },
  topSubtitleLight: { color: '#C9C9D9' },
  adminCompany: { flex: 1, marginLeft: 10, color: '#D3D2E4', fontSize: 12, fontWeight: '600' },
  signOutButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 11, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  signOutLight: { borderColor: '#FFFFFF33', backgroundColor: '#FFFFFF12' },
  signOutText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  signOutTextLight: { color: colors.white },
  eyebrowLight: { marginTop: 27, color: '#A79CF0', fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  adminTitle: { marginTop: 10, color: colors.white, fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.8 },
  heroEmLight: { color: '#B6ABFF', fontWeight: '500' },
  adminHeroCopy: { maxWidth: 340, marginTop: 6, color: '#C5C6D6', fontSize: 13, lineHeight: 20 },
  refreshChip: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 15, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: '#FFFFFF12' },
  refreshChipText: { color: '#E8E7F6', fontSize: 12, fontWeight: '600' },
  statGrid: { flexWrap: 'wrap', flexDirection: 'row', gap: 8, marginTop: -9, paddingHorizontal: 14 },
  statCard: { minWidth: 104, flex: 1, minHeight: 111, padding: 11, borderRadius: 13, borderWidth: 1, borderColor: '#ECEBF2', backgroundColor: colors.white },
  statAccent: { width: 23, height: 5, marginBottom: 9, borderRadius: 5, backgroundColor: '#DCD7FF' },
  statAccentAmber: { backgroundColor: '#FFE0A9' },
  statAccentGreen: { backgroundColor: '#BCE8D4' },
  statLabel: { color: colors.soft, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  statValue: { marginTop: 4, color: colors.ink, fontSize: 23, fontWeight: '800' },
  statFoot: { marginTop: 1, color: colors.muted, fontSize: 12 },
  sectionHeader: { gap: 8, marginTop: 24, marginBottom: 11, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginHorizontal: 18, marginBottom: 10 },
  filterChip: { maxWidth: '100%', paddingVertical: 8, minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: '#85899D', backgroundColor: colors.white },
  filterChipActive: { borderWidth: 2, borderColor: '#7362C8', backgroundColor: colors.lavender },
  filterChipText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  filterChipTextActive: { color: colors.purpleDark },
  requestCard: { marginHorizontal: 14, marginBottom: 9, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  requestTop: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatar: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.purple, fontSize: 12, fontWeight: '800' },
  requestPerson: { minWidth: 126, flex: 1 },
  personName: { flexShrink: 1, color: colors.ink, fontSize: 13, fontWeight: '700' },
  personMeta: { marginTop: 3, color: colors.muted, fontSize: 12 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, backgroundColor: '#EEF0F4' },
  statusPending: { backgroundColor: colors.amberBg },
  statusApproved: { backgroundColor: colors.greenBg },
  statusDeclined: { backgroundColor: colors.redBg },
  statusText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  statusPendingText: { color: colors.amber },
  statusApprovedText: { color: colors.green },
  statusDeclinedText: { color: colors.red },
  requestType: { marginTop: 12, color: colors.purpleDark, fontSize: 12, fontWeight: '700' },
  requestDates: { marginTop: 5, color: colors.muted, fontSize: 12 },
  requestNotes: { marginTop: 9, padding: 9, borderRadius: 8, backgroundColor: colors.canvas, color: colors.muted, fontSize: 12, lineHeight: 20 },
  reviewNote: { marginTop: 8, color: colors.purpleDark, fontSize: 12 },
  actionRow: { flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 14 },
  personCard: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  personInfo: { flex: 1 },
  personDays: { alignItems: 'flex-end' },
  personDaysValue: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  personDaysCaption: { marginTop: 2, color: colors.soft, fontSize: 12 },
  emptyCard: { marginHorizontal: 14, padding: 22, alignItems: 'center', borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  emptyIcon: { color: colors.green, fontSize: 18, fontWeight: '700' },
  emptyTitle: { marginTop: 6, color: colors.ink, fontSize: 13, fontWeight: '700' },
  emptyDetail: { maxWidth: 260, marginTop: 5, color: colors.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' },
  footerNote: { marginTop: 22, color: colors.soft, fontSize: 12, textAlign: 'center' },
  employeeSummary: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 16, marginTop: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#EEEAFB', backgroundColor: colors.white },
  summaryLabel: { color: colors.soft, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  summaryValue: { marginTop: 5, color: colors.ink, fontSize: 21, fontWeight: '800' },
  summaryExpected: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  summaryIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lavender },
  summaryIconText: { color: colors.purple, fontSize: 16, fontWeight: '800' },
  formCard: { marginHorizontal: 14, marginTop: 14, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  dateRow: { flexWrap: 'wrap', flexDirection: 'row', gap: 8 },
  dateField: { minWidth: 126, paddingVertical: 8, flex: 1, minHeight: 57, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: '#85899D', backgroundColor: '#FCFCFE' },
  dateLabel: { color: colors.soft, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  dateValue: { marginTop: 5, color: colors.ink, fontSize: 12, fontWeight: '700' },
  segmentRow: { flexWrap: 'wrap', flexDirection: 'row', gap: 8, marginTop: 2, marginBottom: 8 },
  segmentButton: { minWidth: 126, paddingVertical: 8, flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: '#85899D', backgroundColor: colors.white },
  segmentButtonSelected: { borderWidth: 2, borderColor: '#7362C8', backgroundColor: colors.lavender },
  segmentText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  segmentTextSelected: { color: colors.purpleDark },
  notesInput: { minHeight: 82, paddingTop: 11, lineHeight: 20 },
  helperText: { marginTop: 10, color: colors.soft, fontSize: 12, textAlign: 'center' },
  refreshLink: { color: colors.purple, fontSize: 12, fontWeight: '700' },
  employeeRequestCard: { marginHorizontal: 14, marginBottom: 8, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  requestCardTop: { flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  accessScreen: { width: '100%', maxWidth: 540, alignSelf: 'center', flexGrow: 1, justifyContent: 'center', paddingHorizontal: 26, gap: 13 },
  accessCopy: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  accessEmail: { color: colors.purpleDark, fontSize: 12, fontWeight: '700' },
  loadingScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 13 },
});
