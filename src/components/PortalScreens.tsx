import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import { supabase } from '../lib/supabase';

type Profile = { id: string; full_name: string; role: 'HR_ADMIN' | 'HR_SPECIALIST' | 'HR_VIEWER'; organization_id: string; employee_id: string | null };
type Employee = { id: string; full_name: string; employee_number: string; department: string | null; expected_annual_leave_days?: number | null; residence_state?: string | null; work_state?: string | null };
type LeaveCase = { id: string; employee_id: string; leave_type: string; status: string; start_date: string; current_return_date: string; actual_return_date: string | null; approved_leave_days: number | null; employee: Pick<Employee, 'full_name' | 'employee_number'> | null };
type LeaveRequest = { id: string; employee_id: string; leave_type: string; other_details: string | null; start_date: string; end_date: string; day_part: 'FULL_DAY' | 'MORNING' | 'AFTERNOON'; notes: string | null; status: string; created_at: string; review_note: string | null; employee: Pick<Employee, 'full_name' | 'employee_number' | 'department'> | null };
type MobileFmlaEntitlement = { id: string; period_start: string; period_end: string; eligibility_status: string; weekly_scheduled_hours: number; entitlement_hours: number };
type MobileFmlaBalance = { as_of_date: string; window_start: string; window_end: string; calculation_method: string; total_entitlement_hours: number; used_hours: number; planned_hours: number; remaining_hours: number };
type PortalData = { employee: Employee; companyName: string; requests: LeaveRequest[]; fmla: MobileFmlaEntitlement[]; fmlaBalances: Record<string, MobileFmlaBalance> };
type AdminData = { companyName: string; employees: Employee[]; cases: LeaveCase[]; requests: LeaveRequest[] };

