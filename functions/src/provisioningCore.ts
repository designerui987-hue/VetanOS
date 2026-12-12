import {
  ASSIGNABLE_ROLES_BY_CALLER,
  AuditEventRecord,
  Permission,
  RoleCode,
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  UserAccountStatus,
  VALID_ACCOUNT_STATUSES,
  authorizeAction,
  canCallerAssignRole,
  createSafeAuditEvent,
  isSupportedRole,
  isValidAccountStatus,
} from './rbac';
import { resolveAndVerifyOperationalTenant } from './tenant/tenantCore';
import type { TenantRecord } from './tenant/types';

export {
  ASSIGNABLE_ROLES_BY_CALLER,
  SUPPORTED_ROLES,
  VALID_ACCOUNT_STATUSES,
  canCallerAssignRole,
  isSupportedRole,
  isValidAccountStatus,
};
export type { AuditEventRecord, RoleCode, UserAccountStatus };

export interface CallerAuthContext {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface StoredUserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: UserAccountStatus;
}

export interface ProvisionEmployeeInput {
  email: string;
  displayName: string;
  employeeId: string;
  role: RoleCode;
  /** Optional tenantId validated strictly against caller's own tenantId. */
  tenantId?: string;
  /** Optional initial status (ACTIVE or INACTIVE; defaults to ACTIVE). */
  status?: 'ACTIVE' | 'INACTIVE';
  /** Optional HR-specified initial password; securely generated if omitted. */
  initialPassword?: string;
}

export interface ProvisionEmployeeResult {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE';
  /** Returned one-time to the authorized HR caller; NEVER persisted to Firestore or logs. */
  initialPassword: string;
  passwordGenerated: boolean;
}

export interface UpdateEmployeeAccountStatusInput {
  targetUid: string;
  nextStatus: UserAccountStatus;
}

export interface UpdateEmployeeAccountStatusResult {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  previousStatus: UserAccountStatus;
  status: UserAccountStatus;
  authDisabled: boolean;
}

export type ProvisioningErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'invalid-argument'
  | 'already-exists'
  | 'not-found'
  | 'failed-precondition'
  | 'internal';

export class ProvisioningError extends Error {
  readonly code: ProvisioningErrorCode;

  constructor(code: ProvisioningErrorCode, message: string) {
    super(message);
    this.name = 'ProvisioningError';
    this.code = code;
  }
}

export interface ProvisioningDependencies {
  getCallerProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById?: (tenantId: string) => Promise<TenantRecord | null>;
  createAuthUser: (params: {
    email: string;
    password: string;
    displayName: string;
    disabled: boolean;
  }) => Promise<{ uid: string }>;
  deleteAuthUser: (uid: string) => Promise<void>;
  writeUserProfile: (profile: StoredUserProfileRecord) => Promise<void>;
  generateInitialPassword: () => string;
  /** Optional audit hook receiving sanitized AuditEventRecord (never contains passwords/tokens). */
  onAuditEvent?: (event: AuditEventRecord) => void | Promise<void>;
}

