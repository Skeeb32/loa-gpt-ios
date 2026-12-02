import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

type DocumentKind = 'terms' | 'privacy';

const documents: Record<DocumentKind, { title: string; intro: string; sections: { heading: string; body: string }[] }> = {
  terms: {
    title: 'Terms of Service',
    intro: 'Last updated December 2, 2026. These terms describe use of the LOA GPT mobile app for employee leave requests and HR leave administration.',
    sections: [
      { heading: '1. The service', body: 'LOA GPT provides an interface for employees to submit time-off requests and for authorized HR users to review requests and view leave information connected to their organization. The app uses the organization account and data configured for your employer.' },
      { heading: '2. Your account and access', body: 'Use only an account assigned or authorized for you. Keep your sign-in credentials private and tell your organization administrator if you believe someone has accessed your account without permission. Your access depends on your organization’s account setup and role permissions.' },
      { heading: '3. Requests and employer decisions', body: 'Submitting a request does not approve it or guarantee that leave will be granted. A request remains pending until an authorized HR user or employer process records a decision. Your employer is responsible for its leave policies, eligibility determinations, scheduling decisions, and employment records.' },
      { heading: '4. Accurate and appropriate information', body: 'Provide accurate information needed to process a leave request. Optional notes may be visible to authorized HR users in your organization. Do not include medical diagnoses or other sensitive details unless your employer specifically asks you to provide them through an appropriate process.' },
      { heading: '5. Acceptable use', body: 'Do not attempt to access another person’s records, interfere with the service, bypass access controls, or use the app unlawfully. We may suspend access where needed to protect the service, users, or organization data.' },
      { heading: '6. Availability and changes', body: 'Features may change, and access may be interrupted for maintenance, security, or changes to your organization’s configuration. The app is a workflow tool and does not provide legal, medical, benefits, or employment advice.' },
      { heading: '7. Organization records', body: 'Your employer controls its employee and leave records and may retain them under its policies or applicable law. Ask your HR administrator about correcting or removing an employment record or ending your organization access.' },
      { heading: '8. Contact', body: 'For account access, request status, or workplace record questions, contact your organization’s HR administrator. For app or service questions, use the LOA GPT support contact provided by your organization.' },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    intro: 'Last updated December 2, 2026. This policy explains the information the LOA GPT mobile app uses, why it is used, and how to ask about or request changes to it.',
    sections: [
      { heading: 'Information used by the app', body: 'When you sign in, Supabase Auth processes your work email and password and returns an authentication session. The app stores the session locally on your device using Expo SQLite so that you can remain signed in. The app reads the linked profile information needed for access, including your name, role, organization, and employee link.' },
      { heading: 'Employee and leave information', body: 'Depending on your role, the app may display employee names, employee numbers, departments, annual leave allowances, leave case dates and status, and leave request details. A request can include leave type, dates, full or partial day, optional notes, and the review status or note. HR views can include employee and organization leave information; employee views show the signed-in employee’s linked information and requests, subject to the organization’s Supabase access policies.' },
      { heading: 'How information is used', body: 'The app uses this information to authenticate users, connect accounts to the correct organization, display role-appropriate leave information, submit employee requests, and let authorized HR users record decisions. It is not used by this app for advertising or cross-app tracking.' },
      { heading: 'Who receives information', body: 'Information is sent to the Supabase project configured for the organization. It is available to the organization and its authorized HR users as permitted by that project’s access policies. Supabase processes data to provide its hosting, database, and authentication services under its own service terms and privacy documentation. The current mobile app code does not include advertising or analytics SDKs.' },
      { heading: 'Sensitive information', body: 'Leave requests and optional notes can reveal personal or health-related circumstances. Only provide details needed by your employer, and use your employer’s designated channel for medical certifications or other sensitive documents. Do not include a diagnosis in an optional note.' },
      { heading: 'Storage, retention, and deletion', body: 'The authentication session is stored on the device until you sign out or it expires. Organization records are stored in the organization’s Supabase project. The app operator does not set the employer’s employment-record retention schedule; your employer may need to retain records under its policies or legal obligations. To request access, correction, deletion, or removal of your account, contact your organization’s HR administrator through its usual support channel. HR may need to coordinate with the service operator to process an account request and explain any records that must be retained.' },
      { heading: 'Your choices', body: 'You can sign out in the app to end the local session. Your organization administrator can help with account access or profile corrections. To request deletion or removal of your account and associated information, contact your HR administrator; deleting an app from your device does not delete organization records.' },
      { heading: 'Security and changes', body: 'The app relies on Supabase authentication and the organization’s configured access policies. No internet service can guarantee absolute security. This policy may be updated when app behavior or data practices change; the updated date above will change when it is revised.' },
      { heading: 'Questions', body: 'For privacy requests, contact your organization’s HR administrator and ask them to route the request to the LOA GPT service operator using the support contact provided by your organization.' },
    ],
  },
};

export function LegalDocument({ kind }: { kind: DocumentKind }) {
  const document = documents[kind];
  return <SafeAreaView style={styles.safe}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} style={styles.backButton}>
        <Text style={styles.backText}>‹</Text>
      </Pressable>
      <Text style={styles.headerTitle}>{document.title}</Text>
      <View style={styles.backButton}/>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.brand}>LOA GPT  ·  LEAVE, ORGANIZED</Text>
      <Text style={styles.title}>{document.title}</Text>
      <Text style={styles.intro}>{document.intro}</Text>
      {document.sections.map(section => <View key={section.heading} style={styles.section}>
        <Text style={styles.heading}>{section.heading}</Text>
        <Text style={styles.body}>{section.body}</Text>
      </View>)}
      <Text style={styles.footer}>For workplace leave questions, contact your organization’s HR team.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F6FA' },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#E8E8EF', backgroundColor: '#FFFFFF' },
  backButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  backText: { color: '#6754D5', fontSize: 32, lineHeight: 34 },
  headerTitle: { color: '#20212B', fontSize: 15, fontWeight: '700' },
  content: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 42 },
  brand: { color: '#6754D5', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 14, color: '#20212B', fontSize: 29, fontWeight: '800', letterSpacing: -0.7 },
  intro: { marginTop: 12, color: '#777B8D', fontSize: 13, lineHeight: 20 },
  section: { marginTop: 22 },
  heading: { color: '#20212B', fontSize: 14, fontWeight: '700' },
  body: { marginTop: 7, color: '#626678', fontSize: 12, lineHeight: 19 },
  footer: { marginTop: 28, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E8E8EF', color: '#777B8D', fontSize: 11, lineHeight: 17 },
});