const colors = {
  ink: '#20212B', muted: '#777B8D', soft: '#9A9DAC', line: '#E8E8EF', canvas: '#F6F6FA', white: '#FFFFFF',
  purple: '#6754D5', purpleDark: '#4E3BC0', lavender: '#F0EEFF', green: '#218568', greenBg: '#E9F6EF', amber: '#A96D17', amberBg: '#FFF4E3', red: '#B94E5C', redBg: '#FFF0F2', navy: '#20223A',
};
const leaveTypes = ['Vacation', 'Sick Leave', 'Personal Day', 'Unpaid Leave', 'Personal Medical Leave — FMLA', 'Parental Bonding Leave — FMLA', 'Family Medical Leave — FMLA', 'Military Qualifying Leave — FMLA', 'CFRA Leave — California', 'Pregnancy Disability Leave (PDL) — California', 'Other'];
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromISO = (value: string) => new Date(`${value}T12:00:00`);
const prettyDate = (value: string, year = true) => fromISO(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
const startOfToday = () => { const date = new Date(); date.setHours(12, 0, 0, 0); return date; };

export function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState('');
  const [error, setError] = useState('');

  async function submit() {
    if (!email.trim() || !password) { setError('Enter your work email and password.'); return; }
    setBusy(true); setError('');
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (authError) setError(authError.message.includes('Email not confirmed') ? 'Confirm your work email first, then sign in. If no email arrived, contact your administrator.' : 'We could not sign you in. Check your email and password.');
    else if (data.session) setPassword('');
    setBusy(false);
  }

  async function finishBrowserAuth(url: string, providerName: string) {
    const redirectTo = Linking.createURL('auth/callback');
    const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
    if (result.type === 'success' && result.url) {
      const callback = new URL(result.url);
      const query = callback.searchParams;
      const fragment = new URLSearchParams(callback.hash.slice(1));
      const providerError = query.get('error_description') ?? fragment.get('error_description') ?? query.get('error');
      if (providerError) throw new Error(providerError);
      const code = query.get('code') ?? fragment.get('code');
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;
      } else {
        const accessToken = fragment.get('access_token');
        const refreshToken = fragment.get('refresh_token');
        if (!accessToken || !refreshToken) throw new Error(`${providerName} sign-in returned an incomplete session.`);
        const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (sessionError) throw sessionError;
      }
    } else if (result.type === 'cancel' || result.type === 'dismiss') {
      return;
    } else {
      throw new Error(`${providerName} sign-in did not return to LOA GPT. Check the Supabase redirect URL settings.`);
    }
  }

  async function signInWithProvider(provider: 'google' | 'azure' | 'apple') {
    const providerName = provider === 'azure' ? 'Microsoft' : provider[0].toUpperCase() + provider.slice(1);
    const redirectTo = Linking.createURL('auth/callback');
    setError(''); setAuthBusy(provider); setBusy(true);
    try {
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true, ...(provider === 'azure' ? { scopes: 'email' } : {}) },
      });
      if (oauthError) throw oauthError;
      if (!data.url) throw new Error(`${providerName} sign-in could not be started.`);
      await finishBrowserAuth(data.url, providerName);
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : `Could not sign in with ${providerName}.`);
    } finally { setBusy(false); setAuthBusy(''); }
  }

  async function signInWithCompanySSO() {
    const normalizedEmail = email.trim().toLowerCase();
    const domain = normalizedEmail.split('@')[1];
    if (!normalizedEmail.includes('@') || !domain || !domain.includes('.')) {
      setError('Enter your company work email first so we can find its SSO provider.'); return;
    }
    const redirectTo = Linking.createURL('auth/callback');
    setError(''); setAuthBusy('sso'); setBusy(true);
    try {
      const { data, error: ssoError } = await supabase.auth.signInWithSSO({ domain, options: { redirectTo, skipBrowserRedirect: true } });
      if (ssoError) throw ssoError;
      if (!data.url) throw new Error(`No company SSO provider is configured for ${domain}. Ask your HR administrator to set up SSO.`);
      await finishBrowserAuth(data.url, 'Company SSO');
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Could not start company SSO.');
    } finally { setBusy(false); setAuthBusy(''); }
  }

  return <SafeAreaView style={styles.safe}>
    <StatusBar style="dark"/>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.authKeyboard}>
    <ScrollView contentContainerStyle={styles.authLayout} keyboardShouldPersistTaps="handled">
      <View style={styles.brandLine}><BrandMark/><Text style={styles.brandName}>LOA GPT<Text style={styles.brandSub}>  ·  LEAVE, ORGANIZED</Text></Text></View>
      <View style={styles.authHero}><Text style={styles.eyebrow}>SECURE EMPLOYEE & HR ACCESS</Text><Text style={styles.heroTitle}>Time away,<Text style={styles.heroEm}> with clarity.</Text></Text><Text style={styles.heroCopy}>Sign in to request time off or manage your organization’s leave.</Text></View>
      <View style={styles.authCard}>
        <Text style={styles.sectionTitle}>Welcome back</Text><Text style={styles.muted}>Use your company-linked account.</Text>
        <Text style={styles.fieldLabel}>Work email</Text><TextInput style={styles.input} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="you@company.com" placeholderTextColor={colors.soft} returnKeyType="next"/>
        <Text style={styles.fieldLabel}>Password</Text><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="Your password" placeholderTextColor={colors.soft} onSubmitEditing={submit} returnKeyType="go"/>
        {error ? <InlineMessage tone="error" text={error}/> : null}
        <PrimaryButton title={busy ? 'Signing in…' : 'Sign in'} onPress={submit} disabled={busy} loading={busy}/>
        <View style={styles.socialDivider}><View style={styles.socialRule}/><Text style={styles.socialDividerText}>OR CONTINUE WITH</Text><View style={styles.socialRule}/></View>
        <View style={styles.socialButtons}>
          <SocialButton mark="G" label="Continue with Google" onPress={() => void signInWithProvider('google')} disabled={busy} loading={authBusy === 'google'} />
          <SocialButton mark="▦" label="Continue with Microsoft" onPress={() => void signInWithProvider('azure')} disabled={busy} loading={authBusy === 'azure'} />
          <SocialButton mark="●" label="Continue with Apple" onPress={() => void signInWithProvider('apple')} disabled={busy} loading={authBusy === 'apple'} />
          <Pressable style={[styles.companySSOButton, busy && styles.disabledButton]} onPress={() => void signInWithCompanySSO()} disabled={busy}>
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

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setIssue('');
    const [companyResult, employeesResult, casesResult, requestsResult] = await Promise.all([
      supabase.from('organizations').select('name').eq('id', profile.organization_id).single(),
      supabase.from('employees').select('id,full_name,employee_number,department,expected_annual_leave_days').eq('active', true).order('full_name'),
      supabase.from('leave_cases').select('id,employee_id,leave_type,status,start_date,current_return_date,actual_return_date,approved_leave_days,employee:employees(full_name,employee_number)').order('current_return_date'),
      supabase.from('leave_requests').select('id,employee_id,leave_type,other_details,start_date,end_date,day_part,notes,status,created_at,review_note,employee:employees(full_name,employee_number,department)').order('created_at', { ascending: false }),
    ]);
    if (companyResult.error || employeesResult.error || casesResult.error || requestsResult.error) {
      setIssue('The HR workspace data could not be loaded. Check that all Supabase migrations are applied and try again.');
    } else {
      setData({
        companyName: companyResult.data.name,
        employees: (employeesResult.data ?? []) as Employee[],
        cases: (casesResult.data ?? []) as unknown as LeaveCase[],
        requests: (requestsResult.data ?? []) as unknown as LeaveRequest[],
      });
    }
    setLoading(false); setRefreshing(false);
  }, [profile.organization_id]);

  useEffect(() => { void Promise.resolve().then(() => refresh()); }, [refresh]);

  async function review(request: LeaveRequest, decision: 'APPROVED' | 'DECLINED', note: string | null = null) {
    if (!canReview) { Alert.alert('View only', 'Your role can view requests but cannot approve or decline them.'); return; }
    const { error } = await supabase.rpc('review_leave_request', { p_request_id: request.id, p_decision: decision, p_review_note: note });
    if (error) { Alert.alert('Could not update request', error.message); return; }
    Alert.alert(decision === 'APPROVED' ? 'Request approved' : 'Request declined', decision === 'APPROVED' ? 'A leave case has been added to the HR tracker.' : 'The employee will see the updated request status.');
    await refresh(true);
  }

  function decline(request: LeaveRequest) {
    Alert.prompt('Decline request', 'Add a short note for the employee.', note => {
      if (!note?.trim()) { Alert.alert('Add a note', 'A note is required when declining a request.'); return; }
      void review(request, 'DECLINED', note.trim());
    }, 'plain-text');
  }

  const pending = data?.requests.filter(request => request.status === 'SUBMITTED') ?? [];
  const visible = filter === 'PENDING' ? pending : data?.requests ?? [];
  const active = data?.cases.filter(item => !item.actual_return_date && item.status !== 'CLOSED') ?? [];

  if (loading) return <LoadingScreen label="Loading the HR dashboard…"/>;
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/>
    <ScrollView contentContainerStyle={styles.pageContent} refreshControl={undefined}>
      <View style={styles.adminHero}>
        <View style={styles.topline}><BrandMark inverse/><Text style={styles.adminCompany}>{data?.companyName ?? 'HR workspace'}</Text><Pressable onPress={onSignOut} style={styles.signOutButton}><Text style={styles.signOutText}>Sign out</Text></Pressable></View>
        <Text style={styles.eyebrowLight}>HR ADMIN WORKSPACE</Text><Text style={styles.adminTitle}>Good morning, {profile.full_name.split(' ')[0]}.</Text><Text style={styles.adminHeroCopy}>Leave activity and employee requests, together.</Text>
        <Pressable onPress={() => void refresh(true)} style={styles.refreshChip}><Text style={styles.refreshChipText}>{refreshing ? 'Refreshing…' : '↻ Refresh workspace'}</Text></Pressable>
      </View>
      <View style={styles.statGrid}>
        <StatCard label="ACTIVE CASES" value={String(active.length)} accent="lavender" foot="Currently away"/>
        <StatCard label="AWAITING REVIEW" value={String(pending.length)} accent="amber" foot="Employee requests"/>
        <StatCard label="EMPLOYEES" value={String(data?.employees.length ?? 0)} accent="green" foot="Active profiles"/>
      </View>
      {issue ? <InlineMessage tone="error" text={issue}/> : null}
      <View style={styles.sectionHeader}><View><Text style={styles.sectionTitle}>Employee requests</Text><Text style={styles.muted}>Submissions are tied to this organization.</Text></View></View>
      <View style={styles.filterRow}><FilterChip label="Awaiting review" active={filter === 'PENDING'} onPress={() => setFilter('PENDING')}/><FilterChip label="All requests" active={filter === 'ALL'} onPress={() => setFilter('ALL')}/></View>
      {visible.length ? visible.map(request => <RequestCard key={request.id} request={request} canReview={canReview} onApprove={() => void review(request, 'APPROVED')} onDecline={() => decline(request)}/>) : <EmptyCard title={filter === 'PENDING' ? 'No requests waiting' : 'No requests yet'} detail="New employee submissions will appear here."/>}
      <View style={styles.sectionHeader}><View><Text style={styles.sectionTitle}>Employee directory</Text><Text style={styles.muted}>{data?.employees.length ?? 0} active profiles in this company</Text></View></View>
      {data?.employees.length ? data.employees.map(employee => {
        const employeeDays = (data.cases ?? []).filter(item => item.employee_id === employee.id && item.start_date.slice(0, 4) === String(new Date().getFullYear())).reduce((sum, item) => sum + Number(item.approved_leave_days ?? 0), 0);
        return <View key={employee.id} style={styles.personCard}><Avatar name={employee.full_name}/><View style={styles.personInfo}><Text style={styles.personName}>{employee.full_name}</Text><Text style={styles.personMeta}>{employee.department ?? 'Department not set'} · {employee.employee_number}</Text></View><View style={styles.personDays}><Text style={styles.personDaysValue}>{employeeDays}/{employee.expected_annual_leave_days ?? '—'}</Text><Text style={styles.personDaysCaption}>days · annual</Text></View></View>;
      }) : <EmptyCard title="No employees added" detail="Add employee profiles in the HR web portal before employees sign in."/>}
      <Text style={styles.footerNote}>Organization-scoped access · Powered by Supabase Auth</Text>
    </ScrollView>
  </SafeAreaView>;
}

