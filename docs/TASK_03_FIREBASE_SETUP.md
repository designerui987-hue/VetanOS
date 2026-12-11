# VetanOS HRMS — Task 03 / 03.1 Firebase Authentication & Security Foundation

This document describes the Firebase Authentication, Cloud Firestore user profile schema, Live vs. Demo Preview isolation, and Firestore Security Rules verification setup for VetanOS HRMS.

> **Scope note (Phase 1 Foundation Only):** Firebase Authentication and the `/users/{firebaseUid}` identity gate are implemented. Core HRMS business modules (Employees, Attendance, Leave, and India Payroll) are **not** yet migrated to Firestore and remain intentionally locked (`allow read, write: if false`) in `firestore.rules`. When signed in via Live Firebase Authentication, VetanOS displays **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** and never loads or displays seeded local demo data. Do **not** treat VetanOS as production-ready yet.

---

## 1. Provisioned Firebase Project & Database

Provisioned via the native Google AI Studio Firebase integration flow (`firebase-applet-config.json`):

| Setting | Provisioned Value |
| --- | --- |
| **Firebase Project ID** | `gen-lang-client-0179727947` |
| **Auth Domain** | `gen-lang-client-0179727947.firebaseapp.com` |
| **Firestore Database ID** | `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` |
| **Client SDK Initialization** | `src/lib/firebase.ts` (`getFirestore(app, firebaseConfig.firestoreDatabaseId)`) |

No service-account JSON credentials or private keys are committed to this repository.

---

## 2. Firebase Console Authentication Setup

Before testing Google Sign-In in the browser, verify these settings in **Firebase Console** for project **`gen-lang-client-0179727947`**:

1. **Enable Google Sign-In**
   - Go to **Authentication → Sign-in method**.
   - Confirm **Google** is enabled with a valid project support email.
2. **Verify Authorized Domains**
   - Go to **Authentication → Settings → Authorized domains**.
   - Ensure your runtime preview origin(s) (e.g., `localhost`, `*.run.app`, or your AI Studio preview domain) are listed.
3. **Select the Named Firestore Database**
   - Go to **Firestore Database**.
   - Always select **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`** (not `(default)`).

---

## 3. HRMS User Profile Schema (`users/{firebaseUid}`)

Every real VetanOS user must have a provisioned document at:

`users/{firebaseUid}` inside database `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`

### Required Fields (Strict Exact Key Set — No Extra Fields)

| Field | Firestore Type | Constraints |
| --- | --- | --- |
| `uid` | `string` | Must exactly equal the document ID (`firebaseUid`), `^[a-zA-Z0-9_-]+$`, max 128 chars |
| `email` | `string` | Work email address (`3–254` chars). Compared against Firebase Auth email using `email.trim().toLowerCase()`. |
| `displayName` | `string` | Employee display name (`1–120` chars) |
| `tenantId` | `string` | Tenant identifier (e.g., `meridian-cloud`, `apex-fintech`, or an organization slug), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `employeeId` | `string` | Linked employee ID (e.g., `emp-101`), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `role` | `string` | One of `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| `status` | `string` | One of `ACTIVE`, `INACTIVE`, `SUSPENDED` (only `ACTIVE` may enter the workspace) |
| `createdAt` | **`timestamp`** | **Actual Firestore Timestamp only** (`serverTimestamp()` on client writes). Plain ISO date strings are **rejected** by both `firestore.rules` and `userProfileService.ts`. |
| `updatedAt` | **`timestamp`** | **Actual Firestore Timestamp only** (`serverTimestamp()` on client writes). Plain ISO date strings are **rejected** by both `firestore.rules` and `userProfileService.ts`. |

### `SUPER_ADMIN` Role Scope (Tenant-Scoped in Phase 1)

- In Phase 1, **`SUPER_ADMIN` (Tenant Super Admin)** is **strictly tenant-scoped** to its own `tenantId`.
- A `SUPER_ADMIN` can provision and manage users (including other `SUPER_ADMIN` profiles) **only inside their own tenant** and **cannot** read, list, create, or update users in any other tenant.
- Cross-tenant platform administration is intentionally deferred until a dedicated, non-self-modifiable server-side authorization model is implemented.

---

## 4. Provisioning the First Test User (Using Firestore `timestamp` Fields)

Public self-registration and automatic admin creation are disabled.

