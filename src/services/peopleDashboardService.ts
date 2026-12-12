import {
  Employee,
  EmployeeStatus,
  LEGAL_ENTITIES,
  RoleCode,
  SeedDataset,
  calculateIndianPayroll,
} from '../data/vetanosSeed';
import {
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  UserAccountStatus,
  authorizeAction,
  canCallerAssignRole,
  isSupportedRole,
  roleHasPermission,
  validatePrincipalIntegrity,
} from '../rbac';
import { isInReportingSubtree } from '../state/hrmsDomain';
import {
  ListTenantUserProfilesOptions,
  TenantUserProfilesPageResult,
  UserProfile,
  UserProfilePageCursor,
  listTenantUserProfiles,
} from './userProfileService';

/**
 * Centralized Dashboard & People Foundation service layer (TASK 04.2).
 *
 * Design guarantees:
 * - Reuses TASK 04.1 centralized RBAC (`src/rbac`) with zero duplicate role matrices.
 * - Strictly isolates Live mode from Demo Preview datasets.
 * - Never fabricates HR business metrics or queries locked Firestore collections
 *   (`/employees`, `/attendance`, `/leaves`, `/payroll`, `/compensation`, `/auditLogs`).
 * - Separates Employment Status (`ACTIVE` | `PROBATION` | `ON_LEAVE`) from
 *   Firebase Account Access Status (`ACTIVE` | `INACTIVE` | `SUSPENDED`).
 */

export type DashboardDataScope = 'organization' | 'team' | 'self' | 'none';
export type LivePeopleDirectoryScope = 'tenant_accounts' | 'self_only' | 'none';
export type DemoPeopleDirectoryScope = 'organization' | 'team' | 'self' | 'none';

export interface LiveTenantAccountSummary {
  tenantId: string;
  totalAccounts: number;
  activeAccounts: number;
  inactiveAccounts: number;
  suspendedAccounts: number;
  roleBreakdown: Array<{ role: RoleCode; count: number }>;
}

export interface LiveDashboardModel {
  authorized: boolean;
  scope: DashboardDataScope;
  canViewTenantAccounts: boolean;
  canProvisionAccounts: boolean;
  canViewOrgPayrollMetrics: boolean;
  tenantAccountSummary: LiveTenantAccountSummary | null;
}

export interface LivePeopleFilterInput {
  query: string;
  role: RoleCode | 'ALL';
  status: UserAccountStatus | 'ALL';
}

export interface LiveTenantProfilesLoadResult {
  status: 'loaded' | 'restricted' | 'error';
  profiles: UserProfile[];
  nextCursor?: UserProfilePageCursor | null;
  hasMore?: boolean;
  error: string | null;
}

export interface ProfileEditValidationInput {
  displayName: string;
  employeeId?: string;
  role?: RoleCode;
  /** Explicitly rejected if client attempts to smuggle tenantId or status changes. */
  tenantId?: string;
  status?: UserAccountStatus;
}