export function EmployeePortal({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState('');
  const [sent, setSent] = useState(false);
  const [type, setType] = useState('');
  const [otherType, setOtherType] = useState('');
  const [startDate, setStartDate] = useState(startOfToday());
  const [endDate, setEndDate] = useState(startOfToday());
  const [dayPart, setDayPart] = useState<'FULL_DAY' | 'MORNING' | 'AFTERNOON'>('FULL_DAY');
  const [notes, setNotes] = useState('');
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);

  const refresh = useCallback(async () => {
    const [employeeResult, companyResult, requestsResult, fmlaResult] = await Promise.all([
      supabase.from('employees').select('id,full_name,employee_number,department,expected_annual_leave_days,residence_state,work_state').eq('id', profile.employee_id!).eq('active', true).single(),
      supabase.from('organizations').select('name').eq('id', profile.organization_id).single(),
      supabase.from('leave_requests').select('id,employee_id,leave_type,other_details,start_date,end_date,day_part,notes,status,created_at,review_note,employee:employees(full_name,employee_number,department)').eq('employee_id', profile.employee_id!).order('created_at', { ascending: false }),
      supabase.from('fmla_entitlements').select('id,period_start,period_end,eligibility_status,weekly_scheduled_hours,entitlement_hours').eq('employee_id', profile.employee_id!).order('period_start', { ascending: false }),
    ]);
    if (employeeResult.error || companyResult.error || requestsResult.error || fmlaResult.error) setIssue('Could not load your company profile or requests. Pull down to refresh or contact HR.');
    else {
      const periods = (fmlaResult.data ?? []) as MobileFmlaEntitlement[];
      const balances = await Promise.all(periods.map(async period => {
        const { data, error } = await supabase.rpc('calculate_fmla_balance', { p_entitlement_id: period.id });
        const rows = Array.isArray(data) ? data as MobileFmlaBalance[] : [];
        return { id: period.id, balance: rows[0], error };
      }));
      if (balances.some(result => result.error)) setIssue('Your profile loaded, but the FMLA balance could not be calculated. Please contact HR.');
      setData({ employee: employeeResult.data as Employee, companyName: companyResult.data.name, requests: (requestsResult.data ?? []) as unknown as LeaveRequest[], fmla: periods, fmlaBalances: Object.fromEntries(balances.filter(result => result.balance).map(result => [result.id, result.balance!])) });
    }
    setLoading(false);
  }, [profile.employee_id, profile.organization_id]);

  useEffect(() => { void Promise.resolve().then(() => refresh()); }, [refresh]);

  async function submit() {
    if (!data) return;
    if (!type) { setIssue('Choose a request type.'); return; }
    if (type === 'Other' && !otherType.trim()) { setIssue('Describe the request type.'); return; }
    if (iso(endDate) < iso(startDate)) { setIssue('The last day away must be on or after the first day.'); return; }
    if (dayPart !== 'FULL_DAY' && iso(startDate) !== iso(endDate)) { setIssue('A partial-day request must be for one day.'); return; }
    setSaving(true); setIssue(''); setSent(false);
    const { data: result, error } = await supabase.rpc('submit_time_off_request', {
      p_leave_type: type,
      p_other_details: type === 'Other' ? otherType.trim() : null,
      p_start_date: iso(startDate),
      p_end_date: iso(endDate),
      p_day_part: dayPart,
      p_notes: notes.trim() || null,
      p_idempotency_key: randomUUID(),
    });
    if (error) setIssue(error.message || 'Your request could not be submitted. Try again.');
    else {
      const record = Array.isArray(result) ? result[0] : result;
      const saved: LeaveRequest = { id: record.request_id, employee_id: data.employee.id, leave_type: type, other_details: type === 'Other' ? otherType.trim() : null, start_date: iso(startDate), end_date: iso(endDate), day_part: dayPart, notes: notes.trim() || null, status: record.request_status ?? 'SUBMITTED', created_at: new Date().toISOString(), review_note: null, employee: null };
      setData(current => current ? { ...current, requests: [saved, ...current.requests.filter(item => item.id !== saved.id)] } : current);
      setSent(true); setType(''); setOtherType(''); setNotes(''); setDayPart('FULL_DAY');
    }
    setSaving(false);
  }

  function changeDate(event: DateTimePickerEvent, selected?: Date) {
    const target = picker; setPicker(null);
    if (event.type !== 'set' || !selected || !target) return;
    if (target === 'start') { setStartDate(selected); if (selected > endDate) setEndDate(selected); }
    else { setEndDate(selected); }
  }

  if (loading) return <LoadingScreen label="Loading your employee portal…"/>;
  if (!data) return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.pageContent}><TopBar title="Employee portal" subtitle={profile.full_name} onSignOut={onSignOut}/>{issue ? <InlineMessage tone="error" text={issue}/> : null}<PrimaryButton title="Try again" onPress={() => { setLoading(true); void refresh(); }}/></ScrollView></SafeAreaView>;

  const currentYear = new Date().getFullYear();
  const yearDays = data.requests.filter(request => request.status === 'APPROVED' && request.start_date.slice(0, 4) === String(currentYear)).reduce((sum, request) => sum + (request.day_part === 'FULL_DAY' ? Math.floor((fromISO(request.end_date).getTime() - fromISO(request.start_date).getTime()) / 86_400_000) + 1 : 0.5), 0);

  return <SafeAreaView style={styles.safe}><StatusBar style="light"/>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <View style={styles.employeeHero}><TopBar title="LOA GPT" subtitle={data.companyName} onSignOut={onSignOut} light/><Text style={styles.eyebrowLight}>EMPLOYEE SELF-SERVICE</Text><Text style={styles.adminTitle}>Your time,<Text style={styles.heroEmLight}> your way.</Text></Text><Text style={styles.adminHeroCopy}>Send a time-off request to your HR team and track its status here.</Text></View>
      <View style={styles.employeeSummary}><View><Text style={styles.summaryLabel}>{currentYear} APPROVED DAYS</Text><Text style={styles.summaryValue}>{yearDays}<Text style={styles.summaryExpected}> / {data.employee.expected_annual_leave_days ?? '—'} expected</Text></Text><Text style={styles.summaryExpected}>Residence: {data.employee.residence_state ?? 'Not set'} · Work: {data.employee.work_state ?? 'Not set'}</Text></View><View style={styles.summaryIcon}><Text style={styles.summaryIconText}>↗</Text></View></View>
      {data.fmla.map(period => {
        const balance = data.fmlaBalances[period.id];
        const status = period.eligibility_status === 'ELIGIBLE' ? 'HR reviewed as eligible' : period.eligibility_status === 'NOT_ELIGIBLE' ? 'HR reviewed as not eligible' : 'Pending HR review';
        return <View key={period.id} style={styles.employeeSummary}><View><Text style={styles.summaryLabel}>FMLA HOURS · {status.toUpperCase()}</Text><Text style={styles.summaryValue}>{period.eligibility_status === 'ELIGIBLE' && balance ? Number(balance.remaining_hours).toLocaleString() : '—'}<Text style={styles.summaryExpected}>{period.eligibility_status === 'ELIGIBLE' && balance ? ' hours left' : ' balance unavailable'}</Text></Text><Text style={styles.summaryExpected}>{balance ? `${Number(balance.used_hours).toLocaleString()} used · ${Number(balance.planned_hours).toLocaleString()} planned of ${Number(balance.total_entitlement_hours).toLocaleString()} · as of ${prettyDate(balance.as_of_date)}` : 'Ask HR to refresh the balance.'}</Text></View><View style={styles.summaryIcon}><Text style={styles.summaryIconText}>◷</Text></View></View>;
      })}
      <View style={styles.formCard}>
        <View style={styles.sectionHeader}><View><Text style={styles.sectionTitle}>Request time off</Text><Text style={styles.muted}>Your request is not approved until HR reviews it.</Text></View></View>
        {sent ? <InlineMessage tone="success" text="Request sent to HR. It is awaiting review and has not been approved yet."/> : null}
        {issue ? <InlineMessage tone="error" text={issue}/> : null}
        <Text style={styles.fieldLabel}>REQUEST TYPE</Text><View style={styles.chipWrap}>{leaveTypes.map(item => <FilterChip key={item} label={item} active={type === item} onPress={() => { setType(item); setIssue(''); }}/>)}</View>
        {type === 'Other' ? <><Text style={styles.fieldLabel}>DESCRIBE THE REQUEST</Text><TextInput value={otherType} onChangeText={setOtherType} style={styles.input} placeholder="Request type" placeholderTextColor={colors.soft}/></> : null}
        <Text style={styles.fieldLabel}>DATES AWAY</Text><View style={styles.dateRow}><DateField label="FIRST DAY" value={startDate} onPress={() => setPicker('start')}/><DateField label="LAST DAY" value={endDate} onPress={() => setPicker('end')}/></View>
        {picker ? <DateTimePicker value={picker === 'start' ? startDate : endDate} mode="date" display="default" minimumDate={picker === 'start' ? undefined : startDate} onChange={changeDate}/> : null}
        <Text style={styles.fieldLabel}>DURATION</Text><View style={styles.segmentRow}><SegmentButton title="Full day" selected={dayPart === 'FULL_DAY'} onPress={() => setDayPart('FULL_DAY')}/><SegmentButton title="Partial day" selected={dayPart !== 'FULL_DAY'} onPress={() => setDayPart('MORNING')}/></View>
        {dayPart !== 'FULL_DAY' ? <View style={styles.segmentRow}><SegmentButton title="Morning" selected={dayPart === 'MORNING'} onPress={() => setDayPart('MORNING')}/><SegmentButton title="Afternoon" selected={dayPart === 'AFTERNOON'} onPress={() => setDayPart('AFTERNOON')}/></View> : null}
        <Text style={styles.fieldLabel}>NOTES · OPTIONAL</Text><TextInput value={notes} onChangeText={setNotes} style={[styles.input, styles.notesInput]} multiline maxLength={2000} placeholder="Share scheduling details. Please don't include diagnoses or unnecessary medical details." placeholderTextColor={colors.soft} textAlignVertical="top"/>
        <PrimaryButton title={saving ? 'Sending request…' : 'Submit request'} onPress={() => void submit()} disabled={saving} loading={saving}/>
        <Text style={styles.helperText}>Only your organization’s authorized HR team can review your request.</Text>
      </View>
      <View style={styles.sectionHeader}><View><Text style={styles.sectionTitle}>Your requests</Text><Text style={styles.muted}>Status updates from HR appear here.</Text></View><Pressable onPress={() => void refresh()}><Text style={styles.refreshLink}>Refresh</Text></Pressable></View>
      {data.requests.length ? data.requests.map(request => <EmployeeRequestCard key={request.id} request={request}/>) : <EmptyCard title="No requests yet" detail="Submitted time off requests will show up here."/>}
      <Text style={styles.footerNote}>Requests stay pending until HR confirms a decision.</Text>
    </ScrollView>
  </SafeAreaView>;
}