1. Open VetanOS (`#/login`) and click **Continue with Google** using your test Google account.
2. VetanOS will block workspace entry because no profile exists yet and will display your **Signed-in Google email** and **Firebase UID** (with a **Copy** button).
3. Copy your **Firebase UID**.
4. Open **Firebase Console → Firestore Database**, switch to database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`**, and open (or start) collection **`users`**.
5. Click **Add document**, set **Document ID** to `<your-firebase-uid>`, and add each of the 9 fields with its **exact Firestore data type**:

| Field name | Type dropdown in Firebase Console | Example value |
| --- | --- | --- |
| `uid` | `string` | `<your-firebase-uid>` |
| `email` | `string` | `your.name@company.com` (must match your signed-in Google email) |
| `displayName` | `string` | `Your Name` |
| `tenantId` | `string` | `meridian-cloud` |
| `employeeId` | `string` | `emp-101` |
| `role` | `string` | `SUPER_ADMIN` (or `HR_ADMIN`, `EMPLOYEE`, etc.) |
| `status` | `string` | `ACTIVE` |
| `createdAt` | **`timestamp`** | Select **Date** and **Time** via the Firebase Console timestamp picker |
| `updatedAt` | **`timestamp`** | Select **Date** and **Time** via the Firebase Console timestamp picker |

> **Important:** Do **not** choose `string` and paste an ISO date string like `"2026-12-11T09:00:00Z"` for `createdAt` or `updatedAt`. Both `firestore.rules` (`data.createdAt is timestamp`) and `src/services/userProfileService.ts` enforce native Firestore `Timestamp` fields and will reject plain text strings.

6. Click **Save**, return to VetanOS, and click **Check Access Again**. VetanOS will verify your profile and display **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** with your verified tenant and role.

---

## 5. Rules Lifecycle: Committed vs. Emulator-Tested vs. Published

Do not confuse a committed `firestore.rules` file in GitHub with rules published to the live Firebase project. Track all three stages separately:

### Stage A — Rules Committed to GitHub
- Source of truth in version control: `/firestore.rules` (accompanied by `/firebase.json` and `/firebase-blueprint.json`).
- Committing `firestore.rules` to GitHub does **not** automatically publish it to Firebase.

### Stage B — Rules Tested in the Firestore Emulator
- Independent security rules unit tests live in `tests/firestore.rules.test.ts` using `@firebase/rules-unit-testing`.
- Run locally (requires Node.js 22 and Java 21):
  ```bash
  npm run test:rules:emulator
  ```
- Runs automatically on every push/PR to `main` via `.github/workflows/ci.yml` (`npx --yes firebase-tools emulators:exec --only firestore --project demo-vetanos-rules "npm run test:rules"`).
- Passing TypeScript checks or ordinary unit tests (`npm test`) does **not** verify `firestore.rules`; only the Firestore Rules Emulator test step verifies the actual rules engine behavior.

### Stage C — Rules Published to the Live Firebase Project
To publish or verify rules directly in **Firebase Console**:

1. Open **Firebase Console → Firestore Database** for project **`gen-lang-client-0179727947`**.
2. Select database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`** in the database dropdown.
3. Open the **Rules** tab.
4. Compare the published rules against `/firestore.rules` in GitHub; if publishing manually, paste the exact contents of `/firestore.rules` and click **Publish**.
5. Open the **Rules Playground** (Simulator) on that same **Rules** tab and verify:
   - **Unauthenticated `get` on `/users/<uid>`** → Denied.
   - **Authenticated `get` on own `/users/<uid>`** → Allowed.
   - **Authenticated `EMPLOYEE` `get` on another user `/users/<otherUid>`** → Denied.
   - **Authenticated `HR_ADMIN` `get` on another user in a different `tenantId`** → Denied.
   - **Authenticated `EMPLOYEE` `update` changing `role` or `status`** → Denied.
   - **Authenticated `SUPER_ADMIN` `delete` on `/users/<uid>`** → Denied.
   - **Authenticated `SUPER_ADMIN` `get` on `/employees/emp-1` or `/payroll/run-1`** → Denied.

---

## 6. Live Authentication vs. Demo Preview Isolation

- **Live Authenticated Mode:** Never reads from or writes to Demo Preview `localStorage` keys (`vetanos_demo_preview_hrms_v1`, `vetanos_demo_preview_session_v1`), never loads seeded sample employees or sample payroll figures, disables demo-only mutations and demo reset, and shows the explicit **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** state until Phase 2+ Firestore collections are migrated.
- **Demo Preview Mode:** Available only when explicitly launched while signed out. Uses dedicated local sample storage, displays an explicit top banner, and never queries Firestore or impersonates a real Firebase identity.
