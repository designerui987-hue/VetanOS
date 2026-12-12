import {
  MODULE_ACCESS_PERMISSIONS,
  Permission,
  RBAC_MODULES,
  RbacModule,
  RoleCode,
  UserAccountStatus,
  isSupportedRole,
  isValidAccountStatus,
  isValidPermission,
} from './permissions';
import { canCallerAssignRole, roleHasPermission } from './policy';

export type SessionMode = 'live' | 'demo_preview';

/**
 * Trusted identity principal constructed ONLY from verified Firebase Auth +
 * Firestore `/users/{uid}` profile (for `live` sessions) or explicitly tagged
 * local demo persona (for `demo_preview` sessions).
 *
 * Client-supplied roles, tenant IDs, or UI toggles must NEVER construct a `live` principal.
 */
export interface TrustedAuthPrincipal {
  uid: string;
  email: string;
  emailVerified: boolean;
  tenantId: string;
  employeeId?: string;
  role: RoleCode;
  status: UserAccountStatus;
  sessionMode: SessionMode;
}

export type ResourceScopeKind = 'self' | 'team' | 'organization';

export interface AuthorizationResourceContext {
  /** Target resource tenant ID; strictly compared against principal.tenantId. */
  tenantId?: string;
  /** Target environment; `demo_preview` principals can NEVER authorize `live` resources. */
  environment?: SessionMode;
  /** Optional target subject UID (for self-access or self-modification checks). */
  targetUid?: string;
  /** Optional target employee ID (for self-access or manager team boundary checks). */
  targetEmployeeId?: string;
  /** Optional target role (for administration role-hierarchy checks). */
  targetRole?: RoleCode;
  /** Optional explicit list of employee IDs in the caller's reporting subtree. */
  teamEmployeeIds?: readonly string[];
  /** Optional explicit scope kind required by the operation. */
  scope?: ResourceScopeKind;
  /** When true, disallows acting on oneself (e.g., status change, self-approval). */
  disallowSelf?: boolean;
}

export type AuthorizationReasonCode =
  | 'ALLOWED'
  | 'UNAUTHENTICATED'
  | 'EMAIL_UNVERIFIED'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_SUSPENDED'
  | 'INVALID_ACCOUNT_STATUS'
  | 'INVALID_ROLE'
  | 'INVALID_TENANT'
  | 'INVALID_PERMISSION'
  | 'DEMO_LIVE_ISOLATION_VIOLATION'
  | 'CROSS_TENANT_DENIED'
  | 'PERMISSION_DENIED'
  | 'SELF_ACTION_DENIED'
  | 'OUT_OF_SELF_SCOPE'
  | 'OUT_OF_TEAM_SCOPE'
  | 'ROLE_HIERARCHY_DENIED';

