# VetanOS HRMS — Firebase Authentication, HR Provisioning & Security Foundation (Task 03 / 03.1 / 03.2 / 03.2.1)

This document describes the Firebase Email & Password Authentication policy, HR-provisioned account workflow, synchronized account activation/deactivation Cloud Functions, server-side administrator identity validation, fail-closed session revalidation, Cloud Firestore user profile schema, Live vs. Demo Preview isolation, and manual deployment steps for VetanOS HRMS.

> **Scope note (Phase 1 Foundation Only):** Firebase Email & Password Authentication, `/users/{firebaseUid}` tenant identity validation, HR-only account provisioning, and synchronized account activation/deactivation are implemented. Core HRMS business modules (Employees, Attendance, Leave, and India Payroll) are **not** yet migrated to Firestore and remain intentionally locked (`allow read, write: if false`) in `firestore.rules`. When signed in via Live Firebase Authentication, VetanOS displays **"Firebase Authentication Connected — Live HR Data Not Yet Connected"** and never loads or displays seeded local demo data. Do **not** treat VetanOS as production-ready yet.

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
| **Cloud Functions Runtime** | `Node.js 22` (`functions/package.json` + `firebase.json`) |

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

---

## 4. Trusted Cloud Functions & Account Lifecycle Synchronization

Both privileged account operations execute exclusively on Firebase Cloud Functions v2 (`region: 'us-central1'`) using the Firebase Admin SDK:

### 4.1 `provisionEmployeeAccount`
- Validates caller identity via `verifyAuthorizedAdminCaller`.
- Enforces strict tenant isolation and the role assignment hierarchy.
- Creates the Firebase Auth email/password user (setting `disabled: status !== 'ACTIVE'`) and writes `/users/{uid}` in the named Firestore database.
- If the Firestore write fails, automatically deletes the newly created Firebase Auth user to prevent orphaned Auth identities.
- Returns the initial password **once** to the authorized HR caller without writing it to Firestore or logs.

### 4.2 `updateEmployeeAccountStatus`
Synchronizes Firebase Authentication (`disabled`) and Firestore `/users/{uid}` (`status`) in a single trusted server-side workflow:

| Requested Status | Firestore `/users/{uid}.status` | Firebase Auth `disabled` | Refresh Token Revocation |
| --- | --- | --- | --- |
| **`ACTIVE`** | `ACTIVE` | `false` (enabled) | Not revoked |
| **`INACTIVE`** | `INACTIVE` | `true` (disabled) | Revoked (`revokeRefreshTokens`) |
| **`SUSPENDED`** | `SUSPENDED` | `true` (disabled) | Revoked (`revokeRefreshTokens`) |

**Authorization, Failure & Rollback Guarantees:**
- Caller identity is verified on the server: valid callable UID, verified `email_verified === true`, valid token email matching stored profile email after `trim().toLowerCase()`, matching stored UID, `ACTIVE` caller status, valid tenant ID, and authorized role.
- Never trusts client-supplied role, tenant, or identity claims.
- Validates the target account's existing `status` with `isValidAccountStatus()` before reading or modifying Firebase Authentication, rejecting malformed or unsupported existing statuses with `failed-precondition`.
- Enforces same-tenant isolation, blocks self-deactivation/self-status changes, and enforces the existing role hierarchy (blocking peer and higher-role management).
- **Client-side bypass prevention (`firestore.rules`):** Direct client SDK modifications to `/users/{uid}.status` are denied for **all** roles (`EMPLOYEE`, `HR_ADMIN`, `TENANT_ADMIN`, and `SUPER_ADMIN`). Only the server-side `updateEmployeeAccountStatus` Cloud Function (Firebase Admin SDK) may update `status`.
- **Failure handling & compensation:**
  - If reading or updating Firebase Authentication fails, Firestore is **not** modified and an error is returned.
  - If updating Firestore fails after Firebase Auth succeeds, the function automatically restores the employee's previous Firebase Auth `disabled` state and always returns an error (never reporting partial failure as success).
  - If automatic compensation also fails, a loud reconciliation error is returned.

### 4.3 Account Provisioning & Management Role Hierarchy (Strictly Tenant-Scoped)

Enforced in **both** `functions/src/provisioningCore.ts` and `/firestore.rules`:

| Caller Role (Must be `ACTIVE` + Verified Email) | Assignable / Manageable Target Roles (Same `tenantId` Only) |
| --- | --- |
| **`SUPER_ADMIN`** *(Tenant Super Admin)* | `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| **`TENANT_ADMIN`** | `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| **`HR_ADMIN`** | `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` | **None** — cannot provision or manage accounts |

Cross-tenant provisioning, reads, listings, and updates are rejected for **all** roles including `SUPER_ADMIN`.

---

## 5. Role-to-Module Permission Architecture (Future Prerequisite)

> **Architectural distinction:** The **account-provisioning role matrix** above governs **who may create or activate/deactivate user login accounts**. It is **not** the full HRMS business-module permission matrix.

