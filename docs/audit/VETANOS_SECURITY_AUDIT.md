# VetanOS 2.0 — Security Audit

## 1. Verified Security Controls (Preserved)
- **Authentication**: Email/Password only (`authService.ts`), non-enumerating password reset, fail-closed session revalidation (`AuthContext.tsx`).
- **Platform vs. Tenant Separation**: `PLATFORM_SUPER_ADMIN` and `PLATFORM_SUPPORT` live in `/platformAdmins/{uid}` and are excluded from `RoleCode` / `SUPPORTED_ROLES`; tenant `SUPER_ADMIN` never grants platform privileges.
- **TASK 05.1.1 Fix 1 Preserved**: `TenantMetadataDto` exposes strictly 7 fields (`tenantId`, `name`, `status`, `planCode`, `primaryDomain`, `createdAt`, `updatedAt`), excluding `ownerUid`, `createdByUid`, `updatedByUid`, and `statusReason`.
- **Firestore Rules (`firestore.rules`)**: Deny-by-default on `/platformAdmins`, `/tenants`, `/employees`, `/attendance`, `/attendanceCorrections`, `/leaves`, `/payroll`, `/compensation`, and `/auditLogs`.

## 2. Verified Security Findings (Documented for Human Approval — Not Altered Unilaterally)
1. **SEC-01 (HIGH) — Client Error Serialization of Auth Metadata (`src/lib/firebase.ts`)**:
   - `handleFirestoreError()` serializes `userId`, `email`, `providerInfo`, and `tenantId` into `console.error` and thrown `Error(JSON.stringify(errInfo))` when `fetchUserProfile` / `listTenantUserProfiles` fails.
   - **Recommendation**: Strip `email` and `providerInfo` from thrown `Error` messages and log only sanitized error codes/operation types.
2. **SEC-02 (HIGH) — 1-Hour Firebase ID Token Revocation Window (`functions/src/index.ts`)**:
   - After `revokeRefreshTokens(uid)` on `SUSPENDED`/`INACTIVE`, existing JWTs remain valid up to 60 minutes unless server callables check `verifyIdToken(token, true)` or `tokensValidAfterTime`.
   - **Note**: Existing `/users/{uid}.status` DB checks in `provisioningCore.ts` and `attendanceCore.ts` already block deactivated/suspended users on every callable! However, `verifyPlatformAdminCaller` / `AuthContext` still benefit from explicit `checkRevoked` on high-risk actions.
3. **SEC-03 (HIGH) — Initial Password Provisioning vs. Invitation Links (`functions/src/provisioningCore.ts`)**:
   - `provisionEmployeeAccount` returns `initialPassword` to HR instead of using `generatePasswordResetLink` + `generateEmailVerificationLink` (planned for TASK 05.3).
4. **SEC-04 (MEDIUM) — Unreviewed TASK 05.1.1 Fix 2 (`functions/src/tenant/tenantCore.ts`)**:
   - `executeAssignPlatformAdmin` falls back to caller-supplied `rawInput.displayName` if `authUser.displayName` is empty. Retained untouched for explicit Fix 2 review.
5. **SEC-05 (MEDIUM) — No Server-Side Rate Limiting on Callables**:
   - Cloud Functions v2 callables rely on Firebase Auth / App Check defaults; App Check (`enforceAppCheck: true`) and abuse throttling are not yet enabled.
