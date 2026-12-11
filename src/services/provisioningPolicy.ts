import type { RoleCode } from '../data/vetanosSeed';
import {
  ASSIGNABLE_ROLES_BY_CALLER,
  SUPPORTED_ROLES,
  canCallerAssignRole,
  getAssignableRolesForCaller,
  roleHasPermission,
} from '../rbac';

export const SUPPORTED_ROLE_CODES: readonly RoleCode[] = SUPPORTED_ROLES;

export { ASSIGNABLE_ROLES_BY_CALLER };

export function canProvisionAccounts(callerRole: RoleCode): boolean {
  return roleHasPermission(callerRole, 'administration.provision_users');
}

export function getAssignableRoles(callerRole: RoleCode): readonly RoleCode[] {
  return getAssignableRolesForCaller(callerRole);
}

export function canAssignRole(callerRole: RoleCode, targetRole: RoleCode): boolean {
  return canCallerAssignRole(callerRole, targetRole);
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
  if (!roleHasPermission(params.callerRole, 'administration.update_user_status')) return false;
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
