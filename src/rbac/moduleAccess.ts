import type { RbacModule } from '../../functions/src/rbac';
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

export function isWorkspaceModuleAuthorized(
  moduleId: WorkspaceModule,
  isDemoPreview: boolean,
  canAccessRbacModule: (rbacModule: RbacModule) => boolean
): boolean {
  if (!isDemoPreview && DEMO_ONLY_MODULES.has(moduleId)) {
    return false;
  }
  return canAccessRbacModule(MODULE_RBAC_MAP[moduleId]);
}
