# VetanOS 2.0 — Verified Bug Tracker

| ID | Severity | Module / File | Root Cause | Status |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | **High** | `src/lib/firebase.ts` (`handleFirestoreError`) | Serialized `userId`, `email`, `providerInfo` into `console.error` and thrown `Error` JSON | **Fixed (TASK 05.1.2 — `67e6d23`)** |
| **BUG-02** | **High** | `functions/src/index.ts` (`getDirectReportEmployeeIds`) | Hardcoded `.limit(200)` truncated manager reporting trees >200 reports | **Fixed (`fetchAllMatchingDocs` + `Set` dedup)** |
| **BUG-03** | **High** | `src/services/userProfileService.ts` (`listTenantUserProfiles`) | Hardcoded `limit(100)` with no cursor pagination | **Fixed (TASK 05.1.2 / 05.1.2.1 — snapshot-backed cursor + `firestore.indexes.json`)** |
| **BUG-04** | **Medium** | `src/App.tsx` | Synchronous imports of all 11 modules created a `1,207.53 kB` monolithic JS bundle | **Fixed (`React.lazy` + `Suspense` — `120ab6e`)** |
| **BUG-05** | **Medium** | `src/services/userProfileService.ts` | Duplicate `SUPPORTED_ROLES` definition instead of importing from `src/rbac/index.ts` | **Fixed (Re-exported canonical `SUPPORTED_ROLES` + drift test)** |
| **BUG-06** | **Medium** | `src/data/vetanosSeed.ts` (`calculateIndianPayroll`) | Floating-point multipliers in Demo Preview illustrative payroll estimator | **Open — Financial Blocker (Requires Owner/CA Spec Approval)** |
| **BUG-07** | **Low** | `src/components/live/LiveAttendanceView.tsx` | `handleLoadMore` / `handleLoadMoreCorrections` appended pages without ID deduplication | **Fixed (`Set` deduplication — `120ab6e`)** |
| **BUG-08** | **Low** | `vite.config.ts` | Used `__dirname` triggering Vite 8 `configLoader: 'native'` warning | **Fixed (`import.meta.dirname`)** |

*(Summary: 7 of 8 verified bugs fixed and covered by automated tests; 1 remaining financial specification blocker `BUG-06` intentionally left unchanged.)*
