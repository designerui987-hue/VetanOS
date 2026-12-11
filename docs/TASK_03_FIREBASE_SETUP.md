# VetanOS HRMS — Task 03 Firebase Authentication & Secure Backend Foundation

This document describes the Firebase Authentication, Cloud Firestore user profile, and deny-by-default security rules foundation added in **Task 03 (Phase 1)**.

> **Scope note (Phase 1 only):** Firebase Authentication and the `/users/{firebaseUid}` profile gate are live. Core HRMS domain modules (Employees, Attendance, Leave, and Payroll) remain intentionally unmigrated until subsequent tasks. Do **not** treat VetanOS as production-ready solely because Firebase Auth is integrated.

---

## 1. Provisioned Firebase Project & Database

Provisioned via the native Google AI Studio Firebase integration flow (stored in `firebase-applet-config.json`):

| Setting | Provisioned Value |
| --- | --- |
| **Firebase Project ID** | `gen-lang-client-0179727947` |
| **Auth Domain** | `gen-lang-client-0179727947.firebaseapp.com` |
| **Firestore Database ID** | `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` |
| **Client SDK Initialization** | `src/lib/firebase.ts` (`getFirestore(app, firebaseConfig.firestoreDatabaseId)`) |

No private keys, service-account JSON files, or secrets are stored in this repository.

---

## 2. Firebase Console Verification Steps

Before testing Google Sign-In in the browser, verify these Firebase Console settings for project **`gen-lang-client-0179727947`**:

1. **Enable Google Sign-In Provider**
   - Open **Firebase Console → Authentication → Sign-in method**.
   - Ensure **Google** is enabled and has a valid support email configured.
2. **Verify Authorized Domains**
   - Open **Firebase Console → Authentication → Settings → Authorized domains**.
   - Ensure your runtime preview origin(s) (e.g., `localhost`, `*.run.app`, or your AI Studio preview domain) are listed so Google Sign-In popups succeed.
3. **Confirm Named Firestore Database**
   - Open **Firebase Console → Firestore Database**.
   - Select the database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`** (not `(default)`).

---

## 3. HRMS User Profile Schema (`users/{firebaseUid}`)

Every real VetanOS user must have a provisioned document at:

`users/{firebaseUid}` (inside database `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`)

### Required Fields

| Field | Type | Constraints |
| --- | --- | --- |
| `uid` | `string` | Must exactly match the document ID (`firebaseUid`), `^[a-zA-Z0-9_-]+$`, max 128 chars |
| `email` | `string` | Work email address (`3–254` chars) |
| `displayName` | `string` | Employee display name (`1–120` chars) |
| `tenantId` | `string` | Organization tenant ID (e.g. `meridian-cloud`, `apex-fintech`, or a custom tenant ID), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `employeeId` | `string` | Provisioned employee record ID (e.g. `emp-101`), `^[a-zA-Z0-9_-]+$`, max 64 chars |
| `role` | `string` | One of `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` |
| `status` | `string` | One of `ACTIVE`, `INACTIVE`, `SUSPENDED` (only `ACTIVE` may enter the workspace) |
| `createdAt` | `timestamp` or `string` | Firestore Timestamp or ISO-8601 UTC string |
| `updatedAt` | `timestamp` or `string` | Firestore Timestamp or ISO-8601 UTC string |

---

## 4. Provisioning the First Test User (Bootstrap)

Public self-registration and automatic admin provisioning are intentionally **disabled** in both the application and `firestore.rules`.

Follow these steps to provision your first test user safely:

1. Open VetanOS and navigate to the **Sign In** screen (`#/login`).
2. Click **Continue with Google** and sign in with your test Google account.
3. Because no Firestore profile exists yet, VetanOS will block workspace entry and display:
   - **"Your account is awaiting HR administrator activation..."**
   - Your **Signed-in Google email** and **Firebase UID** (with a one-click **Copy** button).
4. Copy your **Firebase UID**.
5. Open **Firebase Console → Firestore Database**, switch to database **`ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`**, and create collection **`users`**.
6. Add a new document with **Document ID = `<your-firebase-uid>`** and the exact required fields:

