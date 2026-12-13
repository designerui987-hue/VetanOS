# VetanOS — TASK 06.17: Employee Portal Redesign, Strict Role-Based Navigation & Personal Profile Experience

**Branch:** `feat/task-06-17-employee-portal-redesign`  
**Base:** `origin/main` (`4b9fd69`, TASK 06.16 PR #25 merged)

## 1. Objective & Problem Solved

Previously, users with the `EMPLOYEE` role (including Demo Preview Employee personas) could see HR/Admin-oriented navigation items, the company-wide entity selector, and a one-row employee directory table in `PeopleModule` or a minimal `/users` card in `LivePeopleView`.

TASK 06.17 enforces a strict, employee-centric self-service portal across both **Demo Preview** and **Live Authenticated** modes:
- **Strict self-service navigation** (`My Home`, `My Attendance`, `My Leave & Holidays`, `My Profile`, `My Documents` in Demo Preview only, `My Payslips`).
- **Complete personal profile experience** (`EmployeeProfileView`) replacing the one-row table.
- **Controlled personal field editing** via `updateOwnPersonalProfile` (Live) and `DEMO_SELF_PROFILE_STORAGE_KEY` (Demo Preview).
- **Documented Firebase Storage security rules** (`storage.rules`) with honest UI gating for Live photo uploads until Firebase Storage is enabled.

---

## 2. Role-Based Navigation & Scope Isolation

### Module Access (`src/rbac/moduleAccess.ts`, `src/App.tsx`)
- Added `EMPLOYEE_PORTAL_MODULES` (`dashboard`, `attendance`, `leave`, `people`, `documents`, `payroll`) and `isEmployeeSelfServiceRole(role)`.
- Updated `isWorkspaceModuleAuthorized(moduleId, isDemoPreview, canAccessRbacModule, role)` so `EMPLOYEE` is denied access to all company-wide modules (`organization`, `onboarding`, `recruitment`, `performance`, `expenses`, `assets`, `reports`, `settings`), as well as `documents` in Live mode.
- `App.tsx` passes `rbac.principal?.role ?? store.persona.role` to `isWorkspaceModuleAuthorized()` so direct URL/hash navigation to unauthorized modules is blocked.

### Workspace Shell (`src/components/WorkspaceShell.tsx`)
- `visibleNavItems` filters navigation strictly to `EMPLOYEE_PORTAL_MODULES` when `isEmployeePortal` is true and applies employee-centric labels:
  - `dashboard` → `My Home`
  - `attendance` → `My Attendance`
  - `leave` → `My Leave & Holidays`
  - `people` → `My Profile`
  - `documents` → `My Documents` (Demo Preview only)
  - `payroll` → `My Payslips`
- `canSearchEmployees` is disabled (`!isEmployeePortal && ...`), removing Quick Jump employee search for `EMPLOYEE`.
- The `All Entities` legal-entity selector is hidden when `isEmployeePortal` is true.

### Documents & Notifications Isolation
- `src/components/modules/DocumentsModule.tsx`: When `store.isEmployeeSelfService` is true, `DEMO_DOCUMENTS` is filtered to `d.ownerName === store.persona.name || d.category === 'POLICY'` and KPI counts reflect the scoped dataset.
- `src/state/useHrmsStore.ts`: `getVisibleNotifications` continues to scope notifications strictly to the active persona/employee.

---

## 3. Personal Profile Experience (`src/components/EmployeeProfileView.tsx`)

Replaced the one-row table in `PeopleModule.tsx` (Demo) and the `/users` card in `LivePeopleView.tsx` (Live `self_only`) with `EmployeeProfileView`:
1. **Profile Identity Header Card**: Avatar (uploaded photo in Demo Preview or initials fallback), full name, preferred name, employment status badge, job title, department, employee ID, and actions (`Update Photo` in Demo Preview, `Edit Personal Info`).
2. **Personal Information**: Preferred name, work email (read-only), personal email (Demo Preview), phone, address, and emergency contact.
3. **Employment Information (HR-Controlled, Read-Only)**: Job title, department, employment type, employment status, joining date, reporting manager, work location, and legal entity — clearly marked as HR-controlled.
4. **Compensation & Payslip Privacy Card**: Links directly to `My Payslips` without exposing company-wide payroll data.
5. **My Documents Summary**: Displays scoped personal & policy documents in Demo Preview with navigation to `My Documents`.

---

## 4. Self-Service Backend Contract & Security Boundaries

- **Types (`functions/src/employee/types.ts`)**: Added optional personal fields (`preferredName`, `personalEmail`, `phone`, `address`, `emergencyContact`) to `EmployeeMasterRecord` and `EmployeeDirectoryDto`, plus `UpdateOwnPersonalProfileInput`.
- **Core Logic (`functions/src/employee/employeeCore.ts`)**: Added `executeUpdateOwnPersonalProfile()`:
  - Verifies active authenticated caller (`verifyEmployeeCaller`) and `people.view_own` permission.
  - Enforces a strict `ALLOWED_SELF_PROFILE_KEYS` allowlist (`preferredName`, `phone`, `address`, `emergencyContact`, optional matching `tenantId`).
  - Rejects any HR-controlled or privileged field (`department`, `designation`, `employmentStatus`, `role`, `employeeId`, `workEmail`, etc.) with `permission-denied`.
  - Rejects cross-tenant `tenantId` overrides with `permission-denied`.
  - Updates `/employees/{tenantId}__{employeeId}` transactionally and writes an `employee.self_profile_updated` audit event (`functions/src/rbac/auditEvents.ts`).
- **Cloud Function & Client Service**: Exported `updateOwnPersonalProfile` (`region: 'us-central1'`) in `functions/src/index.ts` and added `callUpdateOwnPersonalProfile()` in `src/services/employeeMasterService.ts`.
- **Demo Preview Isolation (`src/state/useHrmsStore.ts`)**: Added `DEMO_SELF_PROFILE_STORAGE_KEY` (`vetanos_demo_preview_self_profile_v1`) and `updateSelfPersonalProfile()`. Never loaded or written in Live mode, and cleared on `resetDemoData()`.

---

## 5. Profile Photo Validation & Firebase Storage Rules

- **Client Validation (`validateProfilePhotoFile`)**: Allows only `image/jpeg`, `image/png`, and `image/webp` up to `2 MB` (`MAX_PROFILE_PHOTO_BYTES`).
- **Security Rules (`storage.rules`)**: Added tenant- and employee-scoped Firebase Storage rules for `/tenants/{tenantId}/employees/{employeeId}/profile/{fileName}` requiring authenticated, email-verified, `ACTIVE` user accounts matching `tenantId` and `employeeId`, enforcing `2 MB` max size and `image/(jpeg|png|webp)` content types.
- **Infrastructure Limitation (Honest Status)**: Firebase Storage is not yet enabled in `firebase.json` or initialized in `src/lib/firebase.ts`. Accordingly, Live mode honestly disables photo uploads with a clear notice rather than simulating a fake upload, while Demo Preview supports local browser photo preview/replace/remove.

---

## 6. Verification & Environment Limitations

- **Verified locally**: Automated unit & integration tests (`npm test`), TypeScript check (`npm run lint`), Cloud Functions lint & build (`npm run lint:functions`, `npm run build:functions`), and Vite production build (`npm run build`).
- **Not available in local environment**: `firebase` CLI, `gcloud` CLI, Chrome DevTools MCP, and Playwright/Chromium are not installed locally, so `npm run test:rules:emulator` and live browser visual QA were not executed locally and rely on CI / staging verification.
