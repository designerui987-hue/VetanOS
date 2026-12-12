# VetanOS 2.0 — Controlled Upgrade Roadmap

1. **Completed Foundation & Bug Fixes**:
   - **TASK 05.1 / 05.1.1**: Multi-tenant `/tenants` lifecycle, `/platformAdmins` boundary, 7-field `TenantMetadataDto`, Admin Auth target check, validated `displayName` fallback (FIX 2).
   - **TASK 05.1.2 / 05.1.2.1**: Firestore error sanitization (`BUG-01`), snapshot-backed `/users` pagination (`BUG-03`), `firestore.indexes.json` composite index, Emulator compat fix.
   - **Remaining Safe Bugs**: Direct-report `>200` pagination (`BUG-02`), canonical `SUPPORTED_ROLES` consolidation (`BUG-05`), Vite `import.meta.dirname` (`BUG-08`).
   - **TASK 05.2**: Employee Master Data (`/employees`, `/employeeIdentifiers` atomic uniqueness, configurable ID sequence allocation, `createEmployee`/`updateEmployee`/`listEmployees` callables, >200 team scoping).
2. **TASK 05.3 — Invitation & Account Activation Lifecycle (Next)**:
   - Implement `/invitations` + `PENDING_INVITATION` → `INVITED` → `ACTIVE` state machine using Firebase Admin `generatePasswordResetLink` & `generateEmailVerificationLink`.
3. **TASK 05.4 — Role Expansion & Audit Log Viewer**:
   - Add `TENANT_OWNER` / `HR_EXECUTIVE` and `/auditLogs` viewer UI.
4. **BUG-06 & TASK 06 — Live Leave & India Payroll (Requires Financial/Legal Sign-Off)**:
   - Approve statutory & rounding specification (see `VETANOS_IMPLEMENTATION_REPORT.md` Section 4) before implementing server-side integer-paise `/payrollRuns` and `/leaveRequests`.
5. **Release Readiness**:
   - Enable Firebase App Check on `onCall` functions and execute staging deployment.