export interface ProfileEditValidationResult {
  allowed: boolean;
  reasonCode:
    | 'ALLOWED_SELF_DISPLAY_NAME'
    | 'ALLOWED_ADMIN_PROFILE_UPDATE'
    | 'UNAUTHENTICATED'
    | 'PERMISSION_DENIED'
    | 'CROSS_TENANT_DENIED'
    | 'TENANT_REASSIGNMENT_DENIED'
    | 'STATUS_DIRECT_EDIT_DENIED'
    | 'SELF_PRIVILEGED_FIELD_DENIED'
    | 'ROLE_HIERARCHY_DENIED'
    | 'INVALID_INPUT';
  message: string;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Resolves the authorized Dashboard scope strictly from TASK 04.1 permissions.
 */
export function resolveDashboardScope(
  principal: TrustedAuthPrincipal | null | undefined,
  requiredEnvironment?: 'live' | 'demo_preview'
): DashboardDataScope {
  const integrity = validatePrincipalIntegrity(principal, requiredEnvironment);
  if (!integrity.allowed || !principal) {
    return 'none';
  }
  if (!roleHasPermission(principal.role, 'dashboard.view')) {
    return 'none';
  }
  if (roleHasPermission(principal.role, 'dashboard.view_organization')) {
    return 'organization';
  }
  if (roleHasPermission(principal.role, 'dashboard.view_team')) {
    return 'team';
  }
  return 'self';
}

/**
 * Resolves Live People directory scope aligned with both TASK 04.1 RBAC and `firestore.rules`.
 * Only roles with `administration.view_users` (`SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`)
 * are permitted to list `/users` in their tenant; all other active verified roles get `self_only`.
 */
export function resolveLivePeopleScope(
  principal: TrustedAuthPrincipal | null | undefined
): LivePeopleDirectoryScope {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) {
    return 'none';
  }
  if (
    roleHasPermission(principal.role, 'administration.view_users') &&
    roleHasPermission(principal.role, 'people.view_all')
  ) {
    return 'tenant_accounts';
  }
  if (roleHasPermission(principal.role, 'people.view_own')) {
    return 'self_only';
  }
  return 'none';
}

/**
 * Builds the authorized Live Dashboard summary strictly from real same-tenant `/users` profiles.
 * - Never fabricates HR metrics (headcount, attendance, leave, or payroll figures).
 * - Never leaks records from other tenants (even for `SUPER_ADMIN`).
 * - Never exposes tenant account totals to roles lacking `administration.view_users`.
 */
