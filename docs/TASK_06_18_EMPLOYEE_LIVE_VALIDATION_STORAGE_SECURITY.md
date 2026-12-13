# VetanOS — TASK 06.18: Employee Portal Live Validation, Profile Photo Storage Enablement & Security Audit

**TASK 06.18 STATUS: BLOCKED — LIVE VALIDATION OR INFRASTRUCTURE GATE NOT VERIFIED**

## 1. Base Commit & Branch
- **Base Commit (`origin/main`)**: `e43ca702ec17a8399aeecfb339190d78306c2f1f` (PR #26 merged) — **VERIFIED**
- **Feature Branch**: `feat/task-06-18-employee-live-validation-storage-security` — **VERIFIED**

## 2. TASK 06.17 Implementation Audit
- `src/rbac/moduleAccess.ts`, `src/App.tsx`, `src/components/WorkspaceShell.tsx`: Employee portal navigation is restricted to `EMPLOYEE_PORTAL_MODULES` (`dashboard`, `attendance`, `leave`, `people`, `documents` [Demo only], `payroll`), Quick Jump employee search is disabled (`!isEmployeePortal`), and `All Entities` selector is hidden for `EMPLOYEE`. — **VERIFIED (code & unit tests)**
- `src/components/modules/PeopleModule.tsx` & `src/components/live/LivePeopleView.tsx`: Replaced one-row table / minimal `/users` card with `EmployeeProfileView`. — **VERIFIED (code & build)**
- **Security defect found & fixed in `storage.rules`**: TASK 06.17 `storage.rules` allowed `read` for any `email_verified` user across tenants (`allow read: if request.auth != null && request.auth.token.email_verified == true`). Fixed in TASK 06.18 to restrict reads strictly to `isOwnerEmployee(tenantId, employeeId) || isTenantHrAdmin(tenantId)` within the same tenant. — **VERIFIED**

## 3. Employee Live-Mode Validation Results
- **Code-level authorization & UI gating**: `EMPLOYEE` is restricted to self-service routes and `liveScope === 'self_only'` in `LivePeopleView`, `LiveAttendanceView`, `LiveLeaveView`, and `LivePayrollView`. — **VERIFIED (code & unit tests)**
- **Live Firebase runtime execution (real Auth + Firestore + Functions)**: **NOT VERIFIED / BLOCKED** — `firebase` CLI, `gcloud` CLI, and live staging credentials/accounts are unavailable in this local environment.

## 4. Profile Update API Audit (`updateOwnPersonalProfile`)
- Audited `functions/src/employee/employeeCore.ts` (`executeUpdateOwnPersonalProfile`):
  - Requires authenticated caller (`unauthenticated` if missing), verified email (`permission-denied`), `ACTIVE` `/users/{uid}` profile, operational tenant (`ACTIVE` or `TRIAL`), and `people.view_own`. — **VERIFIED**
  - Enforces `ALLOWED_SELF_PROFILE_KEYS` (`preferredName`, `phone`, `address`, `emergencyContact`, `photoPath`, optional matching `tenantId`). Rejects HR-controlled/salary/role/department/tenant overrides with `permission-denied`. — **VERIFIED**
  - Validates `photoPath` against `tenants/${tenantId}/employees/${employeeId}/profile/[a-zA-Z0-9._-]{1,128}` (no `..` traversal or cross-employee paths). — **VERIFIED**
  - Emits `employee.self_profile_updated` audit event logging only `updatedFields` (no personal values or `photoPath`). — **VERIFIED**

## 5. Storage Configuration & Initialization
- `firebase.json`: Added `"storage": { "rules": "storage.rules" }` and `"storage": { "host": "127.0.0.1", "port": 9199 }` in `emulators`. — **VERIFIED**
- `src/lib/firebase.ts`: Added `isFirebaseStorageConfigured()` and `getFirebaseStorage()` using the existing singleton `getFirebaseApp()`. — **VERIFIED**
- `src/services/profilePhotoService.ts`: Implemented `buildEmployeeProfilePhotoPath`, `isAuthorizedEmployeePhotoPath`, `uploadEmployeeProfilePhoto`, `resolveEmployeeProfilePhotoUrl`, `deleteEmployeeProfilePhoto`, and `formatProfilePhotoStorageError`, strictly gated to `sessionMode === 'live'`. — **VERIFIED**
- `src/components/EmployeeProfileView.tsx` & `src/components/live/LivePeopleView.tsx`: Added full photo selection, MIME/2MB validation, preview, confirm, progress bar, error + retry, replace, remove, orphan cleanup on profile-update failure, and honest unavailable state when `storageConfigured` is false. — **VERIFIED (code & build)**; live upload execution **NOT VERIFIED / BLOCKED** without Firebase Storage project enablement.

## 6. Storage Path & Security Rules
- Canonical path: `/tenants/{tenantId}/employees/{employeeId}/profile/{fileName}`.
- `storage.rules` verifies: `request.auth != null`, `email_verified == true`, `/users/{uid}.status == 'ACTIVE'`, `tenantId` match, `employeeId` match for writes/deletes, `size > 0 && size <= 2 * 1024 * 1024`, `image/(jpeg|png|webp)` content type, and default deny on `/{allPaths=**}`.

## 7. Read/Write Authorization Matrix

| Operation | Owner Employee (Verified, ACTIVE) | Same-Tenant HR/Admin | Other Employee / Cross-Tenant | Unverified / Inactive |
|---|---|---|---|---|
| Read own profile photo | Allowed | Allowed | Denied | Denied |
| Create / Replace own photo (`<=2MB`, JPEG/PNG/WebP) | Allowed | Denied | Denied | Denied |
| Delete own photo | Allowed | Denied | Denied | Denied |
| Upload unsupported type or `>2MB` | Denied | Denied | Denied | Denied |
| Access any other Storage path | Denied | Denied | Denied | Denied |

## 8. Firestore Security Findings
- Audited `firestore.rules`: All backend collections (`/platformAdmins`, `/tenants`, `/employees`, `/employeeIdentifiers`, `/invitations`, `/attendance`, `/attendanceCorrections`, `/leaves`, `/leaveBalances`, `/holidays`, `/payroll`, `/compensation`, `/payslips`, `/payrollPeriodLocks`, `/auditLogs`) enforce `allow read, write: if false;` for direct client SDKs, mediating all access through Cloud Functions. `/users/{uid}` permits only self-get, same-tenant HR/Admin list/get, and strictly scoped `displayName` self-update. — **VERIFIED**

## 9. Employee Document-Access Decision
- No `/documents` Firestore collection or document Cloud Function exists in `functions/src/`. Per security policy, Live employee documents remain **NOT APPLICABLE / UNAVAILABLE** with an honest unavailable state in `EmployeeProfileView` (`mode="live"`), and `documents` remains in `DEMO_ONLY_MODULES`. No synthetic documents are exposed in Live mode. — **VERIFIED**

## 10. Demo/Live Separation Tests
- `uploadEmployeeProfilePhoto` and `deleteEmployeeProfilePhoto` explicitly throw when `sessionMode !== 'live'`. — **VERIFIED**
- Live profile photos are resolved via `getDownloadURL` from `photoPath` in memory and never persisted to `localStorage`. — **VERIFIED**

## 11. Security Test Results
- `npm test` (`tests/employeePortalRedesign.test.ts` + full suite): **149 passed, 0 failed** (23 suites). — **VERIFIED**
- `npm run lint`, `npm run lint:functions`, `npm run build:functions`, `npm run build`: **Passed**. — **VERIFIED**

## 12. Emulator Test Results
- `npm run test:rules:emulator` (Firestore & Storage rules emulator): **BLOCKED / NOT VERIFIED** locally because `firebase` CLI is not installed in this environment.

## 13. Browser QA Evidence
- **NOT VERIFIED / BLOCKED**: No browser automation tooling (Chrome DevTools MCP, Playwright, Puppeteer, or Chromium) is available in this environment. No screenshots were captured or fabricated.

## 14. Deployment Status
- Production deployment: **NOT PERFORMED** (prohibited).
- Staging deployment: **NOT PERFORMED** (deferred; `.github/workflows/deploy-staging.yml` `deploy_targets` does not yet include `storage` until staging Storage is enabled in `vetanos-hrms-staging`).

## 15. Remaining Infrastructure Blockers
1. `firebase` CLI / Firebase Emulator Suite unavailable locally for Storage & Firestore Rules emulator execution.
2. Firebase Storage bucket enablement & `storage` target addition in `deploy-staging.yml` for `vetanos-hrms-staging`.
3. Live authenticated synthetic Employee test account & browser QA tooling unavailable locally.

## 16. Exact Files Changed
- `firebase.json`
- `storage.rules`
- `src/lib/firebase.ts`
- `functions/src/employee/types.ts`
- `functions/src/employee/employeeCore.ts`
- `functions/src/index.ts`
- `src/services/employeeMasterService.ts`
- `src/services/profilePhotoService.ts` (new)
- `src/components/EmployeeProfileView.tsx`
- `src/components/live/LivePeopleView.tsx`
- `tests/employeePortalRedesign.test.ts`
- `docs/TASK_06_18_EMPLOYEE_LIVE_VALIDATION_STORAGE_SECURITY.md` (new)

## 17. Commit SHA & PR URL
- Updated after commit and push.
