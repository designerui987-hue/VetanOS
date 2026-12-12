# VetanOS 2.0 — Verified Bug Tracker

| ID | Severity | Module / File | Root Cause | Status |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | **High** | `src/lib/firebase.ts` (`handleFirestoreError`) | Serializes `userId`, `email`, `providerInfo` into `console.error` and thrown `Error` JSON | **Open (Awaiting Security Approval)** |
| **BUG-02** | **High** | `functions/src/index.ts` (`getDirectReportEmployeeIds`) | Hardcoded `.limit(200)` truncates manager reporting trees >200 reports once `/employees` is live | **Open (Deferred to TASK 05.2)** |
| **BUG-03** | **High** | `src/services/userProfileService.ts` (`listTenantUserProfiles`) | Hardcoded `limit(100)` with no cursor pagination truncates user directory >100 accounts | **Open (Awaiting Approval)** |
| **BUG-04** | **Medium** | `src/App.tsx` | Synchronous imports of all 11 modules created a `1,207.53 kB` monolithic JS bundle | **Fixed (`React.lazy` + `Suspense`)** |
| **BUG-05** | **Medium** | `src/services/userProfileService.ts` | Duplicate `SUPPORTED_ROLES` definition instead of importing from `src/rbac/index.ts` | **Open (Deferred to TASK 05.4)** |
| **BUG-06** | **Medium** | `src/data/vetanosSeed.ts` (`calculateIndianPayroll`) | Floating-point multipliers in Demo Preview payroll estimator | **Open (Requires Financial Spec Approval)** |
| **BUG-07** | **Low** | `src/components/live/LiveAttendanceView.tsx` | `handleLoadMore` / `handleLoadMoreCorrections` appended pages without ID deduplication | **Fixed (Deduplicated by ID)** |
| **BUG-08** | **Low** | `vite.config.ts` | Uses `__dirname` triggering Vite 8 `configLoader: 'native'` warning | **Open (Non-blocking, untouched per Vite comment)** |

*(Counts: 0 Critical, 3 High, 3 Medium, 2 Low — 2 fixed in this pass, 6 documented/deferred at approval gates.)*
