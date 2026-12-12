import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type AuditCoreDependencies,
  type StoredAuditLogRecord,
  executeGetAuditLogDetails,
  executeListAuditLogs,
} from '../functions/src/audit/auditCore';
import {
  ProvisioningError,
  type StoredUserProfileRecord,
} from '../functions/src/provisioningCore';
import type { TenantRecord } from '../functions/src/tenant/types';

function createAuditHarness() {
  const tenants = new Map<string, TenantRecord>([
    [
      'tenant-a',
      {
        tenantId: 'tenant-a',
        name: 'Tech Tammina',
        status: 'ACTIVE',
        planCode: 'ENTERPRISE',
        primaryDomain: 'techtammina.com',
        ownerUid: 'uid-owner-a',
        statusReason: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        createdByUid: 'uid-platform',
        updatedByUid: 'uid-platform',
      },
    ],
    [
      'tenant-b',
      {
        tenantId: 'tenant-b',
        name: 'Apex Global',
        status: 'ACTIVE',
        planCode: 'STANDARD',
        primaryDomain: 'apexglobal.com',
        ownerUid: 'uid-owner-b',
        statusReason: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        createdByUid: 'uid-platform',
        updatedByUid: 'uid-platform',
      },
    ],
  ]);

  const users = new Map<string, StoredUserProfileRecord>([
    [
      'uid-owner-a',
      {
        uid: 'uid-owner-a',
        email: 'owner@techtammina.com',
        displayName: 'Vikram Owner',
        role: 'TENANT_OWNER',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-001',
      },
    ],
    [
      'uid-ta-a',
      {
        uid: 'uid-ta-a',
        email: 'ta@techtammina.com',
        displayName: 'Aditi TA',
        role: 'TENANT_ADMIN',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-002',
      },
    ],
    [
      'uid-hr-a',
      {
        uid: 'uid-hr-a',
        email: 'hr@techtammina.com',
        displayName: 'Priya HR',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-003',
      },
    ],
    [
      'uid-hrexec-a',
      {
        uid: 'uid-hrexec-a',
        email: 'hrexec@techtammina.com',
        displayName: 'Neha Exec',
        role: 'HR_EXECUTIVE',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-004',
      },
    ],
    [
      'uid-owner-b',
      {
        uid: 'uid-owner-b',
        email: 'owner@apexglobal.com',
        displayName: 'Apex Owner',
        role: 'TENANT_OWNER',
        status: 'ACTIVE',
        tenantId: 'tenant-b',
        employeeId: 'APX-001',
      },
    ],
  ]);

  const auditRecords: StoredAuditLogRecord[] = [
    {
      eventId: 'evt-3',
      eventType: 'employee.created',
      outcome: 'SUCCESS',
      occurredAtIso: '2026-04-10T12:00:00.000Z',
      tenantId: 'tenant-a',
      actor: { uid: 'uid-hr-a', role: 'HR_ADMIN', tenantId: 'tenant-a', employeeId: 'EMP-003' },
      target: {
        resourceType: 'employee',
        resourceId: 'tenant-a__EMP-101',
        tenantId: 'tenant-a',
        employeeId: 'EMP-101',
      },
      metadata: {
        department: 'Engineering',
        // Simulated legacy/dirty keys to verify read-time sanitization
        password: 'should-be-stripped',
        token: 'secret-token',
      } as Record<string, string | number | boolean | null>,
    },
    {
      eventId: 'evt-2',
      eventType: 'user.provisioned',
      outcome: 'SUCCESS',
      occurredAtIso: '2026-04-10T11:00:00.000Z',
      tenantId: 'tenant-a',
      actor: { uid: 'uid-ta-a', role: 'TENANT_ADMIN', tenantId: 'tenant-a', employeeId: 'EMP-002' },
      target: { resourceType: 'user', resourceId: 'uid-emp-1', tenantId: 'tenant-a', employeeId: 'EMP-010' },
      metadata: { role: 'HR_EXECUTIVE' },
    },
    {
      eventId: 'evt-1',
      eventType: 'attendance.checked_in',
      outcome: 'SUCCESS',
      occurredAtIso: '2026-04-10T09:00:00.000Z',
      tenantId: 'tenant-a',
      actor: { uid: 'uid-emp-1', role: 'EMPLOYEE', tenantId: 'tenant-a', employeeId: 'EMP-010' },
      target: { resourceType: 'attendance_record', resourceId: 'att-1', tenantId: 'tenant-a', employeeId: 'EMP-010' },
      metadata: { workDate: '2026-04-10' },
    },
    {
      eventId: 'evt-b-1',
      eventType: 'employee.created',
      outcome: 'SUCCESS',
      occurredAtIso: '2026-04-10T12:30:00.000Z',
      tenantId: 'tenant-b',
      actor: { uid: 'uid-owner-b', role: 'TENANT_OWNER', tenantId: 'tenant-b', employeeId: 'APX-001' },
      target: { resourceType: 'employee', resourceId: 'tenant-b__APX-002', tenantId: 'tenant-b', employeeId: 'APX-002' },
      metadata: { department: 'Sales' },
    },
    {
      eventId: 'evt-platform-1',
      eventType: 'tenant.created',
      outcome: 'SUCCESS',
      occurredAtIso: '2026-04-10T08:00:00.000Z',
      tenantId: '__platform__',
      actor: { uid: 'uid-platform', role: 'PLATFORM_SUPER_ADMIN', tenantId: '__platform__' },
      target: { resourceType: 'tenant', resourceId: 'tenant-a', tenantId: 'tenant-a' },
      metadata: { planCode: 'ENTERPRISE' },
    },
  ];

  const deps: AuditCoreDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    queryAuditLogs: async ({
      tenantId,
      eventType,
      outcome,
      actorUid,
      targetResourceType,
      targetResourceId,
      fromIso,
      toIso,
      limit,
      cursor,
    }) => {
      const sorted = auditRecords
        .filter((r) => {
          if (r.tenantId !== tenantId) return false;
          if (eventType && r.eventType !== eventType) return false;
          if (outcome && r.outcome !== outcome) return false;
          if (actorUid && r.actor.uid !== actorUid) return false;
          if (targetResourceType && r.target.resourceType !== targetResourceType) return false;
          if (targetResourceId && r.target.resourceId !== targetResourceId) return false;
          if (fromIso && r.occurredAtIso < fromIso) return false;
          if (toIso && r.occurredAtIso > toIso) return false;
          return true;
        })
        .sort((a, b) => {
          const cmp = b.occurredAtIso.localeCompare(a.occurredAtIso);
          return cmp !== 0 ? cmp : a.eventId.localeCompare(b.eventId);
        });

      let remaining = sorted;
      if (cursor) {
        const cursorRecord = auditRecords.find((r) => r.eventId === cursor);
        if (!cursorRecord || cursorRecord.tenantId !== tenantId) {
          throw new ProvisioningError('invalid-argument', 'Invalid pagination cursor.');
        }
        const idx = remaining.findIndex((r) => r.eventId === cursor);
        if (idx >= 0) remaining = remaining.slice(idx + 1);
      }

      const page = remaining.slice(0, limit);
      const nextCursor =
        remaining.length > limit && page.length > 0 ? page[page.length - 1].eventId : null;
      return { records: page, nextCursor };
    },
    getAuditLogById: async (eventId) =>
      auditRecords.find((r) => r.eventId === eventId) ?? null,
  };

  return { deps };
}

