# VetanOS — TASK 05: Multi-Tenant SaaS Identity, Authentication & Core HR Architecture

> **Status:** Proposed Architecture & Gap Analysis (No implementation code modified in this phase)  
> **Baseline:** TASK 04.1 (RBAC Foundation — Approved), TASK 04.2 (Dashboard & People — Approved), TASK 04.3 (Attendance Foundation — Pagination fix implemented locally, pending GitHub CI & approval)

---

## 1. Current Architecture Audit

| Domain | Status | Evidence in Repository |
| :--- | :--- | :--- |
| **Email/Password Auth & Non-Enumerating Reset** | **Implemented (Unit Tested)** | `src/services/authService.ts`, `tests/authFoundation.test.ts` |
| **Fail-Closed Session Revalidation & Live/Demo Isolation** | **Implemented (Unit Tested)** | `src/context/AuthContext.tsx`, `tests/authFoundation.test.ts` |
| **Centralized RBAC (7 Roles × 45 Permissions)** | **Implemented (Unit Tested)** | `functions/src/rbac/*`, `src/rbac/index.ts`, `tests/rbacFoundation.test.ts` |
| **User Profile Store (`/users/{uid}`)** | **Implemented (Rules Tested)** | `firestore.rules`, `src/services/userProfileService.ts`, `tests/firestore.rules.test.ts` |
| **Account Provisioning & Status Sync** | **Implemented (Unit Tested; No Invites)** | `functions/src/provisioningCore.ts`, `functions/src/index.ts`, `tests/provisioningFunction.test.ts` |
| **Live Attendance & Audit Persistence** | **Implemented Locally (Pending CI/Deploy)** | `functions/src/attendance/*`, `src/components/live/LiveAttendanceView.tsx`, `tests/attendanceFoundation.test.ts` |
| **Payroll Maker/Checker Core** | **Partially Implemented (Not Exposed)** | `functions/src/payrollAuthorizationCore.ts` (no Firestore schema or `onCall` endpoint) |
| **Employee Master Data (`/employees`)** | **Missing (Demo-Only)** | `src/state/hrmsDomain.ts` (in-memory demo), `firestore.rules` (`allow read, write: if false`) |
| **Tenant Management & Onboarding (`/tenants`)** | **Missing** | `tenantId` is an unvalidated string on `/users/{uid}`; no `/tenants` collection |
| **Invitation & Password-Setup Lifecycle** | **Missing** | Currently uses one-time `initialPassword` returned to HR |
| **Platform Roles (`PLATFORM_SUPER_ADMIN`, `PLATFORM_SUPPORT`)** | **Missing** | Only tenant-scoped roles exist |
| **Production Firebase Deployment** | **Unverified / Not Deployed** | Documented as pending manual `firebase deploy` in `docs/TASK_03_FIREBASE_SETUP.md` and `docs/TASK_04_1_RBAC_ARCHITECTURE.md` |

---

## 2. Existing Authentication Implementation

- **Provider**: Firebase Authentication (`Email/Password` only; Google Sign-In disabled by policy).
- **Client Flow** (`src/services/authService.ts`, `src/context/AuthContext.tsx`):
  - `signInWithEmail` calls `signInWithEmailAndPassword` and maps `AuthUserSummary`.
  - `formatAuthError` normalizes `auth/invalid-credential`, `auth/wrong-password`, `auth/user-not-found`, and `auth/invalid-email` into a single non-enumerating message.
  - `executePasswordReset` returns `PASSWORD_RESET_NEUTRAL_MESSAGE` even on `auth/user-not-found`.
  - `AuthProvider` runs `runSessionRevalidation` on `onAuthStateChanged`, `visibilitychange` (15s throttle), and before privileged HR actions (`reloadCurrentAuthUser` + `fetchUserProfile`), failing closed to `auth_error` on any error or `auth/user-disabled`.
  - `ProfileRequestCoordinator` prevents stale async profile responses from overwriting newer sessions.

---

## 3. Existing Database Implementation

