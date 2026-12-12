# VetanOS 2.0 — Technical & Architecture Audit

## 1. Architecture Overview
- **Strengths**:
  - Single-source-of-truth RBAC in `functions/src/rbac/` shared cleanly with `src/rbac/index.ts`.
  - Strict Live vs. Demo Preview isolation (`sessionMode` tagging + dedicated `localStorage` keys).
  - Server-mediated Live Attendance & Tenant/Platform operations via Cloud Functions v2 with Firestore deny-by-default rules.
  - Authoritative IST (`Asia/Kolkata`) date handling (`src/utils/istDate.ts` and `functions/src/attendance/types.ts`).

## 2. Verified Technical Findings
1. **Frontend Bundle Monolith (MEDIUM — Fixed in this pass)**:
   - `src/App.tsx` synchronously imported all 11 workspace views/modules, producing a `1,207.53 kB` single JS chunk.
   - **Fix Applied**: Converted workspace shell, Live views, and Demo modules to `React.lazy()` + `Suspense`.
2. **Paginated List Append Deduplication (LOW — Fixed in this pass)**:
   - `LiveAttendanceView.tsx` appended `res.records` and `res.corrections` directly without deduplicating by `attendanceId` / `correctionId` across page boundaries.
   - **Fix Applied**: Added `Set`-based deduplication on append.
3. **Unbounded/Truncated Secondary Queries (HIGH — Deferred to Approval/TASK 05.2)**:
   - `functions/src/index.ts` `getDirectReportEmployeeIds` uses `.limit(200)` when querying `/employees` (currently empty until TASK 05.2).
   - `src/services/userProfileService.ts` `listTenantUserProfiles` uses `limit(100)` with no cursor pagination.
4. **Duplicate Role Constants (MEDIUM — Deferred)**:
   - `src/services/userProfileService.ts` duplicates `SUPPORTED_ROLES` instead of importing from `src/rbac/index.ts`.
5. **Floating-Point Demo Payroll Math (MEDIUM — Requires Financial Spec Approval)**:
   - `src/data/vetanosSeed.ts` (`calculateIndianPayroll`) uses floating-point multipliers (`* 0.4`, `* 0.12`, `* 0.0075`, `* 1.04`) in Demo Preview. Live Payroll must execute server-side using integer minor currency units (paise) after statutory specification sign-off.
6. **Missing Composite Indexes (`firestore.indexes.json`) (LOW — Documented)**:
   - No `firestore.indexes.json` exists; `functions/src/index.ts` uses single-field `tenantId` queries with `startAfter` batching or `FieldPath.documentId()` ordering to avoid index errors. Dedicated composite indexes should be added before high-volume production rollout.
