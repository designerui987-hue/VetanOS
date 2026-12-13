import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  LeaveCoreDependencies,
  LeaveCoreError,
  StoredLeaveUserProfile,
  executeApplyLeave,
  executeCancelLeave,
  executeDeleteTenantHoliday,
  executeGetLeaveDashboard,
  executeListLeaveRequests,
  executeReviewLeave,
  executeUpsertLeaveEntitlement,
  executeUpsertTenantHoliday,
} from '../functions/src/leave/leaveCore';
import {
  LeaveBalanceDoc,
  LeaveRequestDoc,
  TenantHolidayDoc,
  buildHolidayId,
  buildLeaveBalanceId,
  calculateLeaveDays,
  isValidLeaveDate,
  resolveIstBusinessDate,
} from '../functions/src/leave/types';
import type { AuditEventRecord } from '../functions/src/rbac';
import type { TenantRecord } from '../functions/src/tenant/types';
import {
  classifyLeaveCallableError,
  filterAndSortLiveLeaveRequests,
} from '../src/services/leaveService';

interface TestStore {
  users: Map<string, StoredLeaveUserProfile>;
  tenants: Map<string, TenantRecord>;
  directReports: Map<string, string[]>;
  employees: Set<string>;
  leaves: Map<string, LeaveRequestDoc>;
  balances: Map<string, LeaveBalanceDoc>;
  holidays: Map<string, TenantHolidayDoc>;
  audits: AuditEventRecord[];
}

