import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AttendanceCoreDependencies,
  executeAttendanceCheckIn,
  executeAttendanceCheckOut,
  executeListAttendanceCorrections,
  executeListAttendanceRecords,
  executeRequestAttendanceCorrection,
  executeReviewAttendanceCorrection,
} from '../functions/src/attendance/attendanceCore';
import {
  AttendanceCorrectionDoc,
  AttendanceRecordDoc,
  buildAttendanceId,
} from '../functions/src/attendance/types';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
} from '../functions/src/provisioningCore';
import { AuditEventRecord, SUPPORTED_ROLES, buildDemoRbacPrincipal } from '../src/rbac';
import { PERSONAS, createInitialSeedData } from '../src/data/vetanosSeed';
import {
  classifyAttendanceCallableError,
  resolveDemoAttendanceScope,
  resolveLiveAttendanceScope,
  scopeDemoAttendanceForPrincipal,
} from '../src/services/attendanceService';

interface TestHarness {
  profiles: Map<string, StoredUserProfileRecord>;
  attendance: Map<string, AttendanceRecordDoc>;
  corrections: Map<string, AttendanceCorrectionDoc>;
  auditEvents: AuditEventRecord[];
  directReports: Map<string, string[]>;
  currentTime: Date;
  deps: AttendanceCoreDependencies;
}

