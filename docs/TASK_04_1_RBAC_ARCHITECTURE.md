# VetanOS — TASK 04.1 Role-Based Access Control (RBAC) Architecture

This document describes the centralized, tenant-scoped Role-Based Access Control (RBAC) foundation implemented for VetanOS HRMS.

## 1. Single Source of Truth Architecture

All RBAC roles, permission identifiers, role-permission mappings, authorization evaluators, payroll maker/checker checks, and audit-event builders live under **`functions/src/rbac/`** as pure TypeScript with zero Node.js or `firebase-admin` imports:

| File | Responsibility |
| --- | --- |
| `functions/src/rbac/permissions.ts` | Canonical 7 `RoleCode` values, 7 `RbacModule` values, 45 explicit action-level `Permission` identifiers, and `MODULE_ACCESS_PERMISSIONS` |
| `functions/src/rbac/policy.ts` | Authoritative `ROLE_PERMISSION_MATRIX` and `ASSIGNABLE_ROLES_BY_CALLER` hierarchy |
| `functions/src/rbac/evaluator.ts` | Centralized `authorizeAction`, `authorizeAccountManagementAction`, `canAccessModule`, `getAccessibleModules`, and `validatePrincipalIntegrity` |
| `functions/src/rbac/makerChecker.ts` | Trusted `evaluatePayrollMakerChecker` enforcing separation of duties (preparer or prior modifier cannot approve) and payroll stage immutability |
| `functions/src/payrollAuthorizationCore.ts` | Tested server-side authorization core (`executeAuthorizePayrollTransition`) verifying Firebase Auth UID against Firestore `/users/{uid}`, ignoring client claims, enforcing maker/checker, and emitting sanitized audit events *(NOT yet an exposed or deployed Firebase callable)* |
| `functions/src/rbac/auditEvents.ts` | Extensible `AuditEventRecord` schema and `createSafeAuditEvent` / `sanitizeAuditMetadata` credential-stripping builder |
| `src/rbac/index.ts` | Frontend re-export barrel + `buildLiveRbacPrincipal` and `buildDemoRbacPrincipal` |
| `src/hooks/useRbac.ts` | React hook deriving Live permissions strictly from verified Firebase Auth + Firestore `/users/{uid}` profile (and isolating Demo Preview permissions) |

Because `functions/src/rbac/` is self-contained inside `functions/src/`, Firebase Cloud Functions deploy cleanly while the React web app imports the exact same definitions with zero policy drift.

## 2. Core Security Invariants

1. **Tenant-Scoped `SUPER_ADMIN`**: `SUPER_ADMIN` is strictly bound to its own `tenantId`. There is no global cross-tenant platform administrator.
2. **Trusted Identity Source**: Live permissions derive exclusively from verified Firebase Authentication (`emailVerified === true`) plus an `ACTIVE` Firestore `/users/{uid}` profile matching both UID and normalized email. Client-supplied roles, tenant IDs, or `localStorage` values are never trusted.
3. **Fail-Closed Account States**: `INACTIVE`, `SUSPENDED`, malformed statuses, missing profiles, and unverified emails fail closed with zero module or action access.
4. **Live vs. Demo Preview Isolation**: Demo Preview principals are tagged `sessionMode: 'demo_preview'` and are rejected whenever evaluating `environment: 'live'` operations or modules.
5. **UI Guards Are Defense-in-Depth Only**: Hiding navigation items, tabs, or buttons improves UX, while authoritative enforcement runs in Firebase Cloud Functions (`functions/src/provisioningCore.ts`) and Firestore Security Rules (`firestore.rules`).

## 3. Role-to-Permission Matrix (7 Roles × 45 Permissions)

| Module / Permission | `SUPER_ADMIN` | `TENANT_ADMIN` | `HR_ADMIN` | `MANAGER` | `PAYROLL_ADMIN` | `PAYROLL_REVIEWER` | `EMPLOYEE` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Dashboard** | | | | | | | |
| `dashboard.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `dashboard.view_team` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `dashboard.view_organization` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
| **People** | | | | | | | |
| `people.view_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `people.view_directory` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `people.view_team` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `people.view_all` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
| `people.create` | ✓ | ✓ | ✓ | — | — | — | — |
| `people.update` | ✓ | ✓ | ✓ | — | — | — | — |
| `people.manage_accounts` | ✓ | ✓ | ✓ | — | — | — | — |
| **Attendance** | | | | | | | |
| `attendance.view_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `attendance.view_team` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `attendance.view_all` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
| `attendance.check_in` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `attendance.check_out` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `attendance.request_regularization` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `attendance.review_regularization` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| **Leave** | | | | | | | |
| `leave.view_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `leave.view_team` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `leave.view_all` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
| `leave.apply` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `leave.cancel_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `leave.approve` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `leave.reject` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `leave.manage_policy` | ✓ | ✓ | ✓ | — | — | — | — |
| **Payroll** | | | | | | | |
| `payroll.view_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `payroll.view_team` | ✓ | — | — | — | — | — | — |
| `payroll.view_all` | ✓ | — | — | — | ✓ | ✓ | — |
| `payroll.prepare` | ✓ | — | — | — | ✓ | — | — |
| `payroll.calculate` | ✓ | — | — | — | ✓ | — | — |
| `payroll.submit_for_review` | ✓ | — | — | — | ✓ | — | — |
| `payroll.review` | ✓* | — | — | — | — | ✓ | — |
| `payroll.approve` | ✓* | — | — | — | — | ✓ | — |
| `payroll.lock` | ✓ | — | — | — | ✓ | — | — |
| `payroll.export` | ✓ | — | — | — | ✓ | — | — |
| **Compensation** | | | | | | | |
| `compensation.view_own` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `compensation.view_team` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `compensation.view_all` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
| `compensation.manage` | ✓ | — | — | — | ✓ | — | — |
| **Administration** | | | | | | | |
| `administration.view_users` | ✓ | ✓ | ✓ | — | — | — | — |
| `administration.provision_users` | ✓ | ✓ | ✓ | — | — | — | — |
| `administration.update_user_status` | ✓ | ✓ | ✓ | — | — | — | — |
| `administration.assign_roles` | ✓ | ✓ | ✓ | — | — | — | — |
| `administration.manage_tenant_settings` | ✓ | ✓ | — | — | — | — | — |
| `administration.view_audit_logs` | ✓ | ✓ | — | — | — | — | — |