export function buildLiveDashboardModel(
  principal: TrustedAuthPrincipal | null | undefined,
  rawTenantProfiles: readonly UserProfile[]
): LiveDashboardModel {
  const scope = resolveDashboardScope(principal, 'live');
  if (scope === 'none' || !principal) {
    return {
      authorized: false,
      scope: 'none',
      canViewTenantAccounts: false,
      canProvisionAccounts: false,
      canViewOrgPayrollMetrics: false,
      tenantAccountSummary: null,
    };
  }

  const canViewTenantAccounts =
    authorizeAction(principal, 'administration.view_users', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed && scope === 'organization';

  const canProvisionAccounts =
    authorizeAction(principal, 'administration.provision_users', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed &&
    authorizeAction(principal, 'administration.assign_roles', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed;

  const canViewOrgPayrollMetrics = authorizeAction(principal, 'payroll.view_all', {
    tenantId: principal.tenantId,
    environment: 'live',
  }).allowed;

  if (!canViewTenantAccounts) {
    return {
      authorized: true,
      scope,
      canViewTenantAccounts: false,
      canProvisionAccounts: false,
      canViewOrgPayrollMetrics,
      tenantAccountSummary: null,
    };
  }

  // Strictly enforce tenant isolation on incoming profiles (defense in depth)
  const scopedProfiles = rawTenantProfiles.filter((p) => p.tenantId === principal.tenantId);

  let activeAccounts = 0;
  let inactiveAccounts = 0;
  let suspendedAccounts = 0;
  const countsByRole = new Map<RoleCode, number>();

  for (const profile of scopedProfiles) {
    if (profile.status === 'ACTIVE') activeAccounts += 1;
    else if (profile.status === 'INACTIVE') inactiveAccounts += 1;
    else if (profile.status === 'SUSPENDED') suspendedAccounts += 1;
    countsByRole.set(profile.role, (countsByRole.get(profile.role) ?? 0) + 1);
  }

  const roleBreakdown = SUPPORTED_ROLES.map((role) => ({
    role,
    count: countsByRole.get(role) ?? 0,
  })).filter((entry) => entry.count > 0);

  return {
    authorized: true,
    scope,
    canViewTenantAccounts: true,
    canProvisionAccounts,
    canViewOrgPayrollMetrics,
    tenantAccountSummary: {
      tenantId: principal.tenantId,
      totalAccounts: scopedProfiles.length,
      activeAccounts,
      inactiveAccounts,
      suspendedAccounts,
      roleBreakdown,
    },
  };
}

/**
 * Filters Live `/users` profiles strictly within authorized tenant & scope using only
 * fields that actually exist on `UserProfile` (`displayName`, `email`, `employeeId`, `role`, `status`).
 */
export function filterLiveUserProfiles(
  principal: TrustedAuthPrincipal | null | undefined,
  profiles: readonly UserProfile[],
  filters: LivePeopleFilterInput
): UserProfile[] {
  const scope = resolveLivePeopleScope(principal);
  if (scope === 'none' || !principal) {
    return [];
  }

  // Enforce tenant isolation first, then self-only boundary if caller cannot list tenant accounts
  const authorizedProfiles = profiles.filter((p) => {
    if (p.tenantId !== principal.tenantId) return false;
    if (scope === 'self_only') return p.uid === principal.uid;
    return true;
  });

  const q = filters.query.trim().toLowerCase();

  return authorizedProfiles.filter((p) => {
    if (filters.role !== 'ALL' && p.role !== filters.role) return false;
    if (filters.status !== 'ALL' && p.status !== filters.status) return false;
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.employeeId.toLowerCase().includes(q)
    );
  });
}

/**
 * Validates a Live `/users/{uid}` profile edit request against TASK 04.1 RBAC and
 * `firestore.rules` before submitting to Firestore.
 *
 * Explicitly prevents:
 * - Cross-tenant edits (even by `SUPER_ADMIN`).
 * - Tenant reassignment (`tenantId` change).
 * - Direct client-side `status` modification (must use `updateEmployeeAccountStatus` Cloud Function).
 * - Self-escalation of `role` or self-modification of `employeeId`.
 * - Role hierarchy violations (e.g. `HR_ADMIN` editing/assigning `HR_ADMIN`, `TENANT_ADMIN`, `SUPER_ADMIN`).
 */
export function validateLiveProfileEditRequest(
  principal: TrustedAuthPrincipal | null | undefined,
  target: UserProfile,
  patch: ProfileEditValidationInput
): ProfileEditValidationResult {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) {
    return {
      allowed: false,
      reasonCode: 'UNAUTHENTICATED',
      message: integrity.message,
    };
  }

  if (target.tenantId !== principal.tenantId) {
    return {
      allowed: false,
      reasonCode: 'CROSS_TENANT_DENIED',
      message: 'Cross-tenant employee profile edits are strictly prohibited.',
    };
  }

  if (patch.tenantId !== undefined && patch.tenantId.trim() !== target.tenantId) {
    return {
      allowed: false,
      reasonCode: 'TENANT_REASSIGNMENT_DENIED',
      message: 'Tenant membership is immutable and cannot be changed through client edits.',
    };
  }

  if (patch.status !== undefined && patch.status !== target.status) {
    return {
      allowed: false,
      reasonCode: 'STATUS_DIRECT_EDIT_DENIED',
      message:
        'Account access status cannot be modified directly. Use the trusted updateEmployeeAccountStatus Cloud Function.',
    };
  }

  const cleanName = typeof patch.displayName === 'string' ? patch.displayName.trim() : '';
  if (!cleanName || cleanName.length > 120) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Employee full name is required and must be 120 characters or fewer.',
    };
  }

  const isSelf = principal.uid === target.uid;

  if (isSelf) {
    const triesRoleChange = patch.role !== undefined && patch.role !== target.role;
    const triesEmpIdChange =
      patch.employeeId !== undefined && patch.employeeId.trim() !== target.employeeId;
    if (triesRoleChange || triesEmpIdChange) {
      return {
        allowed: false,
        reasonCode: 'SELF_PRIVILEGED_FIELD_DENIED',
        message: 'Users can only update their own display name — role and employee ID are immutable to self.',
      };
    }
    return {
      allowed: true,
      reasonCode: 'ALLOWED_SELF_DISPLAY_NAME',
      message: 'Authorized to update own display name.',
    };
  }

  // Editing another user requires both people.update and administration.assign_roles within tenant
  const canUpdatePeople = authorizeAction(principal, 'people.update', {
    tenantId: target.tenantId,
    environment: 'live',
  });
  const canAssignRoles = authorizeAction(principal, 'administration.assign_roles', {
    tenantId: target.tenantId,
    environment: 'live',
  });
  if (!canUpdatePeople.allowed || !canAssignRoles.allowed) {
    return {
      allowed: false,
      reasonCode: 'PERMISSION_DENIED',
      message: `Role ${principal.role} is not authorized to edit other employee profiles.`,
    };
  }

  const nextEmployeeId = (patch.employeeId ?? target.employeeId).trim();
  if (!nextEmployeeId || nextEmployeeId.length > 64 || !VALID_ID_PATTERN.test(nextEmployeeId)) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Employee ID must be 1–64 alphanumeric, hyphen, or underscore characters.',
    };
  }

  const nextRole = patch.role ?? target.role;
  if (!isSupportedRole(nextRole)) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Requested role is not supported.',
    };
  }

  if (
    !canCallerAssignRole(principal.role, target.role) ||
    !canCallerAssignRole(principal.role, nextRole)
  ) {
    return {
      allowed: false,
      reasonCode: 'ROLE_HIERARCHY_DENIED',
      message: `Role ${principal.role} cannot edit ${target.role} accounts or assign role ${nextRole}.`,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ALLOWED_ADMIN_PROFILE_UPDATE',
    message: 'Authorized to update employee profile within role hierarchy.',
  };
}