function RequestCard({ request, canReview, onApprove, onDecline }: { request: LeaveRequest; canReview: boolean; onApprove: () => void; onDecline: () => void }) {
  return <View style={styles.requestCard}><View style={styles.requestTop}><Avatar name={request.employee?.full_name ?? 'Employee'}/><View style={styles.requestPerson}><Text style={styles.personName}>{request.employee?.full_name ?? 'Employee'}</Text><Text style={styles.personMeta}>{request.employee?.employee_number ?? 'Company employee'}</Text></View><StatusPill status={request.status}/></View>
    <Text style={styles.requestType}>{request.leave_type}{request.other_details ? ` · ${request.other_details}` : ''}</Text><Text style={styles.requestDates}>{prettyDate(request.start_date)} – {prettyDate(request.end_date)} · {request.day_part === 'FULL_DAY' ? 'Full day' : request.day_part === 'MORNING' ? 'Morning' : 'Afternoon'}</Text>
    {request.notes ? <Text style={styles.requestNotes}>{request.notes}</Text> : null}{request.review_note ? <Text style={styles.reviewNote}>HR note: {request.review_note}</Text> : null}
    {canReview && request.status === 'SUBMITTED' ? <View style={styles.actionRow}><SecondaryButton title="Decline" onPress={onDecline}/><PrimaryButton title="Approve" onPress={onApprove} compact/></View> : null}
  </View>;
}