export interface AccountStatusDependencies {
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById?: (tenantId: string) => Promise<TenantRecord | null>;
  getAuthUserDisabled: (uid: string) => Promise<boolean>;
  setAuthUserDisabled: (uid: string, disabled: boolean) => Promise<void>;
  updateUserProfileStatus: (uid: string, status: UserAccountStatus) => Promise<void>;
  revokeRefreshTokens?: (uid: string) => Promise<void>;
  /** Optional audit hook receiving sanitized AuditEventRecord (never contains passwords/tokens). */
  onAuditEvent?: (event: AuditEventRecord) => void | Promise<void>;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function buildTrustedLivePrincipal(
  callerAuth: CallerAuthContext,
  profile: StoredUserProfileRecord
): TrustedAuthPrincipal {
  return {
    uid: profile.uid,
    email: profile.email,
    emailVerified: callerAuth.emailVerified,
    tenantId: profile.tenantId,
    employeeId: profile.employeeId,
    role: profile.role,
    status: profile.status,
    sessionMode: 'live',
  };
}

function validateInitialPassword(password: string): void {
  if (password.length < 8 || password.length > 128) {
    throw new ProvisioningError(
      'invalid-argument',
      'Initial password must be between 8 and 128 characters.'
    );
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new ProvisioningError(
      'invalid-argument',
      'Initial password must contain both letters and numbers.'
    );
  }
}

/**
 * Authoritative server-side administrator identity validator.
 * Enforces strict parity with client identity rules and never trusts client-supplied
 * role, tenant, or identity claims:
 * 1. Verified callable authentication UID exists and is valid.
 * 2. Verified token email exists and is valid.
 * 3. Token email_verified is strictly true.
 * 4. Stored Firestore /users/{uid} profile exists with exact matching UID.
 * 5. Stored profile email matches token email after trimming and lowercasing.
 * 6. Stored profile tenantId is valid.
 * 7. Stored profile status is strictly ACTIVE.
 * 8. Stored profile role is valid and authorized for account administration.
 */
export async function verifyAuthorizedAdminCaller(
  callerAuth: CallerAuthContext | null | undefined,
  getCallerProfile: (uid: string) => Promise<StoredUserProfileRecord | null>,
  requiredPermission: Permission = 'administration.provision_users'
): Promise<StoredUserProfileRecord> {
  const callerUid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !callerUid || callerUid.length > 128 || !VALID_ID_PATTERN.test(callerUid)) {
    throw new ProvisioningError(
      'unauthenticated',
      'Authentication is required to perform administrator account operations.'
    );
  }

  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'permission-denied',
      'Your administrator email address must be verified before performing account management operations.'
    );
  }

  const tokenEmail =
    typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (
    !tokenEmail ||
    tokenEmail.length < 3 ||
    tokenEmail.length > 254 ||
    !BASIC_EMAIL_PATTERN.test(tokenEmail)
  ) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your authenticated token is missing a valid company email address.'
    );
  }

  const callerProfile = await getCallerProfile(callerUid);
  if (!callerProfile) {
    throw new ProvisioningError(
      'permission-denied',
      'No provisioned administrator profile was found for your account.'
    );
  }

  if (typeof callerProfile.uid !== 'string' || callerProfile.uid.trim() !== callerUid) {
    throw new ProvisioningError(
      'permission-denied',
      'Authenticated UID does not match the stored administrator profile.'
    );
  }

  const profileEmail =
    typeof callerProfile.email === 'string' ? normalizeEmail(callerProfile.email) : '';
  if (!profileEmail || profileEmail !== tokenEmail) {
    throw new ProvisioningError(
      'permission-denied',
      'Authenticated email does not match the stored administrator profile email.'
    );
  }

  const callerTenantId =
    typeof callerProfile.tenantId === 'string' ? callerProfile.tenantId.trim() : '';
  if (!callerTenantId || callerTenantId.length > 64 || !VALID_ID_PATTERN.test(callerTenantId)) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your administrator profile has an invalid tenant configuration.'
    );
  }

  const normalizedCaller: StoredUserProfileRecord = {
    ...callerProfile,
    uid: callerUid,
    email: profileEmail,
    tenantId: callerTenantId,
  };

  // Delegate role, status, and permission checks to centralized RBAC evaluator
  const callerPrincipal = buildTrustedLivePrincipal(callerAuth, normalizedCaller);
  const decision = authorizeAction(callerPrincipal, requiredPermission, {
    environment: 'live',
  });

  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  return normalizedCaller;
}

/**
 * Authoritative HR account provisioning workflow.
 * - Verifies caller authentication, UID/email consistency, verified email, ACTIVE profile,
 *   and tenant HR/Admin role via centralized RBAC policy (`administration.provision_users`
 *   and `administration.assign_roles`).
 * - Enforces strict tenant isolation (including tenant-scoped SUPER_ADMIN).
 * - Enforces the exact role assignment hierarchy.
 * - Creates Firebase Auth email/password user + Firestore /users/{uid} document.
 * - Rolls back (deletes) the newly created Firebase Auth user if Firestore write fails.
 * - Never writes plaintext passwords into Firestore or audit events.
 */
