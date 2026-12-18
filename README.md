<div align="center">

# LOA GPT for iOS

### Leave management that fits in your pocket.

An iPhone app for employees to request time away and for HR teams to review requests and follow leave activity, connected to the existing LOA GPT Supabase backend.

[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-4630EB?logo=expo&logoColor=white)](https://docs.expo.dev/versions/v58.0.0/)
[![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)](https://reactnative.dev/)
[![Supabase](https://img.shields.io/badge/Auth%20%26%20data-Supabase-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Platform](https://img.shields.io/badge/platform-iOS-lightgrey?logo=apple)](https://developer.apple.com/ios/)

**[Open the web project](https://github.com/Skeeb32/loa-gpt)** · **[Report an issue](https://github.com/Skeeb32/loa-gpt-ios/issues)**

</div>

---

## At a glance

LOA GPT is a mobile companion to the existing HR web portal. It uses Supabase Auth for sign-in, reads the signed-in user's company profile, and routes each person into the appropriate experience: employee self-service or HR administration.

| Employee | HR |
| --- | --- |
| Review company-linked leave information | Review the organization's leave requests |
| Submit a request for time off | Approve or decline requests with an optional note |
| Track request status | Review employee and leave case summaries |

Both experiences use the existing backend tables and RPC functions; this app does not create a second leave database.

## App flow

```mermaid
flowchart TD
    A[Open app] --> B[Supabase password, social, or company SSO sign-in]
    B --> C[Load company profile]
    C -->|Employee profile| D[Employee portal]
    C -->|HR profile| E[HR portal]
    D --> F[Submit request through submit_time_off_request]
    E --> G[Review request through review_leave_request]
    F --> H[(Existing Supabase project)]
    G --> H
```

## Technology

- **Expo SDK 58** and **React Native 0.88** with TypeScript
- **Expo Router** for app routes
- **Supabase Auth** and the existing `profiles`, `organizations`, `employees`, `leave_cases`, and `leave_requests` data
- Supabase OAuth sign-in for Google, Microsoft, and Apple, plus domain-based company SSO
- **Expo WebBrowser** authentication sessions with an app deep-link callback
- Supabase RPCs `submit_time_off_request` and `review_leave_request` for request submission and HR decisions
- **Expo SecureStore** backed by iOS Keychain and Android Keystore for persisted Supabase sessions. Existing sessions migrate from the previous SQLite-backed storage on first upgrade.
- **React Native Gesture Handler**, **Reanimated**, **Safe Area Context**, and the native date picker

## Get started

### Prerequisites

- macOS with Xcode and an iOS Simulator, or a registered iPhone for a device build
- Node.js 22.13 or later and npm
- CocoaPods for local native iOS builds
- Access to the existing LOA GPT Supabase project and its required schema/RPC migrations

### 1. Clone and install

```bash
git clone https://github.com/Skeeb32/loa-gpt-ios.git
cd loa-gpt-ios
npm install
```

### 2. Configure Supabase

Create a local environment file from the template:

```bash
cp .env.example .env.local
```

Set the existing project's URL and **publishable/anon client key** in `.env.local`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

These values are used by the client app. Never put a Supabase `service_role` key or other server secret in an `EXPO_PUBLIC_` variable.

### 3. Enable sign-in providers

In Supabase **Authentication → URL Configuration**, add this mobile callback URL to the allowed redirect URLs:

```text
loagpt://auth/callback
```

Enable and configure Google, Azure (Microsoft), and Apple under **Authentication → Sign In / Providers** if you want those buttons to work. Company SSO uses the work email's domain to discover a configured SAML SSO provider; register that domain and configure the identity provider in Supabase first. Provider credentials and SSO setup are managed by the organization and are not included in this repository.

### 4. Start the app

For Expo Go where supported:

```bash
npm start
```

For the native iOS app and simulator:

```bash
npx expo run:ios
```

To open the generated native project directly in Xcode, use `ios/LOAGPT.xcworkspace` (not the `.xcodeproj`, which does not include CocoaPods integration).

## Backend contract

The app expects the existing Supabase project to provide:

- An authenticated user profile in `profiles`, including `organization_id` and an optional `employee_id` used to route employees versus HR users.
- Company, employee, leave case, and leave request data available under the project's existing row-level security rules.
- `submit_time_off_request` to accept a request for the signed-in employee.
- `review_leave_request` to record an HR decision for a request.

Apply the web project's Supabase migrations and policies to the target project before using the app. Authentication and database permissions remain enforced by Supabase; the app does not bypass them.

## Quality checks

```bash
npm test
npm run lint
npm run typecheck
npx expo export --platform ios
```

## Repository layout

```text
src/
  app/                 Expo Router entry, employee, admin, and access screens
  components/          Shared sign-in and role-specific portal UI
  lib/                 Supabase client configuration
  providers/           Auth session and profile loading
ios/                   Xcode workspace and native iOS project
assets/                App icon, splash screen, and platform assets
```

## Security notes

- `.env.local` and other machine-local environment files are ignored by Git.
- Only the public Supabase client key belongs in the mobile app configuration.
- Database access is governed by Supabase Auth and row-level security policies in the connected project.
- Do not use production employee data in screenshots, sample content, or public issue reports.

## Contributing

Issues and pull requests are welcome. Please keep changes focused, avoid committing secrets or generated dependency folders, and run lint and type checking before opening a pull request. For backend schema or policy changes, coordinate with the main [LOA GPT repository](https://github.com/Skeeb32/loa-gpt).

---

<div align="center">

If this project is useful, **star the repository**, try it with your Supabase project, and share ideas through an issue or pull request.

</div>
