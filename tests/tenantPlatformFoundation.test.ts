import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AttendanceCoreDependencies,
  executeAttendanceCheckIn,
  executeListAttendanceRecords,
} from '../functions/src/attendance/attendanceCore';
import { AttendanceRecordDoc } from '../functions/src/attendance/types';
import {
  ProvisioningDependencies,
  ProvisioningError,
  StoredUserProfileRecord,
  executeProvisionEmployeeAccount,
} from '../functions/src/provisioningCore';
import { AuditEventRecord, SUPPORTED_ROLES } from '../functions/src/rbac';
import {
  PlatformCallerAuthContext,
  TenantCoreDependencies,
  executeAssignPlatformAdmin,
  executeCreateTenant,
  executeListTenantsMetadata,
  executeUpdateTenantStatus,
} from '../functions/src/tenant/tenantCore';
import {
  PLATFORM_ROLES,
  PlatformAdminRecord,
  TenantRecord,
} from '../functions/src/tenant/types';

function createTenantHarness() {
  const tenants = new Map<string, TenantRecord>();
  const platformAdmins = new Map<string, PlatformAdminRecord>();
  const users = new Map<string, StoredUserProfileRecord>();
  const attendance = new Map<string, AttendanceRecordDoc>();
  const auditLogs: AuditEventRecord[] = [];
  let seq = 0;

  platformAdmins.set('plat-super-1', {
    uid: 'plat-super-1',
    email: 'platform.super@vetanos.io',
    displayName: 'Platform Super Admin',
    platformRole: 'PLATFORM_SUPER_ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'bootstrap',
    updatedByUid: 'bootstrap',
  });

  platformAdmins.set('plat-support-1', {
    uid: 'plat-support-1',
    email: 'platform.support@vetanos.io',
    displayName: 'Platform Support',
    platformRole: 'PLATFORM_SUPPORT',
    status: 'ACTIVE',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'plat-super-1',
    updatedByUid: 'plat-super-1',
  });

  users.set('tenant-super-1', {
    uid: 'tenant-super-1',
    email: 'owner@meridiancloud.in',
    displayName: 'Meridian Owner',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-1',
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
  });

  users.set('tenant-hr-1', {
    uid: 'tenant-hr-1',
    email: 'hr@meridiancloud.in',
    displayName: 'Meridian HR',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-2',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
  });

  users.set('tenant-emp-1', {
    uid: 'tenant-emp-1',
    email: 'emp@meridiancloud.in',
    displayName: 'Meridian Employee',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-3',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
  });

  const tenantDeps: TenantCoreDependencies = {
    getPlatformAdmin: async (uid) => platformAdmins.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    listTenants: async (limit) => Array.from(tenants.values()).slice(0, limit),
    now: () => new Date('2026-12-12T08:00:00.000Z'),
    runTenantTransaction: async (fn) =>
      fn({
        getTenant: async (tenantId) => tenants.get(tenantId) ?? null,
        setTenant: async (tenant) => {
          tenants.set(tenant.tenantId, tenant);
        },
        getPlatformAdmin: async (uid) => platformAdmins.get(uid) ?? null,
        setPlatformAdmin: async (admin) => {
          platformAdmins.set(admin.uid, admin);
        },
        writeAuditEvent: async (event) => {
          auditLogs.push(event);
        },
      }),
  };

  const provisioningDeps: ProvisioningDependencies = {
    getCallerProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    createAuthUser: async ({ email }) => ({ uid: `auth-${++seq}-${email}` }),
    deleteAuthUser: async () => {},
    writeUserProfile: async (profile) => {
      users.set(profile.uid, profile);
    },
    generateInitialPassword: () => 'Vetan@Secure123',
    onAuditEvent: async (event) => {
      auditLogs.push(event);
    },
  };

  const attendanceDeps: AttendanceCoreDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    getDirectReportEmployeeIds: async () => [],
    runTransaction: async (fn) =>
      fn({
        getAttendanceRecord: async (id) => attendance.get(id) ?? null,
        setAttendanceRecord: async (rec) => {
          attendance.set(rec.attendanceId, rec);
        },
        getCorrection: async () => null,
        setCorrection: async () => {},
        writeAuditEvent: async (event) => {
          auditLogs.push(event);
        },
      }),
    queryAttendanceRecords: async ({ tenantId, limit }) => ({
      records: Array.from(attendance.values())
        .filter((r) => r.tenantId === tenantId)
        .slice(0, limit),
      nextCursor: null,
    }),
    queryCorrections: async () => ({ corrections: [], nextCursor: null }),
    now: () => new Date('2026-12-12T04:00:00.000Z'),
  };

  return {
    tenants,
    platformAdmins,
    users,
    attendance,
    auditLogs,
    tenantDeps,
    provisioningDeps,
    attendanceDeps,
  };
}

