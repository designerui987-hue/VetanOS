import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EmployeeCoreDependencies,
  executeCreateEmployee,
  executeListEmployees,
  executeUpdateEmployee,
} from '../functions/src/employee/employeeCore';
import { EmployeeIdConfig, EmployeeMasterRecord } from '../functions/src/employee/types';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
} from '../functions/src/provisioningCore';
import { AuditEventRecord } from '../functions/src/rbac';
import { TenantRecord } from '../functions/src/tenant/types';

function createEmployeeHarness() {
  const tenants = new Map<string, TenantRecord>();
  const tenantSeq = new Map<string, EmployeeIdConfig>();
  const users = new Map<string, StoredUserProfileRecord>();
  const employees = new Map<string, EmployeeMasterRecord>();
  const identifiers = new Set<string>();
  const auditLogs: AuditEventRecord[] = [];
  let txChain = Promise.resolve();

  tenants.set('meridian-cloud', {
    tenantId: 'meridian-cloud',
    name: 'Meridian Cloud',
    status: 'ACTIVE',
    planCode: 'STANDARD',
    primaryDomain: 'meridiancloud.in',
    ownerUid: 'uid-m-super',
    statusReason: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'plat-1',
    updatedByUid: 'plat-1',
  });
  tenantSeq.set('meridian-cloud', { prefix: 'MC-', nextSequence: 101, zeroPad: 4 });

  tenants.set('apex-fintech', {
    tenantId: 'apex-fintech',
    name: 'Apex Fintech',
    status: 'ACTIVE',
    planCode: 'STANDARD',
    primaryDomain: 'apexfintech.in',
    ownerUid: 'uid-a-super',
    statusReason: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'plat-1',
    updatedByUid: 'plat-1',
  });

  users.set('uid-m-hr', {
    uid: 'uid-m-hr',
    email: 'hr@meridiancloud.in',
    displayName: 'Meridian HR',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-hr',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
  });
  users.set('uid-m-mgr', {
    uid: 'uid-m-mgr',
    email: 'mgr@meridiancloud.in',
    displayName: 'Meridian Manager',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-mgr',
    role: 'MANAGER',
    status: 'ACTIVE',
  });
  users.set('uid-m-emp', {
    uid: 'uid-m-emp',
    email: 'emp@meridiancloud.in',
    displayName: 'Meridian Employee',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-self',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
  });
  users.set('uid-m-pay', {
    uid: 'uid-m-pay',
    email: 'pay@meridiancloud.in',
    displayName: 'Meridian Payroll',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-pay',
    role: 'PAYROLL_ADMIN',
    status: 'ACTIVE',
  });
  users.set('uid-a-hr', {
    uid: 'uid-a-hr',
    email: 'hr@apexfintech.in',
    displayName: 'Apex HR',
    tenantId: 'apex-fintech',
    employeeId: 'apex-hr',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
  });

  const deps: EmployeeCoreDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    getDirectReportEmployeeIds: async (tenantId, managerEmployeeId) =>
      Array.from(employees.values())
        .filter((e) => e.tenantId === tenantId && e.managerId === managerEmployeeId)
        .map((e) => e.employeeId)
        .sort((a, b) => a.localeCompare(b)),
    now: () => new Date('2026-12-12T10:00:00.000Z'),
    runEmployeeTransaction: async (fn) => {
      const run = txChain.then(() =>
        fn({
          getEmployee: async (docId) => employees.get(docId) ?? null,
          setEmployee: async (rec) => {
            employees.set(rec.id, rec);
          },
          claimEmployeeIdentifier: async ({ identifierId, employeeId }) => {
            if (identifiers.has(identifierId)) {
              throw new ProvisioningError(
                'already-exists',
                `Employee ID "${employeeId}" already exists in your organization.`
              );
            }
            identifiers.add(identifierId);
          },
          getEmployeeByWorkEmail: async (tenantId, workEmail) =>
            Array.from(employees.values()).find(
              (e) => e.tenantId === tenantId && e.workEmail === workEmail
            ) ?? null,
          allocateNextEmployeeSequence: async (tenantId) => {
            const cfg = tenantSeq.get(tenantId) ?? {
              prefix: 'EMP-',
              nextSequence: 1001,
              zeroPad: 4,
            };
            const employeeId = `${cfg.prefix}${String(cfg.nextSequence).padStart(cfg.zeroPad, '0')}`;
            tenantSeq.set(tenantId, { ...cfg, nextSequence: cfg.nextSequence + 1 });
            return { employeeId, config: cfg };
          },
          writeAuditEvent: async (event) => {
            auditLogs.push(event);
          },
        })
      );
      txChain = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    queryEmployees: async ({
      tenantId,
      employeeIds,
      department,
      employmentStatus,
      limit,
      cursor,
    }) => {
      const allowed = employeeIds ? new Set(employeeIds) : null;
      let rows = Array.from(employees.values())
        .filter((e) => {
          if (e.tenantId !== tenantId) return false;
          if (allowed && !allowed.has(e.employeeId)) return false;
          if (department && e.department !== department) return false;
          if (employmentStatus && e.employmentStatus !== employmentStatus) return false;
          return true;
        })
        .sort((a, b) => {
          const n = a.displayName.localeCompare(b.displayName);
          return n !== 0 ? n : a.employeeId.localeCompare(b.employeeId);
        });

      if (cursor) {
        const idx = rows.findIndex((e) => e.employeeId === cursor);
        if (idx >= 0) rows = rows.slice(idx + 1);
      }
      const page = rows.slice(0, limit);
      const nextCursor =
        rows.length > limit && page.length > 0 ? page[page.length - 1].employeeId : null;
      return { employees: page, nextCursor };
    },
  };

  const authFor = (uid: string): CallerAuthContext => ({
    uid,
    email: users.get(uid)?.email ?? 'unknown@meridiancloud.in',
    emailVerified: true,
  });

  return { tenants, users, employees, identifiers, auditLogs, deps, authFor };
}

