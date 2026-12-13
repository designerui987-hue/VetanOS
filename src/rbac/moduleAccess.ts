import type { RbacModule, RoleCode } from '../../functions/src/rbac';
import type { WorkspaceModule } from '../state/useHrmsStore';

export const MODULE_RBAC_MAP: Readonly<Record<WorkspaceModule, RbacModule>> = {
  dashboard: 'dashboard',
  people: 'people',
  organization: 'people',
  onboarding: 'people',
  documents: 'people',
  attendance: 'attendance',
  leave: 'leave',
  recruitment: 'people',
  performance: 'people',
  expenses: 'payroll',
  assets: 'people',
  payroll: 'payroll',
  reports: 'dashboard',
  settings: 'administration',
};

export const DEMO_ONLY_MODULES: ReadonlySet<WorkspaceModule> = new Set<WorkspaceModule>([
  'organization',
  'onboarding',
  'documents',
  'recruitment',
  'performance',
  'expenses',
  'assets',
  'reports',
  'settings',
]);

/**
 * Modules strictly permitted for the Employee self-service portal.
 * Company-wide HR, People Directory, Organization, Recruitment, Performance,
 * Expenses, Assets, Reports, and Administration are never exposed to EMPLOYEE.
 */
export const EMPLOYEE_PORTAL_MODULES: ReadonlySet<WorkspaceModule> = new Set<WorkspaceModule>([
  'dashboard',
  'attendance',
  'leave',
  'people',
  'documents',
  'payroll',
]);

export function isEmployeeSelfServiceRole(role: RoleCode | null | undefined): boolean {
  return role === 'EMPLOYEE';
}

export function isWorkspaceModuleAuthorized(
  moduleId: WorkspaceModule,
  isDemoPreview: boolean,
  canAccessRbacModule: (rbacModule: RbacModule) => boolean,
  role?: RoleCode | null
): boolean {
  if (!isDemoPreview && DEMO_ONLY_MODULES.has(moduleId)) {
    return false;
  }
  if (isEmployeeSelfServiceRole(role) && !EMPLOYEE_PORTAL_MODULES.has(moduleId)) {
    return false;
  }
  return canAccessRbacModule(MODULE_RBAC_MAP[moduleId]);
}