function createHarness(initialNowIso = '2026-12-11T04:00:00.000Z'): TestHarness {
  // 2026-12-11T04:00:00Z = 09:30 IST (on time, business date 2026-12-11)
  const profiles = new Map<string, StoredUserProfileRecord>();
  const attendance = new Map<string, AttendanceRecordDoc>();
  const corrections = new Map<string, AttendanceCorrectionDoc>();
  const auditEvents: AuditEventRecord[] = [];
  const directReports = new Map<string, string[]>();
  let corrSeq = 0;

  const seedProfiles: StoredUserProfileRecord[] = [
    {
      uid: 'uid-m-super',
      email: 'super@meridiancloud.in',
      displayName: 'Aarav Kulkarni',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-1',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-tadmin',
      email: 'tadmin@meridiancloud.in',
      displayName: 'Kavita Deshpande',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-10',
      role: 'TENANT_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-hr',
      email: 'hr@meridiancloud.in',
      displayName: 'Meera Nair',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-2',
      role: 'HR_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-pay',
      email: 'payroll@meridiancloud.in',
      displayName: 'Rohan Deshmukh',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-3',
      role: 'PAYROLL_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-rev',
      email: 'reviewer@meridiancloud.in',
      displayName: 'Kavita Rao',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-4',
      role: 'PAYROLL_REVIEWER',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-mgr',
      email: 'manager@meridiancloud.in',
      displayName: 'Siddharth Menon',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-5',
      role: 'MANAGER',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-emp',
      email: 'employee@meridiancloud.in',
      displayName: 'Ananya Iyer',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-6',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-other',
      email: 'other@meridiancloud.in',
      displayName: 'Nikhil Rao',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-7',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-m-inactive',
      email: 'inactive@meridiancloud.in',
      displayName: 'Inactive User',
      tenantId: 'meridian-cloud',
      employeeId: 'emp-9',
      role: 'EMPLOYEE',
      status: 'INACTIVE',
    },
    {
      uid: 'uid-a-super',
      email: 'super@apexfintech.in',
      displayName: 'Apex Super Admin',
      tenantId: 'apex-fintech',
      employeeId: 'emp-a1',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: 'uid-a-emp',
      email: 'emp@apexfintech.in',
      displayName: 'Apex Employee',
      tenantId: 'apex-fintech',
      employeeId: 'emp-a2',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
    },
  ];

  for (const p of seedProfiles) profiles.set(p.uid, p);
  // Manager emp-5 manages strictly emp-6 (NOT emp-7)
  directReports.set('meridian-cloud:emp-5', ['emp-6']);

  const harness: TestHarness = {
    profiles,
    attendance,
    corrections,
    auditEvents,
    directReports,
    currentTime: new Date(initialNowIso),
    deps: {
      getUserProfile: async (uid) => profiles.get(uid) ?? null,
      getDirectReportEmployeeIds: async (tenantId, managerEmployeeId) =>
        directReports.get(`${tenantId}:${managerEmployeeId}`) ?? [],
      isTeamHierarchyReady: async (tenantId) =>
        Array.from(directReports.keys()).some((k) => k.startsWith(`${tenantId}:`)),
      runTransaction: async (fn) =>
        fn({
          getAttendanceRecord: async (id) => {
            const found = attendance.get(id);
            return found ? { ...found } : null;
          },
          setAttendanceRecord: async (rec) => {
            attendance.set(rec.attendanceId, { ...rec });
          },
          getCorrection: async (id) => {
            const found = corrections.get(id);
            return found ? structuredClone(found) : null;
          },
          setCorrection: async (corr) => {
            corrections.set(corr.correctionId, structuredClone(corr));
          },
          writeAuditEvent: async (evt) => {
            auditEvents.push(structuredClone(evt));
          },
        }),
      queryAttendanceRecords: async ({
        tenantId,
        employeeIds,
        fromDate,
        toDate,
        status,
        limit,
        cursor,
      }) => {
        const allowed = employeeIds ? new Set(employeeIds) : null;
        let rows = Array.from(attendance.values())
          .filter((r) => {
            if (r.tenantId !== tenantId) return false;
            if (allowed && !allowed.has(r.employeeId)) return false;
            if (fromDate && r.workDate < fromDate) return false;
            if (toDate && r.workDate > toDate) return false;
            if (status && r.attendanceStatus !== status) return false;
            return true;
          })
          .sort((a, b) => {
            const d = b.workDate.localeCompare(a.workDate);
            return d !== 0 ? d : a.employeeId.localeCompare(b.employeeId);
          });

        if (cursor) {
          const idx = rows.findIndex((r) => r.attendanceId === cursor);
          if (idx >= 0) rows = rows.slice(idx + 1);
        }
        const page = rows.slice(0, limit);
        const nextCursor = rows.length > limit ? page[page.length - 1]?.attendanceId ?? null : null;
        return { records: page, nextCursor };
      },
      queryCorrections: async ({ tenantId, employeeIds, status, limit, cursor }) => {
        const allowed = employeeIds ? new Set(employeeIds) : null;
        let rows = Array.from(corrections.values())
          .filter((c) => {
            if (c.tenantId !== tenantId) return false;
            if (allowed && !allowed.has(c.employeeId)) return false;
            if (status && c.status !== status) return false;
            return true;
          })
          .sort((a, b) => {
            const createdCmp = b.createdAt.localeCompare(a.createdAt);
            return createdCmp !== 0 ? createdCmp : a.correctionId.localeCompare(b.correctionId);
          });

        if (cursor) {
          const idx = rows.findIndex((c) => c.correctionId === cursor);
          if (idx >= 0) rows = rows.slice(idx + 1);
        }
        const page = rows.slice(0, limit);
        const nextCursor =
          rows.length > limit && page.length > 0 ? page[page.length - 1].correctionId : null;
        return { corrections: page, nextCursor };
      },
      now: () => harness.currentTime,
      generateCorrectionId: () => `corr_test_${++corrSeq}`,
    },
  };

  return harness;
}

function authFor(h: TestHarness, uid: string, emailVerified = true): CallerAuthContext {
  const p = h.profiles.get(uid);
  return {
    uid,
    email: p?.email ?? 'unknown@meridiancloud.in',
    emailVerified,
  };
}