export interface AuthorizationDecision {
  allowed: boolean;
  reasonCode: AuthorizationReasonCode;
  message: string;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function allow(message = 'Authorized.'): AuthorizationDecision {
  return { allowed: true, reasonCode: 'ALLOWED', message };
}

function deny(reasonCode: AuthorizationReasonCode, message: string): AuthorizationDecision {
  return { allowed: false, reasonCode, message };
}

/**
 * Validates that a principal represents a healthy, verified, tenant-bound account.
 * In `live` mode, fails closed on missing UID, unverified email, invalid tenant,
 * invalid role, or non-ACTIVE status (INACTIVE / SUSPENDED / malformed).
 */
export function validatePrincipalIntegrity(
  principal: TrustedAuthPrincipal | null | undefined,
  requiredEnvironment?: SessionMode
): AuthorizationDecision {
  if (!principal || typeof principal !== 'object') {
    return deny('UNAUTHENTICATED', 'Authentication is required to perform this action.');
  }

  const uid = typeof principal.uid === 'string' ? principal.uid.trim() : '';
  if (!uid || uid.length > 128 || !VALID_ID_PATTERN.test(uid)) {
    return deny('UNAUTHENTICATED', 'A valid authenticated user identity is required.');
  }

  const tenantId = typeof principal.tenantId === 'string' ? principal.tenantId.trim() : '';
  if (!tenantId || tenantId.length > 64 || !VALID_ID_PATTERN.test(tenantId)) {
    return deny('INVALID_TENANT', 'User profile is missing a valid tenant identifier.');
  }

  if (!isSupportedRole(principal.role)) {
    return deny('INVALID_ROLE', 'User profile contains an unsupported role.');
  }

  if (!isValidAccountStatus(principal.status)) {
    return deny('INVALID_ACCOUNT_STATUS', 'User profile contains an invalid account status.');
  }

  if (principal.status === 'INACTIVE') {
    return deny('ACCOUNT_INACTIVE', 'Inactive accounts are not authorized to access VetanOS.');
  }

  if (principal.status === 'SUSPENDED') {
    return deny('ACCOUNT_SUSPENDED', 'Suspended accounts are blocked from accessing VetanOS.');
  }

  // Live sessions strictly require verified email
  if (principal.sessionMode === 'live' && principal.emailVerified !== true) {
    return deny(
      'EMAIL_UNVERIFIED',
      'Company email verification is required before accessing protected actions.'
    );
  }

  // Strict Live vs Demo Preview permission boundary
  if (requiredEnvironment === 'live' && principal.sessionMode !== 'live') {
    return deny(
      'DEMO_LIVE_ISOLATION_VIOLATION',
      'Demo Preview sessions cannot authorize live VetanOS actions or data.'
    );
  }

  if (requiredEnvironment === 'demo_preview' && principal.sessionMode !== 'demo_preview') {
    return deny(
      'DEMO_LIVE_ISOLATION_VIOLATION',
      'Live authenticated sessions cannot access offline Demo Preview permissions.'
    );
  }

  return allow();
}

function isSelfTarget(
  principal: TrustedAuthPrincipal,
  context: AuthorizationResourceContext
): boolean {
  if (context.targetUid && context.targetUid === principal.uid) {
    return true;
  }
  if (
    context.targetEmployeeId &&
    principal.employeeId &&
    context.targetEmployeeId === principal.employeeId
  ) {
    return true;
  }
  return false;
}

function isInTeamScope(
  principal: TrustedAuthPrincipal,
  context: AuthorizationResourceContext
): boolean {
  if (!context.targetEmployeeId || !context.teamEmployeeIds) {
    return false;
  }
  return context.teamEmployeeIds.includes(context.targetEmployeeId);
}

function hasOrgWideReadForOwnPermission(role: RoleCode, permission: Permission): boolean {
  const [moduleName] = permission.split('.');
  const allPerm = `${moduleName}.view_all` as Permission;
  return isValidPermission(allPerm) && roleHasPermission(role, allPerm);
}

function hasTeamReadForOwnPermission(role: RoleCode, permission: Permission): boolean {
  const [moduleName] = permission.split('.');
  const teamPerm = `${moduleName}.view_team` as Permission;
  return isValidPermission(teamPerm) && roleHasPermission(role, teamPerm);
}

/**
 * Centralized VetanOS RBAC authorization evaluator.
 *
 * Enforces, in strict order:
 * 1. Principal integrity (authenticated, verified email, ACTIVE status, valid role & tenant).
 * 2. Live vs Demo Preview isolation (`demo_preview` never authorizes `live`).
 * 3. Tenant isolation (even `SUPER_ADMIN` is strictly bound to its own `tenantId`).
 * 4. Explicit role permission check against `ROLE_PERMISSION_MATRIX`.
 * 5. Optional self-action prohibition (`disallowSelf`).
 * 6. Optional target role hierarchy check (for role assignment / user status management).
 * 7. Scope enforcement (`self` vs `team` vs `organization`).
 */
export function authorizeAction(
  principal: TrustedAuthPrincipal | null | undefined,
  permission: Permission,
  context: AuthorizationResourceContext = {}
): AuthorizationDecision {
  const integrity = validatePrincipalIntegrity(principal, context.environment);
  if (!integrity.allowed) {
    return integrity;
  }
  const actor = principal as TrustedAuthPrincipal;

  if (!isValidPermission(permission)) {
    return deny('INVALID_PERMISSION', 'Requested permission identifier is not recognized.');
  }

  // Strict tenant isolation — applies unconditionally to ALL roles including SUPER_ADMIN
  if (context.tenantId !== undefined) {
    const targetTenant = typeof context.tenantId === 'string' ? context.tenantId.trim() : '';
    if (!targetTenant || targetTenant !== actor.tenantId) {
      return deny(
        'CROSS_TENANT_DENIED',
        'Cross-tenant access is prohibited. Actions are strictly restricted to your assigned tenant.'
      );
    }
  }

  // Check explicit action permission in the role matrix
  if (!roleHasPermission(actor.role, permission)) {
    return deny(
      'PERMISSION_DENIED',
      `Role ${actor.role} does not have permission '${permission}'.`
    );
  }

  // Disallow self-action where prohibited (e.g., status change on own account, self-approval)
  if (context.disallowSelf && isSelfTarget(actor, context)) {
    return deny(
      'SELF_ACTION_DENIED',
      'You are not permitted to perform this action on your own account or record.'
    );
  }

  // Role hierarchy check when managing/assigning another user's role
  if (context.targetRole !== undefined) {
    if (!isSupportedRole(context.targetRole)) {
      return deny('INVALID_ROLE', 'Target user role is not supported.');
    }
    if (!canCallerAssignRole(actor.role, context.targetRole)) {
      return deny(
        'ROLE_HIERARCHY_DENIED',
        `Role ${actor.role} is not authorized to assign or manage ${context.targetRole} accounts.`
      );
    }
  }

  // Self-only permissions (`*.view_own`, `*.cancel_own`, `*.check_in`, `*.check_out`)
  const isOwnScopedPermission =
    permission.endsWith('.view_own') ||
    permission.endsWith('.cancel_own') ||
    permission === 'attendance.check_in' ||
    permission === 'attendance.check_out';

  if (
    isOwnScopedPermission &&
    (context.targetUid !== undefined || context.targetEmployeeId !== undefined)
  ) {
    if (!isSelfTarget(actor, context)) {
      return deny(
        'OUT_OF_SELF_SCOPE',
        `Permission '${permission}' only authorizes access to your own employee record.`
      );
    }
  }

  // Explicit scope enforcement when caller specifies `scope: 'self' | 'team' | 'organization'`
  if (context.scope === 'self') {
    if (
      (context.targetUid !== undefined || context.targetEmployeeId !== undefined) &&
      !isSelfTarget(actor, context)
    ) {
      return deny('OUT_OF_SELF_SCOPE', 'This operation is restricted to your own record.');
    }
  } else if (context.scope === 'team') {
    const hasOrgScope =
      roleHasPermission(actor.role, 'people.view_all') &&
      (actor.role === 'TENANT_OWNER' ||
        actor.role === 'SUPER_ADMIN' ||
        actor.role === 'TENANT_ADMIN' ||
        actor.role === 'HR_ADMIN' ||
        actor.role === 'HR_EXECUTIVE');

    if (
      context.targetEmployeeId !== undefined &&
      !hasOrgScope &&
      !isInTeamScope(actor, context) &&
      !hasOrgWideReadForOwnPermission(actor.role, permission)
    ) {
      // Managers can view their own record on team views unless disallowSelf is set
      const selfAllowed = !context.disallowSelf && isSelfTarget(actor, context);
      if (!selfAllowed) {
        return deny(
          'OUT_OF_TEAM_SCOPE',
          'This operation is restricted to employees within your reporting team.'
        );
      }
    }
  } else if (
    permission.endsWith('.view_team') &&
    context.targetEmployeeId !== undefined &&
    !hasOrgWideReadForOwnPermission(actor.role, permission) &&
    !isInTeamScope(actor, context) &&
    !(hasTeamReadForOwnPermission(actor.role, permission) && isSelfTarget(actor, context))
  ) {
    return deny(
      'OUT_OF_TEAM_SCOPE',
      `Permission '${permission}' only authorizes access within your reporting team.`
    );
  }

  return allow();
}

export function canAccessModule(
  principal: TrustedAuthPrincipal | null | undefined,
  moduleId: RbacModule,
  environment?: SessionMode
): boolean {
  const integrity = validatePrincipalIntegrity(principal, environment);
  if (!integrity.allowed || !principal) {
    return false;
  }
  const entryPerms = MODULE_ACCESS_PERMISSIONS[moduleId];
  if (!entryPerms || entryPerms.length === 0) {
    return false;
  }
  return entryPerms.some((perm) => roleHasPermission(principal.role, perm));
}

export function getAccessibleModules(
  principal: TrustedAuthPrincipal | null | undefined,
  environment?: SessionMode
): RbacModule[] {
  return RBAC_MODULES.filter((mod) => canAccessModule(principal, mod, environment));
}

/**
 * Evaluates whether a principal can manage another employee's account (provisioning,
 * status change, or role assignment) inside the same tenant.
 */
export function authorizeAccountManagementAction(params: {
  principal: TrustedAuthPrincipal | null | undefined;
  permission:
    | 'administration.provision_users'
    | 'administration.update_user_status'
    | 'administration.assign_roles'
    | 'administration.view_users';
  targetTenantId: string;
  targetUid?: string;
  targetRole?: RoleCode;
  environment?: SessionMode;
}): AuthorizationDecision {
  return authorizeAction(params.principal, params.permission, {
    tenantId: params.targetTenantId,
    targetUid: params.targetUid,
    targetRole: params.targetRole,
    environment: params.environment,
    disallowSelf: params.permission === 'administration.update_user_status',
  });
}
