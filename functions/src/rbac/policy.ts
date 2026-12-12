import { ALL_PERMISSIONS, Permission, RoleCode } from './permissions';

/**
 * Authoritative VetanOS role-to-permission matrix.
 *
 * Security invariants:
 * - SUPER_ADMIN is strictly TENANT-SCOPED (never a global cross-tenant administrator)
 *   and remains bound by payroll maker/checker self-approval restrictions.
 * - TENANT_ADMIN and HR_ADMIN manage tenant people/leave/attendance/user provisioning
 *   within their role hierarchy, but cannot prepare, review, approve, lock, or export payroll.
 * - PAYROLL_ADMIN (Maker) can prepare, calculate, submit for review, lock (after approval),
 *   and export (after lock), and manage compensation, but CANNOT review or approve payroll.
 * - PAYROLL_REVIEWER (Checker) can review and approve payroll runs prepared by someone else,
 *   but CANNOT prepare, calculate, submit, lock, export, or modify payroll calculations.
 * - MANAGER has team-scoped visibility and leave/attendance approval rights only for their
 *   reporting subtree — zero administration or payroll processing rights.
 * - EMPLOYEE is strictly self-service (`*.view_own`, clock in/out, own leave/regularization).
 */
export const ROLE_PERMISSION_MATRIX: Readonly<Record<RoleCode, readonly Permission[]>> = {
  TENANT_OWNER: [...ALL_PERMISSIONS],

  SUPER_ADMIN: [...ALL_PERMISSIONS],

  TENANT_ADMIN: [
    'dashboard.view',
    'dashboard.view_team',
    'dashboard.view_organization',
    'people.view_own',
    'people.view_directory',
    'people.view_team',
    'people.view_all',
    'people.create',
    'people.update',
    'people.manage_accounts',
    'attendance.view_own',
    'attendance.view_team',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'attendance.review_regularization',
    'leave.view_own',
    'leave.view_team',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'leave.approve',
    'leave.reject',
    'leave.manage_policy',
    'payroll.view_own',
    'compensation.view_own',
    'compensation.view_team',
    'compensation.view_all',
    'administration.view_users',
    'administration.provision_users',
    'administration.update_user_status',
    'administration.assign_roles',
    'administration.manage_tenant_settings',
    'administration.view_audit_logs',
  ],

  HR_ADMIN: [
    'dashboard.view',
    'dashboard.view_team',
    'dashboard.view_organization',
    'people.view_own',
    'people.view_directory',
    'people.view_team',
    'people.view_all',
    'people.create',
    'people.update',
    'people.manage_accounts',
    'attendance.view_own',
    'attendance.view_team',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'attendance.review_regularization',
    'leave.view_own',
    'leave.view_team',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'leave.approve',
    'leave.reject',
    'leave.manage_policy',
    'payroll.view_own',
    'compensation.view_own',
    'compensation.view_team',
    'compensation.view_all',
    'administration.view_users',
    'administration.provision_users',
    'administration.update_user_status',
    'administration.assign_roles',
  ],

  HR_EXECUTIVE: [
    'dashboard.view',
    'dashboard.view_organization',
    'people.view_own',
    'people.view_directory',
    'people.view_all',
    'people.create',
    'people.update',
    'attendance.view_own',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'attendance.review_regularization',
    'leave.view_own',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'leave.approve',
    'leave.reject',
    'payroll.view_own',
    'compensation.view_own',
    'administration.view_users',
  ],

  MANAGER: [
    'dashboard.view',
    'dashboard.view_team',
    'people.view_own',
    'people.view_directory',
    'people.view_team',
    'attendance.view_own',
    'attendance.view_team',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'attendance.review_regularization',
    'leave.view_own',
    'leave.view_team',
    'leave.apply',
    'leave.cancel_own',
    'leave.approve',
    'leave.reject',
    'payroll.view_own',
    'compensation.view_own',
    'compensation.view_team',
  ],

  PAYROLL_ADMIN: [
    'dashboard.view',
    'dashboard.view_organization',
    'people.view_own',
    'people.view_directory',
    'people.view_all',
    'attendance.view_own',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'leave.view_own',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'payroll.view_own',
    'payroll.view_all',
    'payroll.prepare',
    'payroll.calculate',
    'payroll.submit_for_review',
    'payroll.lock',
    'payroll.export',
    'compensation.view_own',
    'compensation.view_all',
    'compensation.manage',
  ],

  PAYROLL_REVIEWER: [
    'dashboard.view',
    'dashboard.view_organization',
    'people.view_own',
    'people.view_directory',
    'people.view_all',
    'attendance.view_own',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'leave.view_own',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'payroll.view_own',
    'payroll.view_all',
    'payroll.review',
    'payroll.approve',
    'compensation.view_own',
    'compensation.view_all',
  ],

  EMPLOYEE: [
    'dashboard.view',
    'people.view_own',
    'attendance.view_own',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'leave.view_own',
    'leave.apply',
    'leave.cancel_own',
    'payroll.view_own',
    'compensation.view_own',
  ],
};

