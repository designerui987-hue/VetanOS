import type { RoleCode } from '../data/vetanosSeed';

export const SUPPORTED_ROLE_CODES: readonly RoleCode[] = [
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
] as const;

/**
 * Authoritative VetanOS role assignment matrix (mirrored in Cloud Functions and firestore.rules):
 * - SUPER_ADMIN (Tenant Super Admin): may assign any supported role within its own tenant.
 * - TENANT_ADMIN: may assign HR_ADMIN, MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER, EMPLOYEE.
 * - HR_ADMIN: may assign MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER, EMPLOYEE.
 * - All other roles: cannot provision or manage accounts.
 */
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

export function canProvisionAccounts(callerRole: RoleCode): boolean {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole].length > 0;
}

export function getAssignableRoles(callerRole: RoleCode): readonly RoleCode[] {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole];
}

export function canAssignRole(callerRole: RoleCode, targetRole: RoleCode): boolean {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole].includes(targetRole);
}

/**
 * Determines whether a caller may modify/activate/deactivate an existing target account
 * within the same tenant. Never allows self-modification of status/role or touching
 * accounts at/above the caller's assignable tier.
 */
export function canManageTargetAccount(params: {
  callerUid: string;
  callerTenantId: string;
  callerRole: RoleCode;
  targetUid: string;
  targetTenantId: string;
  targetRole: RoleCode;
}): boolean {
  if (params.callerUid === params.targetUid) return false;
  if (params.callerTenantId !== params.targetTenantId) return false;
  return canAssignRole(params.callerRole, params.targetRole);
}

export const MIN_PASSWORD_LENGTH = 8;

export function validatePasswordStrength(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}
