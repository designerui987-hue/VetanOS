import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  EligiblePayrollEmployee,
  PayrollCoreDependencies,
  PayrollCoreError,
  StoredPayrollUserProfile,
  executeCalculatePayrollRun,
  executeExportPayrollRun,
  executeListPayrollRuns,
  executeListPayslips,
  executeListSalaryStructures,
  executeLockPayrollRun,
  executePreparePayrollRun,
  executeReviewPayrollRun,
  executeSubmitPayrollForReview,
  executeUpsertSalaryStructure,
} from '../functions/src/payroll/payrollCore';
import {
  PayrollPeriodLockDoc,
  PayrollRunDoc,
  PayslipDoc,
  SalaryStructureDoc,
  roundCurrency,
  selectEffectiveSalaryStructure,
} from '../functions/src/payroll/types';
import type { AuditEventRecord } from '../functions/src/rbac';
import type { TenantRecord } from '../functions/src/tenant/types';
import { classifyPayrollCallableError } from '../src/services/payrollService';

function createPayrollHarness() {
  let seq = 1;
  const users = new Map<string, StoredPayrollUserProfile>([
    [
      'uid-maker',
      {
        uid: 'uid-maker',
        email: 'maker@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1002',
        role: 'PAYROLL_ADMIN',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-checker',
      {
        uid: 'uid-checker',
        email: 'checker@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1003',
        role: 'PAYROLL_REVIEWER',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-super',
      {
        uid: 'uid-super',
        email: 'super@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1000',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-hr',
      {
        uid: 'uid-hr',
        email: 'hr@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1004',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-mgr',
      {
        uid: 'uid-mgr',
        email: 'mgr@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1005',
        role: 'MANAGER',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-emp',
      {
        uid: 'uid-emp',
        email: 'emp@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1001',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-tenant-b',
      {
        uid: 'uid-tenant-b',
        email: 'maker@tenantb.com',
        tenantId: 'tenant-b',
        employeeId: 'EMP-2001',
        role: 'PAYROLL_ADMIN',
        status: 'ACTIVE',
      },
    ],
  ]);

  const tenants = new Map<string, TenantRecord>([
    [
      'tenant-a',
      {
        tenantId: 'tenant-a',
        name: 'Tenant A',
        status: 'ACTIVE',
        planCode: 'ENTERPRISE',
        primaryDomain: 'tenanta.com',
        ownerUid: 'uid-super',
        statusReason: null,
        createdByUid: 'uid-super',
        updatedByUid: 'uid-super',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    [
      'tenant-b',
      {
        tenantId: 'tenant-b',
        name: 'Tenant B',
        status: 'ACTIVE',
        planCode: 'STANDARD',
        primaryDomain: 'tenantb.com',
        ownerUid: 'uid-tenant-b',
        statusReason: null,
        createdByUid: 'uid-tenant-b',
        updatedByUid: 'uid-tenant-b',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  ]);

  const employees: EligiblePayrollEmployee[] = [
    { employeeId: 'EMP-1001', employmentStatus: 'ACTIVE' },
    { employeeId: 'EMP-1002', employmentStatus: 'ACTIVE' },
    { employeeId: 'EMP-1099', employmentStatus: 'EXITED' },
  ];
  const structures = new Map<string, SalaryStructureDoc>();
  const periodLocks = new Map<string, PayrollPeriodLockDoc>();
  const runs = new Map<string, PayrollRunDoc>();
  const payslips = new Map<string, PayslipDoc>();
  const audits: AuditEventRecord[] = [];

  const deps: PayrollCoreDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (id) => tenants.get(id) ?? null,
    getDirectReportEmployeeIds: async (_t, mgrId) => (mgrId === 'EMP-1005' ? ['EMP-1001'] : []),
    employeeExistsInTenant: async (t, empId) =>
      (t === 'tenant-a' && employees.some((e) => e.employeeId === empId)) ||
      (t === 'tenant-b' && empId === 'EMP-2001'),
    listEligibleTenantEmployees: async (t) =>
      t === 'tenant-a' ? employees : [{ employeeId: 'EMP-2001', employmentStatus: 'ACTIVE' }],
    runTransaction: async (fn) =>
      fn({
        getSalaryStructure: async (id) => structures.get(id) ?? null,
        setSalaryStructure: async (doc) => {
          structures.set(doc.structureId, doc);
        },
        listEmployeeSalaryStructures: async (t, empId) =>
          Array.from(structures.values()).filter(
            (s) => s.tenantId === t && s.employeeId === empId
          ),
        listTenantSalaryStructures: async (t) =>
          Array.from(structures.values()).filter((s) => s.tenantId === t),
        getPeriodLock: async (lockId) => periodLocks.get(lockId) ?? null,
        setPeriodLock: async (lock) => {
          periodLocks.set(lock.lockId, lock);
        },
        getPayrollRun: async (id) => runs.get(id) ?? null,
        setPayrollRun: async (run) => {
          runs.set(run.runId, run);
        },
        listTenantPayrollRuns: async (t) =>
          Array.from(runs.values()).filter((r) => r.tenantId === t),
        listRunPayslips: async (t, runId) =>
          Array.from(payslips.values()).filter((p) => p.tenantId === t && p.runId === runId),
        setPayslip: async (ps) => {
          payslips.set(ps.payslipId, ps);
        },
        deletePayslip: async (payslipId) => {
          payslips.delete(payslipId);
        },
        writeAuditEvent: async (ev) => {
          audits.push(ev);
        },
      }),
    querySalaryStructures: async ({ tenantId, employeeIds, limit }) => {
      const allowed = employeeIds ? new Set(employeeIds) : null;
      return {
        structures: Array.from(structures.values())
          .filter((s) => s.tenantId === tenantId && (!allowed || allowed.has(s.employeeId)))
          .slice(0, limit),
        nextCursor: null,
      };
    },
    queryPayrollRuns: async ({ tenantId, stage, limit }) => ({
      runs: Array.from(runs.values())
        .filter((r) => r.tenantId === tenantId && (!stage || r.stage === stage))
        .slice(0, limit),
      nextCursor: null,
    }),
    queryPayslips: async ({ tenantId, runId, employeeId, releasedOnly, limit }) => ({
      payslips: Array.from(payslips.values())
        .filter((p) => {
          if (p.tenantId !== tenantId) return false;
          if (runId && p.runId !== runId) return false;
          if (employeeId && p.employeeId !== employeeId) return false;
          if (releasedOnly && p.stage !== 'LOCKED' && p.stage !== 'EXPORTED') return false;
          return true;
        })
        .slice(0, limit),
      nextCursor: null,
    }),
    generateRunId: () => `pr_test_${seq++}`,
    now: () => new Date('2026-06-30T10:00:00.000Z'),
  };

  return { deps, audits, structures, employees, payslips, periodLocks };
}

describe('TASK 06.9 & 06.10 — Live Payroll Security Hardening & Maker/Checker', () => {
  it('enforces full Maker/Checker lifecycle, self-approval block, locking, and released-only employee payslips', async () => {
    const { deps, audits } = createPayrollHarness();

    assert.equal(roundCurrency(100.125), 100.13);

    // HR_ADMIN and EMPLOYEE cannot list org payroll runs
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-hr', email: 'hr@tenanta.com', emailVerified: true },
          {},
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-emp', email: 'emp@tenanta.com', emailVerified: true },
          {},
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Checker cannot configure salary or prepare run
    await assert.rejects(
      () =>
        executeUpsertSalaryStructure(
          { uid: 'uid-checker', email: 'checker@tenanta.com', emailVerified: true },
          { employeeId: 'EMP-1001', effectiveFrom: '2026-06-01', basicMonthly: 50000 },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        executePreparePayrollRun(
          { uid: 'uid-checker', email: 'checker@tenanta.com', emailVerified: true },
          { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Maker configures salary for EMP-1001 (EMP-1002 intentionally left unconfigured to test eligibility)
    await executeUpsertSalaryStructure(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      {
        employeeId: 'EMP-1001',
        effectiveFrom: '2026-06-01',
        basicMonthly: 50000,
        allowancesMonthly: 15000,
        fixedDeductionsMonthly: 2500,
      },
      deps
    );

    // Manager sees EMP-1001 (direct report) in salary structures; Employee sees only self
    const mgrComp = await executeListSalaryStructures(
      { uid: 'uid-mgr', email: 'mgr@tenanta.com', emailVerified: true },
      {},
      deps
    );
    assert.equal(mgrComp.scope, 'team');
    assert.equal(mgrComp.structures.length, 1);

    await assert.rejects(
      () =>
        executeListSalaryStructures(
          { uid: 'uid-emp', email: 'emp@tenanta.com', emailVerified: true },
          { employeeId: 'EMP-1002' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Maker prepares & calculates 2026-06 run
    const run = await executePreparePayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
      deps
    );
    assert.equal(run.stage, 'DRAFT');

    // Duplicate/overlapping period rejected (even with different periodCode!)
    await assert.rejects(
      () =>
        executePreparePayrollRun(
          { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
          { periodCode: '2026-07', periodStart: '2026-06-15', periodEnd: '2026-07-15' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'already-exists'
    );

    // Tenant A period lock must NOT block Tenant B from preparing 2026-06
    const tenantBRun = await executePreparePayrollRun(
      { uid: 'uid-tenant-b', email: 'maker@tenantb.com', emailVerified: true },
      { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
      deps
    );
    assert.equal(tenantBRun.tenantId, 'tenant-b');

    const calc = await executeCalculatePayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: run.runId },
      deps
    );
    assert.equal(calc.payslipsGenerated, 1);
    assert.equal(calc.run.totalGross, 65000);
    assert.equal(calc.run.totalDeductions, 2500);
    assert.equal(calc.run.totalNet, 62500);
    assert.deepEqual(calc.ineligibleEmployeeIds.sort(), ['EMP-1002', 'EMP-1099']);

    // Employee cannot see DRAFT/CALCULATED payslip before locking
    const preLockPayslips = await executeListPayslips(
      { uid: 'uid-emp', email: 'emp@tenanta.com', emailVerified: true },
      {},
      deps
    );
    assert.equal(preLockPayslips.payslips.length, 0);

    await executeSubmitPayrollForReview(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: run.runId },
      deps
    );

    // Maker cannot approve own run
    await assert.rejects(
      () =>
        executeReviewPayrollRun(
          { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
          { runId: run.runId, decision: 'APPROVED' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Checker approves run -> REVIEWED
    const reviewed = await executeReviewPayrollRun(
      { uid: 'uid-checker', email: 'checker@tenanta.com', emailVerified: true },
      { runId: run.runId, decision: 'APPROVED', reviewComment: 'Verified totals' },
      deps
    );
    assert.equal(reviewed.stage, 'REVIEWED');

    // Maker locks run -> LOCKED (releases payslips)
    const locked = await executeLockPayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: run.runId },
      deps
    );
    assert.equal(locked.stage, 'LOCKED');

    // Immutable once LOCKED
    await assert.rejects(
      () =>
        executeCalculatePayrollRun(
          { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
          { runId: run.runId },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Export works after LOCKED
    const exported = await executeExportPayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: run.runId },
      deps
    );
    assert.equal(exported.stage, 'EXPORTED');

    // Employee now sees own released payslip only
    const empPayslips = await executeListPayslips(
      { uid: 'uid-emp', email: 'emp@tenanta.com', emailVerified: true },
      {},
      deps
    );
    assert.equal(empPayslips.scope, 'self');
    assert.equal(empPayslips.payslips.length, 1);
    assert.equal(empPayslips.payslips[0].netPay, 62500);

    assert.ok(audits.some((a) => a.eventType === 'payroll.approved' && a.outcome === 'SUCCESS'));
    assert.ok(audits.some((a) => a.eventType === 'payroll.locked' && a.outcome === 'SUCCESS'));
    assert.ok(audits.some((a) => a.eventType === 'payroll.exported' && a.outcome === 'SUCCESS'));
  });

  it('preserves effective-dated salary history, legacy compatibility, and stale payslip cleanup', async () => {
    const { deps, structures, employees, payslips } = createPayrollHarness();

    // Seed a legacy TASK 06.9 record (`tenant-a__EMP-1001`)
    structures.set('tenant-a__EMP-1001', {
      structureId: 'tenant-a__EMP-1001',
      tenantId: 'tenant-a',
      employeeId: 'EMP-1001',
      version: 1,
      effectiveFrom: '2026-05-01',
      effectiveTo: null,
      currency: 'INR',
      basicMonthly: 40000,
      allowancesMonthly: 10000,
      otherEarningsMonthly: 0,
      fixedDeductionsMonthly: 2000,
      grossMonthly: 50000,
      netBaseMonthly: 48000,
      notes: 'Legacy v1',
      updatedAt: '2026-05-01T00:00:00.000Z',
      updatedByUid: 'uid-maker',
    });

    // Add a future revision effective 2026-07-01
    const v2 = await executeUpsertSalaryStructure(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      {
        employeeId: 'EMP-1001',
        effectiveFrom: '2026-07-01',
        basicMonthly: 60000,
        allowancesMonthly: 15000,
        fixedDeductionsMonthly: 3000,
      },
      deps
    );
    assert.equal(v2.version, 2);
    assert.equal(v2.effectiveTo, null);

    // Legacy v1 must still exist with effectiveTo closed to 2026-06-30
    const legacy = structures.get('tenant-a__EMP-1001')!;
    assert.equal(legacy.effectiveTo, '2026-06-30');
    assert.equal(legacy.basicMonthly, 40000);

    // Backdating on or before 2026-07-01 must be rejected
    await assert.rejects(
      () =>
        executeUpsertSalaryStructure(
          { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
          { employeeId: 'EMP-1001', effectiveFrom: '2026-06-15', basicMonthly: 99000 },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'failed-precondition'
    );

    // Effective-date selection: June selects v1 (48000 net), July selects v2 (72000 net)
    const allVersions = Array.from(structures.values());
    assert.equal(
      selectEffectiveSalaryStructure(allVersions, 'EMP-1001', '2026-06-01', '2026-06-30')
        ?.structureId,
      'tenant-a__EMP-1001'
    );
    assert.equal(
      selectEffectiveSalaryStructure(allVersions, 'EMP-1001', '2026-07-01', '2026-07-31')
        ?.structureId,
      v2.structureId
    );

    // Calculate June run -> uses v1 (48,000 net)
    const juneRun = await executePreparePayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
      deps
    );
    const calc1 = await executeCalculatePayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: juneRun.runId },
      deps
    );
    assert.equal(calc1.run.totalNet, 48000);
    assert.equal(calc1.run.calculationCount, 1);
    assert.equal(payslips.size, 1);

    // Mark EMP-1001 as EXITED and recalculate -> stale payslip must be deleted
    employees[0] = { employeeId: 'EMP-1001', employmentStatus: 'EXITED' };
    const calc2 = await executeCalculatePayrollRun(
      { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true },
      { runId: juneRun.runId },
      deps
    );
    assert.equal(calc2.payslipsGenerated, 0);
    assert.equal(calc2.run.calculationCount, 2);
    assert.equal(payslips.size, 0);
  });

  it('enforces emailVerified === true, rejects privileged client fields, and blocks SUPER_ADMIN self-approval', async () => {
    const { deps, audits } = createPayrollHarness();

    // Unverified email (false or omitted) must be rejected
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: false },
          {},
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () => executeListPayrollRuns({ uid: 'uid-super', email: 'super@tenanta.com' }, {}, deps),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Email mismatch must be rejected
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-super', email: 'spoofed@tenanta.com', emailVerified: true },
          {},
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );

    // Privileged client fields rejected
    await assert.rejects(
      () =>
        executePreparePayrollRun(
          { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
          {
            periodCode: '2026-07',
            periodStart: '2026-07-01',
            periodEnd: '2026-07-31',
            preparedByUid: 'someone-else',
          } as unknown as Record<string, string>,
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'invalid-argument'
    );

    // Invalid pagination cursor rejected
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
          { cursor: '../bad/cursor' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'invalid-argument'
    );

    await executeUpsertSalaryStructure(
      { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
      { employeeId: 'EMP-1001', effectiveFrom: '2026-07-01', basicMonthly: 40000 },
      deps
    );
    const run = await executePreparePayrollRun(
      { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
      { periodCode: '2026-07', periodStart: '2026-07-01', periodEnd: '2026-07-31' },
      deps
    );
    await executeCalculatePayrollRun(
      { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
      { runId: run.runId },
      deps
    );

    await assert.rejects(
      () =>
        executeReviewPayrollRun(
          { uid: 'uid-super', email: 'super@tenanta.com', emailVerified: true },
          { runId: run.runId, decision: 'APPROVED' },
          deps
        ),
      (err: unknown) => err instanceof PayrollCoreError && err.code === 'permission-denied'
    );
    assert.ok(audits.some((a) => a.eventType === 'payroll.approved' && a.outcome === 'DENIED'));
  });

  it('verifies LivePayrollView isolation and error classification', () => {
    const err = classifyPayrollCallableError(
      { code: 'functions/not-found', message: 'not found' },
      'listPayrollRuns'
    );
    assert.equal(err.unavailable, true);

    const livePayrollSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/live/LivePayrollView.tsx'),
      'utf8'
    );
    assert.equal(livePayrollSource.includes('vetanosSeed'), false);
    assert.equal(livePayrollSource.includes('demoSeedExpanded'), false);
  });
});