*\*`SUPER_ADMIN` remains unconditionally subject to payroll maker/checker separation (`preparedByUid !== actor.uid` and `actor.uid` not in `modifiedByUids`).*

## 4. Account Administration Hierarchy

Enforced identically across `functions/src/rbac/policy.ts`, `functions/src/provisioningCore.ts`, `src/services/provisioningPolicy.ts`, and `firestore.rules`:

- `SUPER_ADMIN`: may assign/manage all 7 roles strictly within its own tenant (never self-status modification).
- `TENANT_ADMIN`: may assign/manage `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` within its own tenant.
- `HR_ADMIN`: may assign/manage `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE` within its own tenant.
- `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE`: zero user provisioning or account status management permissions.

## 5. Payroll Maker/Checker Separation (`evaluatePayrollMakerChecker`)

- **Preparer and prior modifiers cannot approve own run**: `review` and `approve` require a recorded `preparedByUid` and reject `preparedByUid === principal.uid` OR `modifiedByUids.includes(principal.uid)` with `SELF_APPROVAL_PROHIBITED` for every role, including `SUPER_ADMIN` and `PAYROLL_REVIEWER`.
- **Reviewer cannot modify calculations**: Active, verified, same-tenant `PAYROLL_REVIEWER` accounts are explicitly blocked from `prepare`, `calculate`, and `submit_for_review` with `CHECKER_MODIFICATION_PROHIBITED` (after principal integrity and tenant isolation checks fail closed first).
- **Explicit lock & export stages**: `lock` requires `payroll.lock`, `stage === 'REVIEWED'`, and an independent `approvedByUid` (neither preparer nor prior modifier); `export` requires `payroll.export` and `stage === 'LOCKED' | 'EXPORTED'`.
- **Immutability**: Once `LOCKED` or `EXPORTED`, any attempt to prepare, calculate, submit, review, approve, or re-lock fails with `PAYROLL_IMMUTABLE`.

## 6. Backend Exposure & Deployment Matrix

TASK 04.1 explicitly distinguishes between a tested authorization core, an exposed Firebase callable in `functions/src/index.ts`, and a deployed Firebase callable:

| Capability | Tested Authorization Core | Exposed Firebase Callable (`functions/src/index.ts`) | Deployed Firebase Callable |
| --- | :---: | :---: | :---: |
| Employee Account Provisioning (`executeProvisionEmployeeAccount` / `provisionEmployeeAccount`) | Yes (`functions/src/provisioningCore.ts`) | Yes (`provisionEmployeeAccount`) | No (not deployed in TASK 04.1) |
| Account Status Synchronization (`executeUpdateEmployeeAccountStatus` / `updateEmployeeAccountStatus`) | Yes (`functions/src/provisioningCore.ts`) | Yes (`updateEmployeeAccountStatus`) | No (not deployed in TASK 04.1) |
| Payroll Maker/Checker Transition Guard (`executeAuthorizePayrollTransition`) | Yes (`functions/src/payrollAuthorizationCore.ts`) | **No** (deferred until live payroll Firestore schema & persistence exist) | **No** |

`executeAuthorizePayrollTransition` is intentionally NOT exported as an `onCall` callable yet because no live payroll Firestore schema or persistence layer exists, `/payroll` remains strictly locked (`allow read, write: if false`), and exposing an endpoint backed by client-supplied or stubbed payroll state would violate server-authoritative security.

## 7. Auditability Foundation & Current Limitations

- `functions/src/rbac/auditEvents.ts` defines typed `AuditEventRecord` payloads for `user.provisioned`, `user.role_changed`, `user.status_changed`, `payroll.reviewed`, `payroll.approved`, `payroll.locked`, and `payroll.exported`, and strips forbidden credential/PII fields (`password`, `initialPassword`, `token`, `secret`, `pan`, `aadhaar`, `bankAccount`, etc.).
- `executeProvisionEmployeeAccount`, `executeUpdateEmployeeAccountStatus`, and `executeAuthorizePayrollTransition` emit sanitized audit events via an optional `onAuditEvent` dependency hook.
- **Audit Persistence Deferred**: Live Firestore `/auditLogs` persistence and an audit log viewer are NOT implemented in TASK 04.1. `/auditLogs/{eventId}` remains explicitly denied (`allow read, write: if false`) in `firestore.rules` alongside `/tenants`, `/employees`, `/attendance`, `/leaves`, `/payroll`, and `/compensation`.
- **Not Deployed**: Neither Firebase Cloud Functions nor Firestore Security Rules were deployed as part of TASK 04.1.
