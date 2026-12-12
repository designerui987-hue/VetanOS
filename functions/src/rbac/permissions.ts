/**
 * Canonical VetanOS RBAC role identifiers, modules, and action-level permissions.
 *
 * Single source of truth shared between Firebase Cloud Functions and the React web app.
 * Must remain pure TypeScript with ZERO Node.js or firebase-admin imports so it is
 * browser-safe and self-contained inside `functions/src/` for Cloud Functions deployment.
 */

export type RoleCode =
  | 'TENANT_OWNER'
  | 'SUPER_ADMIN'
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'HR_EXECUTIVE'
  | 'MANAGER'
  | 'PAYROLL_ADMIN'
  | 'PAYROLL_REVIEWER'
  | 'EMPLOYEE';

export type UserAccountStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export const SUPPORTED_ROLES: readonly RoleCode[] = [
  'TENANT_OWNER',
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'HR_EXECUTIVE',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
] as const;

export const VALID_ACCOUNT_STATUSES: readonly UserAccountStatus[] = [
  'ACTIVE',
  'INACTIVE',
  'SUSPENDED',
] as const;

export type RbacModule =
  | 'dashboard'
  | 'people'
  | 'attendance'
  | 'leave'
  | 'payroll'
  | 'compensation'
  | 'administration';

export const RBAC_MODULES: readonly RbacModule[] = [
  'dashboard',
  'people',
  'attendance',
  'leave',
  'payroll',
  'compensation',
  'administration',
] as const;

export const PERMISSIONS_BY_MODULE = {
  dashboard: [
    'dashboard.view',
    'dashboard.view_team',
    'dashboard.view_organization',
  ],
  people: [
    'people.view_own',
    'people.view_directory',
    'people.view_team',
    'people.view_all',
    'people.create',
    'people.update',
    'people.manage_accounts',
  ],
  attendance: [
    'attendance.view_own',
    'attendance.view_team',
    'attendance.view_all',
    'attendance.check_in',
    'attendance.check_out',
    'attendance.request_regularization',
    'attendance.review_regularization',
  ],
  leave: [
    'leave.view_own',
    'leave.view_team',
    'leave.view_all',
    'leave.apply',
    'leave.cancel_own',
    'leave.approve',
    'leave.reject',
    'leave.manage_policy',
  ],
  payroll: [
    'payroll.view_own',
    'payroll.view_team',
    'payroll.view_all',
    'payroll.prepare',
    'payroll.calculate',
    'payroll.submit_for_review',
    'payroll.review',
    'payroll.approve',
    'payroll.lock',
    'payroll.export',
  ],
  compensation: [
    'compensation.view_own',
    'compensation.view_team',
    'compensation.view_all',
    'compensation.manage',
  ],
  administration: [
    'administration.view_users',
    'administration.provision_users',
    'administration.update_user_status',
    'administration.assign_roles',
    'administration.manage_tenant_settings',
    'administration.view_audit_logs',
  ],
} as const;

export type DashboardPermission = (typeof PERMISSIONS_BY_MODULE.dashboard)[number];
export type PeoplePermission = (typeof PERMISSIONS_BY_MODULE.people)[number];
export type AttendancePermission = (typeof PERMISSIONS_BY_MODULE.attendance)[number];
export type LeavePermission = (typeof PERMISSIONS_BY_MODULE.leave)[number];
export type PayrollPermission = (typeof PERMISSIONS_BY_MODULE.payroll)[number];
export type CompensationPermission = (typeof PERMISSIONS_BY_MODULE.compensation)[number];
export type AdministrationPermission = (typeof PERMISSIONS_BY_MODULE.administration)[number];

export type Permission =
  | DashboardPermission
  | PeoplePermission
  | AttendancePermission
  | LeavePermission
  | PayrollPermission
  | CompensationPermission
  | AdministrationPermission;

export const ALL_PERMISSIONS: readonly Permission[] = [
  ...PERMISSIONS_BY_MODULE.dashboard,
  ...PERMISSIONS_BY_MODULE.people,
  ...PERMISSIONS_BY_MODULE.attendance,
  ...PERMISSIONS_BY_MODULE.leave,
  ...PERMISSIONS_BY_MODULE.payroll,
  ...PERMISSIONS_BY_MODULE.compensation,
  ...PERMISSIONS_BY_MODULE.administration,
] as const;

/**
 * Permissions that grant entry/visibility into each logical VetanOS module.
 * A principal must satisfy at least one entry permission for the module AND
 * hold a verified ACTIVE account (in Live mode).
 */
export const MODULE_ACCESS_PERMISSIONS: Readonly<Record<RbacModule, readonly Permission[]>> = {
  dashboard: ['dashboard.view'],
  people: ['people.view_own', 'people.view_directory', 'people.view_team', 'people.view_all'],
  attendance: ['attendance.view_own', 'attendance.view_team', 'attendance.view_all'],
  leave: ['leave.view_own', 'leave.view_team', 'leave.view_all'],
  payroll: ['payroll.view_own', 'payroll.view_team', 'payroll.view_all'],
  compensation: ['compensation.view_own', 'compensation.view_team', 'compensation.view_all'],
  administration: [
    'administration.view_users',
    'administration.provision_users',
    'administration.update_user_status',
    'administration.assign_roles',
    'administration.manage_tenant_settings',
    'administration.view_audit_logs',
  ],
};

export function isSupportedRole(value: unknown): value is RoleCode {
  return typeof value === 'string' && (SUPPORTED_ROLES as readonly string[]).includes(value);
}

export function isValidAccountStatus(value: unknown): value is UserAccountStatus {
  return (
    typeof value === 'string' &&
    (VALID_ACCOUNT_STATUSES as readonly string[]).includes(value)
  );
}

export function isValidPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (ALL_PERMISSIONS as readonly string[]).includes(value);
}

export function getPermissionModule(permission: Permission): RbacModule {
  const prefix = permission.split('.')[0];
  return prefix as RbacModule;
}
