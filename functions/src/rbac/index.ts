export {
  ALL_PERMISSIONS,
  MODULE_ACCESS_PERMISSIONS,
  PERMISSIONS_BY_MODULE,
  RBAC_MODULES,
  SUPPORTED_ROLES,
  VALID_ACCOUNT_STATUSES,
  getPermissionModule,
  isSupportedRole,
  isValidAccountStatus,
  isValidPermission,
} from './permissions';

export type {
  AdministrationPermission,
  AttendancePermission,
  CompensationPermission,
  DashboardPermission,
  LeavePermission,
  PayrollPermission,
  PeoplePermission,
  Permission,
  RbacModule,
  RoleCode,
  UserAccountStatus,
} from './permissions';

export {
  ASSIGNABLE_ROLES_BY_CALLER,
  ROLE_PERMISSION_MATRIX,
  canCallerAssignRole,
  getAssignableRolesForCaller,
  getPermissionsForRole,
  roleHasPermission,
} from './policy';

export {
  authorizeAccountManagementAction,
  authorizeAction,
  canAccessModule,
  getAccessibleModules,
  validatePrincipalIntegrity,
} from './evaluator';

export type {
  AuthorizationDecision,
  AuthorizationReasonCode,
  AuthorizationResourceContext,
  ResourceScopeKind,
  SessionMode,
  TrustedAuthPrincipal,
} from './evaluator';

export { evaluatePayrollMakerChecker } from './makerChecker';

export type {
  PayrollMakerCheckerAction,
  PayrollMakerCheckerDecision,
  PayrollMakerCheckerReasonCode,
  PayrollRunSecurityContext,
  PayrollRunStage,
} from './makerChecker';

export { createSafeAuditEvent, sanitizeAuditMetadata } from './auditEvents';

export type {
  AuditEventActor,
  AuditEventOutcome,
  AuditEventRecord,
  AuditEventTarget,
  AuditEventType,
} from './auditEvents';
