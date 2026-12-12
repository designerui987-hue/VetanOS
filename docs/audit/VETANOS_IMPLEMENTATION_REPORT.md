# VetanOS 2.0 — Implementation Report

## 1. Sprint Fixes Implemented
- **BUG-02 (`functions/src/index.ts`)**: Replaced `.limit(200)` in `getDirectReportEmployeeIds()` with `fetchAllMatchingDocs(q, 500)` + `Set` deduplication.
- **BUG-05 (`src/services/userProfileService.ts`, `tests/rbacFoundation.test.ts`)**: Replaced duplicate `SUPPORTED_ROLES` array with re-export from `../rbac` and added reference-equality drift test.
- **BUG-08 (`vite.config.ts`)**: Migrated `__dirname` to `import.meta.dirname`, eliminating Vite 8 native-loader warning while preserving `copy-unbundled-src-assets`, `@` alias, and `DISABLE_HMR`.
- **TASK 05.1.1 FIX 2 (`functions/src/tenant/tenantCore.ts`, `tests/tenantPlatformFoundation.test.ts`)**: Enforced strict `1–120` char validation on fallback `displayName` when Firebase Auth `displayName` is absent (no silent truncation), keeping Auth `displayName` authoritative when present.

## 2. TASK 05.2 — Employee Master Data Implemented
- **New modules**: `functions/src/employee/types.ts`, `functions/src/employee/employeeCore.ts`, `tests/employeeMasterFoundation.test.ts`.
- **Capabilities**:
  - Server-mediated `/employees/{tenantId}__{employeeId}` create, update, and RBAC-scoped paginated listing (`createEmployee`, `updateEmployee`, `listEmployees`).
  - Atomic `(tenantId, employeeId)` uniqueness via `/employeeIdentifiers/{tenantId}__{normalizedEmployeeId}` (`allow read, write: if false` in `firestore.rules`).
  - Configurable atomic sequence allocation via `/tenants/{tenantId}.employeeIdConfig`.
  - Per-tenant `workEmail` uniqueness, same-tenant `managerId` validation, self-reporting prevention, `EmployeeDirectoryDto` projection, and `employee.created` / `employee.updated` audit events.

## 3. Verification Status
- `npm test`: **100 passed, 0 failed, 0 skipped** across 12 suites.
- `npm run lint`, `npm run lint:functions`, `npm run build:functions`, `npm run build`: **all passed (exit 0)**, zero Vite `__dirname` warning.
- `npm run test:rules:emulator`: **not run locally** (`firebase` CLI not installed; runs in GitHub Actions CI on PR).

## 4. BUG-06 Financial Specification Decisions Required (Blocker)
`src/data/vetanosSeed.ts` (`calculateIndianPayroll`) uses floating-point arithmetic strictly as an **illustrative Demo Preview estimator** and was intentionally left unchanged. Before implementing Live Payroll, owner/CA approval is required on:
1. **Integer Minor Currency Units**: Store all monetary amounts in integer paise (`1 INR = 100 paise`) server-side.
2. **Rounding Policy**: Specify per-component rounding (`HALF_UP` / `ROUND_HALF_EVEN` / `CEIL` for ESIC / `FLOOR` for TDS) and whether rounding occurs per line item or on net pay.
3. **PF Applicability**: Confirm ₹15,000 basic wage ceiling, voluntary vs. statutory 12% cap, and admin/EDLI charges.
4. **ESIC Applicability**: Confirm ₹21,000 gross ceiling, 0.75% employee / 3.25% employer rates, and contribution-period lock-in rules.
5. **Professional Tax (PT)**: Confirm state-by-state slab tables (Karnataka, Telangana, Maharashtra, etc.) and February adjustment rules.
6. **TDS Treatment**: Confirm Old vs. New Regime slabs for the target Financial Year, standard deduction, 87A rebate, surcharge, and 4% Health & Education Cess.
7. **Effective Dates**: Define effective-date versioning for statutory tables and salary revisions.
8. **Loss-of-Pay (LOP) Formula**: Confirm calendar days in month (`28/29/30/31`) vs. fixed 30-day divisor vs. working days.
9. **Employer vs. Employee Contributions**: Define CTC breakdown vs. take-home deductions and statutory challan reporting.