- **Named Firestore Database**: `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` (`firebase.json`, `src/lib/firebase.ts`, `functions/src/index.ts`).
- **Active Collections**:
  - `/users/{uid}`: Client-readable (own doc or same-tenant HR/Admin), client-updatable for limited fields (`displayName`, or HR/Admin `displayName`/`employeeId`/`role`), server-created and server-status-updated.
  - `/attendance/{attendanceId}` & `/attendanceCorrections/{correctionId}`: Client `allow read, write: if false`; accessed exclusively via Cloud Functions Admin SDK.
  - `/auditLogs/{eventId}`: Client `allow read, write: if false`; written by `attendance` transactions in `functions/src/index.ts`.
- **Locked Placeholder Collections** (`allow read, write: if false`, no backend persistence): `/tenants`, `/employees`, `/leaves`, `/payroll`, `/compensation`.
- **No `firestore.indexes.json`**: Queries in `functions/src/index.ts` use single-field `where('tenantId', '==', tenantId)` + batched `startAfter` reads and in-memory sorting/filtering to avoid missing composite index failures.

---

## 4. Existing RBAC Implementation

- **Single Source of Truth**: `functions/src/rbac/` (`permissions.ts`, `policy.ts`, `evaluator.ts`, `makerChecker.ts`, `auditEvents.ts`) imported directly by `src/rbac/index.ts`.
- **Roles**: `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` — all strictly tenant-scoped.
- **Permissions**: 45 explicit permissions across 7 modules (`dashboard`, `people`, `attendance`, `leave`, `payroll`, `compensation`, `administration`).
- **Strengths**: Fail-closed `validatePrincipalIntegrity`, `sessionMode` isolation (`live` vs `demo_preview`), centralized `authorizeAction` / `authorizeAccountManagementAction`, and payroll maker/checker separation (`evaluatePayrollMakerChecker`).

---

## 5. Existing Provisioning Implementation

- **Cloud Functions (`functions/src/provisioningCore.ts`)**:
  - `executeProvisionEmployeeAccount`: Verifies caller (`ACTIVE`, `emailVerified`, `administration.provision_users`, `administration.assign_roles`), creates Firebase Auth user with `initialPassword` (custom or generated), writes `/users/{uid}`, and deletes the Auth user if Firestore write fails.
  - `executeUpdateEmployeeAccountStatus`: Synchronizes `ACTIVE` / `INACTIVE` / `SUSPENDED` between `/users/{uid}.status` and Firebase Auth `disabled` + `revokeRefreshTokens`, with rollback if Firestore fails.
- **Duplicate/Conflicting Policy Note**: `src/services/userProfileService.ts` defines `SUPPORTED_ROLES` and `ROLE_LABELS` independently from `functions/src/rbac/permissions.ts` (though tested for alignment in `provisioningFunction.test.ts`), and `functions/src/index.ts` does not pass `onAuditEvent` to `executeProvisionEmployeeAccount` / `executeUpdateEmployeeAccountStatus`, so provisioning/status-change audit events are not persisted to `/auditLogs`.

---

## 6. Architecture Gaps

1. **No `/employees` Master Collection**: Employees cannot exist before login provisioning; Manager reporting trees (`getDirectReportEmployeeIds`) return empty in Live mode.
2. **No `/tenants` Collection or Tenant Status Enforcement**: Suspended/cancelled tenants cannot be blocked at the backend; no customer onboarding workflow exists.
3. **No Invitation Workflow**: Returning `initialPassword` to HR is less secure than self-service activation via Firebase Auth action links; no `PENDING_INVITATION` or `INVITED` states, expiry, revocation, or resend tracking.
4. **No `(tenantId, employeeId)` Uniqueness Enforcement**: Duplicate `employeeId` values can be provisioned within the same tenant.
5. **No Platform vs. Tenant Role Boundary**: No `PLATFORM_SUPER_ADMIN` or `PLATFORM_SUPPORT` role for SaaS operations, and no `TENANT_OWNER` / `HR_EXECUTIVE` distinction.
6. **Provisioning Audit Gap**: `onAuditEvent` is not wired to `/auditLogs` in `functions/src/index.ts`.
7. **Token Revocation Window**: Firebase ID tokens remain valid up to 1 hour after `revokeRefreshTokens` unless sensitive Cloud Functions verify revocation (`verifyIdToken(..., true)` or `tokensValidAfterTime` check).