describe('VetanOS TASK 04.3 — Attendance Foundation', () => {
  it('1. Check-in: records server-timestamped IST check-in, prevents duplicates, supports idempotent retry, and rejects spoofed targets', async () => {
    const h = createHarness('2026-12-11T04:00:00.000Z'); // 09:30 IST
    const empAuth = authFor(h, 'uid-m-emp');

    // Valid check-in with idempotency key
    const first = await executeAttendanceCheckIn(
      empAuth,
      { expectedWorkDate: '2026-12-11', idempotencyKey: 'ci_20261211_abc12345' },
      h.deps
    );
    assert.equal(first.idempotentReplay, false);
    assert.equal(first.record.attendanceId, buildAttendanceId('meridian-cloud', 'emp-6', '2026-12-11'));
    assert.equal(first.record.workDate, '2026-12-11');
    assert.equal(first.record.attendanceStatus, 'PRESENT');
    assert.equal(first.record.checkInState, 'CHECKED_IN');
    assert.equal(first.record.source, 'WEB_SELF_SERVICE');
    assert.equal(first.record.createdByUid, 'uid-m-emp');
    assert.equal(h.auditEvents.length, 1);
    assert.equal(h.auditEvents[0].eventType, 'attendance.checked_in');

    // Safe retry with identical idempotency key succeeds idempotently without duplicate audit
    const replay = await executeAttendanceCheckIn(
      empAuth,
      { expectedWorkDate: '2026-12-11', idempotencyKey: 'ci_20261211_abc12345' },
      h.deps
    );
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.record.checkInAt, first.record.checkInAt);
    assert.equal(h.auditEvents.length, 1);

    // Duplicate check-in with different/missing idempotency key is rejected
    await assert.rejects(
      () => executeAttendanceCheckIn(empAuth, { idempotencyKey: 'ci_20261211_diff9999' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );

    // Client-spoofed employeeId or tenantId is rejected
    await assert.rejects(
      () => executeAttendanceCheckIn(empAuth, { employeeId: 'emp-7' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () => executeAttendanceCheckIn(empAuth, { tenantId: 'apex-fintech' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Date skew mismatch against server IST workDate is rejected
    await assert.rejects(
      () => executeAttendanceCheckIn(authFor(h, 'uid-m-other'), { expectedWorkDate: '2026-12-10' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Check-in after 10:00 IST marks status as LATE
    h.currentTime = new Date('2026-12-11T05:00:00.000Z'); // 10:30 IST
    const lateCheckIn = await executeAttendanceCheckIn(authFor(h, 'uid-m-other'), {}, h.deps);
    assert.equal(lateCheckIn.record.attendanceStatus, 'LATE');
  });

  it('2. Check-out: requires open check-in, preserves checkInAt, rejects invalid timestamps & duplicates, supports idempotent retry', async () => {
    const h = createHarness('2026-12-11T04:00:00.000Z'); // 09:30 IST
    const empAuth = authFor(h, 'uid-m-emp');

    // Check-out without check-in rejected
    await assert.rejects(
      () => executeAttendanceCheckOut(empAuth, {}, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Check in at 09:30 IST
    const ci = await executeAttendanceCheckIn(empAuth, {}, h.deps);

    // Invalid timestamp transition (check-out <= check-in) rejected
    await assert.rejects(
      () => executeAttendanceCheckOut(empAuth, {}, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Advance 9 hours to 18:30 IST -> valid check-out preserves original checkInAt
    h.currentTime = new Date('2026-12-11T13:00:00.000Z');
    const co = await executeAttendanceCheckOut(
      empAuth,
      { idempotencyKey: 'co_20261211_xyz98765' },
      h.deps
    );
    assert.equal(co.idempotentReplay, false);
    assert.equal(co.record.checkInAt, ci.record.checkInAt);
    assert.equal(co.record.checkOutAt, '2026-12-11T13:00:00.000Z');
    assert.equal(co.record.workedMinutes, 540);
    assert.equal(co.record.checkInState, 'CHECKED_OUT');
    assert.equal(co.record.attendanceStatus, 'PRESENT');

    // Idempotent check-out retry returns existing record safely
    const coReplay = await executeAttendanceCheckOut(
      empAuth,
      { idempotencyKey: 'co_20261211_xyz98765' },
      h.deps
    );
    assert.equal(coReplay.idempotentReplay, true);
    assert.equal(coReplay.record.checkOutAt, co.record.checkOutAt);

    // Duplicate check-out with different key is rejected
    await assert.rejects(
      () => executeAttendanceCheckOut(empAuth, { idempotencyKey: 'co_20261211_dup11111' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Short shift (< 4h) transitions to HALF_DAY on check-out
    h.currentTime = new Date('2026-12-11T04:00:00.000Z');
    await executeAttendanceCheckIn(authFor(h, 'uid-m-other'), {}, h.deps);
    h.currentTime = new Date('2026-12-11T06:30:00.000Z'); // 2.5 hours later
    const halfDayOut = await executeAttendanceCheckOut(authFor(h, 'uid-m-other'), {}, h.deps);
    assert.equal(halfDayOut.record.attendanceStatus, 'HALF_DAY');
    assert.equal(halfDayOut.record.workedMinutes, 150);
  });

  it('3. RBAC Register Scope: enforces all 7 roles, Manager server-resolved team scope, Employee self scope, and SUPER_ADMIN tenant isolation', async () => {
    const h = createHarness('2026-12-11T04:00:00.000Z');

    // Seed check-ins across meridian-cloud (emp-5 manager, emp-6 direct report, emp-7 non-report) + apex-fintech (emp-a2)
    await executeAttendanceCheckIn(authFor(h, 'uid-m-mgr'), {}, h.deps);
    await executeAttendanceCheckIn(authFor(h, 'uid-m-emp'), {}, h.deps);
    await executeAttendanceCheckIn(authFor(h, 'uid-m-other'), {}, h.deps);
    await executeAttendanceCheckIn(authFor(h, 'uid-a-emp'), {}, h.deps);

    // SUPER_ADMIN, TENANT_ADMIN, HR_ADMIN, PAYROLL_ADMIN, PAYROLL_REVIEWER see all 3 meridian-cloud records, ZERO apex-fintech
    for (const uid of ['uid-m-super', 'uid-m-tadmin', 'uid-m-hr', 'uid-m-pay', 'uid-m-rev']) {
      const res = await executeListAttendanceRecords(authFor(h, uid), {}, h.deps);
      assert.equal(res.scope, 'organization');
      assert.equal(res.records.length, 3);
      assert.ok(res.records.every((r) => r.tenantId === 'meridian-cloud'));
    }

    // Apex SUPER_ADMIN sees strictly apex-fintech (1 record), ZERO meridian-cloud
    const apexRes = await executeListAttendanceRecords(authFor(h, 'uid-a-super'), {}, h.deps);
    assert.equal(apexRes.records.length, 1);
    assert.equal(apexRes.records[0].employeeId, 'emp-a2');

    // MANAGER (emp-5) sees strictly self (emp-5) + direct report (emp-6), NEVER emp-7 or apex
    const mgrRes = await executeListAttendanceRecords(authFor(h, 'uid-m-mgr'), {}, h.deps);
    assert.equal(mgrRes.scope, 'team');
    assert.deepEqual(
      mgrRes.records.map((r) => r.employeeId).sort(),
      ['emp-5', 'emp-6']
    );

    // MANAGER explicitly requesting non-report emp-7 is denied
    await assert.rejects(
      () => executeListAttendanceRecords(authFor(h, 'uid-m-mgr'), { employeeId: 'emp-7' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // EMPLOYEE (emp-6) sees strictly own record and is denied querying another employee
    const empRes = await executeListAttendanceRecords(authFor(h, 'uid-m-emp'), {}, h.deps);
    assert.equal(empRes.scope, 'self');
    assert.deepEqual(
      empRes.records.map((r) => r.employeeId),
      ['emp-6']
    );
    await assert.rejects(
      () => executeListAttendanceRecords(authFor(h, 'uid-m-emp'), { employeeId: 'emp-7' }, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Inactive and unverified callers are rejected
    await assert.rejects(
      () => executeListAttendanceRecords(authFor(h, 'uid-m-inactive'), {}, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    await assert.rejects(
      () => executeListAttendanceRecords(authFor(h, 'uid-m-emp', false), {}, h.deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
  });

  it('4. Corrections: self-only request, blocks other-employee request, blocks self-approval even for SUPER_ADMIN, and preserves before/after audit trail', async () => {
    const h = createHarness('2026-12-11T05:00:00.000Z'); // 10:30 IST (LATE)
    const empAuth = authFor(h, 'uid-m-emp');
    const superAuth = authFor(h, 'uid-m-super');

    // Employee checks in late at 10:30 IST
    const ci = await executeAttendanceCheckIn(empAuth, {}, h.deps);
    assert.equal(ci.record.attendanceStatus, 'LATE');

    // Attempting to submit correction for another employee is rejected
    await assert.rejects(
      () =>
        executeRequestAttendanceCorrection(
          empAuth,
          {
            workDate: '2026-12-11',
            employeeId: 'emp-7',
            requestedCheckInTimeIst: '09:30',
            requestedCheckOutTimeIst: '18:30',
            reason: 'Trying to modify colleague record',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Employee submits valid own correction request
    const corr = await executeRequestAttendanceCorrection(
      empAuth,
      {
        workDate: '2026-12-11',
        requestedCheckInTimeIst: '09:20',
        requestedCheckOutTimeIst: '18:30',
        requestedStatus: 'PRESENT',
        reason: 'Gate badge reader delay; arrived at 09:20 IST.',
      },
      h.deps
    );
    assert.equal(corr.status, 'PENDING');
    assert.equal(corr.originalSnapshot.attendanceStatus, 'LATE');
    assert.equal(corr.originalSnapshot.checkInAt, ci.record.checkInAt);

    // Duplicate pending request on same date is rejected
    await assert.rejects(
      () =>
        executeRequestAttendanceCorrection(
          empAuth,
          {
            workDate: '2026-12-11',
            requestedCheckInTimeIst: '09:15',
            requestedCheckOutTimeIst: '18:30',
            reason: 'Duplicate submission attempt',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );

    // Unauthorized reviewers denied: EMPLOYEE, PAYROLL_ADMIN, PAYROLL_REVIEWER, cross-tenant SUPER_ADMIN
    for (const deniedUid of ['uid-m-emp', 'uid-m-other', 'uid-m-pay', 'uid-m-rev', 'uid-a-super']) {
      await assert.rejects(
        () =>
          executeReviewAttendanceCorrection(
            authFor(h, deniedUid),
            { correctionId: corr.correctionId, decision: 'APPROVED', reviewReason: 'Unauthorized' },
            h.deps
          ),
        (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
      );
    }

    // Self-approval denied EVEN FOR SUPER_ADMIN
    await executeAttendanceCheckIn(superAuth, {}, h.deps);
    const superCorr = await executeRequestAttendanceCorrection(
      superAuth,
      {
        workDate: '2026-12-11',
        requestedCheckInTimeIst: '09:00',
        requestedCheckOutTimeIst: '18:00',
        reason: 'Super admin own timing adjustment',
      },
      h.deps
    );
    await assert.rejects(
      () =>
        executeReviewAttendanceCorrection(
          superAuth,
          {
            correctionId: superCorr.correctionId,
            decision: 'APPROVED',
            reviewReason: 'Self-approval attempt',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Authorized Manager (emp-5) approves direct report (emp-6)'s correction
    const approved = await executeReviewAttendanceCorrection(
      authFor(h, 'uid-m-mgr'),
      {
        correctionId: corr.correctionId,
        decision: 'APPROVED',
        reviewReason: 'Verified via Bengaluru office reception log',
      },
      h.deps
    );
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.reviewedByUid, 'uid-m-mgr');
    assert.equal(approved.reviewedByRole, 'MANAGER');
    assert.ok(approved.reviewedAt);
    assert.equal(approved.originalSnapshot.attendanceStatus, 'LATE');
    assert.equal(approved.appliedSnapshot?.attendanceStatus, 'PRESENT');
    assert.equal(approved.appliedSnapshot?.workedMinutes, 550);

    // Duplicate approval / re-decision on already-approved correction is rejected
    await assert.rejects(
      () =>
        executeReviewAttendanceCorrection(
          authFor(h, 'uid-m-hr'),
          { correctionId: corr.correctionId, decision: 'REJECTED', reviewReason: 'Late override' },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Unauthorized self-service modification of an already-approved attendance record is blocked
    await assert.rejects(
      () =>
        executeRequestAttendanceCorrection(
          empAuth,
          {
            workDate: '2026-12-11',
            requestedCheckInTimeIst: '08:30',
            requestedCheckOutTimeIst: '19:00',
            reason: 'Attempting to alter approved record',
          },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Verify audit trail recorded approval without leaking secrets
    const approvalAudit = h.auditEvents.find((e) => e.eventType === 'attendance.correction_approved');
    assert.ok(approvalAudit);
    assert.equal(approvalAudit.actor.uid, 'uid-m-mgr');
    assert.equal(approvalAudit.metadata.beforeStatus, 'LATE');
    assert.equal(approvalAudit.metadata.afterStatus, 'PRESENT');
  });

  it('5. Rejection preserves original attendance values & Manager cannot review non-report corrections', async () => {
    const h = createHarness('2026-12-11T05:00:00.000Z'); // 10:30 IST (LATE)
    const otherAuth = authFor(h, 'uid-m-other'); // emp-7 (NOT under manager emp-5)

    const ci = await executeAttendanceCheckIn(otherAuth, {}, h.deps);
    const corr = await executeRequestAttendanceCorrection(
      otherAuth,
      {
        workDate: '2026-12-11',
        requestedCheckInTimeIst: '09:00',
        requestedCheckOutTimeIst: '18:00',
        requestedStatus: 'PRESENT',
        reason: 'Missed early check-in punch.',
      },
      h.deps
    );

    // Manager emp-5 cannot review non-report emp-7
    await assert.rejects(
      () =>
        executeReviewAttendanceCorrection(
          authFor(h, 'uid-m-mgr'),
          { correctionId: corr.correctionId, decision: 'REJECTED', reviewReason: 'Not my report' },
          h.deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // HR_ADMIN rejects with mandatory reason -> original LATE status & checkInAt are restored intact
    const rejected = await executeReviewAttendanceCorrection(
      authFor(h, 'uid-m-hr'),
      {
        correctionId: corr.correctionId,
        decision: 'REJECTED',
        reviewReason: 'No supporting entry log found for 09:00 IST.',
      },
      h.deps
    );
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(rejected.appliedSnapshot, null);
    assert.equal(rejected.reviewedByUid, 'uid-m-hr');

    const restored = h.attendance.get(ci.record.attendanceId)!;
    assert.equal(restored.attendanceStatus, 'LATE');
    assert.equal(restored.checkInAt, ci.record.checkInAt);
    assert.equal(restored.checkOutAt, null);
    assert.equal(restored.latestCorrectionStatus, 'REJECTED');

    // Scoped correction listing: Payroll sees own only; HR sees tenant; Manager sees team + self
    const hrQueue = await executeListAttendanceCorrections(authFor(h, 'uid-m-hr'), {}, h.deps);
    assert.equal(hrQueue.scope, 'organization');
    assert.equal(hrQueue.corrections.length, 1);

    const mgrQueue = await executeListAttendanceCorrections(authFor(h, 'uid-m-mgr'), {}, h.deps);
    assert.equal(mgrQueue.scope, 'team');
    assert.equal(mgrQueue.corrections.length, 0);

    const payQueue = await executeListAttendanceCorrections(authFor(h, 'uid-m-pay'), {}, h.deps);
    assert.equal(payQueue.scope, 'self');
    assert.equal(payQueue.canReviewAny, false);
    assert.equal(payQueue.corrections.length, 0);
  });

  it('6. Server-side pagination, date range, and status filters work without leaking records', async () => {
    const h = createHarness('2026-12-10T04:00:00.000Z');
    await executeAttendanceCheckIn(authFor(h, 'uid-m-emp'), {}, h.deps); // 2026-12-10 PRESENT
    h.currentTime = new Date('2026-12-11T05:00:00.000Z');
    await executeAttendanceCheckIn(authFor(h, 'uid-m-emp'), {}, h.deps); // 2026-12-11 LATE
    h.currentTime = new Date('2026-12-12T04:00:00.000Z');
    await executeAttendanceCheckIn(authFor(h, 'uid-m-emp'), {}, h.deps); // 2026-12-12 PRESENT

    // Page 1 (limit 2) + Page 2 (cursor)
    const p1 = await executeListAttendanceRecords(
      authFor(h, 'uid-m-hr'),
      { pageSize: 2 },
      h.deps
    );
    assert.equal(p1.records.length, 2);
    assert.ok(p1.nextCursor);

    const p2 = await executeListAttendanceRecords(
      authFor(h, 'uid-m-hr'),
      { pageSize: 2, cursor: p1.nextCursor },
      h.deps
    );
    assert.equal(p2.records.length, 1);
    assert.equal(p2.nextCursor, null);

    // Status + date range filters
    const lateOnly = await executeListAttendanceRecords(
      authFor(h, 'uid-m-hr'),
      { status: 'LATE', fromDate: '2026-12-10', toDate: '2026-12-12' },
      h.deps
    );
    assert.equal(lateOnly.records.length, 1);
    assert.equal(lateOnly.records[0].workDate, '2026-12-11');

    // Corrections cursor pagination across > 300 records (no 300-record cap)
    // and attendance pagination across > 500 records (no 500-record cap)
    const largeAttendanceCount = 525;
    for (let i = 0; i < largeAttendanceCount; i++) {
      const dayOffset = Math.floor(i / 25);
      const day = String(1 + dayOffset).padStart(2, '0');
      const empId = `emp-bulk-${String(i).padStart(3, '0')}`;
      const workDate = `2026-11-${day}`;
      const attendanceId = `meridian-cloud__${empId}__${workDate}`;
      h.attendance.set(attendanceId, {
        attendanceId,
        tenantId: 'meridian-cloud',
        employeeId: empId,
        userUid: `uid-${empId}`,
        workDate,
        checkInAt: `${workDate}T04:00:00.000Z`,
        checkOutAt: `${workDate}T12:30:00.000Z`,
        workedMinutes: 510,
        attendanceStatus: 'PRESENT',
        checkInState: 'CHECKED_OUT',
        source: 'WEB_SELF_SERVICE',
        latestCorrectionId: null,
        latestCorrectionStatus: null,
        createdAt: `${workDate}T04:00:00.000Z`,
        updatedAt: `${workDate}T12:30:00.000Z`,
        createdByUid: `uid-${empId}`,
        updatedByUid: `uid-${empId}`,
      });
    }

    let collectedAttendance = 0;
    let attCursor: string | null | undefined = undefined;
    do {
      const res = await executeListAttendanceRecords(
        authFor(h, 'uid-m-hr'),
        { pageSize: 100, cursor: attCursor },
        h.deps
      );
      collectedAttendance += res.records.length;
      attCursor = res.nextCursor;
    } while (attCursor);
    assert.equal(collectedAttendance, largeAttendanceCount + 3);

    const largeCorrectionsCount = 320;
    for (let i = 0; i < largeCorrectionsCount; i++) {
      const correctionId = `corr_bulk_${String(i).padStart(3, '0')}`;
      const ts = new Date(Date.UTC(2026, 11, 1, 0, i, 0)).toISOString();
      h.corrections.set(correctionId, {
        correctionId,
        attendanceId: 'meridian-cloud__emp-5__2026-12-01',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-5',
        requesterUid: 'uid-m-emp',
        workDate: '2026-12-01',
        requestedCheckInAt: '2026-12-01T04:00:00.000Z',
        requestedCheckOutAt: '2026-12-01T13:00:00.000Z',
        requestedStatus: 'PRESENT',
        reason: `Bulk correction request #${i}`,
        status: 'PENDING',
        originalSnapshot: {
          checkInAt: null,
          checkOutAt: null,
          workedMinutes: 0,
          attendanceStatus: 'ABSENT',
          checkInState: 'NOT_CHECKED_IN',
        },
        appliedSnapshot: null,
        reviewedByUid: null,
        reviewedByRole: null,
        reviewedAt: null,
        reviewReason: null,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    let collectedCorrections = 0;
    let corrCursor: string | null | undefined = undefined;
    do {
      const res = await executeListAttendanceCorrections(
        authFor(h, 'uid-m-hr'),
        { pageSize: 100, cursor: corrCursor },
        h.deps
      );
      collectedCorrections += res.corrections.length;
      corrCursor = res.nextCursor;
    } while (corrCursor);
    assert.equal(collectedCorrections, largeCorrectionsCount);
  });

  it('7. Strictly isolates Demo Preview from Live attendance services with zero silent fallback', () => {
    const dataset = createInitialSeedData();
    const demoSuper = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'SUPER_ADMIN')!);
    const demoMgr = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'MANAGER')!);
    const demoEmp = buildDemoRbacPrincipal(PERSONAS.find((p) => p.role === 'EMPLOYEE')!);

    // Demo principal rejected by Live scope resolver
    assert.equal(resolveLiveAttendanceScope(demoSuper), 'none');

    // Live principal rejected by Demo Preview scope resolver & dataset filter
    const liveSuper = {
      uid: 'uid-m-super',
      email: 'super@meridiancloud.in',
      emailVerified: true,
      tenantId: 'meridian-cloud',
      employeeId: 'emp-1',
      role: 'SUPER_ADMIN' as const,
      status: 'ACTIVE' as const,
      sessionMode: 'live' as const,
    };
    assert.equal(resolveDemoAttendanceScope(liveSuper), 'none');
    assert.deepEqual(
      scopeDemoAttendanceForPrincipal(liveSuper, dataset.attendance, dataset.employees),
      []
    );

    // Demo scoping enforces tenant isolation, team scope, and employee self scope
    const superDemoLogs = scopeDemoAttendanceForPrincipal(
      demoSuper,
      dataset.attendance,
      dataset.employees
    );
    assert.ok(superDemoLogs.length > 0);
    assert.ok(superDemoLogs.every((a) => a.tenantId === 'meridian-cloud'));

    const mgrDemoLogs = scopeDemoAttendanceForPrincipal(
      demoMgr,
      dataset.attendance,
      dataset.employees
    );
    assert.ok(mgrDemoLogs.length > 0 && mgrDemoLogs.length < superDemoLogs.length);
    assert.ok(mgrDemoLogs.every((a) => a.tenantId === 'meridian-cloud'));

    const empDemoLogs = scopeDemoAttendanceForPrincipal(
      demoEmp,
      dataset.attendance,
      dataset.employees
    );
    assert.ok(empDemoLogs.length > 0);
    assert.ok(empDemoLogs.every((a) => a.employeeId === 'emp-6'));

    // All 7 roles resolve valid Live scopes when authenticated as Live principals
    for (const role of SUPPORTED_ROLES) {
      const s = resolveLiveAttendanceScope({ ...liveSuper, role });
      assert.notEqual(s, 'none');
    }

    // Unavailable Cloud Functions error is classified honestly (never silently falls back)
    const classified = classifyAttendanceCallableError(
      { code: 'functions/not-found', message: 'Not Found' },
      'listAttendanceRecords'
    );
    assert.equal(classified.unavailable, true);
    assert.match(classified.message, /not yet deployed or reachable/i);
  });
});
