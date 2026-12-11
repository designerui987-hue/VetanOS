# VetanOS HRMS — Firebase Authentication, HR Provisioning & Security Foundation (Task 03 / 03.1 / 03.2)

This document describes the Firebase Email & Password Authentication policy, HR-provisioned account workflow, Cloud Functions backend, Cloud Firestore user profile schema, Live vs. Demo Preview isolation, and manual deployment steps for VetanOS HRMS.

> **Scope note (Phase 1 Foundation Only):** Firebase Email & Password Authentication, `/users/{firebaseUid}` tenant identity validation, and HR-only account provisioning are implemented. Core HRMS business modules (Employees, Attendance, Leave, and India Payroll) are **not** yet migrated to Firestore and remain intentionally locked (`allow read, write: if false`) in `firestore.rules`. When signed in via Live Firebase Authentication, VetanOS displays **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** and never loads or displays seeded local demo data. Do **not** treat VetanOS as production-ready yet.

---

## 1. Provisioned Firebase Project & Named Firestore Database

Provisioned via the native Google AI Studio Firebase integration flow (`firebase-applet-config.json`):

| Setting | Provisioned Value |
| --- | --- |
| **Firebase Project ID** | `gen-lang-client-0179727947` |
| **Auth Domain** | `gen-lang-client-0179727947.firebaseapp.com` |
| **Firestore Database ID** | `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` |
| **Client SDK Initialization** | `src/lib/firebase.ts` (`getFirestore(app, firebaseConfig.firestoreDatabaseId)`) |
| **Admin SDK Initialization** | `functions/src/index.ts` (`getFirestore(app, FIRESTORE_DATABASE_ID)`) |
| **Cloud Functions Region** | `us-central1` (`firebase.json` + `src/lib/firebase.ts`) |

Both the web client SDK and the Cloud Functions Admin SDK target the **exact same named Firestore database** (`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`). No service-account JSON credentials or private keys are committed to this repository.

---

## 2. Firebase Console Authentication Configuration (Required Manual Checklist)

VetanOS enforces an **HR-provisioned Email & Password authentication policy**. Google Sign-In is completely removed from the application and must be disabled in Firebase Console.

Open **Firebase Console** for project **`gen-lang-client-0179727947`** and complete these checks:

1. **Enable Email/Password Sign-In**
   - Go to **Authentication → Sign-in method**.
   - Enable **Email/Password** (leave "Email link (passwordless sign-in)" disabled unless explicitly adopted later).
2. **Disable Google Sign-In**
   - Go to **Authentication → Sign-in method → Google**.
   - Turn **Google** **OFF** and save.
3. **Verify Email Templates (Verification & Password Reset)**
   - Go to **Authentication → Templates**.
   - Review the **Email address verification** and **Password reset** templates so employees recognize VetanOS emails from your organization.
4. **Verify Authorized Domains**
   - Go to **Authentication → Settings → Authorized domains**.
   - Ensure your preview/runtime origin(s) (`localhost`, `*.run.app`, or your AI Studio preview domain) are authorized.
5. **Select the Named Firestore Database**
   - Go to **Firestore Database**.
   - Always select **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`** (not `(default)`).

---

## 3. HRMS User Profile Schema (`users/{firebaseUid}`)

Every real VetanOS user must have a provisioned document at:

`users/{firebaseUid}` inside database `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`

### Required Fields (Strict Exact Key Set — No Extra Fields, Never Passwords)

| Field | Firestore Type | Constraints |
| --- | --- | --- |
| `uid` | `string` | Must exactly equal the document ID (`firebaseUid`), `^[a-zA-Z0-9_-]+$`, max 128 chars |
| `email` | `string` | Company email address (`3–254` chars). Stored lowercase and compared using `email.trim().toLowerCase()`. |
| `displayName` | `string` | Employee full name (`1–120` chars) |
| `tenantId` | `string` | Tenant identifier (e.g., `meridian-cloud`, `apex-fintech`, or organization slug), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `employeeId` | `string` | Linked employee ID (e.g., `emp-101`), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `role` | `string` | One of `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| `status` | `string` | One of `ACTIVE`, `INACTIVE`, `SUSPENDED` (only `ACTIVE` with `emailVerified === true` may enter the workspace) |
| `createdAt` | **`timestamp`** | **Actual Firestore Timestamp only** (`serverTimestamp()` / Admin `FieldValue.serverTimestamp()`). Plain ISO strings are rejected. |
| `updatedAt` | **`timestamp`** | **Actual Firestore Timestamp only** (`serverTimestamp()` / Admin `FieldValue.serverTimestamp()`). Plain ISO strings are rejected. |

