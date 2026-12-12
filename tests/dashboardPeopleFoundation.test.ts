import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  Employee,
  PERSONAS,
  RoleCode,
  createInitialSeedData,
} from '../src/data/vetanosSeed';
import {
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  buildDemoRbacPrincipal,
  roleHasPermission,
} from '../src/rbac';
import {
  buildDemoDashboardMetrics,
  buildLiveDashboardModel,
  filterDemoEmployees,
  filterLiveUserProfiles,
  loadLiveTenantProfilesForPrincipal,
  resolveDashboardScope,
  resolveDemoPeopleScope,
  resolveLivePeopleScope,
  scopeDemoEmployeesForPrincipal,
  validateLiveProfileEditRequest,
} from '../src/services/peopleDashboardService';
import { UserProfile } from '../src/services/userProfileService';
import {
  EmployeeProfileEditInput,
  getRoleCapabilities,
  updateEmployeeTransition,
} from '../src/state/hrmsDomain';

function makeLivePrincipal(overrides: Partial<TrustedAuthPrincipal> = {}): TrustedAuthPrincipal {
  return {
    uid: 'uid-actor-1',
    email: 'actor@meridiancloud.in',
    emailVerified: true,
    tenantId: 'meridian-cloud',
    employeeId: 'emp-actor-1',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    sessionMode: 'live',
    ...overrides,
  };
}

function makeDemoPrincipal(overrides: Partial<TrustedAuthPrincipal> = {}): TrustedAuthPrincipal {
  return {
    uid: 'demo-p-employee',
    email: 'employee@meridiancloud.in',
    emailVerified: true,
    tenantId: 'meridian-cloud',
    employeeId: 'emp-6',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    sessionMode: 'demo_preview',
    ...overrides,
  };
}

function makeUserProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'uid-emp-1',
    email: 'ananya.iyer@meridiancloud.in',
    displayName: 'Ananya Iyer',
    role: 'EMPLOYEE',
    tenantId: 'meridian-cloud',
    employeeId: 'EMP-101',
    status: 'ACTIVE',
    createdAt: '2026-01-10T09:00:00.000Z',
    updatedAt: '2026-01-10T09:00:00.000Z',
    ...overrides,
  };
}

function buildEditInput(
  emp: Employee,
  overrides: Partial<EmployeeProfileEditInput> = {}
): EmployeeProfileEditInput {
  return {
    name: emp.name,
    designation: emp.designation,
    department: emp.department,
    status: emp.status,
    shift: emp.shift,
    managerId: emp.managerId,
    ...overrides,
  };
}