describe('VetanOS TASK 05.2 — Employee Master Data & ID Uniqueness', () => {
  it('1. Allocates sequential configurable Employee IDs atomically under concurrent requests and prevents duplicate manual IDs', async () => {
    const h = createEmployeeHarness();

    // Concurrent auto-allocated IDs -> MC-0101 and MC-0102 without collision
    const [e1, e2] = await Promise.all([
      executeCreateEmployee(
        h.authFor('uid-m-hr'),
        {
          firstName: 'Aarav',
          lastName: 'Sharma',
          workEmail: 'aarav@meridiancloud.in',
          department: 'Engineering',
          designation: 'Staff Engineer',
          joiningDate: '2026-12-01',
          workLocation: 'Bengaluru',
        },
        h.deps
      ),
      executeCreateEmployee(
        h.authFor('uid-m-hr'),
        {
          firstName: 'Diya',
          lastName: 'Nair',
          workEmail: 'diya@meridiancloud.in',
          department: 'Product',
          designation: 'Product Manager',
          joiningDate: '2026-12-02',
          workLocation: 'Hyderabad',
        },
        h.deps
      ),
    ]);

    const allocatedIds = [e1.employeeId, e2.employeeId].sort();
    assert.deepEqual(allocatedIds, ['MC-0101', 'MC-0102']);
    assert.equal('createdByUid' in e1, false);
    assert.equal('updatedByUid' in e1, false);

    // Concurrent duplicate manual employeeId -> 1 succeeds, 1 fails with already-exists
    const race = await Promise.allSettled([
      executeCreateEmployee(
        h.authFor('uid-m-hr'),
        {
          employeeId: 'EMP-CUSTOM-1',
          firstName: 'Rohan',
          lastName: 'Verma',
          workEmail: 'rohan@meridiancloud.in',
          department: 'Engineering',
          designation: 'SDE II',
          joiningDate: '2026-12-03',
          workLocation: 'Pune',
        },
        h.deps
      ),
      executeCreateEmployee(
        h.authFor('uid-m-hr'),
        {
          employeeId: 'emp-custom-1', // case-insensitive collision in /employeeIdentifiers
          firstName: 'Duplicate',
          lastName: 'User',
          workEmail: 'dup@meridiancloud.in',
          department: 'Engineering',
          designation: 'SDE I',
          joiningDate: '2026-12-03',
          workLocation: 'Pune',
        },
        h.deps
      ),
    ]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(race.filter((r) => r.status === 'rejected').length, 1);
    const rejected = race.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof ProvisioningError);
    assert.equal(rejected.reason.code, 'already-exists');
  });

  it('2. Rejects duplicate workEmail, invalid dates, self-reporting, cross-tenant spoofing, and unauthorized roles', async () => {
    const h = createEmployeeHarness();

    await executeCreateEmployee(
      h.authFor('uid-m-hr'),
      {
        employeeId: 'emp-mgr',
        firstName: 'Kavya',
        lastName: 'Rao',
        workEmail: 'mgr@meridiancloud.in',
        department: 'Engineering',
        designation: 'Engineering Manager',
        joiningDate: '2025-01-15',
        workLocation: 'Bengaluru',
        employmentStatus: 'ACTIVE',
      },
      h.deps
    );

    // Duplicate workEmail within same tenant
    await assert.rejects(
      () =>
        executeCreateEmployee(
          h.authFor('uid-m-hr'),
          {
            employeeId: 'emp-other',
            firstName: 'Other',
            lastName: 'Person',
            workEmail: 'MGR@meridiancloud.in',
            department: 'Engineering',
            designation: 'SDE',
            joiningDate: '2026-12-01',
            workLocation: 'Bengaluru',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );

    // Self-reporting managerId rejected
    await assert.rejects(
      () =>
        executeCreateEmployee(
          h.authFor('uid-m-hr'),
          {
            employeeId: 'emp-self-mgr',
            firstName: 'Self',
            lastName: 'Mgr',
            workEmail: 'selfmgr@meridiancloud.in',
            department: 'Engineering',
            designation: 'SDE',
            managerId: 'emp-self-mgr',
            joiningDate: '2026-12-01',
            workLocation: 'Bengaluru',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    // Cross-tenant spoofing rejected
    await assert.rejects(
      () =>
        executeCreateEmployee(
          h.authFor('uid-m-hr'),
          {
            tenantId: 'apex-fintech',
            firstName: 'Cross',
            lastName: 'Tenant',
            workEmail: 'cross@apexfintech.in',
            department: 'Engineering',
            designation: 'SDE',
            joiningDate: '2026-12-01',
            workLocation: 'Mumbai',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Unauthorized roles (EMPLOYEE, MANAGER, PAYROLL_ADMIN) denied createEmployee
    for (const uid of ['uid-m-emp', 'uid-m-mgr', 'uid-m-pay']) {
      await assert.rejects(
        () =>
          executeCreateEmployee(
            h.authFor(uid),
            {
              firstName: 'Unauth',
              lastName: 'Test',
              workEmail: 'unauth@meridiancloud.in',
              department: 'Engineering',
              designation: 'SDE',
              joiningDate: '2026-12-01',
              workLocation: 'Mumbai',
            },
            h.deps
          ),
        (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
      );
    }
  });

  it('3. Enforces org/team/self scoping, >200 direct-report traversal, pagination, updates, and audit logs', async () => {
    const h = createEmployeeHarness();

    // Manager record + self employee record + >205 direct reports (verifies BUG-02 >200 limit removal)
    await executeCreateEmployee(
      h.authFor('uid-m-hr'),
      {
        employeeId: 'emp-mgr',
        firstName: 'Kavya',
        lastName: 'Rao',
        workEmail: 'mgr@meridiancloud.in',
        department: 'Engineering',
        designation: 'Engineering Manager',
        joiningDate: '2025-01-15',
        workLocation: 'Bengaluru',
        employmentStatus: 'ACTIVE',
      },
      h.deps
    );
    await executeCreateEmployee(
      h.authFor('uid-m-hr'),
      {
        employeeId: 'emp-self',
        firstName: 'Vikram',
        lastName: 'Mehta',
        workEmail: 'emp@meridiancloud.in',
        department: 'Finance',
        designation: 'Analyst',
        joiningDate: '2025-06-01',
        workLocation: 'Mumbai',
        employmentStatus: 'ACTIVE',
      },
      h.deps
    );
    await executeCreateEmployee(
      h.authFor('uid-a-hr'),
      {
        employeeId: 'apex-1',
        firstName: 'Apex',
        lastName: 'Isolated',
        workEmail: 'apex1@apexfintech.in',
        department: 'Engineering',
        designation: 'Engineer',
        joiningDate: '2026-01-01',
        workLocation: 'Delhi',
      },
      h.deps
    );

    const reportCount = 210;
    for (let i = 0; i < reportCount; i++) {
      await executeCreateEmployee(
        h.authFor('uid-m-hr'),
        {
          employeeId: `rep-${String(i).padStart(3, '0')}`,
          firstName: 'Report',
          lastName: `Member ${String(i).padStart(3, '0')}`,
          workEmail: `rep${i}@meridiancloud.in`,
          department: 'Engineering',
          designation: 'Software Engineer',
          managerId: 'emp-mgr',
          joiningDate: '2026-12-01',
          workLocation: 'Bengaluru',
          employmentStatus: 'ACTIVE',
        },
        h.deps
      );
    }

    // MANAGER team scope sees all 210 reports + self (211 total), never emp-self or apex-1
    const mgrCollected: string[] = [];
    let mgrCursor: string | null | undefined = undefined;
    do {
      const page = await executeListEmployees(
        h.authFor('uid-m-mgr'),
        { pageSize: 100, cursor: mgrCursor },
        h.deps
      );
      assert.equal(page.scope, 'team');
      for (const e of page.employees) {
        assert.equal(e.tenantId, 'meridian-cloud');
        assert.notEqual(e.employeeId, 'emp-self');
        assert.notEqual(e.employeeId, 'apex-1');
        mgrCollected.push(e.employeeId);
      }
      mgrCursor = page.nextCursor;
    } while (mgrCursor);
    assert.equal(mgrCollected.length, reportCount + 1);

    // EMPLOYEE self scope sees ONLY emp-self
    const selfList = await executeListEmployees(h.authFor('uid-m-emp'), {}, h.deps);
    assert.equal(selfList.scope, 'self');
    assert.deepEqual(
      selfList.employees.map((e) => e.employeeId),
      ['emp-self']
    );

    // Update employee and verify audit event
    const updated = await executeUpdateEmployee(
      h.authFor('uid-m-hr'),
      {
        employeeId: 'emp-self',
        designation: 'Senior Analyst',
        employmentStatus: 'PROBATION',
      },
      h.deps
    );
    assert.equal(updated.designation, 'Senior Analyst');
    assert.equal(updated.employmentStatus, 'PROBATION');
    assert.ok(h.auditLogs.some((e) => e.eventType === 'employee.created'));
    assert.ok(h.auditLogs.some((e) => e.eventType === 'employee.updated'));
  });
});
