import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_PAYROLL_BY_TENANT,
  PERSONAS,
} from '../src/data/vetanosSeed';
import { DEMO_HOLIDAYS } from '../src/demo/demoSeedExpanded';
import { isValidLeaveDate } from '../functions/src/leave/types';
import {
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  canAccessModule,
  roleHasPermission,
} from '../src/rbac';
import { isWorkspaceModuleAuthorized } from '../src/rbac/moduleAccess';
import { buildDemoDashboardMetrics } from '../src/services/peopleDashboardService';
import { todayIsoIst } from '../src/utils/istDate';

function demoPrincipalFor(persona: (typeof PERSONAS)[number]): TrustedAuthPrincipal {
  return {
    uid: `demo-${persona.id}`,
    email: persona.email,
    emailVerified: true,
    tenantId: persona.tenantId,
    employeeId: persona.employeeId,
    role: persona.role,
    status: 'ACTIVE',
    sessionMode: 'demo_preview',
  };
}

describe('TASK 06.8 — Customer Demo Readiness & Persona Matrix', () => {
  it('validates all 6 Demo personas map to canonical roles and existing employees', () => {
    assert.ok(PERSONAS.length >= 6);
    const empById = new Map(INITIAL_EMPLOYEES.map((e) => [e.id, e]));

    for (const persona of PERSONAS) {
      assert.ok(
        (SUPPORTED_ROLES as readonly string[]).includes(persona.role),
        `Persona ${persona.id} has invalid role ${persona.role}`
      );
      assert.ok(persona.employeeId, `Persona ${persona.id} is missing employeeId`);
      const emp = empById.get(persona.employeeId);
      assert.ok(emp, `Persona ${persona.id} references missing employee ${persona.employeeId}`);
      assert.equal(emp.tenantId, persona.tenantId);
    }

    // Engineering Manager must have direct reports so team scope is populated in Demo Preview
    const mgr = PERSONAS.find((p) => p.role === 'MANAGER');
    assert.ok(mgr);
    const directReports = INITIAL_EMPLOYEES.filter(
      (e) => e.tenantId === mgr.tenantId && e.managerId === mgr.employeeId
    );
    assert.ok(
      directReports.length >= 1,
      'Engineering Manager persona must have at least 1 direct report in INITIAL_EMPLOYEES'
    );
  });

  it('verifies Demo synthetic attendance, leave requests, and holidays are internally consistent', () => {
    const empById = new Map(INITIAL_EMPLOYEES.map((e) => [e.id, e]));

    for (const att of INITIAL_ATTENDANCE) {
      const emp = empById.get(att.employeeId);
      assert.ok(emp, `Attendance ${att.id} references unknown employee ${att.employeeId}`);
      assert.equal(emp.tenantId, att.tenantId);
      assert.equal(isValidLeaveDate(att.date), true);
    }

    for (const lv of INITIAL_LEAVE_REQUESTS) {
      const emp = empById.get(lv.employeeId);
      assert.ok(emp, `Leave ${lv.id} references unknown employee ${lv.employeeId}`);
      assert.equal(emp.tenantId, lv.tenantId);
      assert.equal(isValidLeaveDate(lv.fromDate), true);
      assert.equal(isValidLeaveDate(lv.toDate), true);
      assert.ok(lv.toDate >= lv.fromDate);
      assert.ok(lv.days > 0);
    }

    for (const hol of DEMO_HOLIDAYS) {
      assert.equal(isValidLeaveDate(hol.date), true, `Invalid holiday date: ${hol.date}`);
    }
  });

  it('verifies Demo Dashboard metrics and module access across all 6 personas', () => {
    const todayIso = todayIsoIst();
    const dataset = {
      employees: INITIAL_EMPLOYEES,
      attendance: INITIAL_ATTENDANCE,
      leaveRequests: INITIAL_LEAVE_REQUESTS,
      notifications: [],
      payrollByTenant: INITIAL_PAYROLL_BY_TENANT,
    };

    const superPersona = PERSONAS.find((p) => p.role === 'SUPER_ADMIN')!;
    const hrPersona = PERSONAS.find((p) => p.role === 'HR_ADMIN')!;
    const makerPersona = PERSONAS.find((p) => p.role === 'PAYROLL_ADMIN')!;
    const checkerPersona = PERSONAS.find((p) => p.role === 'PAYROLL_REVIEWER')!;
    const mgrPersona = PERSONAS.find((p) => p.role === 'MANAGER')!;
    const empPersona = PERSONAS.find((p) => p.role === 'EMPLOYEE')!;

    const empMetrics = buildDemoDashboardMetrics({
      principal: demoPrincipalFor(empPersona),
      dataset,
      entityFilter: 'ALL',
      todayIso,
    });
    assert.equal(empMetrics.scope, 'self');
    assert.equal(empMetrics.scopedEmployeeCount, 1);
    assert.equal(empMetrics.canViewOrgPayroll, false);

    const mgrMetrics = buildDemoDashboardMetrics({
      principal: demoPrincipalFor(mgrPersona),
      dataset,
      entityFilter: 'ALL',
      todayIso,
    });
    const orgEmployeesCount = INITIAL_EMPLOYEES.filter(
      (e) => e.tenantId === mgrPersona.tenantId
    ).length;
    assert.equal(mgrMetrics.scope, 'team');
    assert.ok(mgrMetrics.scopedEmployeeCount > 1);
    assert.ok(mgrMetrics.scopedEmployeeCount < orgEmployeesCount);

    const hrMetrics = buildDemoDashboardMetrics({
      principal: demoPrincipalFor(hrPersona),
      dataset,
      entityFilter: 'ALL',
      todayIso,
    });
    assert.equal(hrMetrics.scope, 'organization');
    assert.equal(hrMetrics.canViewOrgPayroll, false);

    const makerMetrics = buildDemoDashboardMetrics({
      principal: demoPrincipalFor(makerPersona),
      dataset,
      entityFilter: 'ALL',
      todayIso,
    });
    assert.equal(makerMetrics.scope, 'organization');
    assert.equal(makerMetrics.canViewOrgPayroll, true);
    assert.equal(roleHasPermission(makerPersona.role, 'payroll.prepare'), true);
    assert.equal(roleHasPermission(makerPersona.role, 'payroll.approve'), false);

    const checkerMetrics = buildDemoDashboardMetrics({
      principal: demoPrincipalFor(checkerPersona),
      dataset,
      entityFilter: 'ALL',
      todayIso,
    });
    assert.equal(checkerMetrics.scope, 'organization');
    assert.equal(checkerMetrics.canViewOrgPayroll, true);
    assert.equal(roleHasPermission(checkerPersona.role, 'payroll.approve'), true);
    assert.equal(roleHasPermission(checkerPersona.role, 'payroll.prepare'), false);

    // Settings module authorization in Demo Preview
    assert.equal(
      isWorkspaceModuleAuthorized('settings', true, (m) =>
        canAccessModule(demoPrincipalFor(superPersona), m, 'demo_preview')
      ),
      true
    );
    assert.equal(
      isWorkspaceModuleAuthorized('settings', true, (m) =>
        canAccessModule(demoPrincipalFor(mgrPersona), m, 'demo_preview')
      ),
      false
    );
    assert.equal(
      isWorkspaceModuleAuthorized('settings', true, (m) =>
        canAccessModule(demoPrincipalFor(empPersona), m, 'demo_preview')
      ),
      false
    );
  });
});
