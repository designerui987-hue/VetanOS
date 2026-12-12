# VetanOS 2.0 — Controlled Upgrade Roadmap

1. **Immediate (Pending Approval)**:
   - Review & commit **TASK 05.1.1 — FIX 1 Final Adjustment** (7-field `TenantMetadataDto`).
   - Explicit review of **TASK 05.1.1 — FIX 2** (platform admin display-name fallback).
   - Approve & apply **BUG-01** (`handleFirestoreError` PII/email stripping) and **BUG-03** (`listTenantUserProfiles` cursor pagination).
2. **TASK 05.2 — Employee Master Data (`/employees`) & ID Uniqueness**:
   - Implement `/employees/{tenantId}__{employeeId}`, `/employeeIdentifiers` atomic uniqueness, configurable ID sequences, and remove `getDirectReportEmployeeIds` `.limit(200)` cap (`fetchAllMatchingDocs`).
3. **TASK 05.3 — Invitation & Account Activation Lifecycle**:
   - Replace `initialPassword` return with `/invitations` + Firebase Admin `generatePasswordResetLink` & `generateEmailVerificationLink`.
4. **TASK 05.4 — Role Expansion & Audit Log Viewer**:
   - Add `TENANT_OWNER` / `HR_EXECUTIVE`, consolidate duplicate `SUPPORTED_ROLES`, and build `/auditLogs` viewer UI.
5. **TASK 06 — Live Leave & India Payroll**:
   - Implement `/leaveRequests` and server-side integer-paise `/payrollRuns` after statutory/legal sign-off.
6. **Release Readiness**:
   - Add `firestore.indexes.json`, enable Firebase App Check on `onCall` functions, and execute staging deployment.