/**
 * Service abstraction for loading Live tenant `/users` profiles.
 * - Checks centralized RBAC before issuing ANY Firestore query (zero unauthorized queries).
 * - Never falls back to Demo Preview seed data on error or restriction.
 */
export async function loadLiveTenantProfilesForPrincipal(
  principal: TrustedAuthPrincipal | null | undefined,
  fetcher: (
    tenantId: string,
    options?: ListTenantUserProfilesOptions
  ) => Promise<UserProfile[] | TenantUserProfilesPageResult> = listTenantUserProfiles,
  options?: ListTenantUserProfilesOptions
): Promise<LiveTenantProfilesLoadResult> {
  const scope = resolveLivePeopleScope(principal);
  if (scope !== 'tenant_accounts' || !principal) {
    return {
      status: 'restricted',
      profiles: [],
      nextCursor: null,
      hasMore: false,
      error: null,
    };
  }

  try {
    const rawResult = await fetcher(principal.tenantId, options);
    const rawProfiles = Array.isArray(rawResult) ? rawResult : rawResult.profiles;
    const nextCursor = Array.isArray(rawResult) ? null : rawResult.nextCursor;
    const hasMore = Array.isArray(rawResult) ? false : rawResult.hasMore;

    // Enforce strict tenant isolation defensively even on returned items
    const tenantOnly = rawProfiles.filter((p) => p.tenantId === principal.tenantId);
    return {
      status: 'loaded',
      profiles: tenantOnly,
      nextCursor,
      hasMore,
      error: null,
    };
  } catch (err) {
    return {
      status: 'error',
      profiles: [],
      nextCursor: null,
      hasMore: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Unable to load tenant accounts from Firestore. Please retry.',
    };
  }
}

// ============================================================================
// DEMO PREVIEW RBAC SCOPING HELPERS (STRICTLY ISOLATED FROM LIVE DATA)
// ============================================================================