function createHarness(nowIso = '2026-06-15T06:00:00.000Z'): {
  store: TestStore;
  deps: LeaveCoreDependencies;
} {
  let seq = 1;
  const store: TestStore = {
    users: new Map([
      [
        'uid-emp-1',
        {
          uid: 'uid-emp-1',
          tenantId: 'tenant-a',
          employeeId: 'EMP-1001',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-mgr-1',
        {
          uid: 'uid-mgr-1',
          tenantId: 'tenant-a',
          employeeId: 'EMP-1000',
          role: 'MANAGER',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-admin-1',
        {
          uid: 'uid-admin-1',
          tenantId: 'tenant-a',
          employeeId: 'EMP-0001',
          role: 'TENANT_ADMIN',
          status: 'ACTIVE',
        },
      ],
      [
        'uid-other-tenant',
        {
          uid: 'uid-other-tenant',
          tenantId: 'tenant-b',
          employeeId: 'EMP-2001',
          role: 'TENANT_ADMIN',
          status: 'ACTIVE',
        },
      ],
    ]),
    tenants: new Map([
      [
        'tenant-a',
        {
          tenantId: 'tenant-a',
          name: 'Tenant A',
          status: 'ACTIVE',
          planCode: 'ENTERPRISE',
          primaryDomain: 'tenanta.com',
          ownerUid: 'uid-admin-1',
          statusReason: null,
          createdByUid: 'uid-admin-1',
          updatedByUid: 'uid-admin-1',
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
          ownerUid: 'uid-other-tenant',
          statusReason: 'Billing suspended',
          createdByUid: 'uid-other-tenant',
          updatedByUid: 'uid-other-tenant',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    ]),
    directReports: new Map([['tenant-a::EMP-1000', ['EMP-1001']]]),
    employees: new Set(['tenant-a::EMP-1001', 'tenant-a::EMP-1000', 'tenant-a::EMP-0001']),
    leaves: new Map(),
    balances: new Map(),
    holidays: new Map(),
    audits: [],
  };

  const deps: LeaveCoreDependencies = {
    getUserProfile: async (uid) => store.users.get(uid) ?? null,
    getTenantById: async (tenantId) => store.tenants.get(tenantId) ?? null,
    getDirectReportEmployeeIds: async (tenantId, managerEmpId) =>
      store.directReports.get(`${tenantId}::${managerEmpId}`) ?? [],
    isTeamHierarchyReady: async () => true,
    employeeExistsInTenant: async (tenantId, empId) =>
      store.employees.has(`${tenantId}::${empId}`),
    runTransaction: async (fn) =>
      fn({
        getLeaveRequest: async (id) => store.leaves.get(id) ?? null,
        setLeaveRequest: async (req) => {
          store.leaves.set(req.leaveId, req);
        },
        findEmployeeLeaveRequests: async (tenantId, employeeId) =>
          Array.from(store.leaves.values()).filter(
            (r) => r.tenantId === tenantId && r.employeeId === employeeId
          ),
        getLeaveBalance: async (balanceId) => store.balances.get(balanceId) ?? null,
        setLeaveBalance: async (balance) => {
          store.balances.set(balance.balanceId, balance);
        },
        getHoliday: async (holidayId) => store.holidays.get(holidayId) ?? null,
        setHoliday: async (hol) => {
          store.holidays.set(hol.holidayId, hol);
        },
        deleteHoliday: async (holidayId) => {
          store.holidays.delete(holidayId);
        },
        listHolidaysForYear: async (tenantId, year) =>
          Array.from(store.holidays.values()).filter(
            (h) => h.tenantId === tenantId && h.date.startsWith(`${year}-`)
          ),
        writeAuditEvent: async (event) => {
          store.audits.push(event);
        },
      }),
    queryLeaveRequests: async ({ tenantId, employeeIds, status, fromDate, toDate, limit }) => {
      const allowed = employeeIds ? new Set(employeeIds) : null;
      const items = Array.from(store.leaves.values())
        .filter((r) => {
          if (r.tenantId !== tenantId) return false;
          if (allowed && !allowed.has(r.employeeId)) return false;
          if (status && r.status !== status) return false;
          if (fromDate && r.toDate < fromDate) return false;
          if (toDate && r.fromDate > toDate) return false;
          return true;
        })
        .sort((a, b) => b.fromDate.localeCompare(a.fromDate))
        .slice(0, limit);
      return { requests: items, nextCursor: null };
    },
    getLeaveBalanceReadonly: async (balanceId) => store.balances.get(balanceId) ?? null,
    listHolidaysReadonly: async (tenantId, year) =>
      Array.from(store.holidays.values()).filter(
        (h) => h.tenantId === tenantId && h.date.startsWith(`${year}-`)
      ),
    listOnLeaveTodayReadonly: async (tenantId, serverDate, employeeIds) => {
      const allowed = employeeIds ? new Set(employeeIds) : null;
      return Array.from(store.leaves.values()).filter(
        (r) =>
          r.tenantId === tenantId &&
          r.status === 'APPROVED' &&
          (!allowed || allowed.has(r.employeeId)) &&
          r.fromDate <= serverDate &&
          r.toDate >= serverDate
      );
    },
    generateLeaveId: () => `lv_test_${seq++}`,
    now: () => new Date(nowIso),
  };

  return { store, deps };
}

test('IST date & leap year calculations are deterministic', () => {
  assert.equal(isValidLeaveDate('2024-02-29'), true);
  assert.equal(isValidLeaveDate('2025-02-29'), false);
  assert.equal(calculateLeaveDays('2024-02-28', '2024-03-01', 'FULL_DAY'), 3);
  assert.equal(calculateLeaveDays('2025-02-28', '2025-03-01', 'FULL_DAY'), 2);
  assert.equal(calculateLeaveDays('2026-06-15', '2026-06-15', 'HALF_DAY'), 0.5);
  assert.equal(
    calculateLeaveDays('2026-06-15', '2026-06-17', 'FULL_DAY', new Set(['2026-06-16'])),
    2
  );
  // 2026-06-15T19:00:00.000Z is 2026-06-16 00:30:00 IST
  assert.equal(resolveIstBusinessDate(new Date('2026-06-15T19:00:00.000Z')), '2026-06-16');
});

test('Unconfigured entitlement blocks applyLeave and dashboard does not fabricate balances', async () => {
  const { deps } = createHarness();
  const dash = await executeGetLeaveDashboard(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    { leaveYear: 2026 },
    deps
  );
  assert.equal(dash.balanceConfigured, false);
  assert.equal(dash.balance, null);

  await assert.rejects(
    () =>
      executeApplyLeave(
        { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
        {
          leaveType: 'PL',
          fromDate: '2026-06-20',
          toDate: '2026-06-21',
          reason: 'Family trip',
        },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'failed-precondition'
  );
});

test('Full leave lifecycle: entitlement -> apply -> overlap/half-day -> cancel -> approve/reject -> audit', async () => {
  const { store, deps } = createHarness();

  // Employee cannot configure entitlement
  await assert.rejects(
    () =>
      executeUpsertLeaveEntitlement(
        { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
        { employeeId: 'EMP-1001', leaveYear: 2026, allocated: { PL: 12 } },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'permission-denied'
  );

  // Admin configures entitlement and holiday
  await executeUpsertLeaveEntitlement(
    { uid: 'uid-admin-1', email: 'admin@tenanta.com' },
    { employeeId: 'EMP-1001', leaveYear: 2026, allocated: { PL: 12, CL: 6, SL: 6, CO: 2 } },
    deps
  );
  await executeUpsertTenantHoliday(
    { uid: 'uid-admin-1', email: 'admin@tenanta.com' },
    { date: '2026-06-22', name: 'Company Foundation Day', state: 'National', optional: false },
    deps
  );

  // Apply 2026-06-21 to 2026-06-23 (excludes 2026-06-22 holiday => 2 days)
  const applied = await executeApplyLeave(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    {
      leaveType: 'PL',
      fromDate: '2026-06-21',
      toDate: '2026-06-23',
      reason: 'Personal travel',
      idempotencyKey: 'idem_leave_001',
    },
    deps
  );
  assert.equal(applied.request.days, 2);
  assert.equal(applied.balance.entitlements.PL.pending, 2);
  assert.equal(applied.balance.entitlements.PL.available, 10);

  // Idempotent replay returns same request
  const replay = await executeApplyLeave(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    {
      leaveType: 'PL',
      fromDate: '2026-06-21',
      toDate: '2026-06-23',
      reason: 'Personal travel',
      idempotencyKey: 'idem_leave_001',
    },
    deps
  );
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.request.leaveId, applied.request.leaveId);

  // Overlapping request is rejected
  await assert.rejects(
    () =>
      executeApplyLeave(
        { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
        {
          leaveType: 'CL',
          fromDate: '2026-06-23',
          toDate: '2026-06-24',
          reason: 'Overlap check',
        },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'already-exists'
  );

  // Half-day FIRST_HALF + SECOND_HALF on same date are both allowed
  const fh = await executeApplyLeave(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    {
      leaveType: 'CL',
      fromDate: '2026-07-02',
      toDate: '2026-07-02',
      dayUnit: 'HALF_DAY',
      halfDaySession: 'FIRST_HALF',
      reason: 'Morning errand',
    },
    deps
  );
  assert.equal(fh.request.days, 0.5);
  const sh = await executeApplyLeave(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    {
      leaveType: 'CL',
      fromDate: '2026-07-02',
      toDate: '2026-07-02',
      dayUnit: 'HALF_DAY',
      halfDaySession: 'SECOND_HALF',
      reason: 'Afternoon errand',
    },
    deps
  );
  assert.equal(sh.request.days, 0.5);

  // Cancel half-day request restores CL pending
  const cancelled = await executeCancelLeave(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    { leaveId: sh.request.leaveId, cancellationReason: 'Plans changed' },
    deps
  );
  assert.equal(cancelled.request.status, 'CANCELLED');
  assert.equal(cancelled.balance?.entitlements.CL.pending, 0.5);
  assert.equal(cancelled.balance?.entitlements.CL.available, 5.5);

  // Self-approval is prohibited
  await assert.rejects(
    () =>
      executeReviewLeave(
        { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
        { leaveId: applied.request.leaveId, decision: 'APPROVED' },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'permission-denied'
  );

  // Manager approves direct report's PL request
  const approved = await executeReviewLeave(
    { uid: 'uid-mgr-1', email: 'mgr@tenanta.com' },
    { leaveId: applied.request.leaveId, decision: 'APPROVED', reviewComment: 'Approved' },
    deps
  );
  assert.equal(approved.request.status, 'APPROVED');
  assert.equal(approved.balance?.entitlements.PL.pending, 0);
  assert.equal(approved.balance?.entitlements.PL.used, 2);
  assert.equal(approved.balance?.entitlements.PL.available, 10);

  // Duplicate review rejected
  await assert.rejects(
    () =>
      executeReviewLeave(
        { uid: 'uid-mgr-1', email: 'mgr@tenanta.com' },
        { leaveId: applied.request.leaveId, decision: 'REJECTED' },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'failed-precondition'
  );

  // Reducing allocated below used+pending is rejected
  await assert.rejects(
    () =>
      executeUpsertLeaveEntitlement(
        { uid: 'uid-admin-1', email: 'admin@tenanta.com' },
        { employeeId: 'EMP-1001', leaveYear: 2026, allocated: { PL: 1 } },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'failed-precondition'
  );

  // Delete holiday works for admin
  const del = await executeDeleteTenantHoliday(
    { uid: 'uid-admin-1', email: 'admin@tenanta.com' },
    { date: '2026-06-22' },
    deps
  );
  assert.equal(del.deleted, true);
  assert.equal(store.holidays.has(buildHolidayId('tenant-a', '2026-06-22')), false);

  // Audit events recorded
  const eventTypes = store.audits.map((a) => a.eventType);
  assert.ok(eventTypes.includes('leave.entitlement_updated'));
  assert.ok(eventTypes.includes('leave.holiday_updated'));
  assert.ok(eventTypes.includes('leave.applied'));
  assert.ok(eventTypes.includes('leave.cancelled'));
  assert.ok(eventTypes.includes('leave.approved'));

  // List scope check
  const listRes = await executeListLeaveRequests(
    { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
    {},
    deps
  );
  assert.equal(listRes.scope, 'self');
  assert.equal(listRes.requests.length, 3);
  assert.ok(store.balances.has(buildLeaveBalanceId('tenant-a', 'EMP-1001', 2026)));
});

test('Suspended tenant and cross-tenant requests are denied', async () => {
  const { deps } = createHarness();
  await assert.rejects(
    () =>
      executeGetLeaveDashboard(
        { uid: 'uid-other-tenant', email: 'admin@tenantb.com' },
        { leaveYear: 2026 },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'failed-precondition'
  );
  await assert.rejects(
    () =>
      executeApplyLeave(
        { uid: 'uid-emp-1', email: 'emp1@tenanta.com' },
        {
          tenantId: 'tenant-b',
          leaveType: 'PL',
          fromDate: '2026-06-20',
          toDate: '2026-06-20',
          reason: 'Cross tenant',
        },
        deps
      ),
    (err: unknown) => err instanceof LeaveCoreError && err.code === 'permission-denied'
  );
});

test('Frontend leaveService helpers & Live/Demo isolation', () => {
  const classified = classifyLeaveCallableError(
    { code: 'functions/not-found', message: 'not found' },
    'getLeaveDashboard'
  );
  assert.equal(classified.unavailable, true);

  const sample: LeaveRequestDoc[] = [
    {
      leaveId: 'lv_1',
      tenantId: 't1',
      employeeId: 'EMP-1',
      requesterUid: 'u1',
      leaveType: 'PL',
      fromDate: '2026-06-10',
      toDate: '2026-06-11',
      dayUnit: 'FULL_DAY',
      halfDaySession: null,
      days: 2,
      leaveYear: 2026,
      reason: 'Vacation',
      status: 'APPROVED',
      createdAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-06-01T00:00:00.000Z',
      reviewedByUid: 'u2',
      reviewedByRole: 'MANAGER',
      reviewedAt: '2026-06-02T00:00:00.000Z',
      reviewComment: null,
      cancelledByUid: null,
      cancelledAt: null,
      cancellationReason: null,
    },
    {
      leaveId: 'lv_2',
      tenantId: 't1',
      employeeId: 'EMP-2',
      requesterUid: 'u3',
      leaveType: 'SL',
      fromDate: '2026-06-15',
      toDate: '2026-06-15',
      dayUnit: 'HALF_DAY',
      halfDaySession: 'FIRST_HALF',
      days: 0.5,
      leaveYear: 2026,
      reason: 'Clinic visit',
      status: 'PENDING',
      createdAt: '2026-06-14T00:00:00.000Z',
      updatedAt: '2026-06-14T00:00:00.000Z',
      reviewedByUid: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewComment: null,
      cancelledByUid: null,
      cancelledAt: null,
      cancellationReason: null,
    },
  ];
  const filtered = filterAndSortLiveLeaveRequests(
    sample,
    { status: 'PENDING', search: 'clinic' },
    new Map([['EMP-2', 'Asha Rao']])
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].leaveId, 'lv_2');

  // Strict Live/Demo isolation: LiveLeaveView must never import Demo seeds or Demo holidays
  const liveLeaveSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/live/LiveLeaveView.tsx'),
    'utf8'
  );
  assert.equal(liveLeaveSource.includes('PUBLIC_HOLIDAYS'), false);
  assert.equal(liveLeaveSource.includes('DEMO_HOLIDAYS'), false);
  assert.equal(liveLeaveSource.includes('vetanosSeed'), false);
});
