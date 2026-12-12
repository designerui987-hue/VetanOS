import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_PERMISSIONS,
  AuditEventRecord,
  PERMISSIONS_BY_MODULE,
  ROLE_PERMISSION_MATRIX,
  RoleCode,
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  authorizeAccountManagementAction,
  authorizeAction,
  canAccessModule,
  canCallerAssignRole,
  createSafeAuditEvent,
  evaluatePayrollMakerChecker,
  getAccessibleModules,
  getPermissionsForRole,
  roleHasPermission,
  sanitizeAuditMetadata,
} from '../functions/src/rbac';
import {
  ProvisioningError,
  StoredUserProfileRecord,
  executeProvisionEmployeeAccount,
  executeUpdateEmployeeAccountStatus,
} from '../functions/src/provisioningCore';
import { executeAuthorizePayrollTransition } from '../functions/src/payrollAuthorizationCore';
import { buildDemoRbacPrincipal, buildLiveRbacPrincipal } from '../src/rbac';
import { SUPPORTED_ROLES as PROFILE_SUPPORTED_ROLES } from '../src/services/userProfileService';
import { PERSONAS } from '../src/data/vetanosSeed';
import { resolveInitialDatasetForMode } from '../src/state/useHrmsStore';

function makeLivePrincipal(overrides: Partial<TrustedAuthPrincipal> = {}): TrustedAuthPrincipal {
  return {
    uid: 'uid-actor-1',
    email: 'actor@meridiancloud.in',
    emailVerified: true,
    tenantId: 'meridian-cloud',
    employeeId: 'emp-100',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    sessionMode: 'live',
    ...overrides,
  };
}

