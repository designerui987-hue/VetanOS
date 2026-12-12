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
import { AttendanceRecordDoc } from '../functions/src/attendance/types';
import {
  AccountStatusDependencies,
  ProvisioningDependencies,
  ProvisioningError,
  StoredUserProfileRecord,
  executeProvisionEmployeeAccount,
  executeUpdateEmployeeAccountStatus,
} from '../functions/src/provisioningCore';
import { AuditEventRecord, SUPPORTED_ROLES } from '../functions/src/rbac';
import {
  PLATFORM_ROLE_PERMISSIONS,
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
  PlatformTargetAuthUser,
  TenantRecord,
} from '../functions/src/tenant/types';

function createTenantHarness() {
  const tenants = new Map<string, TenantRecord>();
  const platformAdmins = new Map<string, PlatformAdminRecord>();
  const authUsers = new Map<string, PlatformTargetAuthUser>();
  const users = new Map<string, StoredUserProfileRecord>();
  const attendance = new Map<string, AttendanceRecordDoc>();
  const auditLogs: AuditEventRecord[] = [];
  let seq = 0;

  // Serialized transaction queue simulating Firestore's atomic transaction guarantee
  let txChain = Promise.resolve();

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

  platformAdmins.set('plat-inactive-1', {
    uid: 'plat-inactive-1',
    email: 'inactive.plat@vetanos.io',
    displayName: 'Inactive Platform',
    platformRole: 'PLATFORM_SUPER_ADMIN',
    status: 'INACTIVE',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'plat-super-1',
    updatedByUid: 'plat-super-1',
  });

  platformAdmins.set('plat-suspended-1', {
    uid: 'plat-suspended-1',
    email: 'suspended.plat@vetanos.io',
    displayName: 'Suspended Platform',
    platformRole: 'PLATFORM_SUPPORT',
    status: 'SUSPENDED',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdByUid: 'plat-super-1',
    updatedByUid: 'plat-super-1',
  });

  authUsers.set('plat-support-2', {
    uid: 'plat-support-2',
    email: 'support2@vetanos.io',
    emailVerified: true,
    disabled: false,
    displayName: 'Verified Auth Support Two',
  });

  authUsers.set('plat-unverified', {
    uid: 'plat-unverified',
    email: 'unverified@vetanos.io',
    emailVerified: false,
    disabled: false,
    displayName: 'Unverified User',
  });

  authUsers.set('plat-disabled', {
    uid: 'plat-disabled',
    email: 'disabled@vetanos.io',
    emailVerified: true,
    disabled: true,
    displayName: 'Disabled User',
  });

  authUsers.set('plat-uid-mismatch', {
    uid: 'some-other-uid',
    email: 'mismatch@vetanos.io',
    emailVerified: true,
    disabled: false,
    displayName: 'Mismatch User',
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
    getAuthUserByUid: async (uid) => authUsers.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    listTenants: async ({ limit, cursor }) => {
      const sorted = Array.from(tenants.values()).sort((a, b) =>
        a.tenantId.localeCompare(b.tenantId)
      );
      const remaining = cursor ? sorted.filter((t) => t.tenantId > cursor) : sorted;
      const page = remaining.slice(0, limit);
      const nextCursor =
        remaining.length > limit && page.length > 0 ? page[page.length - 1].tenantId : null;
      return { tenants: page, nextCursor };
    },
    now: () => new Date('2026-12-12T08:00:00.000Z'),
    runTenantTransaction: async (fn) => {
      const run = txChain.then(() =>
        fn({
          getTenant: async (tenantId) => tenants.get(tenantId) ?? null,
          setTenant: async (tenant, options) => {
            if (options?.createOnly && tenants.has(tenant.tenantId)) {
              throw new ProvisioningError(
                'already-exists',
                `A tenant with ID "${tenant.tenantId}" already exists.`
              );
            }
            tenants.set(tenant.tenantId, tenant);
          },
          getPlatformAdmin: async (uid) => platformAdmins.get(uid) ?? null,
          setPlatformAdmin: async (admin) => {
            platformAdmins.set(admin.uid, admin);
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

  const accountStatusDeps: AccountStatusDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    getAuthUserDisabled: async () => false,
    setAuthUserDisabled: async () => {},
    updateUserProfileStatus: async () => {},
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
    authUsers,
    users,
    attendance,
    auditLogs,
    tenantDeps,
    provisioningDeps,
    accountStatusDeps,
    attendanceDeps,
  };
}

function platAuth(uid: string, email: string, emailVerified = true): PlatformCallerAuthContext {
  return { uid, email, emailVerified };
}

describe('VetanOS TASK 05.1 — Tenant Foundation & Platform Boundary', () => {
  it('1. Keeps platform roles strictly separate from tenant SUPPORTED_ROLES and removes unused audit permission', () => {
    for (const role of PLATFORM_ROLES) {
      assert.equal((SUPPORTED_ROLES as readonly string[]).includes(role), false);
    }
    assert.equal((PLATFORM_ROLES as readonly string[]).includes('SUPER_ADMIN'), false);
    assert.deepEqual(PLATFORM_ROLE_PERMISSIONS.PLATFORM_SUPPORT, [
      'platform.tenants.view_metadata',
    ]);
  });

  it('2. Denies unauthenticated callers, INACTIVE/SUSPENDED platform admins, and tenant SUPER_ADMIN / HR_ADMIN', async () => {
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

    // INACTIVE & SUSPENDED platform admins fail closed
    await assert.rejects(
      () =>
        executeCreateTenant(
          platAuth('plat-inactive-1', 'inactive.plat@vetanos.io'),
          { tenantId: 'tech-tammina', name: 'Tech Tammina' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeListTenantsMetadata(
          platAuth('plat-suspended-1', 'suspended.plat@vetanos.io'),
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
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
            targetUid: 'plat-support-2',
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
            targetUid: 'plat-support-2',
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('3. Enforces PLATFORM_SUPPORT read-only metadata restriction and cursor pagination', async () => {
    const h = createTenantHarness();
    const superAuth = platAuth('plat-super-1', 'platform.super@vetanos.io');
    const supportAuth = platAuth('plat-support-1', 'platform.support@vetanos.io');

    for (const [id, name] of [
      ['zeta-labs', 'Zeta Labs'],
      ['alpha-systems', 'Alpha Systems'],
      ['tech-tammina', 'Tech Tammina'],
      ['meridian-cloud', 'Meridian Cloud'],
      ['beta-fintech', 'Beta Fintech'],
    ]) {
      await executeCreateTenant(
        superAuth,
        {
          tenantId: id,
          name,
          initialStatus: 'ACTIVE',
          primaryDomain: `${id}.example.com`,
          ownerUid: `owner-uid-${id}`,
        },
        h.tenantDeps
      );
    }

    // Cursor pagination: pageSize 2 across 5 tenants -> 3 pages in stable tenantId order
    const p1 = await executeListTenantsMetadata(supportAuth, h.tenantDeps, { pageSize: 2 });
    assert.deepEqual(
      p1.tenants.map((t) => t.tenantId),
      ['alpha-systems', 'beta-fintech']
    );
    assert.equal(p1.nextCursor, 'beta-fintech');

    // Safe DTO projection: only approved 7 metadata fields, zero internal UIDs or statusReason leaked
    for (const item of p1.tenants) {
      assert.deepEqual(Object.keys(item).sort(), [
        'createdAt',
        'name',
        'planCode',
        'primaryDomain',
        'status',
        'tenantId',
        'updatedAt',
      ]);
      assert.equal('ownerUid' in item, false);
      assert.equal('createdByUid' in item, false);
      assert.equal('updatedByUid' in item, false);
      assert.equal('statusReason' in item, false);
    }
    const serializedPage = JSON.stringify(p1);
    assert.equal(serializedPage.includes('ownerUid'), false);
    assert.equal(serializedPage.includes('createdByUid'), false);
    assert.equal(serializedPage.includes('updatedByUid'), false);
    assert.equal(serializedPage.includes('statusReason'), false);
    assert.equal(serializedPage.includes('owner-uid-'), false);
    assert.equal(serializedPage.includes('plat-super-1'), false);

    const p2 = await executeListTenantsMetadata(supportAuth, h.tenantDeps, {
      pageSize: 2,
      cursor: p1.nextCursor,
    });
    assert.deepEqual(
      p2.tenants.map((t) => t.tenantId),
      ['meridian-cloud', 'tech-tammina']
    );
    assert.equal(p2.nextCursor, 'tech-tammina');

    const p3 = await executeListTenantsMetadata(supportAuth, h.tenantDeps, {
      pageSize: 2,
      cursor: p2.nextCursor,
    });
    assert.deepEqual(
      p3.tenants.map((t) => t.tenantId),
      ['zeta-labs']
    );
    assert.equal(p3.nextCursor, null);

    // Invalid cursor rejected
    await assert.rejects(
      () => executeListTenantsMetadata(supportAuth, h.tenantDeps, { cursor: '../bad' }),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    // PLATFORM_SUPPORT cannot create tenants, change tenant status, or assign platform admins
    await assert.rejects(
      () =>
        executeCreateTenant(
          supportAuth,
          { tenantId: 'acme-corp', name: 'Acme Corp' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeUpdateTenantStatus(
          supportAuth,
          { tenantId: 'tech-tammina', nextStatus: 'SUSPENDED', reason: 'Support test' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          supportAuth,
          {
            targetUid: 'plat-support-1',
            platformRole: 'PLATFORM_SUPER_ADMIN',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('4. Validates tenantId format, reserved names, concurrent duplicate creation, and lifecycle transitions with audit events', async () => {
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

    // Concurrent duplicate tenant creation inside serialized transaction: 1 succeeds, 1 fails with already-exists
    const raceResults = await Promise.allSettled([
      executeCreateTenant(
        superAuth,
        { tenantId: 'meridian-cloud', name: 'Meridian Cloud', initialStatus: 'PENDING' },
        h.tenantDeps
      ),
      executeCreateTenant(
        superAuth,
        { tenantId: 'meridian-cloud', name: 'Meridian Duplicate', initialStatus: 'ACTIVE' },
        h.tenantDeps
      ),
    ]);
    assert.equal(raceResults.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(raceResults.filter((r) => r.status === 'rejected').length, 1);
    const rejected = raceResults.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof ProvisioningError);
    assert.equal(rejected.reason.code, 'already-exists');
    assert.equal(h.tenants.get('meridian-cloud')?.name, 'Meridian Cloud');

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

  it('5. Enforces operational tenant status across ALL tenant-scoped callables and blocks cross-tenant access', async () => {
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

    // Missing tenant record -> blocked across all tenant callables
    await assert.rejects(
      () => executeAttendanceCheckIn(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () => executeAttendanceCheckOut(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () => executeListAttendanceRecords(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () =>
        executeRequestAttendanceCorrection(
          tenantEmpAuth,
          {
            workDate: '2026-12-12',
            requestedCheckInTimeIst: '09:30',
            requestedCheckOutTimeIst: '18:30',
            reason: 'Missed punch',
          },
          h.attendanceDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () =>
        executeReviewAttendanceCorrection(
          tenantHrAuth,
          { correctionId: 'corr-1', decision: 'APPROVED', reviewReason: 'ok' },
          h.attendanceDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () => executeListAttendanceCorrections(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          tenantHrAuth,
          { targetUid: 'tenant-emp-1', nextStatus: 'INACTIVE' },
          h.accountStatusDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // PENDING tenant -> blocked; ACTIVE -> allowed
    await executeCreateTenant(
      superAuth,
      { tenantId: 'meridian-cloud', name: 'Meridian Cloud', initialStatus: 'PENDING' },
      h.tenantDeps
    );
    await assert.rejects(
      () => executeListAttendanceRecords(tenantEmpAuth, {}, h.attendanceDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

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

    // SUSPENDED tenant -> blocked across provisioning, status update, and attendance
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
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          tenantHrAuth,
          { targetUid: 'tenant-emp-1', nextStatus: 'INACTIVE' },
          h.accountStatusDeps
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

  it('6. Verifies target user through Firebase Admin Auth before assigning platform admin and blocks invalid targets', async () => {
    const h = createTenantHarness();
    const superAuth = platAuth('plat-super-1', 'platform.super@vetanos.io');

    // Nonexistent UID -> not-found
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          { targetUid: 'does-not-exist', platformRole: 'PLATFORM_SUPPORT' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'not-found'
    );

    // UID mismatch -> failed-precondition
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          { targetUid: 'plat-uid-mismatch', platformRole: 'PLATFORM_SUPPORT' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Unverified email -> failed-precondition
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          { targetUid: 'plat-unverified', platformRole: 'PLATFORM_SUPPORT' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Disabled account -> failed-precondition
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          { targetUid: 'plat-disabled', platformRole: 'PLATFORM_SUPPORT' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Caller-supplied email mismatch -> invalid-argument
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          {
            targetUid: 'plat-support-2',
            email: 'spoofed@evil.com',
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    // Valid assignment uses authoritative Auth email & displayName (ignores caller displayName)
    const assigned = await executeAssignPlatformAdmin(
      superAuth,
      {
        targetUid: 'plat-support-2',
        email: 'SUPPORT2@vetanos.io',
        displayName: 'Spoofed Display Name',
        platformRole: 'PLATFORM_SUPPORT',
      },
      h.tenantDeps
    );
    assert.equal(assigned.uid, 'plat-support-2');
    assert.equal(assigned.email, 'support2@vetanos.io');
    assert.equal(assigned.displayName, 'Verified Auth Support Two');
    assert.equal(assigned.platformRole, 'PLATFORM_SUPPORT');
    assert.equal(assigned.status, 'ACTIVE');
    assert.ok(h.auditLogs.some((e) => e.eventType === 'platform_admin.assigned'));

    // Self-demotion blocked
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          {
            targetUid: 'plat-super-1',
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // FIX 2: When Auth displayName is missing/empty, caller displayName is strictly validated (1-120 chars)
    h.authUsers.set('plat-no-name', {
      uid: 'plat-no-name',
      email: 'noname@vetanos.io',
      emailVerified: true,
      disabled: false,
      displayName: null,
    });
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          { targetUid: 'plat-no-name', platformRole: 'PLATFORM_SUPPORT' },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );
    await assert.rejects(
      () =>
        executeAssignPlatformAdmin(
          superAuth,
          {
            targetUid: 'plat-no-name',
            displayName: 'X'.repeat(121),
            platformRole: 'PLATFORM_SUPPORT',
          },
          h.tenantDeps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );
    const fallbackAssigned = await executeAssignPlatformAdmin(
      superAuth,
      {
        targetUid: 'plat-no-name',
        displayName: 'Validated Fallback Admin',
        platformRole: 'PLATFORM_SUPPORT',
      },
      h.tenantDeps
    );
    assert.equal(fallbackAssigned.displayName, 'Validated Fallback Admin');
  });
});
