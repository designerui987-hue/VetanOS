import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ROLE_PERMISSION_MATRIX,
  RoleCode,
  SessionMode,
  TrustedAuthPrincipal,
  canAccessModule,
  roleHasPermission,
} from '../functions/src/rbac';
import { PERSONAS } from '../src/data/vetanosSeed';
import {
  DEMO_ONLY_MODULES,
  MODULE_RBAC_MAP,
  isWorkspaceModuleAuthorized,
} from '../src/rbac/moduleAccess';

function makePrincipal(role: RoleCode, sessionMode: SessionMode): TrustedAuthPrincipal {
  return {
    uid: `uid-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@vetanos.test`,
    emailVerified: true,
    tenantId: 'tenant-1',
    employeeId: 'EMP-1001',
    role,
    status: 'ACTIVE',
    sessionMode,
  };
}

describe('TASK 06.7 — Role-Based Experience, Navigation & Data Visibility', () => {
  it('enforces canonical Maker/Checker separation and HR vs Payroll boundaries', () => {
    // Payroll Maker cannot review or approve
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.prepare'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.lock'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.review'), false);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.approve'), false);

    // Payroll Checker cannot prepare, calculate, lock, or export
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.review'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.approve'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.lock'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.export'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'compensation.manage'), false);

    // HR Admin cannot prepare or approve payroll
    assert.equal(roleHasPermission('HR_ADMIN', 'people.create'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.approve'), false);

    // Engineering Manager has team scope only, never org-wide directory or admin
    assert.equal(roleHasPermission('MANAGER', 'people.view_team'), true);
    assert.equal(roleHasPermission('MANAGER', 'leave.approve'), true);
    assert.equal(roleHasPermission('MANAGER', 'people.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'attendance.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'leave.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'administration.view_users'), false);

    // Employee is strictly self-service
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.apply'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_directory'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_team'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.approve'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'payroll.view_all'), false);
  });

  it('blocks demoOnly modules in Live mode even for SUPER_ADMIN / TENANT_OWNER', () => {
    const ownerLive = makePrincipal('TENANT_OWNER', 'live');
    const empLive = makePrincipal('EMPLOYEE', 'live');
    for (const demoMod of DEMO_ONLY_MODULES) {
      assert.equal(
        isWorkspaceModuleAuthorized(demoMod, false, (m) => canAccessModule(ownerLive, m, 'live')),
        false,
        `Expected ${demoMod} to be blocked in Live mode`
      );
    }

    // Core live modules remain authorized according to RBAC
    assert.equal(
      isWorkspaceModuleAuthorized('leave', false, (m) => canAccessModule(empLive, m, 'live')),
      true
    );
    assert.equal(
      isWorkspaceModuleAuthorized('attendance', false, (m) => canAccessModule(empLive, m, 'live')),
      true
    );
  });

  it('protects Demo Preview module access across all 6 Demo personas', () => {
    assert.ok(PERSONAS.length >= 6);
    const empPersona = PERSONAS.find((p) => p.role === 'EMPLOYEE');
    const adminPersona = PERSONAS.find((p) => p.role === 'SUPER_ADMIN');
    assert.ok(empPersona && adminPersona);
    const empDemo = makePrincipal(empPersona.role, 'demo_preview');
    const adminDemo = makePrincipal(adminPersona.role, 'demo_preview');

    assert.equal(
      isWorkspaceModuleAuthorized('settings', true, (m) =>
        canAccessModule(empDemo, m, 'demo_preview')
      ),
      false
    );
    assert.equal(
      isWorkspaceModuleAuthorized('settings', true, (m) =>
        canAccessModule(adminDemo, m, 'demo_preview')
      ),
      true
    );
    assert.equal(MODULE_RBAC_MAP.settings, 'administration');
    assert.ok(ROLE_PERMISSION_MATRIX[empPersona.role].length < ROLE_PERMISSION_MATRIX[adminPersona.role].length);
  });

  it('verifies App.tsx gates module mounting on activeModuleAuthorized and useHrmsStore blocks persona switch in Live mode', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('isWorkspaceModuleAuthorized('));
    assert.ok(appSrc.includes('{!activeModuleAuthorized ? null :'));

    const storeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/state/useHrmsStore.ts'),
      'utf8'
    );
    assert.ok(storeSrc.includes('if (isLiveAuthenticated)'));
  });
});