export async function executeProvisionEmployeeAccount(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ProvisionEmployeeInput> | null | undefined,
  deps: ProvisioningDependencies
): Promise<ProvisionEmployeeResult> {
  const callerProfile = await verifyAuthorizedAdminCaller(
    callerAuth,
    deps.getCallerProfile,
    'administration.provision_users'
  );
  if (deps.getTenantById) {
    await resolveAndVerifyOperationalTenant(callerProfile.tenantId, deps.getTenantById);
  }
  const callerPrincipal = buildTrustedLivePrincipal(callerAuth as CallerAuthContext, callerProfile);

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Provisioning payload is required.');
  }

  const email = typeof rawInput.email === 'string' ? normalizeEmail(rawInput.email) : '';
  const displayName = typeof rawInput.displayName === 'string' ? rawInput.displayName.trim() : '';
  const employeeId = typeof rawInput.employeeId === 'string' ? rawInput.employeeId.trim() : '';
  const role = rawInput.role;
  const requestedTenantId =
    typeof rawInput.tenantId === 'string' && rawInput.tenantId.trim().length > 0
      ? rawInput.tenantId.trim()
      : callerProfile.tenantId;
  const status: 'ACTIVE' | 'INACTIVE' =
    rawInput.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

  // Centralized RBAC tenant isolation check (even SUPER_ADMIN is tenant-scoped)
  const tenantDecision = authorizeAction(callerPrincipal, 'administration.provision_users', {
    tenantId: requestedTenantId,
    environment: 'live',
  });
  if (!tenantDecision.allowed) {
    throw new ProvisioningError('permission-denied', tenantDecision.message);
  }

  if (!email || email.length < 3 || email.length > 254 || !BASIC_EMAIL_PATTERN.test(email)) {
    throw new ProvisioningError('invalid-argument', 'A valid company email address is required.');
  }

  if (!displayName || displayName.length > 120) {
    throw new ProvisioningError(
      'invalid-argument',
      'Employee display name must be between 1 and 120 characters.'
    );
  }

  if (!employeeId || employeeId.length > 64 || !VALID_ID_PATTERN.test(employeeId)) {
    throw new ProvisioningError(
      'invalid-argument',
      'Employee ID must contain 1–64 alphanumeric, hyphen, or underscore characters.'
    );
  }

  if (!isSupportedRole(role)) {
    throw new ProvisioningError('invalid-argument', 'A valid VetanOS role must be selected.');
  }

  // Centralized RBAC role assignment hierarchy check
  const roleDecision = authorizeAction(callerPrincipal, 'administration.assign_roles', {
    tenantId: requestedTenantId,
    targetRole: role,
    environment: 'live',
  });
  if (!roleDecision.allowed) {
    throw new ProvisioningError('permission-denied', roleDecision.message);
  }

  const customPassword =
    typeof rawInput.initialPassword === 'string' && rawInput.initialPassword.length > 0
      ? rawInput.initialPassword
      : null;

  if (customPassword !== null) {
    validateInitialPassword(customPassword);
  }

  const initialPassword = customPassword ?? deps.generateInitialPassword();
  const passwordGenerated = customPassword === null;

  // Step 1: Create Firebase Authentication email/password user via Admin SDK
  let createdUid: string;
  try {
    const authUser = await deps.createAuthUser({
      email,
      password: initialPassword,
      displayName,
      disabled: status !== 'ACTIVE',
    });
    createdUid = authUser.uid;
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/email-already-exists') {
      throw new ProvisioningError(
        'already-exists',
        'A Firebase Authentication account with this company email address already exists.'
      );
    }
    throw new ProvisioningError(
      'internal',
      'Unable to create the Firebase Authentication account. Please retry.'
    );
  }

  // Step 2: Create matching Firestore /users/{uid} profile (NEVER storing password)
  const profileToStore: StoredUserProfileRecord = {
    uid: createdUid,
    email,
    displayName,
    tenantId: callerProfile.tenantId,
    employeeId,
    role,
    status,
  };

  try {
    await deps.writeUserProfile(profileToStore);
  } catch {
    // Cleanup newly created Auth user to prevent orphaned Auth accounts
    try {
      await deps.deleteAuthUser(createdUid);
    } catch {
      // Best-effort cleanup; original failure still surfaces cleanly
    }
    throw new ProvisioningError(
      'internal',
      'Failed to save the Firestore employee profile. The newly created login account was rolled back.'
    );
  }

  // Emit sanitized audit event (password is NEVER included)
  if (deps.onAuditEvent) {
    try {
      await deps.onAuditEvent(
        createSafeAuditEvent({
          eventType: 'user.provisioned',
          outcome: 'SUCCESS',
          actor: {
            uid: callerProfile.uid,
            role: callerProfile.role,
            tenantId: callerProfile.tenantId,
            employeeId: callerProfile.employeeId,
          },
          target: {
            resourceType: 'user',
            resourceId: createdUid,
            tenantId: callerProfile.tenantId,
            employeeId,
          },
          metadata: {
            assignedRole: role,
            initialStatus: status,
            passwordGenerated,
          },
        })
      );
    } catch {
      // Audit hook failure must not break already-committed provisioning
    }
  }

  return {
    uid: createdUid,
    email,
    displayName,
    tenantId: callerProfile.tenantId,
    employeeId,
    role,
    status,
    initialPassword,
    passwordGenerated,
  };
}