---

## 7. Recommended SaaS Architecture

- **Identity Provider**: Retain **Firebase Authentication** (Email/Password).
  - *Decision*: Keep standard Firebase Auth with application-level tenant isolation for MVP; evaluate **Google Cloud Identity Platform (GCIP) Multi-Tenancy** only when enterprise customers require isolated per-tenant user pools (duplicate emails across tenants) or per-tenant SAML/OIDC SSO (e.g., Microsoft Entra ID).
- **Authorization Boundary**: All sensitive reads/writes (tenants, employees, invitations, attendance, leave, payroll, audit logs) remain **server-mediated via Cloud Functions v2**, with `firestore.rules` enforcing deny-by-default on business collections.
- **Token Revocation Hardening**: Sensitive Cloud Functions should check token revocation (`verifyIdToken(token, true)` or `authTime` against `tokensValidAfterTime`) in addition to `/users/{uid}.status`.

---

## 8. Tenant Isolation Model

- **Platform-Level vs. Tenant-Tagged Collections**:
  - Maintain **platform-level** collections for `tenants`, `tenantDomains`, `platformAdmins`, and `subscriptions`.
  - Maintain **root-level tenant-tagged collections** (`users`, `employees`, `employeeIdentifiers`, `invitations`, `departments`, `designations`, `attendance`, `attendanceCorrections`, `leaveRequests`, `payrollRuns`, `auditLogs`) with mandatory `tenantId` field and composite/single-field indexes — matching the existing `attendance` and `users` architecture.
  - *Rationale*: Root-level collections with mandatory `tenantId` allow direct document lookups by composite key (e.g. `{tenantId}__{employeeId}`) and clean Cloud Functions queries without complex collection-group rule pitfalls, while `firestore.rules` keeps business collections `allow read, write: if false`.
- **Mandatory Server-Side Tenant Resolution**:
  - Every `onCall` function resolves `tenantId` from `/users/{callerUid}` (and verifies `/tenants/{tenantId}.status in ['ACTIVE', 'TRIAL']`). Any client-supplied `tenantId` mismatch is rejected with `permission-denied`.

---

## 9. Role and Permission Matrix

### Platform Roles (Separate `/platformAdmins/{uid}` collection, never mixed with tenant `/users/{uid}`)
| Role | Capabilities | Restrictions |
| :--- | :--- | :--- |
| `PLATFORM_SUPER_ADMIN` | Create/approve/suspend/cancel tenants, provision initial `TENANT_OWNER`, view platform health & audit metadata | Cannot access tenant employee PII, payroll runs, or approve tenant HR/payroll actions without explicit audited support elevation |
| `PLATFORM_SUPPORT` | View tenant metadata, subscription status, and non-PII diagnostic/audit logs | Read-only; zero access to employee salary/PII, zero write access to tenant business data |