function platAuth(uid: string, email: string, emailVerified = true): PlatformCallerAuthContext {
  return { uid, email, emailVerified };
}

describe('VetanOS TASK 05.1 — Tenant Foundation & Platform Boundary', () => {
  it('1. Keeps platform roles strictly separate from tenant SUPPORTED_ROLES', () => {
    for (const role of PLATFORM_ROLES) {
      assert.equal((SUPPORTED_ROLES as readonly string[]).includes(role), false);
    }
    assert.equal((PLATFORM_ROLES as readonly string[]).includes('SUPER_ADMIN'), false);
  });

  it('2. Denies unauthenticated callers and tenant SUPER_ADMIN / HR_ADMIN from platform operations', async () => {
    const h = createTenantHarness();

    await assert.rejects(
      () =>
        executeCreateTenant(
          null,
          { tenantId: 'tech-tammina', name: 'Tech Tammina' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'unauthenticated'
    );

    // Tenant SUPER_ADMIN cannot create tenants or grant platform privileges
    await assert.rejects(
      () =>
        executeCreateTenant(
          platAuth('tenant-super-1', 'owner@meridiancloud.in'),
          { tenantId: 'tech-tammina', name: 'Tech Tammina' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          platAuth('tenant-super-1', 'owner@meridiancloud.in'),
          {
            targetUid: 'new-plat-1',
            email: 'new@vetanos.io',
            displayName: 'New Platform',
            platformRole: 'PLATFORM_SUPER_ADMIN',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Ordinary tenant HR_ADMIN cannot assign platform roles
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          platAuth('tenant-hr-1', 'hr@meridiancloud.in'),
          {
            targetUid: 'new-plat-1',
            email: 'new@vetanos.io',
            displayName: 'New Platform',
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('3. Enforces PLATFORM_SUPPORT read-only metadata restriction', async () => {
    const h = createTenantHarness();
    await executeCreateTenant(
      platAuth('plat-super-1', 'platform.super@vetanos.io'),
      { tenantId: 'tech-tammina', name: 'Tech Tammina', initialStatus: 'ACTIVE' },
      h.tenantDeps
    );

    const list = await executeListTenantsMetadata(
      platAuth('plat-support-1', 'platform.support@vetanos.io'),
      h.tenantDeps
    );
    assert.equal(list.length, 1);
    assert.equal(list[0].tenantId, 'tech-tammina');

    // PLATFORM_SUPPORT cannot create tenants, change tenant status, or assign platform admins
    await assert.rejects(
      () =>
        executeCreateTenant(
          platAuth('plat-support-1', 'platform.support@vetanos.io'),
          { tenantId: 'acme-corp', name: 'Acme Corp' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeUpdateTenantStatus(
          platAuth('plat-support-1', 'platform.support@vetanos.io'),
          { tenantId: 'tech-tammina', nextStatus: 'SUSPENDED', reason: 'Support test' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          platAuth('plat-support-1', 'platform.support@vetanos.io'),
          {
            targetUid: 'plat-support-1',
            email: 'platform.support@vetanos.io',
            displayName: 'Self Escalate',
            platformRole: 'PLATFORM_SUPER_ADMIN',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('4. Validates tenantId format, reserved names, uniqueness, and lifecycle transitions with audit events', async () => {
    const h = createTenantHarness();
    const superAuth = platAuth('plat-super-1', 'platform.super@vetanos.io');

    await assert.rejects(
      () => executeCreateTenant(superAuth, { tenantId: 'platform', name: 'Bad' }, h.tenantDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    await assert.rejects(
      () => executeCreateTenant(superAuth, { tenantId: 'a', name: 'Short' }, h.tenantDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    const created = await executeCreateTenant(
      superAuth,
      { tenantId: 'meridian-cloud', name: 'Meridian Cloud', initialStatus: 'PENDING' },
      h.tenantDeps
    );
    assert.equal(created.status, 'PENDING');

    // Duplicate tenantId rejected
    await assert.rejects(
      () =>
        executeCreateTenant(
          superAuth,
          { tenantId: 'meridian-cloud', name: 'Duplicate' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );

    // PENDING -> TRIAL -> ACTIVE -> SUSPENDED -> ACTIVE -> CANCELLED
    const trial = await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'TRIAL' },
      h.tenantDeps
    );
    assert.equal(trial.status, 'TRIAL');

    const active = await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'ACTIVE' },
      h.tenantDeps
    );
    assert.equal(active.status, 'ACTIVE');

    const suspended = await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'SUSPENDED', reason: 'Billing hold' },
      h.tenantDeps
    );
    assert.equal(suspended.status, 'SUSPENDED');

    const reactivated = await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'ACTIVE', reason: 'Payment cleared' },
      h.tenantDeps
    );
    assert.equal(reactivated.status, 'ACTIVE');

    const cancelled = await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'CANCELLED', reason: 'Offboarded' },
      h.tenantDeps
    );
    assert.equal(cancelled.status, 'CANCELLED');

    // Terminal CANCELLED cannot reopen
    await assert.rejects(
      () =>
        executeUpdateTenantStatus(
          superAuth,
          { tenantId: 'meridian-cloud', nextStatus: 'ACTIVE' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    assert.equal(h.auditLogs.filter((e) => e.eventType === 'tenant.created').length, 1);
    assert.equal(h.auditLogs.filter((e) => e.eventType === 'tenant.status_changed').length, 5);
  });

  it('5. Blocks Live provisioning and attendance for missing, PENDING, SUSPENDED, and CANCELLED tenants, and blocks cross-tenant access', async () => {
    const h = createTenantHarness();
    const superAuth = platAuth('plat-super-1', 'platform.super@vetanos.io');
    const tenantHrAuth = {
      uid: 'tenant-hr-1',
      email: 'hr@meridiancloud.in',
      emailVerified: true,
    };
    const tenantEmpAuth = {
      uid: 'tenant-emp-1',
      email: 'emp@meridiancloud.in',
      emailVerified: true,
    };

    // Missing tenant record -> blocked
    await assert.rejects(
      () => executeAttendanceCheckIn(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // PENDING tenant -> blocked
    await executeCreateTenant(
      superAuth,
      { tenantId: 'meridian-cloud', name: 'Meridian Cloud', initialStatus: 'PENDING' },
      h.tenantDeps
    );
    await assert.rejects(
      () => executeListAttendanceRecords(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // ACTIVE tenant -> allowed
    await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'ACTIVE' },
      h.tenantDeps
    );
    const punch = await executeAttendanceCheckIn(tenantEmpAuth, {}, h.attendanceDeps);
    assert.equal(punch.record.tenantId, 'meridian-cloud');

    // Cross-tenant provisioning attempt by tenant SUPER_ADMIN -> denied
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(
          { uid: 'tenant-super-1', email: 'owner@meridiancloud.in', emailVerified: true },
          {
            email: 'intruder@apexfintech.in',
            displayName: 'Intruder',
            employeeId: 'emp-999',
            role: 'EMPLOYEE',
            tenantId: 'apex-fintech',
          },
          h.provisioningDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // SUSPENDED tenant -> blocked
    await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'SUSPENDED', reason: 'Compliance hold' },
      h.tenantDeps
    );
    await assert.rejects(
      () => executeListAttendanceRecords(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(
          tenantHrAuth,
          {
            email: 'newbie@meridiancloud.in',
            displayName: 'Newbie',
            employeeId: 'emp-4',
            role: 'EMPLOYEE',
            tenantId: 'meridian-cloud',
          },
          h.provisioningDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // CANCELLED tenant -> blocked
    await executeUpdateTenantStatus(
      superAuth,
      { tenantId: 'meridian-cloud', nextStatus: 'CANCELLED', reason: 'Contract ended' },
      h.tenantDeps
    );
    await assert.rejects(
      () => executeListAttendanceRecords(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
  });

  it('6. Allows PLATFORM_SUPER_ADMIN to assign platform admin and prevents self-demotion', async () => {
    const h = createTenantHarness();
    const superAuth = platAuth('plat-super-1', 'platform.super@vetanos.io');

    const assigned = await executeAssignPlatformAdmin(
      superAuth,
      {
        targetUid: 'plat-support-2',
        email: 'support2@vetanos.io',
        displayName: 'Support Two',
        platformRole: 'PLATFORM_SUPPORT',
      },
      h.tenantDeps
    );
    assert.equal(assigned.platformRole, 'PLATFORM_SUPPORT');
    assert.equal(assigned.status, 'ACTIVE');
    assert.ok(h.auditLogs.some((e) => e.eventType === 'platform_admin.assigned'));

    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          {
            targetUid: 'plat-super-1',
            email: 'platform.super@vetanos.io',
            displayName: 'Platform Super Admin',
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });
});