/**
 * Authoritative VetanOS role assignment hierarchy (mirrored in firestore.rules):
 * - SUPER_ADMIN: may assign/manage any supported role within its own tenant.
 * - TENANT_ADMIN: may assign/manage HR_ADMIN, MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER, EMPLOYEE.
 * - HR_ADMIN: may assign/manage MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER, EMPLOYEE.
 * - All other roles: cannot assign roles or manage employee accounts.
 */
export const ASSIGNABLE_ROLES_BY_CALLER: Readonly<Record<RoleCode, readonly RoleCode[]>> = {
  TENANT_OWNER: [
    'TENANT_OWNER',
    'SUPER_ADMIN',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ],
  SUPER_ADMIN: [
    'SUPER_ADMIN',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ],
  TENANT_ADMIN: ['HR_ADMIN', 'HR_EXECUTIVE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
  HR_ADMIN: ['HR_EXECUTIVE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
  HR_EXECUTIVE: [],
  MANAGER: [],
  PAYROLL_ADMIN: [],
  PAYROLL_REVIEWER: [],
  EMPLOYEE: [],
};

const ROLE_PERMISSION_SETS: Readonly<Record<RoleCode, ReadonlySet<Permission>>> = {
  TENANT_OWNER: new Set(ROLE_PERMISSION_MATRIX.TENANT_OWNER),
  SUPER_ADMIN: new Set(ROLE_PERMISSION_MATRIX.SUPER_ADMIN),
  TENANT_ADMIN: new Set(ROLE_PERMISSION_MATRIX.TENANT_ADMIN),
  HR_ADMIN: new Set(ROLE_PERMISSION_MATRIX.HR_ADMIN),
  HR_EXECUTIVE: new Set(ROLE_PERMISSION_MATRIX.HR_EXECUTIVE),
  MANAGER: new Set(ROLE_PERMISSION_MATRIX.MANAGER),
  PAYROLL_ADMIN: new Set(ROLE_PERMISSION_MATRIX.PAYROLL_ADMIN),
  PAYROLL_REVIEWER: new Set(ROLE_PERMISSION_MATRIX.PAYROLL_REVIEWER),
  EMPLOYEE: new Set(ROLE_PERMISSION_MATRIX.EMPLOYEE),
};

export function getPermissionsForRole(role: RoleCode): readonly Permission[] {
  return ROLE_PERMISSION_MATRIX[role] ?? [];
}

export function roleHasPermission(role: RoleCode, permission: Permission): boolean {
  const set = ROLE_PERMISSION_SETS[role];
  return set ? set.has(permission) : false;
}

export function canCallerAssignRole(callerRole: RoleCode, targetRole: RoleCode): boolean {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole]?.includes(targetRole) ?? false;
}

export function getAssignableRolesForCaller(callerRole: RoleCode): readonly RoleCode[] {
  return ASSIGNABLE_ROLES_BY_CALLER[callerRole] ?? [];
}