function EmployeeRequestCard({ request }: { request: LeaveRequest }) {
  return <View style={styles.employeeRequestCard}><View style={styles.requestCardTop}><Text style={styles.personName}>{request.leave_type}{request.other_details ? ` · ${request.other_details}` : ''}</Text><StatusPill status={request.status}/></View><Text style={styles.requestDates}>{prettyDate(request.start_date)} – {prettyDate(request.end_date)} · {request.day_part === 'FULL_DAY' ? 'Full day' : request.day_part === 'MORNING' ? 'Morning' : 'Afternoon'}</Text>{request.review_note ? <Text style={styles.reviewNote}>HR note: {request.review_note}</Text> : null}</View>;
}

function TopBar({ title, subtitle, onSignOut, light = false }: { title: string; subtitle: string; onSignOut: () => void; light?: boolean }) {
  return <View style={styles.topline}><View style={styles.topTitleGroup}><BrandMark inverse={light}/><View><Text style={[styles.topTitle, light && styles.topTitleLight]}>{title}</Text><Text style={[styles.topSubtitle, light && styles.topSubtitleLight]}>{subtitle}</Text></View></View><Pressable onPress={onSignOut} style={[styles.signOutButton, light && styles.signOutLight]}><Text style={[styles.signOutText, light && styles.signOutTextLight]}>Sign out</Text></Pressable></View>;
}