export function resolveDemoPeopleScope(
  principal: TrustedAuthPrincipal | null | undefined
): DemoPeopleDirectoryScope {
  const integrity = validatePrincipalIntegrity(principal, 'demo_preview');
  if (!integrity.allowed || !principal) {
    return 'none';
  }
  if (roleHasPermission(principal.role, 'people.view_all')) {
    return 'organization';
  }
  if (roleHasPermission(principal.role, 'people.view_team')) {
    return 'team';
  }
  if (roleHasPermission(principal.role, 'people.view_own')) {
    return 'self';
  }
  return 'none';
}

/**
 * Scopes Demo Preview employees strictly by TASK 04.1 RBAC and tenantId:
 * - `organization` (`people.view_all`): tenant + entity-filtered employees
 * - `team` (`people.view_team` only, e.g. MANAGER): self + reporting subtree within tenant
 * - `self` (`people.view_own` only, e.g. EMPLOYEE): strictly own record within tenant
 * - `none`: []
 */
export function scopeDemoEmployeesForPrincipal(
  principal: TrustedAuthPrincipal | null | undefined,
  allTenantEmployees: readonly Employee[],
  entityFilteredEmployees: readonly Employee[]
): Employee[] {
  const scope = resolveDemoPeopleScope(principal);
  if (scope === 'none' || !principal) {
    return [];
  }

  const safeTenantAll = allTenantEmployees.filter((e) => e.tenantId === principal.tenantId);
  const safeEntityFiltered = entityFilteredEmployees.filter((e) => e.tenantId === principal.tenantId);

  if (scope === 'organization') {
    return safeEntityFiltered;
  }

  if (scope === 'team') {
    const teamIds = new Set<string>();
    if (principal.employeeId) {
      teamIds.add(principal.employeeId);
      for (const emp of safeTenantAll) {
        if (isInReportingSubtree(safeTenantAll, principal.employeeId, emp.id)) {
          teamIds.add(emp.id);
        }
      }
    }
    return safeEntityFiltered.filter((e) => teamIds.has(e.id));
  }

  // `self` scope
  if (!principal.employeeId) return [];
  return safeTenantAll.filter((e) => e.id === principal.employeeId);
}

export interface DemoPeopleFilterInput {
  query: string;
  department: Employee['department'] | 'ALL';
  employmentStatus: EmployeeStatus | 'ALL';
}

export function filterDemoEmployees(
  scopedEmployees: readonly Employee[],
  filters: DemoPeopleFilterInput
): Employee[] {
  const q = filters.query.trim().toLowerCase();
  return scopedEmployees.filter((e) => {
    if (filters.department !== 'ALL' && e.department !== filters.department) return false;
    if (filters.employmentStatus !== 'ALL' && e.status !== filters.employmentStatus) return false;
    if (!q) return true;
    return (
      e.name.toLowerCase().includes(q) ||
      e.code.toLowerCase().includes(q) ||
      e.designation.toLowerCase().includes(q) ||
      e.email.toLowerCase().includes(q) ||
      e.location.toLowerCase().includes(q)
    );
  });
}

export interface DemoDashboardMetrics {
  scope: DashboardDataScope;
  canViewOrgPayroll: boolean;
  canViewDepartmentChart: boolean;
  canViewLegalEntities: boolean;
  scopedEmployeeCount: number;
  probationCount: number;
  onLeaveCount: number;
  presentTodayCount: number;
  attendanceDenominator: number;
  attendancePct: number;
  payrollEmployeeCount: number;
  totalNetPayout: number;
  totalStatutory: number;
  departmentCounts: Array<{ name: Employee['department']; short: string; count: number }>;
}

const DEMO_DEPARTMENTS: readonly Employee['department'][] = [
  'Platform Engineering',
  'Product & Design',
  'People & Culture',
  'Finance & Payroll',
];

/**
 * Pure RBAC-scoped Demo Preview dashboard metrics calculator.
 * Prevents company-wide headcount/department/payroll leakage to `self` or `team` roles.
 */