### Tenant Roles & Compatibility Mapping
| Proposed Role | Existing TASK 04.1 Mapping | Scope & Key Permissions |
| :--- | :--- | :--- |
| `TENANT_OWNER` | Maps from `SUPER_ADMIN` (tenant-scoped) | Full tenant control: `tenant.manage`, `roles.assign` (all tenant roles), `audit.view`, `employee.*`, `attendance.*`, `leave.*`, `payroll.*` (still bound by maker/checker) |
| `TENANT_ADMIN` | `TENANT_ADMIN` | `tenant.manage` (settings), `roles.assign` (up to `HR_ADMIN`), `employee.*`, `attendance.*`, `leave.*`, `audit.view` (no payroll execution) |
| `HR_ADMIN` | `HR_ADMIN` | `employee.view.tenant`, `employee.create`, `employee.update`, `employee.invite`, `employee.suspend`, `employee.deactivate`, `roles.assign` (non-admin), `attendance.view.tenant`, `attendance.correct`, `leave.approve` |
| `HR_EXECUTIVE` | *New* (subset of `HR_ADMIN`) | `employee.view.tenant`, `employee.create`, `employee.update`, `employee.invite`, `attendance.view.tenant`, `leave.approve` (cannot `suspend`, `deactivate`, or `roles.assign`) |
| `MANAGER` | `MANAGER` | `employee.view.team`, `attendance.view.team`, `attendance.correct` (team, non-self), `leave.approve` (team, non-self) — strictly via server-verified `reportingManagerId` |
| `PAYROLL_ADMIN` | `PAYROLL_ADMIN` | `employee.view.tenant`, `attendance.view.tenant`, `payroll.view`, `payroll.process` (prepare/calculate/submit/lock/export) |
| `PAYROLL_REVIEWER` | `PAYROLL_REVIEWER` | `employee.view.tenant`, `attendance.view.tenant`, `payroll.view`, `payroll.review` (review/approve, blocked from modifying) |
| `EMPLOYEE` | `EMPLOYEE` | `employee.view.self`, `attendance.view.self`, `leave.apply`, `payroll.view` (own payslips only) |

---

## 10. Employee Authentication Flow

1. **Sign-In**: Employee enters company email + password (`signInWithEmailAndPassword`).
2. **Server/Context Verification**:
   - Verify `emailVerified === true` and `disabled === false`.
   - Load `/users/{uid}` and verify `uid`, normalized `email`, `status === 'ACTIVE'`, `tenantId`, and `employeeId`.
   - Load `/tenants/{tenantId}` and verify `status in ['ACTIVE', 'TRIAL']`.
   - Load `/employees/{tenantId}__{employeeId}` and verify employee record exists and is not `EXITED` with revoked access.
   - Resolve `role` + `permissions` from centralized RBAC (`functions/src/rbac/`).