> **Security invariant:** Plaintext or hashed passwords are **never** stored in Firestore, browser storage, or server logs. Firebase Authentication handles credential hashing and storage exclusively.

### Role Assignment & Management Hierarchy (Strictly Tenant-Scoped)

Enforced in **both** `functions/src/provisioningCore.ts` (Admin SDK Cloud Function) and `/firestore.rules`:

| Caller Role (Must be `ACTIVE` + Verified Email) | Assignable / Manageable Roles (Same `tenantId` Only) |
| --- | --- |
| **`SUPER_ADMIN`** *(Tenant Super Admin)* | `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| **`TENANT_ADMIN`** | `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| **`HR_ADMIN`** | `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` | **None** — cannot provision or manage accounts |

Cross-tenant provisioning, reads, listings, and updates are rejected for **all** roles including `SUPER_ADMIN`.

---

## 4. Bootstrapping the First HR / Tenant Super Admin Account

Public self-registration and automatic admin creation are disabled. Because no HR admin exists on a brand-new tenant yet, bootstrap the **first** administrator once via Firebase Console:

1. Open **Firebase Console → Authentication → Users** for project **`gen-lang-client-0179727947`**.
2. Click **Add user**, enter the initial administrator's company email and a strong initial password, and save.
3. Copy the newly generated **User UID**.
4. Open **Firebase Console → Firestore Database**, switch to database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`**, and open (or start) collection **`users`**.
5. Click **Add document**, set **Document ID** to `<admin-firebase-uid>`, and add the 9 required fields with exact Firestore types:

| Field name | Type dropdown in Firebase Console | Example value |
| --- | --- | --- |
| `uid` | `string` | `<admin-firebase-uid>` |
| `email` | `string` | `admin@meridiancloud.in` (lowercase, matching the Auth email) |
| `displayName` | `string` | `Aarav Kulkarni` |
| `tenantId` | `string` | `meridian-cloud` |
| `employeeId` | `string` | `emp-101` |
| `role` | `string` | `SUPER_ADMIN` (or `TENANT_ADMIN` / `HR_ADMIN`) |
| `status` | `string` | `ACTIVE` |
| `createdAt` | **`timestamp`** | Select **Date** and **Time** via the Firebase Console timestamp picker |
| `updatedAt` | **`timestamp`** | Select **Date** and **Time** via the Firebase Console timestamp picker |

> **Important:** Use the native **`timestamp`** type (not `string`) for `createdAt` and `updatedAt`.

6. Open VetanOS (`#/login`) and sign in with that company email and password.
7. Because VetanOS requires **verified email addresses** (`emailVerified === true`) before entering the live workspace, click **Send Verification Email** on the verification screen, click the link in your inbox, and then click **I've Verified — Check Status**.
8. Once inside the live workspace, open the **HR Account Provisioning** tab to create subsequent tenant employees via the trusted `provisionEmployeeAccount` Cloud Function (after deploying Functions below).

---

## 5. Manual Deployment Instructions (Not Auto-Deployed)

Per Task 03.2 security controls, **neither `firestore.rules` nor Cloud Functions are automatically deployed**. Review and deploy them manually when ready.

