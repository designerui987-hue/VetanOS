# VetanOS 2.0 — Repository Baseline (Phase 0)

## 1. Git & Working-Tree Baseline
- **Repository**: `https://github.com/designerui987-hue/VetanOS`
- **Branch**: `main` (tracking `origin/main` at `8ade4fa08491b001e33b58337966ad772608b1c1`)
- **Pre-existing Uncommitted Local Changes (Preserved)**:
  - `functions/src/tenant/types.ts` — TASK 05.1.1 Fix 1 final adjustment (`TenantMetadataDto` reduced to 7 fields, excluding `statusReason`)
  - `functions/src/tenant/tenantCore.ts` — `toTenantMetadataDto()` excluding `statusReason`
  - `tests/tenantPlatformFoundation.test.ts` — assertions verifying 7-field DTO and absence of `statusReason` & internal UIDs

## 2. Technology Stack
- **Frontend**: React 19 (`^19.0.1`), TypeScript (`^7.0.2`), Vite 8 (`^8.3.0`), Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`
- **Backend**: Firebase Cloud Functions v2 (`firebase-functions` `^7.4.0`, `firebase-admin` `^13.5.0`, Node.js 22 runtime, region `us-central1`)
- **Database & Auth**: Cloud Firestore (named DB `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`), Firebase Authentication (Email/Password only; Google Sign-In disabled)
- **CI**: GitHub Actions (`.github/workflows/ci.yml`) running `npm ci`, `lint:functions`, `build:functions`, `npm test`, `firebase-tools emulators:exec` (`npm run test:rules`), `npm run lint`, and `npm run build`

## 3. Implemented vs. Missing / Demo-Only Features
| Module | Live Mode Status | Demo Preview Status | Notes |
| :--- | :--- | :--- | :--- |
| **Auth & Session Revalidation** | Implemented | Implemented (Isolated) | `AuthContext.tsx`, `authService.ts` |
| **RBAC (7 Tenant Roles × 45 Permissions)** | Implemented | Implemented | `functions/src/rbac/*`, `src/rbac/index.ts` |
| **Tenant Foundation & Platform Boundary** | Implemented (Not Deployed) | N/A | `functions/src/tenant/*` (TASK 05.1 + 05.1.1) |
| **User Provisioning & Status Sync** | Implemented (No Invites) | N/A | `functions/src/provisioningCore.ts` |
| **Dashboard** | Implemented (`/users` summary) | Implemented | `LiveDashboardView.tsx`, `DashboardModule.tsx` |
| **People & Org** | Partial (`/users` accounts only; `/employees` missing) | Implemented | `LivePeopleView.tsx`, `PeopleModule.tsx` |
| **Attendance & Corrections** | Implemented (Not Deployed) | Implemented | `LiveAttendanceView.tsx`, `functions/src/attendance/*` |
| **Leave & Holidays** | Placeholder (`LiveWorkspacePlaceholder`) | Implemented | `LeaveModule.tsx` |
| **India Payroll** | Placeholder (`LiveWorkspacePlaceholder`); `payrollAuthorizationCore.ts` unexposed | Implemented | `PayrollModule.tsx`, `vetanosSeed.ts` |

## 4. Baseline Verification (Prior to Audit Edits)
- `npm run lint:functions`: **Passed**
- `npm run build:functions`: **Passed**
- `npm test`: **92 passed, 0 failed, 0 skipped** (10 suites)
- `npm run lint`: **Passed**
- `npm run build`: **Passed** (single JS chunk `1,207.53 kB` / `333.07 kB` gzipped — chunk-size warning)
- `npm run test:rules:emulator`: **Not run locally** (`firebase` CLI not installed; runs in GitHub Actions CI)