3. **Password & Session Management**:
   - Email verification & forgot-password via Firebase Auth (`sendEmailVerification`, `sendPasswordResetEmail` with neutral non-enumerating response).
   - Password change requires `reauthenticateWithCredential`.
   - Account suspension/deactivation calls `revokeRefreshTokens(uid)` + `disabled: true` + `AuthContext` `visibilitychange` revalidation.
   - **MFA (Optional Enhancement)**: TOTP/SMS 2FA via Firebase Identity Platform for `TENANT_OWNER`, `TENANT_ADMIN`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`.

---

## 11. Employee Master Data Model

Separate `/employees/{tenantId}__{employeeId}` (HR record) from `/users/{uid}` (auth membership):
- **Core Fields**: `id` (`{tenantId}__{employeeId}`), `tenantId`, `employeeId`, `firstName`, `lastName`, `displayName`, `workEmail`, `departmentId`, `designationId`, `reportingManagerId` (nullable), `joiningDate` (`YYYY-MM-DD`), `employmentType` (`FULL_TIME` | `PART_TIME` | `CONTRACT` | `INTERN`), `employmentStatus` (`ONBOARDING` | `ACTIVE` | `ON_NOTICE` | `EXITED`), `workLocation`, `accountStatus` (`PENDING_INVITATION` | `INVITED` | `ACTIVE` | `SUSPENDED` | `DEACTIVATED`), `userUid` (nullable until provisioned/activated), `createdAt`, `updatedAt`, `createdByUid`, `updatedByUid`.
- **Restricted Sub-document / Collection**: `/employees/{id}/private/pii` or `/compensation/{id}` for personal email, phone, PAN/Aadhaar, bank details, and salary — readable/writable only via dedicated Cloud Functions with `compensation.*` or `employee.pii.*` permissions.
- **Employee ID Uniqueness & Generation**:
  - Atomic reservation document `/employeeIdentifiers/{tenantId}__{normalizedEmployeeId}` written inside the same Firestore transaction as `/employees/{id}`.
  - Tenant-configurable auto-numbering in `/tenants/{tenantId}.settings.employeeIdConfig` (`prefix`, `nextSequence`, `zeroPad`) incremented inside a Firestore transaction when HR leaves `employeeId` blank, while still validating uniqueness if HR supplies a custom ID.

---

## 12. Proposed Firestore Schema

*(All business collections use `allow read, write: if false` for client SDKs unless explicitly noted; accessed via Cloud Functions Admin SDK.)*

| Collection (Doc ID) | Purpose | Key Fields | Ownership / Tenant | Validation & Classification | Indexes & Retention |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `tenants/{tenantId}` | Customer org config & lifecycle | `tenantId`, `name`, `slug`, `status`, `plan`, `employeeIdConfig`, `ownerUid`, `createdAt`, `updatedAt` | Platform-owned; `tenantId` | `status` in lifecycle enum; Confidential | Single-field `status`; soft-cancel/archive |
| `tenantDomains/{domain}` | Verified company email domains | `domain`, `tenantId`, `verified`, `createdAt` | Platform/Tenant | Lowercase domain; Internal | Doc ID lookup; delete on domain removal |
| `platformAdmins/{uid}` | Platform-level SaaS operators | `uid`, `email`, `platformRole`, `status`, `createdAt` | Platform-only (no `tenantId`) | Strict allowlist; Restricted | Doc ID lookup; never client-writable |
| `users/{uid}` | Auth UID → Tenant/Employee/Role | `uid`, `email`, `displayName`, `tenantId`, `employeeId`, `role`, `status`, `createdAt`, `updatedAt` | Auth user + Tenant HR | Exact keys (`hasOnly`); Internal | `tenantId`; retain deactivated for audit |
| `employees/{tenantId}__{employeeId}` | Authoritative HR master record | `tenantId`, `employeeId`, `firstName`, `lastName`, `workEmail`, `departmentId`, `designationId`, `reportingManagerId`, `joiningDate`, `employmentStatus`, `accountStatus`, `userUid` | Tenant HR; `tenantId` | Unique `(tenantId, employeeId)` & `workEmail`; PII | `(tenantId, reportingManagerId)`, `(tenantId, departmentId)`, `(tenantId, employmentStatus)` |
| `employeeIdentifiers/{tenantId}__{empId}` | Atomic uniqueness lock | `tenantId`, `employeeId`, `createdAt` | Tenant; `tenantId` | Created in tx with `employees`; Internal | Doc ID lookup; retain to prevent ID reuse |
| `invitations/{invitationId}` | Account activation tracking | `invitationId`, `tenantId`, `employeeId`, `workEmail`, `targetUid`, `role`, `status`, `expiresAt`, `sentAt`, `acceptedAt`, `revokedAt`, `createdByUid` | Tenant HR; `tenantId` | **Zero plaintext tokens/links stored**; Restricted | `(tenantId, status)`, `(tenantId, workEmail)` |
| `departments/{tenantId}__{deptId}` | Org departments | `tenantId`, `departmentId`, `name`, `headEmployeeId`, `active` | Tenant Admin; `tenantId` | Unique name per tenant; Internal | `tenantId` |
| `designations/{tenantId}__{desigId}` | Job titles/grades | `tenantId`, `designationId`, `title`, `level`, `active` | Tenant Admin; `tenantId` | Unique title per tenant; Internal | `tenantId` |
| `attendance/{tenantId}__{empId}__{date}` | Daily attendance (TASK 04.3) | `attendanceId`, `tenantId`, `employeeId`, `workDate`, `checkInAt`, `checkOutAt`, `workedMinutes`, `attendanceStatus`, `checkInState` | Tenant; `tenantId` | Server timestamps & IST date; Internal | `(tenantId, workDate)`, `(tenantId, employeeId, workDate)` |
| `attendanceCorrections/{corrId}` | Regularization requests (TASK 04.3) | `correctionId`, `attendanceId`, `tenantId`, `employeeId`, `status`, `originalSnapshot`, `appliedSnapshot`, `reviewedByUid` | Tenant; `tenantId` | Anti-self-approval; Internal | `(tenantId, status, createdAt)` |
| `leaveRequests/{leaveId}` | Future leave workflow | `leaveId`, `tenantId`, `employeeId`, `leaveType`, `fromDate`, `toDate`, `status`, `approverUid` | Tenant; `tenantId` | Overlap & balance check; Internal | `(tenantId, employeeId)`, `(tenantId, status)` |
| `payrollRuns/{runId}` | Future payroll runs | `runId`, `tenantId`, `period`, `stage`, `preparedByUid`, `modifiedByUids`, `approvedByUid` | Tenant Payroll; `tenantId` | Maker/checker state machine; Highly Restricted | `(tenantId, period)` |
| `auditLogs/{eventId}` | Immutable compliance audit trail | `eventId`, `eventType`, `tenantId`, `actorUid`, `targetType`, `targetId`, `outcome`, `correlationId`, `metadata`, `createdAt` | Tenant/Platform; `tenantId` | Append-only, credential-stripped; Restricted | `(tenantId, createdAt)`, `(tenantId, eventType)`; statutory retention |
| `subscriptions/{tenantId}` | SaaS plan & entitlements | `tenantId`, `planCode`, `seatLimit`, `status`, `trialEndsAt` | Platform; `tenantId` | Separate from RBAC; Confidential | Doc ID lookup |

*(Note: `roles`, `permissions`, `userRoleAssignments`, and `reportingRelationships` do not need separate Firestore collections yet: `roles` and `permissions` are canonical code in `functions/src/rbac/`, `userRoleAssignments` is `/users/{uid}.role`, and `reportingRelationships` is `reportingManagerId` on `/employees`.)*

---

## 13. Account Lifecycle State Machine

- **States**: `PENDING_INVITATION` → `INVITED` → `ACTIVE` ↔ `SUSPENDED` → `DEACTIVATED`.
- **Permitted Transitions (Server-Enforced)**:
  - `createEmployee`: creates HR record in `PENDING_INVITATION` (no Auth user yet).
  - `sendEmployeeInvitation`: `PENDING_INVITATION` → `INVITED` (creates Auth user `disabled: false` with unguessable random password, `emailVerified: false`, generates Firebase Admin `generatePasswordResetLink` + `generateEmailVerificationLink`, sends via transactional email, sets `expiresAt`).
  - `resendInvitation`: `INVITED` → `INVITED` (revokes prior invite record, enforces cooldown, issues fresh link).
  - `revokeInvitation`: `INVITED` → `PENDING_INVITATION` (disables Auth user, marks invite `REVOKED`).
  - `completeActivation` (on first verified login or activation callback): `INVITED` + `emailVerified === true` → `ACTIVE`.
  - `suspendAccount`: `ACTIVE` → `SUSPENDED` (Auth `disabled: true` + `revokeRefreshTokens`).
  - `reactivateAccount`: `SUSPENDED` | `DEACTIVATED` → `ACTIVE` (Auth `disabled: false`).
  - `deactivateAccount`: `ACTIVE` | `SUSPENDED` → `DEACTIVATED` (Auth `disabled: true` + `revokeRefreshTokens`).

---

## 14. Invitation Architecture

- **No Custom Password Tokens**: Use Firebase Authentication's built-in OOB action codes (`generatePasswordResetLink` to set password, plus `generateEmailVerificationLink` or unified custom action handler) delivered via server-side transactional email (never returned to HR or stored in Firestore).
- **Firestore `/invitations/{invitationId}`** stores only state metadata (`status`: `PENDING` | `ACCEPTED` | `EXPIRED` | `REVOKED`, `expiresAt`, `sentAt`, `attemptCount`) — **never** the action URL or secret token.
- **Guards**: Single-use (`status === 'PENDING'` + `now < expiresAt`), duplicate prevention (at most one `PENDING` invite per `(tenantId, employeeId)`), explicit revocation (`REVOKED` + Auth `disabled: true`), and audit events (`invitation.sent`, `invitation.resent`, `invitation.revoked`, `invitation.accepted`).

---

## 15. Firestore Security Design

- Keep `/users/{uid}` rules strict (`hasOnly`, immutable `uid`/`email`/`tenantId`/`status`/`createdAt`, `allow create, delete: if false`).
- Keep **all** business collections (`/tenants`, `/employees`, `/employeeIdentifiers`, `/invitations`, `/departments`, `/designations`, `/attendance`, `/attendanceCorrections`, `/leaveRequests`, `/payrollRuns`, `/auditLogs`, `/subscriptions`) at `allow read, write: if false` so **every** read/write is mediated by Cloud Functions that independently verify:
  1. Firebase Auth token + `emailVerified === true` + non-disabled/non-revoked session.
  2. `/users/{uid}.status === 'ACTIVE'` and `/tenants/{tenantId}.status in ['ACTIVE', 'TRIAL']`.
  3. Centralized RBAC (`authorizeAction`) with server-derived `tenantId` and `reportingManagerId`.

---

## 16. Audit Architecture

- Wire `functions/src/rbac/auditEvents.ts` (`createSafeAuditEvent`) to `/auditLogs/{eventId}` in **all** Cloud Functions (including `provisionEmployeeAccount`, `updateEmployeeAccountStatus`, employee CRUD, invitations, and tenant lifecycle).
- **Mandatory Fields**: `actorUid`, `actorRole`, `tenantId`, `eventType`, `targetType`, `targetId`, `outcome`, `correlationId`, `before`/`after` summary, `createdAt` (`FieldValue.serverTimestamp()`).
- **Credential Stripping**: Never log passwords, OOB links, refresh/ID tokens, or sensitive IDs (PAN/Aadhaar/bank account).
- **DPDP Act (India) Considerations**: Under Section 7(i) of the Digital Personal Data Protection Act, 2023, employers may process employee personal data for employment purposes without explicit opt-in consent, but must still provide transparency notices, enforce data minimization/accuracy, implement reasonable security safeguards (Section 8(5) — RBAC, encryption, auditability), honor retention/erasure limits post-exit, and follow breach notification duties. *Legal review is required to finalize customer Data Processing Agreements (DPAs), retention schedules, and employee privacy notices.*

---

## 17. Customer Onboarding Lifecycle

1. Customer requests onboarding → Platform creates `/tenants/{tenantId}` in `PENDING` (or `TRIAL`).
2. `PLATFORM_SUPER_ADMIN` provisions the initial `TENANT_OWNER` employee + invitation.
3. `TENANT_OWNER` verifies email, sets password, and activates account; tenant transitions to `ACTIVE` / `TRIAL`.
4. `TENANT_OWNER` configures company profile, employee ID prefix/sequence, departments, designations, and assigns `TENANT_ADMIN` / `HR_ADMIN`.
5. HR creates `/employees` records (`PENDING_INVITATION`), triggers invitations (`INVITED`), and employees activate (`ACTIVE`) to use Attendance, Leave, and Payroll.
6. `SUSPENDED` or `CANCELLED` tenants are blocked in all Cloud Functions (`failed-precondition` / `permission-denied`).

---

## 18. Test Strategy

- **Unit & Domain Tests (`tsx --test`)**: Tenant lifecycle, employee ID generator & concurrency/uniqueness, account state machine transitions, invitation expiry/reuse/revocation, RBAC matrix (including `PLATFORM_SUPER_ADMIN`, `PLATFORM_SUPPORT`, `TENANT_OWNER`, `HR_EXECUTIVE`), maker/checker, and audit event sanitization.
- **Firestore Emulator Rules Tests (`tests/firestore.rules.test.ts`)**: Cross-tenant read/write denial, client write denial on `/employees`, `/tenants`, `/invitations`, `/auditLogs`, self-escalation denial on `/users/{uid}`, and suspended-user denial.
- **Integration / Emulator Callable Tests**: End-to-end `onCall` flows with Auth + Firestore emulators (provisioning, invite/revoke/activate, employee creation, suspended-tenant blocking, concurrent employee ID generation).

---

## 19. Migration and Compatibility Plan

1. **Role Compatibility**: Keep `SUPER_ADMIN` as an alias/synonym for `TENANT_OWNER` during migration (or map `SUPER_ADMIN` → `TENANT_OWNER` in `evaluator.ts` and `firestore.rules`) so existing TASK 04.1/04.2/04.3 tests and `/users/{uid}` documents continue working without breaking changes.
2. **Existing `/users/{uid}` Backfill**: For any pre-existing `/users/{uid}` records, backfill corresponding `/employees/{tenantId}__{employeeId}` and `/tenants/{tenantId}` documents via a one-time idempotent Admin SDK migration script before enforcing strict `/tenants` and `/employees` checks in Live mode.
3. **Consolidate Duplicate Role Lists**: Remove the duplicate `SUPPORTED_ROLES` in `src/services/userProfileService.ts` and re-export from `src/rbac/index.ts`.

---

## 20. Implementation Phases (Small, Testable Tasks)

- **TASK 05.1 — Tenant Foundation & Platform Boundary**: `/tenants`, `PLATFORM_SUPER_ADMIN` / `PLATFORM_SUPPORT` boundary, tenant status enforcement, unit + rules tests.
- **TASK 05.2 — Employee Master Data (`/employees`) & ID Uniqueness**: Employee CRUD Cloud Functions, `/employeeIdentifiers` uniqueness & sequence generator, Live Manager reporting hierarchy integration, unit + rules tests.
- **TASK 05.3 — Invitation & Account Activation Lifecycle**: `PENDING_INVITATION` / `INVITED` / `ACTIVE` / `SUSPENDED` / `DEACTIVATED` state machine, `/invitations`, Firebase Admin `generatePasswordResetLink` + `generateEmailVerificationLink`, resend/revoke, unit + emulator tests.
- **TASK 05.4 — Role Expansion & Provisioning Audit Persistence**: Add `TENANT_OWNER` (compatible with `SUPER_ADMIN`) and `HR_EXECUTIVE`, wire `onAuditEvent` to `/auditLogs` for provisioning/status/employee/tenant actions, and build Audit Log viewer.
- **TASK 05.5 — Deployment & End-to-End Emulator/Staging Verification**: Deploy rules, indexes, and Cloud Functions; verify live onboarding flow end-to-end.

---

## 21. External Research References

- **Firebase Auth Admin SDK** (`generateEmailVerificationLink`, `generatePasswordResetLink`, `revokeRefreshTokens`): [Firebase Auth User Management & Email Action Links](https://firebase.google.com/docs/auth/admin/email-action-links) and [Manage User Sessions](https://firebase.google.com/docs/auth/admin/manage-sessions).
- **Google Cloud Identity Platform Multi-Tenancy**: [Multi-Tenancy Overview](https://cloud.google.com/identity-platform/docs/multi-tenancy-overview).
- **OWASP Cheat Sheets**: [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [Multi-Tenant Application Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Application_Security_Cheat_Sheet.html).
- **NIST Digital Identity Guidelines**: [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/) (length over composition rules, breached password checks, secure hashing, password-manager usability).
- **India Digital Personal Data Protection (DPDP) Act, 2023**: Section 7(i) employment processing exemption, Section 8(5) reasonable security safeguards, breach notification to DPBI and Data Principals.
- **Keka HRMS Official Documentation**: Employee portal activation & bulk/resend invitation workflows ([Keka Help Center](https://help.keka.com/)).

---

## 22. Risks and Unresolved Decisions

1. **Email Delivery Provider**: Firebase `generatePasswordResetLink` / `generateEmailVerificationLink` requires an external transactional email provider (e.g., SendGrid, Postmark, AWS SES, or SMTP) if custom branded invitation emails are sent from Cloud Functions, vs. Firebase's built-in templates.
2. **Duplicate Email Across Tenants**: Standard Firebase Auth enforces globally unique emails. If a consultant or multi-company admin must belong to two tenants with the same email, either Identity Platform Multi-Tenancy or multi-tenant membership mapping on `/users/{uid}` is required.
3. **1-Hour ID Token Window**: After `revokeRefreshTokens`, cached ID tokens remain valid up to 60 minutes unless sensitive Cloud Functions verify revocation (`verifyIdToken(..., true)` or `tokensValidAfterTime` check).
4. **Legal & Compliance Review**: DPDP Act 2023 retention periods, employee privacy notices, and customer DPAs require legal counsel sign-off.