describe('VetanOS TASK 04.1 — Role-Based Access Control (RBAC) Foundation', () => {
  it('1. Defines all 9 tenant-scoped roles and all 45 explicit action-level permissions across 7 modules', () => {
    assert.equal(PROFILE_SUPPORTED_ROLES, SUPPORTED_ROLES);
    assert.deepEqual(SUPPORTED_ROLES, [
      'TENANT_OWNER',
      'SUPER_ADMIN',
      'TENANT_ADMIN',
      'HR_ADMIN',
      'HR_EXECUTIVE',
      'MANAGER',
      'PAYROLL_ADMIN',
      'PAYROLL_REVIEWER',
      'EMPLOYEE',
    ]);

    assert.equal(Object.keys(PERMISSIONS_BY_MODULE).length, 7);
    assert.equal(ALL_PERMISSIONS.length, 45);
    assert.equal(new Set(ALL_PERMISSIONS).size, 45);

    for (const role of SUPPORTED_ROLES) {
      const perms = getPermissionsForRole(role);
      assert.ok(perms.length > 0, `Role ${role} must define explicit permissions`);
      assert.equal(
        new Set(perms).size,
        perms.length,
        `Role ${role} must not contain duplicate permission entries`
      );
    }
  });

  it('2. Verifies each of the 7 roles against the authoritative permission matrix', () => {
    // SUPER_ADMIN has all 45 permissions (tenant-scoped, subject to maker/checker)
    assert.equal(ROLE_PERMISSION_MATRIX.SUPER_ADMIN.length, 45);

    // TENANT_ADMIN: full HR/Admin/settings/audit, NO payroll execution or compensation manage
    assert.equal(roleHasPermission('TENANT_ADMIN', 'administration.manage_tenant_settings'), true);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'administration.view_audit_logs'), true);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'administration.provision_users'), true);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'payroll.approve'), false);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'payroll.lock'), false);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'payroll.export'), false);
    assert.equal(roleHasPermission('TENANT_ADMIN', 'compensation.manage'), false);

    // HR_ADMIN: people/leave/attendance + user provisioning, NO tenant settings/audit logs/payroll processing
    assert.equal(roleHasPermission('HR_ADMIN', 'people.create'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'administration.provision_users'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'administration.update_user_status'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'administration.manage_tenant_settings'), false);
    assert.equal(roleHasPermission('HR_ADMIN', 'administration.view_audit_logs'), false);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.approve'), false);

    // MANAGER: team dashboard/people/attendance/leave approvals, ZERO administration/payroll processing
    assert.equal(roleHasPermission('MANAGER', 'dashboard.view_team'), true);
    assert.equal(roleHasPermission('MANAGER', 'leave.approve'), true);
    assert.equal(roleHasPermission('MANAGER', 'attendance.review_regularization'), true);
    assert.equal(roleHasPermission('MANAGER', 'people.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'administration.view_users'), false);
    assert.equal(roleHasPermission('MANAGER', 'payroll.prepare'), false);

    // PAYROLL_ADMIN (Maker): prepare/calculate/submit/lock/export + compensation.manage, NO review/approve
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.prepare'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.calculate'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.submit_for_review'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.lock'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.export'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'compensation.manage'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.review'), false);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.approve'), false);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'administration.provision_users'), false);

    // PAYROLL_REVIEWER (Checker): review/approve ONLY, NO prepare/calculate/submit/lock/export/comp manage
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.review'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.approve'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.calculate'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.submit_for_review'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.lock'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.export'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'compensation.manage'), false);

    // EMPLOYEE: strictly self-service
    assert.equal(roleHasPermission('EMPLOYEE', 'dashboard.view'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'attendance.check_in'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.apply'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'payroll.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'compensation.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_directory'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.approve'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'administration.view_users'), false);
  });

  it('3. Denies unauthorized module access and unauthorized actions across roles', () => {
    const employee = makeLivePrincipal({ role: 'EMPLOYEE' });
    const manager = makeLivePrincipal({ role: 'MANAGER' });
    const payrollAdmin = makeLivePrincipal({ role: 'PAYROLL_ADMIN' });
    const payrollReviewer = makeLivePrincipal({ role: 'PAYROLL_REVIEWER' });
    const hrAdmin = makeLivePrincipal({ role: 'HR_ADMIN' });

    // Administration module strictly hidden/denied for non-admin roles
    assert.equal(canAccessModule(employee, 'administration', 'live'), false);
    assert.equal(canAccessModule(manager, 'administration', 'live'), false);
    assert.equal(canAccessModule(payrollAdmin, 'administration', 'live'), false);
    assert.equal(canAccessModule(payrollReviewer, 'administration', 'live'), false);
    assert.equal(canAccessModule(hrAdmin, 'administration', 'live'), true);

    // Unauthorized action execution returns explicit PERMISSION_DENIED
    const empCreate = authorizeAction(employee, 'people.create', {
      tenantId: 'meridian-cloud',
      environment: 'live',
    });
    assert.equal(empCreate.allowed, false);
    assert.equal(empCreate.reasonCode, 'PERMISSION_DENIED');

    const hrLock = authorizeAction(hrAdmin, 'payroll.lock', {
      tenantId: 'meridian-cloud',
      environment: 'live',
    });
    assert.equal(hrLock.allowed, false);
    assert.equal(hrLock.reasonCode, 'PERMISSION_DENIED');
  });

  it('4. Enforces strict tenant isolation for EVERY role — SUPER_ADMIN is tenant-scoped, NOT global', () => {
    for (const role of SUPPORTED_ROLES) {
      const actor = makeLivePrincipal({
        uid: `uid-${role.toLowerCase()}`,
        role,
        tenantId: 'meridian-cloud',
      });
      const firstPerm = getPermissionsForRole(role)[0];

      const sameTenant = authorizeAction(actor, firstPerm, {
        tenantId: 'meridian-cloud',
        environment: 'live',
      });
      assert.equal(sameTenant.allowed, true, `${role} should succeed inside own tenant`);

      const crossTenant = authorizeAction(actor, firstPerm, {
        tenantId: 'apex-fintech',
        environment: 'live',
      });
      assert.equal(crossTenant.allowed, false, `${role} MUST be denied cross-tenant`);
      assert.equal(crossTenant.reasonCode, 'CROSS_TENANT_DENIED');
    }

    // Explicit SUPER_ADMIN cross-tenant administration and payroll denial
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super-meridian',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    const crossProvision = authorizeAccountManagementAction({
      principal: superAdmin,
      permission: 'administration.provision_users',
      targetTenantId: 'apex-fintech',
      targetRole: 'EMPLOYEE',
      environment: 'live',
    });
    assert.equal(crossProvision.allowed, false);
    assert.equal(crossProvision.reasonCode, 'CROSS_TENANT_DENIED');

    const crossPayroll = evaluatePayrollMakerChecker(superAdmin, 'prepare', {
      runId: 'run-apex-2026-12',
      tenantId: 'apex-fintech',
      stage: 'DRAFT',
      environment: 'live',
    });
    assert.equal(crossPayroll.allowed, false);
    assert.equal(crossPayroll.reasonCode, 'CROSS_TENANT_DENIED');
  });

  it('5. Enforces employee self-access vs other employees within the same tenant', () => {
    const employee = makeLivePrincipal({
      uid: 'uid-emp-10',
      employeeId: 'emp-10',
      role: 'EMPLOYEE',
      tenantId: 'meridian-cloud',
    });

    // Allowed: reading own profile, payslip, attendance, and canceling own leave
    assert.equal(
      authorizeAction(employee, 'people.view_own', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-10',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(employee, 'payroll.view_own', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-10',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(employee, 'leave.cancel_own', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-10',
        environment: 'live',
      }).allowed,
      true
    );

    // Denied: reading or acting on another employee's record
    const otherProfile = authorizeAction(employee, 'people.view_own', {
      tenantId: 'meridian-cloud',
      targetEmployeeId: 'emp-11',
      environment: 'live',
    });
    assert.equal(otherProfile.allowed, false);
    assert.equal(otherProfile.reasonCode, 'OUT_OF_SELF_SCOPE');

    const otherPayroll = authorizeAction(employee, 'payroll.view_own', {
      tenantId: 'meridian-cloud',
      targetEmployeeId: 'emp-11',
      environment: 'live',
    });
    assert.equal(otherPayroll.allowed, false);
    assert.equal(otherPayroll.reasonCode, 'OUT_OF_SELF_SCOPE');

    const otherClockIn = authorizeAction(employee, 'attendance.check_in', {
      tenantId: 'meridian-cloud',
      targetEmployeeId: 'emp-11',
      environment: 'live',
    });
    assert.equal(otherClockIn.allowed, false);
    assert.equal(otherClockIn.reasonCode, 'OUT_OF_SELF_SCOPE');
  });

  it('6. Enforces manager team boundaries and prevents self-approval of own leave/regularization', () => {
    const manager = makeLivePrincipal({
      uid: 'uid-mgr-1',
      employeeId: 'emp-mgr-1',
      role: 'MANAGER',
      tenantId: 'meridian-cloud',
    });
    const teamIds = ['emp-report-1', 'emp-report-2'];

    // Allowed: viewing direct report and approving direct report leave
    assert.equal(
      authorizeAction(manager, 'people.view_team', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-report-1',
        teamEmployeeIds: teamIds,
        scope: 'team',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(manager, 'leave.approve', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-report-1',
        teamEmployeeIds: teamIds,
        scope: 'team',
        disallowSelf: true,
        environment: 'live',
      }).allowed,
      true
    );

    // Denied: approving leave for employee outside reporting subtree
    const outsider = authorizeAction(manager, 'leave.approve', {
      tenantId: 'meridian-cloud',
      targetEmployeeId: 'emp-other-dept',
      teamEmployeeIds: teamIds,
      scope: 'team',
      disallowSelf: true,
      environment: 'live',
    });
    assert.equal(outsider.allowed, false);
    assert.equal(outsider.reasonCode, 'OUT_OF_TEAM_SCOPE');

    // Denied: manager approving their own leave request
    const selfLeaveApprove = authorizeAction(manager, 'leave.approve', {
      tenantId: 'meridian-cloud',
      targetEmployeeId: 'emp-mgr-1',
      teamEmployeeIds: teamIds,
      scope: 'team',
      disallowSelf: true,
      environment: 'live',
    });
    assert.equal(selfLeaveApprove.allowed, false);
    assert.equal(selfLeaveApprove.reasonCode, 'SELF_ACTION_DENIED');
  });

  it('7. Enforces HR account-management hierarchy and self-status modification restrictions', () => {
    const hrAdmin = makeLivePrincipal({
      uid: 'uid-hr-1',
      role: 'HR_ADMIN',
      tenantId: 'meridian-cloud',
    });
    const tenantAdmin = makeLivePrincipal({
      uid: 'uid-tadmin-1',
      role: 'TENANT_ADMIN',
      tenantId: 'meridian-cloud',
    });

    // HR_ADMIN can provision EMPLOYEE/MANAGER/PAYROLL_*, cannot assign HR_ADMIN/TENANT_ADMIN/SUPER_ADMIN
    assert.equal(canCallerAssignRole('HR_ADMIN', 'EMPLOYEE'), true);
    assert.equal(canCallerAssignRole('HR_ADMIN', 'PAYROLL_REVIEWER'), true);
    assert.equal(canCallerAssignRole('HR_ADMIN', 'HR_ADMIN'), false);
    assert.equal(canCallerAssignRole('HR_ADMIN', 'TENANT_ADMIN'), false);
    assert.equal(canCallerAssignRole('HR_ADMIN', 'SUPER_ADMIN'), false);

    const hrAssignSuper = authorizeAccountManagementAction({
      principal: hrAdmin,
      permission: 'administration.assign_roles',
      targetTenantId: 'meridian-cloud',
      targetRole: 'SUPER_ADMIN',
      environment: 'live',
    });
    assert.equal(hrAssignSuper.allowed, false);
    assert.equal(hrAssignSuper.reasonCode, 'ROLE_HIERARCHY_DENIED');

    // TENANT_ADMIN can manage HR_ADMIN, cannot manage TENANT_ADMIN or SUPER_ADMIN
    assert.equal(
      authorizeAccountManagementAction({
        principal: tenantAdmin,
        permission: 'administration.update_user_status',
        targetTenantId: 'meridian-cloud',
        targetUid: 'uid-hr-1',
        targetRole: 'HR_ADMIN',
        environment: 'live',
      }).allowed,
      true
    );
    const tAdminTouchSuper = authorizeAccountManagementAction({
      principal: tenantAdmin,
      permission: 'administration.update_user_status',
      targetTenantId: 'meridian-cloud',
      targetUid: 'uid-super-1',
      targetRole: 'SUPER_ADMIN',
      environment: 'live',
    });
    assert.equal(tAdminTouchSuper.allowed, false);
    assert.equal(tAdminTouchSuper.reasonCode, 'ROLE_HIERARCHY_DENIED');

    // Self-status modification is denied even for SUPER_ADMIN
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super-1',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });
    const selfStatus = authorizeAccountManagementAction({
      principal: superAdmin,
      permission: 'administration.update_user_status',
      targetTenantId: 'meridian-cloud',
      targetUid: 'uid-super-1',
      targetRole: 'SUPER_ADMIN',
      environment: 'live',
    });
    assert.equal(selfStatus.allowed, false);
    assert.equal(selfStatus.reasonCode, 'SELF_ACTION_DENIED');
  });

  it('8. Enforces payroll maker/checker separation, blocks self-approval even for SUPER_ADMIN, and guards lock/export/immutability', () => {
    const maker = makeLivePrincipal({
      uid: 'uid-payroll-maker',
      role: 'PAYROLL_ADMIN',
      tenantId: 'meridian-cloud',
    });
    const checker = makeLivePrincipal({
      uid: 'uid-payroll-checker',
      role: 'PAYROLL_REVIEWER',
      tenantId: 'meridian-cloud',
    });
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super-1',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });
    const otherSuperAdmin = makeLivePrincipal({
      uid: 'uid-super-2',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    // Maker can prepare, calculate, submit_for_review — CANNOT review or approve
    assert.equal(
      evaluatePayrollMakerChecker(maker, 'prepare', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'DRAFT',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      evaluatePayrollMakerChecker(maker, 'calculate', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'DRAFT',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      evaluatePayrollMakerChecker(maker, 'submit_for_review', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'CALCULATED',
        preparedByUid: maker.uid,
        environment: 'live',
      }).allowed,
      true
    );
    const makerApprove = evaluatePayrollMakerChecker(maker, 'approve', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'CALCULATED',
      preparedByUid: 'uid-someone-else',
      environment: 'live',
    });
    assert.equal(makerApprove.allowed, false);
    assert.equal(makerApprove.reasonCode, 'PERMISSION_DENIED');

    // Checker CANNOT prepare, calculate, or modify payroll figures
    const checkerCalc = evaluatePayrollMakerChecker(checker, 'calculate', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'DRAFT',
      environment: 'live',
    });
    assert.equal(checkerCalc.allowed, false);
    assert.equal(checkerCalc.reasonCode, 'CHECKER_MODIFICATION_PROHIBITED');

    // Checker CAN review & approve run prepared by maker
    assert.equal(
      evaluatePayrollMakerChecker(checker, 'review', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'CALCULATED',
        preparedByUid: maker.uid,
        environment: 'live',
      }).allowed,
      true
    );
    const checkerApprove = evaluatePayrollMakerChecker(checker, 'approve', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'CALCULATED',
      preparedByUid: maker.uid,
      environment: 'live',
    });
    assert.equal(checkerApprove.allowed, true);
    assert.equal(checkerApprove.nextStage, 'REVIEWED');

    // CRITICAL REGRESSION: SUPER_ADMIN who prepared a run CANNOT review or approve their own run!
    const superSelfReview = evaluatePayrollMakerChecker(superAdmin, 'review', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'CALCULATED',
      preparedByUid: superAdmin.uid,
      environment: 'live',
    });
    assert.equal(superSelfReview.allowed, false);
    assert.equal(superSelfReview.reasonCode, 'SELF_APPROVAL_PROHIBITED');

    const superSelfApprove = evaluatePayrollMakerChecker(superAdmin, 'approve', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'CALCULATED',
      preparedByUid: superAdmin.uid,
      environment: 'live',
    });
    assert.equal(superSelfApprove.allowed, false);
    assert.equal(superSelfApprove.reasonCode, 'SELF_APPROVAL_PROHIBITED');

    // A DIFFERENT authorized approver CAN approve a run prepared by superAdmin
    assert.equal(
      evaluatePayrollMakerChecker(otherSuperAdmin, 'approve', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'CALCULATED',
        preparedByUid: superAdmin.uid,
        environment: 'live',
      }).allowed,
      true
    );

    // Lock requires REVIEWED stage + payroll.lock + recorded distinct approver
    const lockBeforeReview = evaluatePayrollMakerChecker(maker, 'lock', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'CALCULATED',
      preparedByUid: maker.uid,
      environment: 'live',
    });
    assert.equal(lockBeforeReview.allowed, false);
    assert.equal(lockBeforeReview.reasonCode, 'INVALID_STAGE_TRANSITION');

    const checkerLock = evaluatePayrollMakerChecker(checker, 'lock', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'REVIEWED',
      preparedByUid: maker.uid,
      approvedByUid: checker.uid,
      environment: 'live',
    });
    assert.equal(checkerLock.allowed, false);
    assert.equal(checkerLock.reasonCode, 'PERMISSION_DENIED');

    const validLock = evaluatePayrollMakerChecker(maker, 'lock', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'REVIEWED',
      preparedByUid: maker.uid,
      approvedByUid: checker.uid,
      environment: 'live',
    });
    assert.equal(validLock.allowed, true);
    assert.equal(validLock.nextStage, 'LOCKED');

    // Export requires LOCKED (or EXPORTED) + payroll.export; checker cannot export
    const exportBeforeLock = evaluatePayrollMakerChecker(maker, 'export', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'REVIEWED',
      preparedByUid: maker.uid,
      approvedByUid: checker.uid,
      environment: 'live',
    });
    assert.equal(exportBeforeLock.allowed, false);
    assert.equal(exportBeforeLock.reasonCode, 'INVALID_STAGE_TRANSITION');

    const checkerExport = evaluatePayrollMakerChecker(checker, 'export', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'LOCKED',
      preparedByUid: maker.uid,
      approvedByUid: checker.uid,
      environment: 'live',
    });
    assert.equal(checkerExport.allowed, false);
    assert.equal(checkerExport.reasonCode, 'PERMISSION_DENIED');

    assert.equal(
      evaluatePayrollMakerChecker(maker, 'export', {
        runId: 'run-2026-12',
        tenantId: 'meridian-cloud',
        stage: 'LOCKED',
        preparedByUid: maker.uid,
        approvedByUid: checker.uid,
        environment: 'live',
      }).allowed,
      true
    );

    // Immutability: LOCKED and EXPORTED runs reject prepare/calculate/approve
    const recalcLocked = evaluatePayrollMakerChecker(maker, 'calculate', {
      runId: 'run-2026-12',
      tenantId: 'meridian-cloud',
      stage: 'LOCKED',
      preparedByUid: maker.uid,
      approvedByUid: checker.uid,
      environment: 'live',
    });
    assert.equal(recalcLocked.allowed, false);
    assert.equal(recalcLocked.reasonCode, 'PAYROLL_IMMUTABLE');

    // Principal integrity & tenant isolation must fail closed BEFORE role-specific checker messages
    const suspendedReviewerPrepare = evaluatePayrollMakerChecker(
      makeLivePrincipal({ uid: 'uid-rev-susp', role: 'PAYROLL_REVIEWER', status: 'SUSPENDED' }),
      'prepare',
      { runId: 'run-2026-12', tenantId: 'meridian-cloud', stage: 'DRAFT', environment: 'live' }
    );
    assert.equal(suspendedReviewerPrepare.allowed, false);
    assert.equal(suspendedReviewerPrepare.reasonCode, 'ACCOUNT_SUSPENDED');

    const unverifiedReviewerPrepare = evaluatePayrollMakerChecker(
      makeLivePrincipal({ uid: 'uid-rev-unver', role: 'PAYROLL_REVIEWER', emailVerified: false }),
      'prepare',
      { runId: 'run-2026-12', tenantId: 'meridian-cloud', stage: 'DRAFT', environment: 'live' }
    );
    assert.equal(unverifiedReviewerPrepare.allowed, false);
    assert.equal(unverifiedReviewerPrepare.reasonCode, 'EMAIL_UNVERIFIED');

    const crossTenantReviewerPrepare = evaluatePayrollMakerChecker(
      makeLivePrincipal({ uid: 'uid-rev-other', role: 'PAYROLL_REVIEWER', tenantId: 'apex-fintech' }),
      'prepare',
      { runId: 'run-2026-12', tenantId: 'meridian-cloud', stage: 'DRAFT', environment: 'live' }
    );
    assert.equal(crossTenantReviewerPrepare.allowed, false);
    assert.equal(crossTenantReviewerPrepare.reasonCode, 'CROSS_TENANT_DENIED');
  });

  it('9. Fails closed for INACTIVE, SUSPENDED, malformed status, and unverified email accounts', () => {
    const inactiveAdmin = makeLivePrincipal({ role: 'SUPER_ADMIN', status: 'INACTIVE' });
    const suspendedAdmin = makeLivePrincipal({ role: 'SUPER_ADMIN', status: 'SUSPENDED' });
    const unverifiedAdmin = makeLivePrincipal({ role: 'SUPER_ADMIN', emailVerified: false });
    const malformedAdmin = makeLivePrincipal({
      role: 'SUPER_ADMIN',
      status: 'DISABLED' as unknown as TrustedAuthPrincipal['status'],
    });

    assert.equal(
      authorizeAction(inactiveAdmin, 'dashboard.view', { environment: 'live' }).reasonCode,
      'ACCOUNT_INACTIVE'
    );
    assert.equal(
      authorizeAction(suspendedAdmin, 'dashboard.view', { environment: 'live' }).reasonCode,
      'ACCOUNT_SUSPENDED'
    );
    assert.equal(
      authorizeAction(unverifiedAdmin, 'dashboard.view', { environment: 'live' }).reasonCode,
      'EMAIL_UNVERIFIED'
    );
    assert.equal(
      authorizeAction(malformedAdmin, 'dashboard.view', { environment: 'live' }).reasonCode,
      'INVALID_ACCOUNT_STATUS'
    );

    assert.deepEqual(getAccessibleModules(inactiveAdmin, 'live'), []);
    assert.deepEqual(getAccessibleModules(suspendedAdmin, 'live'), []);
    assert.deepEqual(getAccessibleModules(unverifiedAdmin, 'live'), []);
  });

  it('10. Strictly isolates Demo Preview permissions from Live authenticated sessions', () => {
    const demoSuper = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'SUPER_ADMIN'));
    assert.ok(demoSuper, 'Demo SUPER_ADMIN principal should construct cleanly');
    assert.equal(demoSuper.sessionMode, 'demo_preview');

    // Demo principal is allowed in demo_preview environment
    assert.equal(
      authorizeAction(demoSuper, 'administration.provision_users', {
        tenantId: demoSuper.tenantId,
        environment: 'demo_preview',
      }).allowed,
      true
    );

    // Demo principal MUST NEVER authorize live actions or live modules
    const demoTryingLive = authorizeAction(demoSuper, 'administration.provision_users', {
      tenantId: demoSuper.tenantId,
      environment: 'live',
    });
    assert.equal(demoTryingLive.allowed, false);
    assert.equal(demoTryingLive.reasonCode, 'DEMO_LIVE_ISOLATION_VIOLATION');
    assert.equal(canAccessModule(demoSuper, 'dashboard', 'live'), false);

    // Live principal cannot authorize demo_preview environment
    const liveSuper = makeLivePrincipal({ role: 'SUPER_ADMIN' });
    const liveTryingDemo = authorizeAction(liveSuper, 'dashboard.view', {
      tenantId: liveSuper.tenantId,
      environment: 'demo_preview',
    });
    assert.equal(liveTryingDemo.allowed, false);
    assert.equal(liveTryingDemo.reasonCode, 'DEMO_LIVE_ISOLATION_VIOLATION');

    // buildLiveRbacPrincipal rejects mismatched Firebase UID or email
    assert.equal(
      buildLiveRbacPrincipal(
        { uid: 'uid-a', email: 'a@meridiancloud.in', emailVerified: true },
        {
          uid: 'uid-b',
          email: 'a@meridiancloud.in',
          displayName: 'Mismatch',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-1',
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          createdAt: '2026-12-11T00:00:00Z',
          updatedAt: '2026-12-11T00:00:00Z',
        }
      ),
      null
    );
  });

  it('11. Strips passwords, tokens, secrets, and sensitive PII from audit events and emits clean events from Cloud Functions', async () => {
    const sanitized = sanitizeAuditMetadata({
      assignedRole: 'PAYROLL_ADMIN',
      initialPassword: 'SuperSecretPassword123!',
      password: 'do-not-log',
      idToken: 'eyJhbGciOi...',
      refreshToken: 'ref-xyz',
      panNumber: 'ABCDE1234F',
      aadhaar: '1234-5678-9012',
      bankAccountNumber: '123456789012',
      previousStatus: 'ACTIVE',
      nextStatus: 'SUSPENDED',
    });

    assert.deepEqual(sanitized, {
      assignedRole: 'PAYROLL_ADMIN',
      previousStatus: 'ACTIVE',
      nextStatus: 'SUSPENDED',
    });

    const payrollAudit = createSafeAuditEvent({
      eventType: 'payroll.approved',
      outcome: 'SUCCESS',
      actor: {
        uid: 'uid-checker',
        role: 'PAYROLL_REVIEWER',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-20',
      },
      target: {
        resourceType: 'payroll_run',
        resourceId: 'run-2026-12',
        tenantId: 'meridian-cloud',
      },
      metadata: {
        stage: 'REVIEWED',
        secretToken: 'must-be-stripped',
      },
    });
    assert.equal(payrollAudit.eventType, 'payroll.approved');
    assert.equal('secretToken' in payrollAudit.metadata, false);
    assert.equal(payrollAudit.metadata.stage, 'REVIEWED');

    // Verify provisioning & status Cloud Function cores emit sanitized audit events with zero passwords
    const emittedEvents: AuditEventRecord[] = [];
    const profiles = new Map<string, StoredUserProfileRecord>([
      [
        'uid-hr',
        {
          uid: 'uid-hr',
          email: 'hr@meridiancloud.in',
          displayName: 'Ananya Deshmukh',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-hr-1',
          role: 'HR_ADMIN',
          status: 'ACTIVE',
        },
      ],
    ]);

    const provisioned = await executeProvisionEmployeeAccount(
      { uid: 'uid-hr', email: 'hr@meridiancloud.in', emailVerified: true },
      {
        email: 'new.emp@meridiancloud.in',
        displayName: 'New Employee',
        employeeId: 'emp-901',
        role: 'EMPLOYEE' as RoleCode,
        initialPassword: 'TempPassword2026!',
      },
      {
        getCallerProfile: async (uid) => profiles.get(uid) ?? null,
        createAuthUser: async () => ({ uid: 'uid-new-901' }),
        deleteAuthUser: async () => undefined,
        writeUserProfile: async (p) => {
          profiles.set(p.uid, p);
        },
        generateInitialPassword: () => 'UnusedGen123!',
        onAuditEvent: (evt) => {
          emittedEvents.push(evt);
        },
      }
    );

    assert.equal(provisioned.uid, 'uid-new-901');
    assert.equal(emittedEvents.length, 1);
    assert.equal(emittedEvents[0].eventType, 'user.provisioned');
    assert.equal(JSON.stringify(emittedEvents[0]).includes('TempPassword2026!'), false);

    await executeUpdateEmployeeAccountStatus(
      { uid: 'uid-hr', email: 'hr@meridiancloud.in', emailVerified: true },
      { targetUid: 'uid-new-901', nextStatus: 'SUSPENDED' },
      {
        getUserProfile: async (uid) => profiles.get(uid) ?? null,
        getAuthUserDisabled: async () => false,
        setAuthUserDisabled: async () => undefined,
        updateUserProfileStatus: async () => undefined,
        onAuditEvent: (evt) => {
          emittedEvents.push(evt);
        },
      }
    );

    assert.equal(emittedEvents.length, 2);
    assert.equal(emittedEvents[1].eventType, 'user.status_changed');
    assert.equal(emittedEvents[1].metadata.previousStatus, 'ACTIVE');
    assert.equal(emittedEvents[1].metadata.nextStatus, 'SUSPENDED');
  });

  it('12. Enforces backend payroll maker/checker authorization (blocks preparer and prior modifier) and records audit events', async () => {
    const profiles = new Map<string, StoredUserProfileRecord>([
      [
        'uid-maker',
        {
          uid: 'uid-maker',
          email: 'maker@meridiancloud.in',
          displayName: 'Payroll Maker',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-301',
          role: 'PAYROLL_ADMIN',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-checker',
        {
          uid: 'uid-checker',
          email: 'checker@meridiancloud.in',
          displayName: 'Payroll Checker',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-302',
          role: 'PAYROLL_REVIEWER',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-super',
        {
          uid: 'uid-super',
          email: 'super@meridiancloud.in',
          displayName: 'Tenant Super Admin',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-300',
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-suspended-checker',
        {
          uid: 'uid-suspended-checker',
          email: 'susp@meridiancloud.in',
          displayName: 'Suspended Checker',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-303',
          role: 'PAYROLL_REVIEWER',
          status: 'SUSPENDED',
        },
      ],
    ]);

    const emittedAudit: AuditEventRecord[] = [];
    const runs = new Map([
      [
        'run-meridian-clean',
        {
          runId: 'run-meridian-clean',
          tenantId: 'meridian-cloud',
          stage: 'CALCULATED' as const,
          preparedByUid: 'uid-maker',
          modifiedByUids: ['uid-maker'],
        },
      ],
      [
        'run-meridian-checker-modified',
        {
          runId: 'run-meridian-checker-modified',
          tenantId: 'meridian-cloud',
          stage: 'CALCULATED' as const,
          preparedByUid: 'uid-maker',
          modifiedByUids: ['uid-maker', 'uid-checker'],
        },
      ],
      [
        'run-meridian-super-prepared',
        {
          runId: 'run-meridian-super-prepared',
          tenantId: 'meridian-cloud',
          stage: 'CALCULATED' as const,
          preparedByUid: 'uid-super',
          modifiedByUids: ['uid-super'],
        },
      ],
      [
        'run-apex-other-tenant',
        {
          runId: 'run-apex-other-tenant',
          tenantId: 'apex-fintech',
          stage: 'CALCULATED' as const,
          preparedByUid: 'uid-apex-maker',
        },
      ],
    ]);

    const deps = {
      getUserProfile: async (uid: string) => profiles.get(uid) ?? null,
      getPayrollRun: async (runId: string) => runs.get(runId) ?? null,
      onAuditEvent: (evt: AuditEventRecord) => {
        emittedAudit.push(evt);
      },
    };

    // 1. Independent checker approves clean run -> ALLOWED + SUCCESS audit event recorded
    const approved = await executeAuthorizePayrollTransition(
      { uid: 'uid-checker', email: 'checker@meridiancloud.in', emailVerified: true },
      { runId: 'run-meridian-clean', action: 'approve' },
      deps
    );
    assert.equal(approved.decision.allowed, true);
    assert.equal(approved.decision.nextStage, 'REVIEWED');
    assert.equal(approved.auditEvent?.eventType, 'payroll.approved');
    assert.equal(approved.auditEvent?.outcome, 'SUCCESS');
    assert.equal(approved.auditEvent?.actor.uid, 'uid-checker');

    // 2. Reviewer who previously modified the run CANNOT approve it -> DENIED + DENIED audit event
    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-checker', email: 'checker@meridiancloud.in', emailVerified: true },
          { runId: 'run-meridian-checker-modified', action: 'approve' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(emittedAudit[emittedAudit.length - 1].outcome, 'DENIED');
    assert.equal(emittedAudit[emittedAudit.length - 1].metadata.reasonCode, 'SELF_APPROVAL_PROHIBITED');

    // 3. SUPER_ADMIN who prepared the run CANNOT self-approve -> DENIED
    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-super', email: 'super@meridiancloud.in', emailVerified: true },
          { runId: 'run-meridian-super-prepared', action: 'approve' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // 4. SUPER_ADMIN CANNOT approve a run belonging to another tenant -> CROSS_TENANT_DENIED
    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-super', email: 'super@meridiancloud.in', emailVerified: true },
          { runId: 'run-apex-other-tenant', action: 'approve' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(emittedAudit[emittedAudit.length - 1].metadata.reasonCode, 'CROSS_TENANT_DENIED');

    // 5. SUSPENDED checker and unverified email are rejected before payroll authorization
    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-suspended-checker', email: 'susp@meridiancloud.in', emailVerified: true },
          { runId: 'run-meridian-clean', action: 'approve' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-checker', email: 'checker@meridiancloud.in', emailVerified: false },
          { runId: 'run-meridian-clean', action: 'approve' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('13. Rejects client attempts to spoof role, tenant, status, or permission claims and verifies Live/Demo dataset isolation', async () => {
    const profiles = new Map<string, StoredUserProfileRecord>([
      [
        'uid-emp-spoof',
        {
          uid: 'uid-emp-spoof',
          email: 'emp@meridiancloud.in',
          displayName: 'Regular Employee',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-401',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-hr-meridian',
        {
          uid: 'uid-hr-meridian',
          email: 'hr@meridiancloud.in',
          displayName: 'HR Admin',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-402',
          role: 'HR_ADMIN',
          status: 'ACTIVE',
        },
      ],
    ]);

    // Malicious EMPLOYEE sends forged callerRole / permissions / tenantId inside payroll payload -> DENIED
    const forgedPayrollPayload = {
      runId: 'run-1',
      action: 'approve' as const,
      callerRole: 'PAYROLL_REVIEWER',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
      status: 'ACTIVE',
      permissions: ['payroll.approve'],
    };

    await assert.rejects(
      () =>
        executeAuthorizePayrollTransition(
          { uid: 'uid-emp-spoof', email: 'emp@meridiancloud.in', emailVerified: true },
          forgedPayrollPayload,
          {
            getUserProfile: async (uid) => profiles.get(uid) ?? null,
            getPayrollRun: async () => ({
              runId: 'run-1',
              tenantId: 'meridian-cloud',
              stage: 'CALCULATED',
              preparedByUid: 'uid-maker',
            }),
          }
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Malicious EMPLOYEE sends forged role/tenantId to provisioning Cloud Function -> DENIED
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(
          { uid: 'uid-emp-spoof', email: 'emp@meridiancloud.in', emailVerified: true },
          {
            email: 'injected@meridiancloud.in',
            displayName: 'Injected User',
            employeeId: 'emp-999',
            role: 'SUPER_ADMIN',
            tenantId: 'meridian-cloud',
            ...({ callerRole: 'SUPER_ADMIN', permissions: ['administration.provision_users'] } as Record<
              string,
              unknown
            >),
          },
          {
            getCallerProfile: async (uid) => profiles.get(uid) ?? null,
            createAuthUser: async () => {
              throw new Error('Should never reach createAuthUser for spoofed EMPLOYEE');
            },
            deleteAuthUser: async () => undefined,
            writeUserProfile: async () => undefined,
            generateInitialPassword: () => 'UnusedPass123!',
          }
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // HR_ADMIN attempting to spoof cross-tenant provisioning into apex-fintech -> DENIED
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(
          { uid: 'uid-hr-meridian', email: 'hr@meridiancloud.in', emailVerified: true },
          {
            email: 'cross@apexfintech.in',
            displayName: 'Cross Tenant User',
            employeeId: 'emp-888',
            role: 'EMPLOYEE',
            tenantId: 'apex-fintech',
          },
          {
            getCallerProfile: async (uid) => profiles.get(uid) ?? null,
            createAuthUser: async () => {
              throw new Error('Should never reach createAuthUser cross-tenant');
            },
            deleteAuthUser: async () => undefined,
            writeUserProfile: async () => undefined,
            generateInitialPassword: () => 'UnusedPass123!',
          }
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Live Workspace NEVER loads seeded demo employees, attendance, leave, or payroll records
    const liveDataset = resolveInitialDatasetForMode('live');
    assert.equal(liveDataset.employees.length, 0);
    assert.equal(liveDataset.attendance.length, 0);
    assert.equal(liveDataset.leaveRequests.length, 0);
    assert.equal(liveDataset.notifications.length, 0);
    assert.deepEqual(liveDataset.payrollByTenant, {});
  });

  it('14. Enforces TENANT_OWNER and HR_EXECUTIVE permissions, hierarchy, and platform isolation (TASK 05.4)', () => {
    const owner = makeLivePrincipal({ uid: 'uid-owner', role: 'TENANT_OWNER', employeeId: 'EMP-OWN' });
    const superAdmin = makeLivePrincipal({ uid: 'uid-super', role: 'SUPER_ADMIN', employeeId: 'EMP-SUP' });
    const hrExec = makeLivePrincipal({ uid: 'uid-hrexec', role: 'HR_EXECUTIVE', employeeId: 'EMP-HRE' });

    // TENANT_OWNER has audit log access, tenant settings, and can assign all tenant roles including SUPER_ADMIN
    assert.equal(
      authorizeAction(owner, 'administration.view_audit_logs', {
        tenantId: 'meridian-cloud',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(owner, 'administration.assign_roles', {
        tenantId: 'meridian-cloud',
        targetRole: 'TENANT_OWNER',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(owner, 'administration.assign_roles', {
        tenantId: 'meridian-cloud',
        targetRole: 'SUPER_ADMIN',
        environment: 'live',
      }).allowed,
      true
    );

    // SUPER_ADMIN cannot assign TENANT_OWNER (no upward escalation)
    const superAssignOwner = authorizeAction(superAdmin, 'administration.assign_roles', {
      tenantId: 'meridian-cloud',
      targetRole: 'TENANT_OWNER',
      environment: 'live',
    });
    assert.equal(superAssignOwner.allowed, false);
    assert.equal(superAssignOwner.reasonCode, 'ROLE_HIERARCHY_DENIED');

    // Cross-tenant TENANT_OWNER is denied
    assert.equal(
      authorizeAction(owner, 'administration.view_audit_logs', {
        tenantId: 'apex-fintech',
        environment: 'live',
      }).allowed,
      false
    );

    // HR_EXECUTIVE: allowed operational HR permissions, denied provisioning, role assignment, audit logs, payroll, compensation.view_all
    assert.equal(
      authorizeAction(hrExec, 'people.view_all', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      true
    );
    assert.equal(
      authorizeAction(hrExec, 'people.create', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      true
    );
    assert.equal(
      authorizeAction(hrExec, 'attendance.review_regularization', {
        tenantId: 'meridian-cloud',
        targetEmployeeId: 'emp-002',
        environment: 'live',
      }).allowed,
      true
    );
    assert.equal(
      authorizeAction(hrExec, 'administration.view_users', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      true
    );
    assert.equal(
      authorizeAction(hrExec, 'administration.provision_users', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      false
    );
    assert.equal(
      authorizeAction(hrExec, 'administration.assign_roles', {
        tenantId: 'meridian-cloud',
        targetRole: 'EMPLOYEE',
        environment: 'live',
      }).allowed,
      false
    );
    assert.equal(
      authorizeAction(hrExec, 'administration.view_audit_logs', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      false
    );
    assert.equal(
      authorizeAction(hrExec, 'compensation.view_all', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      false
    );
    assert.equal(
      authorizeAction(hrExec, 'payroll.prepare', { tenantId: 'meridian-cloud', environment: 'live' }).allowed,
      false
    );
  });
});