describe('TASK 05.4 — Audit Log Viewer', () => {
  it('allows TENANT_OWNER and TENANT_ADMIN to list paginated tenant audit logs with read-time redaction', async () => {
    const { deps } = createAuditHarness();

    const page1 = await executeListAuditLogs(
      { uid: 'uid-owner-a', email: 'owner@techtammina.com', emailVerified: true },
      { pageSize: 2 },
      deps
    );
    assert.equal(page1.events.length, 2);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.events[0].eventId, 'evt-3');
    // Sensitive keys stripped on read
    assert.equal('password' in page1.events[0].metadata, false);
    assert.equal('token' in page1.events[0].metadata, false);
    assert.equal(page1.events[0].metadata.department, 'Engineering');

    const page2 = await executeListAuditLogs(
      { uid: 'uid-ta-a', email: 'ta@techtammina.com', emailVerified: true },
      { pageSize: 2, cursor: page1.nextCursor },
      deps
    );
    assert.equal(page2.events.length, 1);
    assert.equal(page2.hasMore, false);
    assert.equal(page2.events[0].eventId, 'evt-1');
  });

  it('denies HR_ADMIN, HR_EXECUTIVE, unauthenticated, and cross-tenant callers', async () => {
    const { deps } = createAuditHarness();

    for (const caller of [
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { uid: 'uid-hrexec-a', email: 'hrexec@techtammina.com', emailVerified: true },
    ]) {
      await assert.rejects(
        executeListAuditLogs(caller, {}, deps),
        (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
      );
    }

    await assert.rejects(
      executeListAuditLogs(null, {}, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'unauthenticated'
    );

    await assert.rejects(
      executeListAuditLogs(
        { uid: 'uid-owner-a', email: 'owner@techtammina.com', emailVerified: true },
        { tenantId: 'tenant-b' },
        deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('blocks cross-tenant and platform audit log detail access and invalid cursors', async () => {
    const { deps } = createAuditHarness();
    const ownerCaller = { uid: 'uid-owner-a', email: 'owner@techtammina.com', emailVerified: true };

    const detail = await executeGetAuditLogDetails(ownerCaller, { eventId: 'evt-2' }, deps);
    assert.equal(detail.eventId, 'evt-2');
    assert.equal(detail.actorUid, 'uid-ta-a');

    // Cross-tenant record returns not-found
    await assert.rejects(
      executeGetAuditLogDetails(ownerCaller, { eventId: 'evt-b-1' }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'not-found'
    );

    // __platform__ record returns not-found
    await assert.rejects(
      executeGetAuditLogDetails(ownerCaller, { eventId: 'evt-platform-1' }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'not-found'
    );

    // Cross-tenant cursor rejected
    await assert.rejects(
      executeListAuditLogs(ownerCaller, { cursor: 'evt-b-1' }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );
  });

  it('supports date range + single equality filter and rejects multi-equality filters', async () => {
    const { deps } = createAuditHarness();
    const ownerCaller = { uid: 'uid-owner-a', email: 'owner@techtammina.com', emailVerified: true };

    const filtered = await executeListAuditLogs(
      ownerCaller,
      {
        eventType: 'user.provisioned',
        fromIso: '2026-04-10T10:00:00.000Z',
        toIso: '2026-04-10T11:30:00.000Z',
      },
      deps
    );
    assert.equal(filtered.events.length, 1);
    assert.equal(filtered.events[0].eventId, 'evt-2');

    await assert.rejects(
      executeListAuditLogs(
        ownerCaller,
        { eventType: 'user.provisioned', outcome: 'SUCCESS' },
        deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );
  });
});