function BrandMark({ inverse = false }: { inverse?: boolean }) {
  return <View style={[styles.brandMark, inverse && styles.brandMarkInverse]}><Text style={[styles.brandMarkText, inverse && styles.brandMarkTextInverse]}>L</Text></View>;
}

function DateField({ label, value, onPress }: { label: string; value: Date; onPress: () => void }) {
  return <Pressable style={styles.dateField} onPress={onPress}><Text style={styles.dateLabel}>{label}</Text><Text style={styles.dateValue}>{value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</Text></Pressable>;
}

function StatCard({ label, value, foot, accent }: { label: string; value: string; foot: string; accent: 'lavender' | 'amber' | 'green' }) {
  return <View style={styles.statCard}><View style={[styles.statAccent, accent === 'amber' && styles.statAccentAmber, accent === 'green' && styles.statAccentGreen]}/><Text style={styles.statLabel}>{label}</Text><Text style={styles.statValue}>{value}</Text><Text style={styles.statFoot}>{foot}</Text></View>;
}

function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <View style={styles.avatar}><Text style={styles.avatarText}>{initials || 'E'}</Text></View>;
}

function StatusPill({ status }: { status: string }) {
  const pending = status === 'SUBMITTED';
  const approved = status === 'APPROVED';
  return <View style={[styles.statusPill, pending && styles.statusPending, approved && styles.statusApproved, status === 'DECLINED' && styles.statusDeclined]}><Text style={[styles.statusText, pending && styles.statusPendingText, approved && styles.statusApprovedText, status === 'DECLINED' && styles.statusDeclinedText]}>{pending ? 'Awaiting review' : status[0] + status.slice(1).toLowerCase()}</Text></View>;
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.filterChip, active && styles.filterChipActive]}><Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text></Pressable>;
}

function SegmentButton({ title, selected, onPress }: { title: string; selected: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.segmentButton, selected && styles.segmentButtonSelected]}><Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{title}</Text></Pressable>;
}

function PrimaryButton({ title, onPress, disabled = false, loading = false, compact = false }: { title: string; onPress: () => void; disabled?: boolean; loading?: boolean; compact?: boolean }) {
  return <Pressable onPress={onPress} disabled={disabled} style={[styles.primaryButton, compact && styles.primaryButtonCompact, disabled && styles.disabledButton]}>{loading ? <ActivityIndicator color={colors.white} size="small"/> : null}<Text style={styles.primaryButtonText}>{title}</Text></Pressable>;
}

function SocialButton({ mark, label, onPress, disabled, loading }: { mark: string; label: string; onPress: () => void; disabled: boolean; loading: boolean }) {
  return <Pressable onPress={onPress} disabled={disabled} style={[styles.socialButton, disabled && styles.disabledButton]}>
    {loading ? <ActivityIndicator color={colors.purple} size="small"/> : <Text style={[styles.socialMark, mark === 'G' && styles.googleMark, mark === '▦' && styles.microsoftMark, mark === '●' && styles.appleMark]}>{mark}</Text>}
    <Text style={styles.socialButtonText}>{label}</Text>
  </Pressable>;
}

function SecondaryButton({ title, onPress }: { title: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>{title}</Text></Pressable>;
}

function InlineMessage({ tone, text }: { tone: 'error' | 'success'; text: string }) {
  return <View style={[styles.inlineMessage, tone === 'success' ? styles.inlineSuccess : styles.inlineError]}><Text style={[styles.inlineMessageText, tone === 'success' ? styles.inlineSuccessText : styles.inlineErrorText]}>{text}</Text></View>;
}

function EmptyCard({ title, detail }: { title: string; detail: string }) {
  return <View style={styles.emptyCard}><Text style={styles.emptyIcon}>✓</Text><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyDetail}>{detail}</Text></View>;
}

export function LoadingScreen({ label }: { label: string }) {
  return <SafeAreaView style={styles.safe}><View style={styles.loadingScreen}><ActivityIndicator color={colors.purple} size="large"/><Text style={styles.muted}>{label}</Text></View></SafeAreaView>;
}

export function ConfigurationScreen() {
  return <SafeAreaView style={styles.safe}><View style={styles.accessScreen}><BrandMark/><Text style={styles.sectionTitle}>Connect the mobile app</Text><Text style={styles.accessCopy}>Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env.local, then restart Expo.</Text></View></SafeAreaView>;
}