describe('VetanOS TASK 04.2 — Dashboard & People Foundation', () => {
  it('1. Enforces Dashboard permission visibility across all 7 roles in Live mode', () => {
    const profiles: UserProfile[] = [
      makeUserProfile({ uid: 'u1', role: 'SUPER_ADMIN', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'u2', role: 'HR_ADMIN', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'u3', role: 'EMPLOYEE', status: 'INACTIVE' }),
      makeUserProfile({ uid: 'u4', role: 'MANAGER', status: 'SUSPENDED' }),
    ];

    const expected: Record<
      RoleCode,
      {
        scope: 'organization' | 'team' | 'self';
        canViewTenantAccounts: boolean;
        canProvisionAccounts: boolean;
        canViewOrgPayrollMetrics: boolean;
      }
    > = {
      TENANT_OWNER: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: true,
      },
      SUPER_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: true,
      },
      TENANT_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: false,
      },
      HR_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: false,
      },
      HR_EXECUTIVE: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
      MANAGER: {
        scope: 'team',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
      PAYROLL_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: true,
      },
      PAYROLL_REVIEWER: {
        scope: 'organization',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: true,
      },
      EMPLOYEE: {
        scope: 'self',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
    };

    for (const role of SUPPORTED_ROLES) {
      const principal = makeLivePrincipal({ role });
      const model = buildLiveDashboardModel(principal, profiles);
      const exp = expected[role];

      assert.equal(model.authorized, true, `${role} should be authorized for dashboard`);
      assert.equal(model.scope, exp.scope, `${role} scope mismatch`);
      assert.equal(model.canViewTenantAccounts, exp.canViewTenantAccounts);
      assert.equal(model.canProvisionAccounts, exp.canProvisionAccounts);
      assert.equal(model.canViewOrgPayrollMetrics, exp.canViewOrgPayrollMetrics);

      if (exp.canViewTenantAccounts) {
        assert.ok(model.tenantAccountSummary, `${role} should receive tenantAccountSummary`);
        assert.equal(model.tenantAccountSummary.totalAccounts, 4);
        assert.equal(model.tenantAccountSummary.activeAccounts, 2);
        assert.equal(model.tenantAccountSummary.inactiveAccounts, 1);
        assert.equal(model.tenantAccountSummary.suspendedAccounts, 1);
      } else {
        assert.equal(model.tenantAccountSummary, null, `${role} must not receive tenant account metrics`);
      }
    }

    // Inactive / suspended / unverified principals are denied
    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'SUPER_ADMIN', status: 'SUSPENDED' }), 'live'),
      'none'
    );
    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'HR_ADMIN', status: 'INACTIVE' }), 'live'),
      'none'
    );
    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'EMPLOYEE', emailVerified: false }), 'live'),
      'none'
    );
  });

  it('2. Enforces strict Dashboard tenant isolation (including SUPER_ADMIN)', () => {
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    const mixedTenantProfiles: UserProfile[] = [
      makeUserProfile({ uid: 'm-1', tenantId: 'meridian-cloud', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'm-2', tenantId: 'meridian-cloud', status: 'INACTIVE' }),
      makeUserProfile({ uid: 'a-1', tenantId: 'apex-fintech', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'a-2', tenantId: 'apex-fintech', status: 'SUSPENDED' }),
    ];

    const liveModel = buildLiveDashboardModel(superAdmin, mixedTenantProfiles);
    assert.ok(liveModel.tenantAccountSummary);
    assert.equal(liveModel.tenantAccountSummary.tenantId, 'meridian-cloud');
    assert.equal(liveModel.tenantAccountSummary.totalAccounts, 2);
    assert.equal(liveModel.tenantAccountSummary.activeAccounts, 1);
    assert.equal(liveModel.tenantAccountSummary.inactiveAccounts, 1);
    assert.equal(liveModel.tenantAccountSummary.suspendedAccounts, 0);

    // Demo Dashboard also enforces tenant isolation strictly across meridian-cloud vs apex-fintech
    const dataset = createInitialSeedData();
    const meridianCount = dataset.employees.filter((e) => e.tenantId === 'meridian-cloud').length;
    const apexCount = dataset.employees.filter((e) => e.tenantId === 'apex-fintech').length;
    assert.ok(meridianCount > 0 && apexCount > 0);

    const demoSuper = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'SUPER_ADMIN')!);
    const demoMetrics = buildDemoDashboardMetrics({
      principal: demoSuper,
      dataset,
      entityFilter: 'ALL',
      todayIso: '2026-04-21',
    });
    assert.equal(demoMetrics.scopedEmployeeCount, meridianCount);
    assert.notEqual(demoMetrics.scopedEmployeeCount, meridianCount + apexCount);
  });

  it('3. Enforces self / team / organization Dashboard data scope in Demo Preview', () => {
    const dataset = createInitialSeedData();
    const tenantEmps = dataset.employees.filter((e) => e.tenantId === 'meridian-cloud');

    // EMPLOYEE (self scope) — never sees company headcount, department chart, legal entities, or org payroll
    const empMetrics = buildDemoDashboardMetrics({
      principal: makeDemoPrincipal({ role: 'EMPLOYEE', employeeId: 'emp-6' }),
      dataset,
      entityFilter: 'ALL',
      todayIso: '2026-04-21',
    });
    assert.equal(empMetrics.scope, 'self');
    assert.equal(empMetrics.scopedEmployeeCount, 1);
    assert.equal(empMetrics.canViewDepartmentChart, false);
    assert.equal(empMetrics.departmentCounts.length, 0);
    assert.equal(empMetrics.canViewLegalEntities, false);
    assert.equal(empMetrics.canViewOrgPayroll, false);
    assert.equal(empMetrics.payrollEmployeeCount, 1);

    // MANAGER (team scope) — strictly self + reporting subtree, no legal entities, own payslip only
    const mgrMetrics = buildDemoDashboardMetrics({
      principal: makeDemoPrincipal({ uid: 'demo-p-manager', role: 'MANAGER', employeeId: 'emp-5' }),
      dataset,
      entityFilter: 'ALL',
      todayIso: '2026-04-21',
    });
    assert.equal(mgrMetrics.scope, 'team');
    assert.ok(mgrMetrics.scopedEmployeeCount > 1 && mgrMetrics.scopedEmployeeCount < tenantEmps.length);
    assert.equal(mgrMetrics.canViewDepartmentChart, true);
    assert.equal(mgrMetrics.canViewLegalEntities, false);
    assert.equal(mgrMetrics.canViewOrgPayroll, false);
    assert.equal(mgrMetrics.payrollEmployeeCount, 1);

    // HR_ADMIN & TENANT_ADMIN (organization HR scope, NO org payroll figures)
    for (const role of ['HR_ADMIN', 'TENANT_ADMIN'] as RoleCode[]) {
      const hrMetrics = buildDemoDashboardMetrics({
        principal: makeDemoPrincipal({ uid: `demo-${role}`, role, employeeId: 'emp-2' }),
        dataset,
        entityFilter: 'ALL',
        todayIso: '2026-04-21',
      });
      assert.equal(hrMetrics.scope, 'organization');
      assert.equal(hrMetrics.scopedEmployeeCount, tenantEmps.length);
      assert.equal(hrMetrics.canViewDepartmentChart, true);
      assert.equal(hrMetrics.canViewLegalEntities, true);
      assert.equal(hrMetrics.canViewOrgPayroll, false);
      assert.equal(hrMetrics.payrollEmployeeCount, 1);
    }

    // PAYROLL_ADMIN, PAYROLL_REVIEWER, SUPER_ADMIN (organization + payroll.view_all)
    for (const role of ['PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'SUPER_ADMIN'] as RoleCode[]) {
      const payMetrics = buildDemoDashboardMetrics({
        principal: makeDemoPrincipal({ uid: `demo-${role}`, role, employeeId: 'emp-3' }),
        dataset,
        entityFilter: 'ALL',
        todayIso: '2026-04-21',
      });
      assert.equal(payMetrics.scope, 'organization');
      assert.equal(payMetrics.canViewOrgPayroll, true);
      assert.equal(payMetrics.payrollEmployeeCount, tenantEmps.length);
    }
  });

  it('4. Enforces People directory tenant isolation in Live and Demo modes', async () => {
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    const mixedProfiles: UserProfile[] = [
      makeUserProfile({ uid: 'u-m1', tenantId: 'meridian-cloud', displayName: 'Meera Nair' }),
      makeUserProfile({ uid: 'u-a1', tenantId: 'apex-fintech', displayName: 'Neha Joshi' }),
    ];

    const filteredLive = filterLiveUserProfiles(superAdmin, mixedProfiles, {
      query: '',
      role: 'ALL',
      status: 'ALL',
    });
    assert.deepEqual(
      filteredLive.map((p) => p.uid),
      ['u-m1']
    );

    // Even if a faulty fetcher returned cross-tenant profiles, the service strips them
    const loadResult = await loadLiveTenantProfilesForPrincipal(superAdmin, async () => mixedProfiles);
    assert.equal(loadResult.status, 'loaded');
    assert.deepEqual(
      loadResult.profiles.map((p) => p.uid),
      ['u-m1']
    );

    // Demo scopeDemoEmployeesForPrincipal strips other-tenant employees even for SUPER_ADMIN
    const dataset = createInitialSeedData();
    const demoSuper = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'SUPER_ADMIN')!);
    const scopedDemo = scopeDemoEmployeesForPrincipal(demoSuper, dataset.employees, dataset.employees);
    assert.ok(scopedDemo.length > 0);
    assert.ok(scopedDemo.every((e) => e.tenantId === 'meridian-cloud'));
  });

  it('5. Supports People search and supported-field filters in Live and Demo modes', () => {
    const hrAdmin = makeLivePrincipal({ role: 'HR_ADMIN', tenantId: 'meridian-cloud' });
    const profiles: UserProfile[] = [
      makeUserProfile({
        uid: 'u1',
        displayName: 'Meera Nair',
        email: 'hr@meridiancloud.in',
        employeeId: 'MC-002',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
      }),
      makeUserProfile({
        uid: 'u2',
        displayName: 'Ananya Iyer',
        email: 'employee@meridiancloud.in',
        employeeId: 'MC-006',
        role: 'EMPLOYEE',
        status: 'INACTIVE',
      }),
      makeUserProfile({
        uid: 'u3',
        displayName: 'Rohan Deshmukh',
        email: 'payroll@meridiancloud.in',
        employeeId: 'MC-003',
        role: 'PAYROLL_ADMIN',
        status: 'SUSPENDED',
      }),
    ];

    // Query by employeeId
    assert.deepEqual(
      filterLiveUserProfiles(hrAdmin, profiles, { query: 'mc-006', role: 'ALL', status: 'ALL' }).map(
        (p) => p.uid
      ),
      ['u2']
    );
    // Query by email
    assert.deepEqual(
      filterLiveUserProfiles(hrAdmin, profiles, { query: 'payroll@', role: 'ALL', status: 'ALL' }).map(
        (p) => p.uid
      ),
      ['u3']
    );
    // Filter by role
    assert.deepEqual(
      filterLiveUserProfiles(hrAdmin, profiles, { query: '', role: 'PAYROLL_ADMIN', status: 'ALL' }).map(
        (p) => p.uid
      ),
      ['u3']
    );
    // Filter by account access status
    assert.deepEqual(
      filterLiveUserProfiles(hrAdmin, profiles, { query: '', role: 'ALL', status: 'INACTIVE' }).map(
        (p) => p.uid
      ),
      ['u2']
    );

    // Demo Preview filters (department + employmentStatus + query)
    const dataset = createInitialSeedData();
    const meridianEmps = dataset.employees.filter((e) => e.tenantId === 'meridian-cloud');
    const probationEmps = filterDemoEmployees(meridianEmps, {
      query: '',
      department: 'ALL',
      employmentStatus: 'PROBATION',
    });
    assert.ok(probationEmps.every((e) => e.status === 'PROBATION'));

    const engEmps = filterDemoEmployees(meridianEmps, {
      query: '',
      department: 'Platform Engineering',
      employmentStatus: 'ALL',
    });
    assert.ok(engEmps.length > 0 && engEmps.every((e) => e.department === 'Platform Engineering'));
  });

  it('6. Enforces Employee self-scope and Manager team-scope on People profiles', () => {
    const profiles: UserProfile[] = [
      makeUserProfile({ uid: 'uid-self', displayName: 'Ananya Iyer', role: 'EMPLOYEE' }),
      makeUserProfile({ uid: 'uid-peer', displayName: 'Peer User', role: 'EMPLOYEE' }),
    ];

    // Live: EMPLOYEE, MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER are self_only for /users collection
    for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as RoleCode[]) {
      const principal = makeLivePrincipal({ uid: 'uid-self', role });
      assert.equal(resolveLivePeopleScope(principal), 'self_only');
      const visible = filterLiveUserProfiles(principal, profiles, {
        query: '',
        role: 'ALL',
        status: 'ALL',
      });
      assert.deepEqual(
        visible.map((p) => p.uid),
        ['uid-self']
      );
    }

    // Demo: EMPLOYEE sees strictly own record; MANAGER sees self + reporting subtree
    const dataset = createInitialSeedData();
    const tenantEmps = dataset.employees.filter((e) => e.tenantId === 'meridian-cloud');

    const empVisible = scopeDemoEmployeesForPrincipal(
      makeDemoPrincipal({ role: 'EMPLOYEE', employeeId: 'emp-6' }),
      tenantEmps,
      tenantEmps
    );
    assert.deepEqual(
      empVisible.map((e) => e.id),
      ['emp-6']
    );

    const mgrVisible = scopeDemoEmployeesForPrincipal(
      makeDemoPrincipal({ uid: 'demo-p-manager', role: 'MANAGER', employeeId: 'emp-5' }),
      tenantEmps,
      tenantEmps
    );
    assert.ok(mgrVisible.some((e) => e.id === 'emp-5'));
    assert.ok(mgrVisible.some((e) => e.id === 'emp-6'));
    assert.ok(mgrVisible.length > 1 && mgrVisible.length < tenantEmps.length);
  });

  it('7. Enforces authorized employee profile edit permissions in Live and Demo modes', () => {
    const targetEmp = makeUserProfile({
      uid: 'uid-emp-target',
      role: 'EMPLOYEE',
      employeeId: 'MC-200',
      tenantId: 'meridian-cloud',
    });

    // Self display name update is permitted for any active verified role
    const selfPrincipal = makeLivePrincipal({ uid: 'uid-emp-target', role: 'EMPLOYEE' });
    const selfRes = validateLiveProfileEditRequest(selfPrincipal, targetEmp, {
      displayName: 'Ananya Iyer Updated',
    });
    assert.equal(selfRes.allowed, true);
    assert.equal(selfRes.reasonCode, 'ALLOWED_SELF_DISPLAY_NAME');

    // HR_ADMIN can update EMPLOYEE displayName, employeeId, and role (within hierarchy)
    const hrAdmin = makeLivePrincipal({ uid: 'uid-hr', role: 'HR_ADMIN' });
    const hrRes = validateLiveProfileEditRequest(hrAdmin, targetEmp, {
      displayName: 'Ananya Iyer Lead',
      employeeId: 'MC-201',
      role: 'MANAGER',
    });
    assert.equal(hrRes.allowed, true);
    assert.equal(hrRes.reasonCode, 'ALLOWED_ADMIN_PROFILE_UPDATE');

    // Non-HR roles cannot edit another employee
    for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as RoleCode[]) {
      const res = validateLiveProfileEditRequest(
        makeLivePrincipal({ uid: 'uid-other', role }),
        targetEmp,
        { displayName: 'Unauthorized Edit', employeeId: 'MC-200', role: 'EMPLOYEE' }
      );
      assert.equal(res.allowed, false);
      assert.equal(res.reasonCode, 'PERMISSION_DENIED');
    }

    // Input validation rejects blank displayName or invalid employeeId characters
    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, targetEmp, {
        displayName: '   ',
        employeeId: 'MC-200',
        role: 'EMPLOYEE',
      }).reasonCode,
      'INVALID_INPUT'
    );
    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, targetEmp, {
        displayName: 'Valid Name',
        employeeId: 'MC 200!@#',
        role: 'EMPLOYEE',
      }).reasonCode,
      'INVALID_INPUT'
    );

    // Demo Preview updateEmployeeTransition enforces people.update
    const dataset = createInitialSeedData();
    const hrPersona = PERSONAS.find((p) => p.role === 'HR_ADMIN' && p.tenantId === 'meridian-cloud')!;
    const mgrPersona = PERSONAS.find((p) => p.role === 'MANAGER')!;
    const empPersona = PERSONAS.find((p) => p.role === 'EMPLOYEE')!;
    const ananya = dataset.employees.find((e) => e.id === 'emp-6')!;
    const siddharth = dataset.employees.find((e) => e.id === 'emp-5')!;

    const okUpdate = updateEmployeeTransition(
      dataset,
      hrPersona,
      ananya.id,
      buildEditInput(ananya, { designation: 'Senior Frontend Engineer' })
    );
    assert.equal(okUpdate.ok, true);
    assert.equal(
      okUpdate.state.employees.find((e) => e.id === ananya.id)?.designation,
      'Senior Frontend Engineer'
    );

    // Manager and Employee cannot update employee master profiles
    assert.equal(
      updateEmployeeTransition(
        dataset,
        mgrPersona,
        ananya.id,
        buildEditInput(ananya, { designation: 'Unauthorized' })
      ).ok,
      false
    );
    assert.equal(
      updateEmployeeTransition(
        dataset,
        empPersona,
        ananya.id,
        buildEditInput(ananya, { designation: 'Unauthorized' })
      ).ok,
      false
    );

    // Circular reporting chain is rejected (emp-6 reports to emp-5)
    const circularRes = updateEmployeeTransition(
      dataset,
      hrPersona,
      siddharth.id,
      buildEditInput(siddharth, { managerId: ananya.id })
    );
    assert.equal(circularRes.ok, false);
  });

  it('8. Prevents role escalation, self privileged edits, tenant reassignment, and direct status mutation', () => {
    const hrAdmin = makeLivePrincipal({ uid: 'uid-hr', role: 'HR_ADMIN' });
    const tenantAdmin = makeLivePrincipal({ uid: 'uid-ta', role: 'TENANT_ADMIN' });
    const superAdmin = makeLivePrincipal({ uid: 'uid-sa', role: 'SUPER_ADMIN' });

    const targetEmployee = makeUserProfile({
      uid: 'uid-emp-target',
      role: 'EMPLOYEE',
      tenantId: 'meridian-cloud',
      employeeId: 'MC-300',
      status: 'ACTIVE',
    });
    const targetTenantAdmin = makeUserProfile({
      uid: 'uid-ta-target',
      role: 'TENANT_ADMIN',
      tenantId: 'meridian-cloud',
      employeeId: 'MC-002',
      status: 'ACTIVE',
    });
    const crossTenantTarget = makeUserProfile({
      uid: 'uid-apx-emp',
      role: 'EMPLOYEE',
      tenantId: 'apex-fintech',
      employeeId: 'APX-001',
      status: 'ACTIVE',
    });

    // Self role escalation & self employeeId edit denied
    const selfActor = makeLivePrincipal({ uid: 'uid-emp-target', role: 'EMPLOYEE' });
    assert.equal(
      validateLiveProfileEditRequest(selfActor, targetEmployee, {
        displayName: 'Ananya',
        role: 'SUPER_ADMIN',
      }).reasonCode,
      'SELF_PRIVILEGED_FIELD_DENIED'
    );
    assert.equal(
      validateLiveProfileEditRequest(selfActor, targetEmployee, {
        displayName: 'Ananya',
        employeeId: 'MC-999',
      }).reasonCode,
      'SELF_PRIVILEGED_FIELD_DENIED'
    );

    // HR_ADMIN cannot assign HR_ADMIN / TENANT_ADMIN / SUPER_ADMIN or edit TENANT_ADMIN
    for (const escalated of ['HR_ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN'] as RoleCode[]) {
      assert.equal(
        validateLiveProfileEditRequest(hrAdmin, targetEmployee, {
          displayName: 'Ananya',
          employeeId: 'MC-300',
          role: escalated,
        }).reasonCode,
        'ROLE_HIERARCHY_DENIED'
      );
    }
    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, targetTenantAdmin, {
        displayName: 'Demoted Admin',
        employeeId: 'MC-002',
        role: 'EMPLOYEE',
      }).reasonCode,
      'ROLE_HIERARCHY_DENIED'
    );

    // TENANT_ADMIN cannot assign TENANT_ADMIN or SUPER_ADMIN (aligned with firestore.rules hierarchy)
    for (const escalated of ['TENANT_ADMIN', 'SUPER_ADMIN'] as RoleCode[]) {
      assert.equal(
        validateLiveProfileEditRequest(tenantAdmin, targetEmployee, {
          displayName: 'Ananya',
          employeeId: 'MC-300',
          role: escalated,
        }).reasonCode,
        'ROLE_HIERARCHY_DENIED'
      );
    }

    // Cross-tenant edit denied even for SUPER_ADMIN
    assert.equal(
      validateLiveProfileEditRequest(superAdmin, crossTenantTarget, {
        displayName: 'Cross Tenant',
        employeeId: 'APX-001',
        role: 'EMPLOYEE',
      }).reasonCode,
      'CROSS_TENANT_DENIED'
    );

    // Tenant reassignment denied even for SUPER_ADMIN
    assert.equal(
      validateLiveProfileEditRequest(superAdmin, targetEmployee, {
        displayName: 'Ananya',
        employeeId: 'MC-300',
        role: 'EMPLOYEE',
        tenantId: 'apex-fintech',
      }).reasonCode,
      'TENANT_REASSIGNMENT_DENIED'
    );

    // Direct client-side status edit denied even for SUPER_ADMIN
    assert.equal(
      validateLiveProfileEditRequest(superAdmin, targetEmployee, {
        displayName: 'Ananya',
        employeeId: 'MC-300',
        role: 'EMPLOYEE',
        status: 'SUSPENDED',
      }).reasonCode,
      'STATUS_DIRECT_EDIT_DENIED'
    );

    // Demo Preview cross-tenant update and tenant reassignment denied even for SUPER_ADMIN
    const dataset = createInitialSeedData();
    const superPersona = PERSONAS.find((p) => p.role === 'SUPER_ADMIN')!;
    const apexEmp = dataset.employees.find((e) => e.tenantId === 'apex-fintech')!;
    const ananya = dataset.employees.find((e) => e.id === 'emp-6')!;
    assert.equal(
      updateEmployeeTransition(
        dataset,
        superPersona,
        apexEmp.id,
        buildEditInput(apexEmp, { designation: 'Tampered' })
      ).ok,
      false
    );
    assert.equal(
      updateEmployeeTransition(
        dataset,
        superPersona,
        ananya.id,
        buildEditInput(ananya, { tenantId: 'apex-fintech' })
      ).ok,
      false
    );
  });

  it('9. Preserves strict separation between Employment Status and Account Access Status', () => {
    // Live profile edit strictly forbids modifying Firebase Account Access Status (`ACTIVE`/`INACTIVE`/`SUSPENDED`)
    const superAdmin = makeLivePrincipal({ uid: 'uid-sa', role: 'SUPER_ADMIN' });
    const target = makeUserProfile({ uid: 'uid-emp', status: 'ACTIVE' });
    const statusAttempt = validateLiveProfileEditRequest(superAdmin, target, {
      displayName: target.displayName,
      employeeId: target.employeeId,
      role: target.role,
      status: 'INACTIVE',
    });
    assert.equal(statusAttempt.allowed, false);
    assert.equal(statusAttempt.reasonCode, 'STATUS_DIRECT_EDIT_DENIED');
    assert.match(statusAttempt.message, /updateEmployeeAccountStatus/);

    // Demo Preview Employment Status updates accept HR lifecycle states (`ACTIVE`/`PROBATION`/`ON_LEAVE`)
    // and reject auth access states (`SUSPENDED`/`INACTIVE`)
    const dataset = createInitialSeedData();
    const hrPersona = PERSONAS.find((p) => p.role === 'HR_ADMIN' && p.tenantId === 'meridian-cloud')!;
    const ananya = dataset.employees.find((e) => e.id === 'emp-6')!;

    const validLifecycle = updateEmployeeTransition(
      dataset,
      hrPersona,
      ananya.id,
      buildEditInput(ananya, { status: 'ON_LEAVE' })
    );
    assert.equal(validLifecycle.ok, true);
    assert.equal(
      validLifecycle.state.employees.find((e) => e.id === ananya.id)?.status,
      'ON_LEAVE'
    );

    const invalidAuthStatusAsEmployment = updateEmployeeTransition(
      dataset,
      hrPersona,
      ananya.id,
      buildEditInput(ananya, { status: 'SUSPENDED' as unknown as Employee['status'] })
    );
    assert.equal(invalidAuthStatusAsEmployment.ok, false);
  });

  it('10. Enforces strict Demo Preview vs. Live mode isolation with zero silent fallback', async () => {
    const demoPrincipal = makeDemoPrincipal({ uid: 'demo-p-super', role: 'SUPER_ADMIN', employeeId: 'emp-1' });
    const livePrincipal = makeLivePrincipal({ role: 'SUPER_ADMIN', employeeId: 'emp-1' });
    const sampleProfiles = [makeUserProfile()];
    const dataset = createInitialSeedData();

    // Demo principal rejected by all Live Dashboard & People services
    assert.equal(resolveDashboardScope(demoPrincipal, 'live'), 'none');
    assert.equal(resolveLivePeopleScope(demoPrincipal), 'none');
    assert.equal(buildLiveDashboardModel(demoPrincipal, sampleProfiles).authorized, false);
    assert.deepEqual(
      filterLiveUserProfiles(demoPrincipal, sampleProfiles, {
        query: '',
        role: 'ALL',
        status: 'ALL',
      }),
      []
    );
    assert.equal(
      validateLiveProfileEditRequest(demoPrincipal, sampleProfiles[0], {
        displayName: 'Should Fail',
      }).reasonCode,
      'UNAUTHENTICATED'
    );

    let fetcherCalledForDemo = false;
    const demoLoadRes = await loadLiveTenantProfilesForPrincipal(demoPrincipal, async () => {
      fetcherCalledForDemo = true;
      return sampleProfiles;
    });
    assert.equal(fetcherCalledForDemo, false);
    assert.equal(demoLoadRes.status, 'restricted');
    assert.deepEqual(demoLoadRes.profiles, []);

    // Live principal rejected by Demo Preview helpers
    assert.equal(resolveDemoPeopleScope(livePrincipal), 'none');
    assert.deepEqual(
      scopeDemoEmployeesForPrincipal(livePrincipal, dataset.employees, dataset.employees),
      []
    );
    const liveAsDemoDash = buildDemoDashboardMetrics({
      principal: livePrincipal,
      dataset,
      entityFilter: 'ALL',
      todayIso: '2026-04-21',
    });
    assert.equal(liveAsDemoDash.scope, 'none');
    assert.equal(liveAsDemoDash.scopedEmployeeCount, 0);
  });

  it('11. Handles empty, error, and permission-restricted Live states without silent fallback', async () => {
    const hrAdmin = makeLivePrincipal({ role: 'HR_ADMIN', tenantId: 'meridian-cloud' });

    // Empty Firestore result returns loaded + 0 accounts (no fabricated demo counts)
    const emptyRes = await loadLiveTenantProfilesForPrincipal(hrAdmin, async () => []);
    assert.equal(emptyRes.status, 'loaded');
    assert.deepEqual(emptyRes.profiles, []);
    assert.equal(emptyRes.error, null);
    const emptyDash = buildLiveDashboardModel(hrAdmin, emptyRes.profiles);
    assert.equal(emptyDash.tenantAccountSummary?.totalAccounts, 0);

    // Firestore error returns explicit error state with empty profiles (never demo seed data)
    const errRes = await loadLiveTenantProfilesForPrincipal(hrAdmin, async () => {
      throw new Error('Firestore permission-denied');
    });
    assert.equal(errRes.status, 'error');
    assert.deepEqual(errRes.profiles, []);
    assert.equal(errRes.error, 'Firestore permission-denied');

    // Restricted roles never invoke Firestore list query
    for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as RoleCode[]) {
      let queryAttempts = 0;
      const res = await loadLiveTenantProfilesForPrincipal(
        makeLivePrincipal({ role }),
        async () => {
          queryAttempts += 1;
          return [makeUserProfile()];
        }
      );
      assert.equal(queryAttempts, 0, `Role ${role} must not trigger Firestore /users list query`);
      assert.equal(res.status, 'restricted');
      assert.deepEqual(res.profiles, []);
      assert.equal(res.error, null);
    }
  });

  it('12. Preserves TASK 04.1 role capability alignment for People updates across all 7 roles', () => {
    for (const persona of PERSONAS) {
      const caps = getRoleCapabilities(persona);
      assert.equal(
        caps.canUpdatePeople,
        roleHasPermission(persona.role, 'people.update'),
        `canUpdatePeople mismatch for ${persona.role}`
      );
      assert.equal(
        caps.canManagePeople,
        roleHasPermission(persona.role, 'people.create'),
        `canManagePeople mismatch for ${persona.role}`
      );
    }
  });
});