export function buildDemoDashboardMetrics(params: {
  principal: TrustedAuthPrincipal | null | undefined;
  dataset: SeedDataset;
  entityFilter: string;
  todayIso: string;
}): DemoDashboardMetrics {
  const { principal, dataset, entityFilter, todayIso } = params;
  const scope = resolveDashboardScope(principal, 'demo_preview');

  if (scope === 'none' || !principal) {
    return {
      scope: 'none',
      canViewOrgPayroll: false,
      canViewDepartmentChart: false,
      canViewLegalEntities: false,
      scopedEmployeeCount: 0,
      probationCount: 0,
      onLeaveCount: 0,
      presentTodayCount: 0,
      attendanceDenominator: 0,
      attendancePct: 0,
      payrollEmployeeCount: 0,
      totalNetPayout: 0,
      totalStatutory: 0,
      departmentCounts: [],
    };
  }

  const tenantEmployees = dataset.employees.filter((e) => e.tenantId === principal.tenantId);
  const entityEmployees = tenantEmployees.filter(
    (e) => entityFilter === 'ALL' || e.entityId === entityFilter
  );

  const scopedEmployees = scopeDemoEmployeesForPrincipal(
    principal,
    tenantEmployees,
    entityEmployees
  );
  const scopedIds = new Set(scopedEmployees.map((e) => e.id));

  // Scope today's attendance strictly to the authorized employees
  const presentIds = new Set<string>();
  for (const rec of dataset.attendance) {
    if (
      rec.tenantId === principal.tenantId &&
      rec.date === todayIso &&
      scopedIds.has(rec.employeeId) &&
      (rec.status === 'PRESENT' || rec.status === 'WFH' || rec.status === 'LATE')
    ) {
      presentIds.add(rec.employeeId);
    }
  }

  const attendanceDenominator = scopedEmployees.length;
  const attendancePct =
    attendanceDenominator > 0
      ? Math.min(100, Math.round((presentIds.size / attendanceDenominator) * 100))
      : 0;

  // Payroll summary strictly requires `payroll.view_all` for company-wide figures;
  // otherwise scope strictly to the signed-in employee's own payslip.
  const canViewOrgPayroll = roleHasPermission(principal.role, 'payroll.view_all');
  const payrollEmployees = canViewOrgPayroll
    ? entityEmployees
    : principal.employeeId
      ? tenantEmployees.filter((e) => e.id === principal.employeeId)
      : [];

  const run = dataset.payrollByTenant[principal.tenantId];
  let totalNetPayout = 0;
  let totalStatutory = 0;
  for (const emp of payrollEmployees) {
    const ent = LEGAL_ENTITIES.find((le) => le.id === emp.entityId);
    const lop = run?.lopDaysByEmployee[emp.id] ?? 0;
    const calc = calculateIndianPayroll(emp, ent, lop);
    totalNetPayout += calc.netPay;
    totalStatutory +=
      calc.epfEmployee + calc.epfEmployer + calc.esicEmployee + calc.professionalTax + calc.tdsMonthly;
  }

  const canViewDepartmentChart = scope === 'organization' || scope === 'team';
  const canViewLegalEntities = scope === 'organization';

  const departmentCounts = canViewDepartmentChart
    ? DEMO_DEPARTMENTS.map((dept) => ({
        name: dept,
        short: dept.split(' ')[0],
        count: scopedEmployees.filter((e) => e.department === dept).length,
      }))
    : [];

  return {
    scope,
    canViewOrgPayroll,
    canViewDepartmentChart,
    canViewLegalEntities,
    scopedEmployeeCount: scopedEmployees.length,
    probationCount: scopedEmployees.filter((e) => e.status === 'PROBATION').length,
    onLeaveCount: scopedEmployees.filter((e) => e.status === 'ON_LEAVE').length,
    presentTodayCount: presentIds.size,
    attendanceDenominator,
    attendancePct,
    payrollEmployeeCount: payrollEmployees.length,
    totalNetPayout,
    totalStatutory,
    departmentCounts,
  };
}