/**
 * Authoritative HR account status synchronization workflow.
 * Keeps Firebase Authentication (`disabled`) and Firestore `/users/{uid}` (`status`)
 * strictly synchronized:
 * - ACTIVE    -> Firebase Auth disabled = false
 * - INACTIVE  -> Firebase Auth disabled = true
 * - SUSPENDED -> Firebase Auth disabled = true (preserves SUSPENDED distinction in Firestore)
 *
 * Enforces caller identity validation, centralized RBAC permission (`administration.update_user_status`),
 * tenant isolation, self-modification prevention, and the existing role-management hierarchy.
 * If Firestore update fails after Firebase Auth succeeds, automatically compensates by restoring
 * the prior Firebase Auth disabled state and always fails loudly.
 */
export async function executeUpdateEmployeeAccountStatus(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<UpdateEmployeeAccountStatusInput> | null | undefined,
  deps: AccountStatusDependencies
): Promise<UpdateEmployeeAccountStatusResult> {
  const callerProfile = await verifyAuthorizedAdminCaller(
    callerAuth,
    deps.getUserProfile,
    'administration.update_user_status'
  );
  if (deps.getTenantById) {
    await resolveAndVerifyOperationalTenant(callerProfile.tenantId, deps.getTenantById);
  }
  const callerPrincipal = buildTrustedLivePrincipal(callerAuth as CallerAuthContext, callerProfile);

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Account status update payload is required.');
  }

  const targetUid = typeof rawInput.targetUid === 'string' ? rawInput.targetUid.trim() : '';
  if (!targetUid || targetUid.length > 128 || !VALID_ID_PATTERN.test(targetUid)) {
    throw new ProvisioningError('invalid-argument', 'A valid target employee UID is required.');
  }

  const nextStatus = rawInput.nextStatus;
  if (!isValidAccountStatus(nextStatus)) {
    throw new ProvisioningError(
      'invalid-argument',
      'Account status must be ACTIVE, INACTIVE, or SUSPENDED.'
    );
  }

  // Prevent self-deactivation / self-status modification before loading target profile
  const selfCheck = authorizeAction(callerPrincipal, 'administration.update_user_status', {
    targetUid,
    disallowSelf: true,
    environment: 'live',
  });
  if (!selfCheck.allowed) {
    throw new ProvisioningError('permission-denied', selfCheck.message);
  }

  const targetProfile = await deps.getUserProfile(targetUid);
  if (!targetProfile || targetProfile.uid !== targetUid) {
    throw new ProvisioningError(
      'not-found',
      'The requested employee account profile could not be found.'
    );
  }

  if (!isSupportedRole(targetProfile.role)) {
    throw new ProvisioningError(
      'failed-precondition',
      'The target employee profile has an invalid role configuration.'
    );
  }

  if (!isValidAccountStatus(targetProfile.status)) {
    throw new ProvisioningError(
      'failed-precondition',
      'The target employee profile has a malformed or unsupported existing account status.'
    );
  }

  // Centralized RBAC check for tenant isolation + role hierarchy + self-action denial
  const authzDecision = authorizeAction(callerPrincipal, 'administration.update_user_status', {
    tenantId: targetProfile.tenantId,
    targetUid: targetProfile.uid,
    targetRole: targetProfile.role,
    disallowSelf: true,
    environment: 'live',
  });
  if (!authzDecision.allowed) {
    throw new ProvisioningError('permission-denied', authzDecision.message);
  }

  const desiredAuthDisabled = nextStatus !== 'ACTIVE';

  // Read prior Firebase Auth disabled state so we can roll back accurately on Firestore failure
  let previousAuthDisabled: boolean;
  try {
    previousAuthDisabled = await deps.getAuthUserDisabled(targetUid);
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/user-not-found') {
      throw new ProvisioningError(
        'failed-precondition',
        'No matching Firebase Authentication account exists for this employee profile.'
      );
    }
    throw new ProvisioningError(
      'internal',
      'Unable to verify the employee Firebase Authentication state. No changes were saved.'
    );
  }

  // Step 1: Synchronize Firebase Authentication disabled state
  try {
    await deps.setAuthUserDisabled(targetUid, desiredAuthDisabled);
  } catch {
    throw new ProvisioningError(
      'internal',
      'Failed to update Firebase Authentication account status. No Firestore changes were saved.'
    );
  }

  // Step 2: Synchronize Firestore /users/{targetUid} status; compensate Auth on failure
  try {
    await deps.updateUserProfileStatus(targetUid, nextStatus);
  } catch {
    let rollbackSucceeded = false;
    try {
      await deps.setAuthUserDisabled(targetUid, previousAuthDisabled);
      rollbackSucceeded = true;
    } catch {
      rollbackSucceeded = false;
    }

    if (rollbackSucceeded) {
      throw new ProvisioningError(
        'internal',
        'Failed to update the Firestore employee profile status. Firebase Authentication state was rolled back to remain consistent.'
      );
    }

    throw new ProvisioningError(
      'internal',
      'Failed to update Firestore employee profile status and automatic Firebase Authentication rollback failed. Please reconcile this account manually.'
    );
  }

  // Step 3: When disabling an account (INACTIVE or SUSPENDED), revoke refresh tokens best-effort
  if (desiredAuthDisabled && deps.revokeRefreshTokens) {
    try {
      await deps.revokeRefreshTokens(targetUid);
    } catch {
      // Non-fatal: Auth account is already disabled and Firestore profile is already updated;
      // client session revalidation also blocks active sessions on status check.
    }
  }

  // Emit sanitized audit event for account status synchronization
  if (deps.onAuditEvent) {
    try {
      await deps.onAuditEvent(
        createSafeAuditEvent({
          eventType: 'user.status_changed',
          outcome: 'SUCCESS',
          actor: {
            uid: callerProfile.uid,
            role: callerProfile.role,
            tenantId: callerProfile.tenantId,
            employeeId: callerProfile.employeeId,
          },
          target: {
            resourceType: 'user',
            resourceId: targetProfile.uid,
            tenantId: targetProfile.tenantId,
            employeeId: targetProfile.employeeId,
          },
          metadata: {
            previousStatus: targetProfile.status,
            nextStatus,
            authDisabled: desiredAuthDisabled,
          },
        })
      );
    } catch {
      // Non-fatal audit hook failure
    }
  }

  return {
    uid: targetProfile.uid,
    email: targetProfile.email,
    displayName: targetProfile.displayName,
    tenantId: targetProfile.tenantId,
    employeeId: targetProfile.employeeId,
    role: targetProfile.role,
    previousStatus: targetProfile.status,
    status: nextStatus,
    authDisabled: desiredAuthDisabled,
  };
}