Before migrating business collections (`employees`, `attendance`, `leaves`, `payroll`, `compensation`, `notifications`, `tenants`) in future tasks, a dedicated RBAC & module-permission model must explicitly separate fine-grained actions such as:

- View own profile
- View employee directory
- View team attendance
- Manage attendance
- Request leave
- Approve leave
- Run payroll (maker)
- Review payroll (checker)
- Administer employee accounts
- Export sensitive reports

Business collections remain **strictly deny-by-default** (`allow read, write: if false`) until that dedicated permission architecture and per-collection Firestore rules are designed and audited.

---

## 6. Fail-Closed Session Revalidation & Live/Demo Isolation

Because disabling a Firebase Authentication account does not immediately erase cached browser ID tokens already held by an open tab, VetanOS implements fail-closed session revalidation in `src/context/AuthContext.tsx`:

- **On session restoration (`onAuthStateChanged`):** Reloads Firebase Auth user state (`reload`) and re-fetches `/users/{uid}` before granting Live workspace access.
- **On tab return (`visibilitychange` / `focus`, throttled to 15s):** Silently revalidates Auth and Firestore status so deactivated or suspended users lose Live workspace access promptly without polling spam.
- **Before privileged HR actions (`provisionEmployeeAccount` / `updateEmployeeAccountStatus`):** Revalidates the administrator's own session client-side prior to calling the Cloud Function (which independently enforces full server-side verification).
- **Fail-closed guarantees:**
  - If Firebase Auth reload reports `auth/user-disabled`, `auth/user-token-expired`, or `auth/user-not-found`, the session is immediately cleared and signed out.
  - If Auth reload or Firestore profile verification fails (network/rules error), Live workspace entry is denied (`auth_error`) rather than retaining stale privileges.
  - `ProfileRequestCoordinator` drops out-of-order/stale async profile responses so an earlier user can never overwrite a newer session.
- **Demo Preview isolation:** Blocked until `authReady === true` AND `firebaseUser === null`. Uses dedicated localStorage keys and never touches Firestore or impersonates live identities.

---

## 7. Bootstrapping the First HR / Tenant Super Admin Account

Public self-registration and automatic admin creation are disabled. Bootstrap the first administrator once via Firebase Console:

1. Open **Firebase Console → Authentication → Users** for project **`gen-lang-client-0179727947`**.
2. Click **Add user**, enter the initial administrator's company email and a strong initial password, and save.
3. Copy the newly generated **User UID**.
4. Open **Firebase Console → Firestore Database**, switch to database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`**, and open (or start) collection **`users`**.
5. Click **Add document**, set **Document ID** to `<admin-firebase-uid>`, and add the 9 required fields with exact Firestore types (`createdAt` and `updatedAt` must use the native **`timestamp`** type, never plain text strings).
6. Sign in at `#/login`, verify your email via the verification screen, and use **HR Account Provisioning** once Cloud Functions are deployed.

---

## 8. Testing & Manual Deployment Commands

### Automated Verification Commands
```bash
# Deterministic installs (Node.js 24 / npm 11+)
npm ci
npm --prefix functions ci

# Cloud Functions type-check & build
npm run lint:functions
npm run build:functions

# Unit, auth, session revalidation, and Cloud Function provisioning/status tests
npm test

# Firestore Security Rules Emulator suite (requires Java 21)
npm run test:rules:emulator

# Web TypeScript check & production build
npm run lint
npm run build
```

### Manual Deployment (Not Auto-Deployed)
Prerequisites: Firebase CLI authenticated (`firebase login`), project selected (`firebase use gen-lang-client-0179727947`), and Blaze billing enabled for Cloud Functions Gen 2.

```bash
# 1. Deploy Firestore Security Rules to named database
firebase deploy --only firestore:rules

# 2. Build & deploy Cloud Functions (provisionEmployeeAccount + updateEmployeeAccountStatus)
npm --prefix functions ci
npm --prefix functions run lint
npm --prefix functions run build
firebase deploy --only functions
```

---

## 9. Verification & Rollout Status Tracker

Always track each milestone independently — never conflate committed code with deployed production infrastructure:

| Stage | Current Status | Notes |
| --- | --- | --- |
| **1. Code implemented & committed** | Ready for sync | Sync/push to GitHub `main` via AI Studio GitHub integration |
| **2. Locally tested** | Verified in sandbox | Unit, auth, session, provisioning, status sync, Functions build/lint, root lint/build |
| **3. Emulator tested** | Automated in CI | `tests/firestore.rules.test.ts` runs in GitHub Actions (Java 21 + Firestore Emulator) |
| **4. GitHub CI tested** | Pending push to `main` | Verify green run on GitHub Actions after push |
| **5. Firebase Console configured** | Manual action required | Enable Email/Password, disable Google, verify authorized domains, bootstrap first admin |
| **6. Cloud Functions deployed** | Not yet deployed | Run `firebase deploy --only functions` manually (requires Blaze plan) |
| **7. Production end-to-end verified** | Not yet verified | Verify live sign-in, email verification, provisioning, and activation/deactivation after deployment |
