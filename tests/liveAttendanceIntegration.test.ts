import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AttendanceRecordDoc } from '../functions/src/attendance/types';
import {
  type EmployeeMetaSummary,
  filterAndSortLiveAttendance,
  formatMinutesAsHours,
  formatUtcIsoToIstTime,
  generateClientIdempotencyKey,
} from '../src/services/attendanceService';
import { resolveInitialDatasetForMode, shouldPersistDemoStorage } from '../src/state/useHrmsStore';

const SAMPLE_RECORDS: readonly AttendanceRecordDoc[] = [
  {
    attendanceId: 'tenant-a__EMP-101__2026-04-09',
    tenantId: 'tenant-a',
    employeeId: 'EMP-101',
    userUid: 'uid-101',
    workDate: '2026-04-09',
    checkInAt: '2026-04-09T04:00:00.000Z',
    checkOutAt: '2026-04-09T13:00:00.000Z',
    workedMinutes: 540,
    attendanceStatus: 'PRESENT',
    checkInState: 'CHECKED_OUT',
    source: 'WEB_SELF_SERVICE',
    latestCorrectionId: null,
    latestCorrectionStatus: null,
    createdAt: '2026-04-09T04:00:00.000Z',
    updatedAt: '2026-04-09T13:00:00.000Z',
    createdByUid: 'uid-101',
    updatedByUid: 'uid-101',
  },
  {
    attendanceId: 'tenant-a__EMP-102__2026-04-10',
    tenantId: 'tenant-a',
    employeeId: 'EMP-102',
    userUid: 'uid-102',
    workDate: '2026-04-10',
    checkInAt: '2026-04-10T04:30:00.000Z',
    checkOutAt: null,
    workedMinutes: 0,
    attendanceStatus: 'LATE',
    checkInState: 'CHECKED_IN',
    source: 'WEB_SELF_SERVICE',
    latestCorrectionId: null,
    latestCorrectionStatus: null,
    createdAt: '2026-04-10T04:30:00.000Z',
    updatedAt: '2026-04-10T04:30:00.000Z',
    createdByUid: 'uid-102',
    updatedByUid: 'uid-102',
  },
];

describe('TASK 06.3 — Live Attendance Integration Helpers', () => {
  it('enriches and filters Live attendance by employee name/ID and department with deterministic workDate sort', () => {
    const meta = new Map<string, EmployeeMetaSummary>([
      ['EMP-101', { displayName: 'Aarav Sharma', department: 'Engineering' }],
      ['EMP-102', { displayName: 'Meera Nair', department: 'Product' }],
    ]);

    const sorted = filterAndSortLiveAttendance(SAMPLE_RECORDS, meta, {});
    assert.deepEqual(
      sorted.map((r) => r.employeeId),
      ['EMP-102', 'EMP-101']
    );

    const byDept = filterAndSortLiveAttendance(SAMPLE_RECORDS, meta, { department: 'Product' });
    assert.equal(byDept.length, 1);
    assert.equal(byDept[0].employeeId, 'EMP-102');

    const byName = filterAndSortLiveAttendance(SAMPLE_RECORDS, meta, { query: 'aarav' });
    assert.equal(byName.length, 1);
    assert.equal(byName[0].employeeId, 'EMP-101');
  });

  it('formats IST times, worked minutes, and idempotency keys accurately and isolates Live/Demo state', () => {
    assert.equal(formatMinutesAsHours(540), '9.0h');
    assert.ok(formatUtcIsoToIstTime('2026-04-09T04:00:00.000Z')?.includes('09:30'));
    assert.ok(generateClientIdempotencyKey('ci', '2026-04-10').startsWith('ci_20260410_'));

    const liveData = resolveInitialDatasetForMode('live');
    assert.equal(liveData.attendance.length, 0);
    assert.equal(shouldPersistDemoStorage('live'), false);
  });
});