```json
{
  "uid": "<your-firebase-uid>",
  "email": "your.name@company.com",
  "displayName": "Your Name",
  "tenantId": "meridian-cloud",
  "employeeId": "emp-101",
  "role": "SUPER_ADMIN",
  "status": "ACTIVE",
  "createdAt": "2026-12-11T09:00:00Z",
  "updatedAt": "2026-12-11T09:00:00Z"
}
```

> Use Firestore `timestamp` fields or ISO-8601 strings for `createdAt` and `updatedAt` (both are accepted by `firestore.rules` and `userProfileService.ts`). Ensure **no extra unexpected fields** are added, as `firestore.rules` enforces strict schema keys via `hasOnly(...)`.

7. Return to VetanOS and click **Check Access Again** (or refresh the page). VetanOS will fetch `users/{uid}`, confirm `status === 'ACTIVE'`, and open the workspace under your provisioned tenant and role.

---

## 5. Provisioning Subsequent Users

Once an active `SUPER_ADMIN`, `TENANT_ADMIN`, or `HR_ADMIN` exists for a tenant:

- Admins can provision additional users in the Firebase Console (or via a future admin provisioning UI in later tasks) under `users/{targetUid}`.
- `firestore.rules` enforces that:
  - Users can **never** self-register (`uid != request.auth.uid` on `create`).
  - Only an `ACTIVE` `SUPER_ADMIN`, `TENANT_ADMIN`, or `HR_ADMIN` within the **same `tenantId`** can create user profiles for that tenant.
  - Non-`SUPER_ADMIN` admins cannot assign `SUPER_ADMIN` or elevate their own role/tenant.
  - Regular users may only read their own `users/{uid}` profile and can only update `displayName` and `updatedAt` (never `role`, `tenantId`, `status`, `employeeId`, `email`, or `uid`).
  - Direct document deletion on `users/{uid}` is denied (`allow delete: if false`); deactivate or suspend accounts by updating `status` to `INACTIVE` or `SUSPENDED`.

---

## 6. How Tenant Isolation & Security Rules Work

- **Deny-by-default**: `firestore.rules` begins with `match /{document=**} { allow read, write: if false; }`.
- **Server-enforced isolation**: Tenant checks evaluate the caller's own `users/{request.auth.uid}` document (`status == 'ACTIVE'` and `tenantId == resource.data.tenantId`). UI checks are strictly for user experience and are **not** relied upon for security.
- **Future HRMS collections locked**: `tenants`, `employees`, `attendance`, `leaves`, `payroll`, and `compensation` are explicitly denied in `firestore.rules` until their dedicated migration tasks implement tenant-scoped schemas and rules.
- **Demo Preview Mode isolation**: Demo Preview is strictly opt-in from the Sign-In screen when signed out, reads/writes only browser `localStorage`, never queries Firestore, never overrides a real Firebase Auth identity, and displays an explicit banner (`Demo Preview Mode`) with an `Exit Demo & Sign In` control.

> **Recommendation before broad rollout:** Review and test `firestore.rules` with the Firebase Rules Simulator (or Firestore Emulator unit tests) against every role and edge case before onboarding real customer organizations.

---

## 7. Verification Checklist

Test each scenario after enabling Google Sign-In in Firebase Console:

1. **Unprovisioned sign-in (missing profile):** Sign in with a Google account that has no `users/{uid}` document → confirm workspace entry is blocked with the HR activation message and UID copy helper.
2. **Active provisioned user:** Create `users/{uid}` with `status: "ACTIVE"` → click **Check Access Again** → confirm workspace opens with the exact provisioned tenant and fixed role badge (no demo role-switcher menu).
3. **Session restoration across refresh:** Reload the browser tab while on `#/workspace/dashboard` → confirm the authenticated session and Firestore profile restore automatically without re-entering Demo Preview.
4. **Sign-out:** Click **Sign Out** → confirm Firebase session ends and user returns to the Sign-In screen (`#/login`). Navigating directly to `#/workspace/dashboard` while signed out must block workspace access.
5. **Inactive / Suspended account:** Change `status` to `"INACTIVE"` or `"SUSPENDED"` in Firestore and refresh → confirm workspace entry is immediately denied with the matching status message.
6. **Demo Preview isolation:** While signed out, launch any sample persona under **Demo Preview Mode** → confirm the amber Demo Preview banner is displayed and clicking **Exit Demo & Sign In** returns cleanly to real Firebase Auth.
