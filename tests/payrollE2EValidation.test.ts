import assert from 'node:assert/strict';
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
} from '../functions/src/payroll/types';
import type { AuditEventRecord } from '../functions/src/rbac';
import type { TenantRecord } from '../functions/src/tenant/types';

function createE2EHarness() {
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
      'uid-owner',
      {
        uid: 'uid-owner',
        email: 'owner@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1000',
        role: 'TENANT_OWNER',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-super',
      {
        uid: 'uid-super',
        email: 'super@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1009',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-inactive',
      {
        uid: 'uid-inactive',
        email: 'inactive@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1004',
        role: 'PAYROLL_ADMIN',
        status: 'INACTIVE',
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
      'uid-emp-1',
      {
        uid: 'uid-emp-1',
        email: 'emp1@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1001',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-emp-2',
      {
        uid: 'uid-emp-2',
        email: 'emp2@tenanta.com',
        tenantId: 'tenant-a',
        employeeId: 'EMP-1006',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
      },
    ],
    [
      'uid-tenant-b-suspended',
      {
        uid: 'uid-tenant-b-suspended',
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
        ownerUid: 'uid-owner',
        statusReason: null,
        createdByUid: 'uid-owner',
        updatedByUid: 'uid-owner',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    [
      'tenant-b',
      {
        tenantId: 'tenant-b',
        name: 'Tenant B',
        status: 'SUSPENDED',
        planCode: 'STANDARD',
        primaryDomain: 'tenantb.com',
        ownerUid: 'uid-tenant-b-suspended',
        statusReason: 'Suspended',
        createdByUid: 'uid-tenant-b-suspended',
        updatedByUid: 'uid-tenant-b-suspended',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  ]);

  const employees: EligiblePayrollEmployee[] = [
    { employeeId: 'EMP-1001', employmentStatus: 'ACTIVE' },
    { employeeId: 'EMP-1006', employmentStatus: 'ACTIVE' },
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
      t === 'tenant-a' && employees.some((e) => e.employeeId === empId),
    listEligibleTenantEmployees: async (t) => (t === 'tenant-a' ? employees : []),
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
    generateRunId: () => `pr_e2e_${seq++}`,
    now: () => new Date('2026-06-30T12:00:00.000Z'),
  };

  return { deps, audits };
}

describe('TASK 06.11 — End-to-End Payroll Workflow, Rejection/Revision & Security Abuse Suite', () => {
  it('completes E2E workflow including rejection -> revision -> approval -> lock -> export and audit privacy', async () => {
    const { deps, audits } = createE2EHarness();
    const maker = { uid: 'uid-maker', email: 'maker@tenanta.com', emailVerified: true };
    const checker = { uid: 'uid-checker', email: 'checker@tenanta.com', emailVerified: true };
    const emp1 = { uid: 'uid-emp-1', email: 'emp1@tenanta.com', emailVerified: true };

    // 1. Salary configuration & revision
    await executeUpsertSalaryStructure(
      maker,
      {
        employeeId: 'EMP-1001',
        effectiveFrom: '2026-06-01',
        basicMonthly: 50000,
        allowancesMonthly: 10000,
        fixedDeductionsMonthly: 2000,
      },
      deps
    );
    await executeUpsertSalaryStructure(
      maker,
      {
        employeeId: 'EMP-1001',
        effectiveFrom: '2026-08-01',
        basicMonthly: 70000,
        allowancesMonthly: 15000,
        fixedDeductionsMonthly: 3000,
      },
      deps
    );

    // 2. Prepare -> Calculate -> Submit
    const run = await executePreparePayrollRun(
      maker,
      { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
      deps
    );
    const calc1 = await executeCalculatePayrollRun(maker, { runId: run.runId }, deps);
    assert.equal(calc1.run.totalNet, 58000);
    await executeSubmitPayrollForReview(maker, { runId: run.runId }, deps);

    // 3. Checker rejects back to DRAFT
    const rejected = await executeReviewPayrollRun(
      checker,
      { runId: run.runId, decision: 'REJECTED', reviewComment: 'Include EMP-1006' },
      deps
    );
    assert.equal(rejected.stage, 'DRAFT');

    // 4. Maker adds EMP-1006, recalculates, resubmits
    await executeUpsertSalaryStructure(
      maker,
      {
        employeeId: 'EMP-1006',
        effectiveFrom: '2026-06-01',
        basicMonthly: 40000,
        fixedDeductionsMonthly: 1000,
      },
      deps
    );
    const calc2 = await executeCalculatePayrollRun(maker, { runId: run.runId }, deps);
    assert.equal(calc2.payslipsGenerated, 2);
    assert.equal(calc2.run.totalNet, 97000);
    await executeSubmitPayrollForReview(maker, { runId: run.runId }, deps);

    // 5. Export before lock must fail
    await assert.rejects(
      () => executeExportPayrollRun(maker, { runId: run.runId }, deps),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );

    // 6. Checker approves -> duplicate approval rejected
    const approved = await executeReviewPayrollRun(
      checker,
      { runId: run.runId, decision: 'APPROVED', reviewComment: 'LGTM' },
      deps
    );
    assert.equal(approved.stage, 'REVIEWED');
    await assert.rejects(
      () => executeReviewPayrollRun(checker, { runId: run.runId, decision: 'APPROVED' }, deps),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );

    // 7. Recalculate after approval rejected
    await assert.rejects(
      () => executeCalculatePayrollRun(maker, { runId: run.runId }, deps),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );

    // 8. Lock -> duplicate lock rejected -> export -> employee sees own released payslip
    const locked = await executeLockPayrollRun(maker, { runId: run.runId }, deps);
    assert.equal(locked.stage, 'LOCKED');
    await assert.rejects(
      () => executeLockPayrollRun(maker, { runId: run.runId }, deps),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );
    const exported = await executeExportPayrollRun(maker, { runId: run.runId }, deps);
    assert.equal(exported.stage, 'EXPORTED');

    const emp1Slips = await executeListPayslips(emp1, {}, deps);
    assert.equal(emp1Slips.payslips.length, 1);
    assert.equal(emp1Slips.payslips[0].employeeId, 'EMP-1001');
    assert.equal(emp1Slips.payslips[0].netPay, 58000);

    // 9. Verify audit logs omit sensitive salary numbers
    assert.ok(audits.length >= 8);
    for (const ev of audits) {
      assert.equal(ev.tenantId, 'tenant-a');
      assert.ok(ev.occurredAtIso);
      const keys = Object.keys(ev.metadata);
      assert.equal(keys.includes('basicMonthly'), false);
      assert.equal(keys.includes('netPay'), false);
      assert.equal(keys.includes('totalNet'), false);
    }
  });

  it('rejects all security abuse vectors without leaking financial data', async () => {
    const { deps } = createE2EHarness();
    const owner = { uid: 'uid-owner', email: 'owner@tenanta.com', emailVerified: true };

    // Unauthenticated, inactive user, suspended tenant
    await assert.rejects(
      () => executeListPayrollRuns(null, {}, deps),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'unauthenticated'
    );
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-inactive', email: 'inactive@tenanta.com', emailVerified: true },
          {},
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        executeListPayrollRuns(
          { uid: 'uid-tenant-b-suspended', email: 'maker@tenantb.com', emailVerified: true },
          {},
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'failed-precondition'
    );

    // Cross-tenant spoofing & cross-tenant employeeId
    await assert.rejects(
      () =>
        executeUpsertSalaryStructure(
          owner,
          { tenantId: 'tenant-b', employeeId: 'EMP-1001', effectiveFrom: '2026-06-01', basicMonthly: 1000 },
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        executeUpsertSalaryStructure(
          owner,
          { employeeId: 'EMP-2001', effectiveFrom: '2026-06-01', basicMonthly: 1000 },
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'not-found'
    );

    // Manager requesting employee outside direct-report scope
    await assert.rejects(
      () =>
        executeListSalaryStructures(
          { uid: 'uid-mgr', email: 'mgr@tenanta.com', emailVerified: true },
          { employeeId: 'EMP-1006' },
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );

    // TENANT_OWNER self-approval blocked
    await executeUpsertSalaryStructure(
      owner,
      { employeeId: 'EMP-1001', effectiveFrom: '2026-06-01', basicMonthly: 50000 },
      deps
    );
    const ownerRun = await executePreparePayrollRun(
      owner,
      { periodCode: '2026-06', periodStart: '2026-06-01', periodEnd: '2026-06-30' },
      deps
    );
    await executeCalculatePayrollRun(owner, { runId: ownerRun.runId }, deps);
    await assert.rejects(
      () =>
        executeReviewPayrollRun(
          owner,
          { runId: ownerRun.runId, decision: 'APPROVED' },
          deps
        ),
      (e: unknown) => e instanceof PayrollCoreError && e.code === 'permission-denied'
    );
  });
});