export function AccessScreen({ email, message, onRetry, onSignOut }: { email: string; message: string; onRetry: () => void; onSignOut: () => void }) {
  return <SafeAreaView style={styles.safe}><View style={styles.accessScreen}><BrandMark/><Text style={styles.eyebrow}>ACCOUNT ACCESS</Text><Text style={styles.sectionTitle}>Company link needed</Text><Text style={styles.accessCopy}>{message}</Text><Text style={styles.accessEmail}>{email}</Text><PrimaryButton title="Check access again" onPress={onRetry}/><SecondaryButton title="Sign out" onPress={onSignOut}/></View></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  pageContent: { paddingBottom: 30 },
  authLayout: { flex: 1, justifyContent: 'center', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 20 },
  authKeyboard: { flex: 1 },
  brandLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center', shadowColor: colors.purple, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 9, elevation: 5 },
  brandMarkInverse: { backgroundColor: '#FFFFFF20', borderWidth: 1, borderColor: '#FFFFFF45', shadowOpacity: 0 },
  brandMarkText: { color: colors.white, fontSize: 21, fontWeight: '800' },
  brandMarkTextInverse: { color: colors.white },
  brandName: { color: colors.ink, fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  brandSub: { color: colors.soft, fontSize: 8, letterSpacing: 0.6 },
  authHero: { marginTop: 42, marginBottom: 25 },
  eyebrow: { color: colors.purple, fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  heroTitle: { marginTop: 12, color: colors.ink, fontSize: 38, lineHeight: 43, fontWeight: '800', letterSpacing: -1.4 },
  heroEm: { color: colors.purple, fontWeight: '500' },
  heroCopy: { maxWidth: 310, marginTop: 10, color: colors.muted, fontSize: 14, lineHeight: 21 },
  authCard: { padding: 19, borderRadius: 19, borderWidth: 1, borderColor: '#FFFFFF', backgroundColor: '#FFFFFFE8', shadowColor: colors.navy, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.07, shadowRadius: 22, elevation: 4 },
  sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  muted: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  fieldLabel: { marginTop: 18, marginBottom: 7, color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.9 },
  input: { minHeight: 47, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, color: colors.ink, fontSize: 14 },
  authFoot: { marginTop: 15, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line },
  authFootText: { color: colors.muted, fontSize: 10, lineHeight: 16, textAlign: 'center' },
  socialDivider: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 17, marginBottom: 10 },
  socialRule: { height: 1, flex: 1, backgroundColor: colors.line },
  socialDividerText: { color: colors.soft, fontSize: 7, fontWeight: '800', letterSpacing: 1 },
  socialButtons: { gap: 7 },
  socialButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  socialMark: { width: 16, textAlign: 'center', color: colors.navy, fontSize: 12, fontWeight: '800' },
  googleMark: { color: '#4285F4' },
  microsoftMark: { color: '#1683D8', fontSize: 13 },
  appleMark: { color: colors.navy, fontSize: 9 },
  socialButtonText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  companySSOButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: '#D8D2FF', backgroundColor: colors.lavender, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  companySSOMark: { color: colors.purple, fontSize: 14, fontWeight: '800' },
  companySSOText: { color: colors.purpleDark, fontSize: 10, fontWeight: '700' },
  privacyNote: { marginTop: 22, color: colors.soft, fontSize: 9, textAlign: 'center' },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 10, paddingBottom: 12 },
  legalLink: { color: colors.muted, fontSize: 10, textDecorationLine: 'underline' },
  legalDivider: { color: colors.soft, fontSize: 10 },
  primaryButton: { minHeight: 47, marginTop: 18, paddingHorizontal: 16, borderRadius: 11, backgroundColor: colors.purple, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: colors.purple, shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.19, shadowRadius: 12, elevation: 3 },
  primaryButtonCompact: { minHeight: 36, marginTop: 0, paddingHorizontal: 14, borderRadius: 9, shadowOpacity: 0 },
  primaryButtonText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  disabledButton: { opacity: 0.62 },
  secondaryButton: { minHeight: 40, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  inlineMessage: { marginTop: 13, padding: 11, borderRadius: 10, borderWidth: 1 },
  inlineError: { borderColor: '#F0CED3', backgroundColor: colors.redBg },
  inlineSuccess: { borderColor: '#C8E8DA', backgroundColor: colors.greenBg },
  inlineMessageText: { fontSize: 10, lineHeight: 15 },
  inlineErrorText: { color: colors.red },
  inlineSuccessText: { color: colors.green },
  adminHero: { paddingTop: 13, paddingHorizontal: 20, paddingBottom: 22, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, backgroundColor: colors.navy },
  employeeHero: { paddingTop: 13, paddingHorizontal: 20, paddingBottom: 24, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, backgroundColor: colors.navy },
  topline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 },
  topTitle: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  topTitleLight: { color: colors.white },
  topSubtitle: { marginTop: 2, color: colors.muted, fontSize: 8 },
  topSubtitleLight: { color: '#C9C9D9' },
  adminCompany: { flex: 1, marginLeft: 10, color: '#D3D2E4', fontSize: 10, fontWeight: '600' },
  signOutButton: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  signOutLight: { borderColor: '#FFFFFF33', backgroundColor: '#FFFFFF12' },
  signOutText: { color: colors.muted, fontSize: 9, fontWeight: '700' },
  signOutTextLight: { color: colors.white },
  eyebrowLight: { marginTop: 27, color: '#A79CF0', fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  adminTitle: { marginTop: 10, color: colors.white, fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.8 },
  heroEmLight: { color: '#B6ABFF', fontWeight: '500' },
  adminHeroCopy: { maxWidth: 340, marginTop: 6, color: '#C5C6D6', fontSize: 11, lineHeight: 17 },
  refreshChip: { alignSelf: 'flex-start', marginTop: 15, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: '#FFFFFF12' },
  refreshChipText: { color: '#E8E7F6', fontSize: 9, fontWeight: '600' },
  statGrid: { flexDirection: 'row', gap: 8, marginTop: -9, paddingHorizontal: 14 },
  statCard: { flex: 1, minHeight: 111, padding: 11, borderRadius: 13, borderWidth: 1, borderColor: '#ECEBF2', backgroundColor: colors.white },
  statAccent: { width: 23, height: 5, marginBottom: 9, borderRadius: 5, backgroundColor: '#DCD7FF' },
  statAccentAmber: { backgroundColor: '#FFE0A9' },
  statAccentGreen: { backgroundColor: '#BCE8D4' },
  statLabel: { color: colors.soft, fontSize: 7, fontWeight: '800', letterSpacing: 0.5 },
  statValue: { marginTop: 4, color: colors.ink, fontSize: 23, fontWeight: '800' },
  statFoot: { marginTop: 1, color: colors.muted, fontSize: 8 },
  sectionHeader: { marginTop: 24, marginBottom: 11, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginHorizontal: 18, marginBottom: 10 },
  filterChip: { minHeight: 31, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  filterChipActive: { borderColor: '#D8D2FF', backgroundColor: colors.lavender },
  filterChipText: { color: colors.muted, fontSize: 8, fontWeight: '600' },
  filterChipTextActive: { color: colors.purpleDark },
  requestCard: { marginHorizontal: 14, marginBottom: 9, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatar: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.purple, fontSize: 10, fontWeight: '800' },
  requestPerson: { flex: 1 },
  personName: { color: colors.ink, fontSize: 11, fontWeight: '700' },
  personMeta: { marginTop: 3, color: colors.muted, fontSize: 8 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, backgroundColor: '#EEF0F4' },
  statusPending: { backgroundColor: colors.amberBg },
  statusApproved: { backgroundColor: colors.greenBg },
  statusDeclined: { backgroundColor: colors.redBg },
  statusText: { color: colors.muted, fontSize: 7, fontWeight: '700' },
  statusPendingText: { color: colors.amber },
  statusApprovedText: { color: colors.green },
  statusDeclinedText: { color: colors.red },
  requestType: { marginTop: 12, color: colors.purpleDark, fontSize: 10, fontWeight: '700' },
  requestDates: { marginTop: 5, color: colors.muted, fontSize: 9 },
  requestNotes: { marginTop: 9, padding: 9, borderRadius: 8, backgroundColor: colors.canvas, color: colors.muted, fontSize: 9, lineHeight: 14 },
  reviewNote: { marginTop: 8, color: colors.purpleDark, fontSize: 9 },
  actionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 14 },
  personCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  personInfo: { flex: 1 },
  personDays: { alignItems: 'flex-end' },
  personDaysValue: { color: colors.ink, fontSize: 11, fontWeight: '800' },
  personDaysCaption: { marginTop: 2, color: colors.soft, fontSize: 7 },
  emptyCard: { marginHorizontal: 14, padding: 22, alignItems: 'center', borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  emptyIcon: { color: colors.green, fontSize: 18, fontWeight: '700' },
  emptyTitle: { marginTop: 6, color: colors.ink, fontSize: 11, fontWeight: '700' },
  emptyDetail: { maxWidth: 260, marginTop: 5, color: colors.muted, fontSize: 9, lineHeight: 14, textAlign: 'center' },
  footerNote: { marginTop: 22, color: colors.soft, fontSize: 8, textAlign: 'center' },
  employeeSummary: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 16, marginTop: -9, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#EEEAFB', backgroundColor: colors.white },
  summaryLabel: { color: colors.soft, fontSize: 8, fontWeight: '800', letterSpacing: 0.6 },
  summaryValue: { marginTop: 5, color: colors.ink, fontSize: 21, fontWeight: '800' },
  summaryExpected: { color: colors.muted, fontSize: 9, fontWeight: '600' },
  summaryIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lavender },
  summaryIconText: { color: colors.purple, fontSize: 16, fontWeight: '800' },
  formCard: { marginHorizontal: 14, marginTop: 14, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  dateRow: { flexDirection: 'row', gap: 8 },
  dateField: { flex: 1, minHeight: 57, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: '#FCFCFE' },
  dateLabel: { color: colors.soft, fontSize: 7, fontWeight: '800', letterSpacing: 0.6 },
  dateValue: { marginTop: 5, color: colors.ink, fontSize: 10, fontWeight: '700' },
  segmentRow: { flexDirection: 'row', gap: 8, marginTop: 2, marginBottom: 8 },
  segmentButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  segmentButtonSelected: { borderColor: '#CFC8FF', backgroundColor: colors.lavender },
  segmentText: { color: colors.muted, fontSize: 9, fontWeight: '600' },
  segmentTextSelected: { color: colors.purpleDark },
  notesInput: { minHeight: 82, paddingTop: 11, lineHeight: 16 },
  helperText: { marginTop: 10, color: colors.soft, fontSize: 8, textAlign: 'center' },
  refreshLink: { color: colors.purple, fontSize: 9, fontWeight: '700' },
  employeeRequestCard: { marginHorizontal: 14, marginBottom: 8, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  requestCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  accessScreen: { flex: 1, justifyContent: 'center', paddingHorizontal: 26, gap: 13 },
  accessCopy: { color: colors.muted, fontSize: 11, lineHeight: 17 },
  accessEmail: { color: colors.purpleDark, fontSize: 10, fontWeight: '700' },
  loadingScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 13 },
});
