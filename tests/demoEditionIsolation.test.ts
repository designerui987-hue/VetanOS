import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_ASSETS,
  DEMO_AUDIT_ENTRIES,
  DEMO_CANDIDATES,
  DEMO_DEPARTMENTS,
  DEMO_DOCUMENTS,
  DEMO_EXPENSES,
  DEMO_GOALS,
  DEMO_HOLIDAYS,
  DEMO_ONBOARDING_TASKS,
  DEMO_REQUISITIONS,
} from '../src/demo/demoSeedExpanded';
import {
  type DemoOnlyWorkspaceModule,
  isDemoOnlyModule,
  resolveInitialDatasetForMode,
  resolveModuleForMode,
  shouldPersistDemoStorage,
} from '../src/state/useHrmsStore';

const ALL_DEMO_ONLY_MODULES: readonly DemoOnlyWorkspaceModule[] = [
  'organization',
  'recruitment',
  'onboarding',
  'performance',
  'expenses',
  'assets',
  'documents',
  'reports',
  'settings',
];

describe('TASK 06.0 — Complete HRMS Demo Edition Isolation', () => {
  it('blocks every demo-only module from Live Authentication mode', () => {
    for (const mod of ALL_DEMO_ONLY_MODULES) {
      assert.equal(isDemoOnlyModule(mod), true);
      assert.equal(resolveModuleForMode(mod, 'live'), 'dashboard');
      assert.equal(resolveModuleForMode(mod, 'demo_preview'), mod);
    }

    assert.equal(isDemoOnlyModule('dashboard'), false);
    assert.equal(isDemoOnlyModule('people'), false);
    assert.equal(isDemoOnlyModule('attendance'), false);
    assert.equal(resolveModuleForMode('attendance', 'live'), 'attendance');
  });

  it('guarantees Live mode never loads or persists synthetic demo datasets', () => {
    const liveData = resolveInitialDatasetForMode('live');
    assert.equal(liveData.employees.length, 0);
    assert.equal(liveData.attendance.length, 0);
    assert.equal(liveData.leaveRequests.length, 0);
    assert.deepEqual(liveData.payrollByTenant, {});
    assert.equal(shouldPersistDemoStorage('live'), false);
    assert.equal(shouldPersistDemoStorage('demo_preview'), true);
  });

  it('provides deterministic synthetic demo datasets with zero credentials or secrets', () => {
    assert.ok(DEMO_DEPARTMENTS.length >= 5);
    assert.ok(DEMO_HOLIDAYS.length >= 6);
    assert.ok(DEMO_REQUISITIONS.length >= 3);
    assert.ok(DEMO_CANDIDATES.length >= 4);
    assert.ok(DEMO_ONBOARDING_TASKS.length >= 4);
    assert.ok(DEMO_GOALS.length >= 3);
    assert.ok(DEMO_EXPENSES.length >= 3);
    assert.ok(DEMO_ASSETS.length >= 4);
    assert.ok(DEMO_DOCUMENTS.length >= 4);
    assert.ok(DEMO_AUDIT_ENTRIES.length >= 4);

    const serialized = JSON.stringify({
      DEMO_DEPARTMENTS,
      DEMO_HOLIDAYS,
      DEMO_REQUISITIONS,
      DEMO_CANDIDATES,
      DEMO_ONBOARDING_TASKS,
      DEMO_GOALS,
      DEMO_EXPENSES,
      DEMO_ASSETS,
      DEMO_DOCUMENTS,
      DEMO_AUDIT_ENTRIES,
    });
    assert.equal(serialized.includes('AIzaSy'), false);
    assert.equal(serialized.includes('oobCode='), false);
    assert.equal(serialized.includes('github_pat_'), false);
  });
});
