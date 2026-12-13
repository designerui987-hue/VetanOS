import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPLOYMENT_STATUSES as BACKEND_STATUSES,
  EMPLOYMENT_TYPES as BACKEND_TYPES,
} from '../functions/src/employee/types';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  type EmployeeDirectoryDto,
  filterAndSortEmployees,
  formatEmployeeMasterError,
} from '../src/services/employeeMasterService';
import { resolveInitialDatasetForMode, shouldPersistDemoStorage } from '../src/state/useHrmsStore';

const SAMPLE_EMPLOYEES: readonly EmployeeDirectoryDto[] = [
  {
    id: 'tenant-a__EMP-102',
    tenantId: 'tenant-a',
    employeeId: 'EMP-102',
    firstName: 'Meera',
    lastName: 'Nair',
    displayName: 'Meera Nair',
    workEmail: 'meera.nair@techtammina.com',
    department: 'Product',
    designation: 'Product Manager',
    managerId: 'EMP-001',
    joiningDate: '2026-03-15',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
    userUid: 'uid-meera',
    createdAt: '2026-03-15T00:00:00.000Z',
    updatedAt: '2026-03-15T00:00:00.000Z',
  },
  {
    id: 'tenant-a__EMP-101',
    tenantId: 'tenant-a',
    employeeId: 'EMP-101',
    firstName: 'Aarav',
    lastName: 'Sharma',
    displayName: 'Aarav Sharma',
    workEmail: 'aarav.sharma@techtammina.com',
    department: 'Engineering',
    designation: 'Staff Engineer',
    managerId: 'EMP-001',
    joiningDate: '2026-04-01',
    employmentType: 'FULL_TIME',
    employmentStatus: 'PROBATION',
    workLocation: 'Hyderabad',
    userUid: null,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  },
];

describe('TASK 06.2 — Live Employee Management Frontend Integration', () => {
  it('keeps frontend EMPLOYMENT_TYPES and EMPLOYMENT_STATUSES aligned with backend canonical types', () => {
    assert.deepEqual(EMPLOYMENT_TYPES, BACKEND_TYPES);
    assert.deepEqual(EMPLOYMENT_STATUSES, BACKEND_STATUSES);
  });

  it('filters by search query, department, employment status, and sorts deterministically', () => {
    const byDept = filterAndSortEmployees(SAMPLE_EMPLOYEES, { department: 'Engineering' });
    assert.equal(byDept.length, 1);
    assert.equal(byDept[0].employeeId, 'EMP-101');

    const byStatus = filterAndSortEmployees(SAMPLE_EMPLOYEES, { employmentStatus: 'ACTIVE' });
    assert.equal(byStatus.length, 1);
    assert.equal(byStatus[0].employeeId, 'EMP-102');

    const byQuery = filterAndSortEmployees(SAMPLE_EMPLOYEES, { query: 'staff' });
    assert.equal(byQuery.length, 1);
    assert.equal(byQuery[0].displayName, 'Aarav Sharma');

    const sortedDesc = filterAndSortEmployees(SAMPLE_EMPLOYEES, { sortBy: 'name_desc' });
    assert.deepEqual(
      sortedDesc.map((e) => e.employeeId),
      ['EMP-102', 'EMP-101']
    );

    const sortedJoin = filterAndSortEmployees(SAMPLE_EMPLOYEES, { sortBy: 'joining_desc' });
    assert.deepEqual(
      sortedJoin.map((e) => e.employeeId),
      ['EMP-101', 'EMP-102']
    );
  });

  it('formats Cloud Functions errors cleanly and preserves Live/Demo isolation', () => {
    assert.ok(
      formatEmployeeMasterError({ code: 'functions/already-exists' }).includes('already exists')
    );
    assert.ok(
      formatEmployeeMasterError({ code: 'functions/permission-denied' }).includes('permission')
    );
    assert.ok(
      formatEmployeeMasterError({ code: 'functions/unauthenticated' }).includes('expired')
    );

    const liveData = resolveInitialDatasetForMode('live');
    assert.equal(liveData.employees.length, 0);
    assert.equal(shouldPersistDemoStorage('live'), false);
  });
});