### Prerequisites
- Firebase CLI installed (`npm install -g firebase-tools` or `npx firebase-tools`) and authenticated (`firebase login`).
- Active Firebase project selected:
  ```bash
  firebase use gen-lang-client-0179727947
  ```
- **Billing / Upgrade Note for Cloud Functions:** Deploying Firebase Cloud Functions (Gen 2 / Cloud Run) requires the Firebase project to be on the **Blaze (pay-as-you-go)** plan. If `gen-lang-client-0179727947` is still on an AI Studio Starter Tier, upgrade the project in Google Cloud Console / Firebase Console before running `firebase deploy --only functions`.

### Step A — Deploy Updated Firestore Security Rules
`firebase.json` is explicitly configured for the named database `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`:

```bash
firebase deploy --only firestore:rules
```

Alternatively, copy `/firestore.rules` into **Firebase Console → Firestore Database → `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` → Rules** and click **Publish**.

### Step B — Build & Deploy the `provisionEmployeeAccount` Cloud Function
```bash
npm --prefix functions ci
npm --prefix functions run lint
npm --prefix functions run build
firebase deploy --only functions
```

After deployment, verify `provisionEmployeeAccount` appears in **Firebase Console → Functions** in region `us-central1` with runtime `Node.js 22`.

---

## 6. Rules Verification Lifecycle: Committed vs. Emulator-Tested vs. Published

Track all three stages independently:

1. **Committed to GitHub:** `/firestore.rules`, `/firebase.json`, and `/functions/src/*` are checked into source control. Committing does **not** deploy to Firebase.
2. **Tested in the Firestore Rules Emulator:**
   - Automated rules tests live in `tests/firestore.rules.test.ts` (`@firebase/rules-unit-testing`).
   - Run locally (requires Node.js 24 and Java 21):
     ```bash
     npm run test:rules:emulator
     ```
   - Runs automatically on every push/PR to `main` in `.github/workflows/ci.yml`.
3. **Published & Verified in Firebase Console Rules Playground:**
   - Open **Firebase Console → Firestore Database → `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` → Rules → Rules Playground** and confirm:
     - Unauthenticated `get` on `/users/<uid>` → Denied.
     - Authenticated `EMPLOYEE` `get` on own `/users/<uid>` → Allowed.
     - Authenticated `EMPLOYEE` `get` on another user `/users/<otherUid>` → Denied.
     - Authenticated `HR_ADMIN` `create` for `EMPLOYEE` in same tenant → Allowed.
     - Authenticated `HR_ADMIN` `create` for `HR_ADMIN` / `TENANT_ADMIN` / `SUPER_ADMIN` → Denied.
     - Authenticated `TENANT_ADMIN` `create` for `HR_ADMIN` in same tenant → Allowed.
     - Authenticated `TENANT_ADMIN` `create` for `TENANT_ADMIN` / `SUPER_ADMIN` → Denied.
     - Authenticated `SUPER_ADMIN` `get`/`create`/`update` across a different `tenantId` → Denied.
     - Authenticated `SUPER_ADMIN` `delete` on `/users/<uid>` or read/write on `/employees/*` or `/payroll/*` → Denied.

---

## 7. Live Authentication vs. Demo Preview Isolation

- **Auth-Ready Gate:** Demo Preview cannot be entered while `authReady === false` (initial Firebase session restoration) and cannot override an active Firebase session (`firebaseUser !== null`).
- **Live Authenticated Mode:** Requires `emailVerified === true` and an `ACTIVE` `/users/{uid}` Firestore profile. Never reads from or writes to Demo Preview `localStorage` keys (`vetanos_demo_preview_hrms_v1`, `vetanos_demo_preview_session_v1`), never loads seeded sample employees or payroll figures, and displays **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** alongside authorized HR Account Provisioning and Account Security controls.
- **Demo Preview Mode:** Available only after `authReady === true` when signed out. Uses dedicated local sample storage, displays an explicit top banner, and never queries Firestore or impersonates a real Firebase identity.
