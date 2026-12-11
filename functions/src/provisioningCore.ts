export type RoleCode =
  | 'SUPER_ADMIN'
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'MANAGER'
  | 'PAYROLL_ADMIN'
  | 'PAYROLL_REVIEWER'
  | 'EMPLOYEE';

export type UserAccountStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export const SUPPORTED_ROLES: readonly RoleCode[] = [
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
];

export const ASSIGNABLE_ROLES_BY_CALLER: Readonly<Record<RoleCode, readonly RoleCode[]>> = {
  SUPER_ADMIN: [
    'SUPER_ADMIN',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ],
  TENANT_ADMIN: ['HR_ADMIN', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
  HR_ADMIN: ['MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
  MANAGER: [],
  PAYROLL_ADMIN: [],
  PAYROLL_REVIEWER: [],
  EMPLOYEE: [],
};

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

export type ProvisioningErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'invalid-argument'
  | 'already-exists'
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
  createAuthUser: (params: {
    email: string;
    password: string;
    displayName: string;
    disabled: boolean;
  }) => Promise<{ uid: string }>;
  deleteAuthUser: (uid: string) => Promise<void>;
  writeUserProfile: (profile: StoredUserProfileRecord) => Promise<void>;
  generateInitialPassword: () => string;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isSupportedRole(value: unknown): value is RoleCode {
  return typeof value === 'string' && (SUPPORTED_ROLES as readonly string[]).includes(value);
}

export function canCallerAssignRole(callerRole: RoleCode, targetRole: RoleCode): boolean {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole].includes(targetRole);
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
 * Authoritative HR account provisioning workflow.
 * - Verifies caller authentication, verified email, ACTIVE profile, and tenant HR/Admin role.
 * - Enforces strict tenant isolation (including tenant-scoped SUPER_ADMIN).
 * - Enforces the exact role assignment hierarchy.
 * - Creates Firebase Auth email/password user + Firestore /users/{uid} document.
 * - Rolls back (deletes) the newly created Firebase Auth user if Firestore write fails.
 * - Never writes plaintext passwords into Firestore.
 */
export async function executeProvisionEmployeeAccount(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ProvisionEmployeeInput> | null | undefined,
  deps: ProvisioningDependencies
): Promise<ProvisionEmployeeResult> {
  if (!callerAuth || !callerAuth.uid) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required to provision accounts.');
  }

  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'permission-denied',
      'Your administrator email address must be verified before provisioning employee accounts.'
    );
  }

  const callerProfile = await deps.getCallerProfile(callerAuth.uid);
  if (!callerProfile || callerProfile.uid !== callerAuth.uid) {
    throw new ProvisioningError(
      'permission-denied',
      'No provisioned administrator profile was found for your account.'
    );
  }

  if (callerProfile.status !== 'ACTIVE') {
    throw new ProvisioningError(
      'permission-denied',
      'Only ACTIVE administrators may provision employee accounts.'
    );
  }

  if (!isSupportedRole(callerProfile.role)) {
    throw new ProvisioningError('permission-denied', 'Your administrator role is invalid.');
  }

  if (ASSIGNABLE_ROLES_BY_CALLER[callerProfile.role].length === 0) {
    throw new ProvisioningError(
      'permission-denied',
      'Your role is not authorized to provision employee accounts.'
    );
  }

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Provisioning payload is required.');
  }

  const email = typeof rawInput.email === 'string' ? rawInput.email.trim().toLowerCase() : '';
  const displayName = typeof rawInput.displayName === 'string' ? rawInput.displayName.trim() : '';
  const employeeId = typeof rawInput.employeeId === 'string' ? rawInput.employeeId.trim() : '';
  const role = rawInput.role;
  const requestedTenantId =
    typeof rawInput.tenantId === 'string' && rawInput.tenantId.trim().length > 0
      ? rawInput.tenantId.trim()
      : callerProfile.tenantId;
  const status: 'ACTIVE' | 'INACTIVE' =
    rawInput.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

  // Strict tenant isolation: even SUPER_ADMIN is tenant-scoped and cannot provision cross-tenant
  if (requestedTenantId !== callerProfile.tenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant account provisioning is prohibited. Accounts may only be created inside your own tenant.'
    );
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

  if (!canCallerAssignRole(callerProfile.role, role)) {
    throw new ProvisioningError(
      'permission-denied',
      `Role ${callerProfile.role} is not permitted to assign role ${role}.`
    );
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
