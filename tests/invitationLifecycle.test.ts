import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildEmployeeDocId, type EmployeeMasterRecord } from '../functions/src/employee/types';
import {
  type InvitationAuthUserRecord,
  type InvitationCoreDependencies,
  executeCompleteEmployeeActivation,
  executeInviteEmployee,
  executeListInvitations,
  executeResendInvitation,
  executeRevokeInvitation,
} from '../functions/src/invitation/invitationCore';
import type { InvitationEmailPayload } from '../functions/src/invitation/emailAdapter';
import type { InvitationRecord } from '../functions/src/invitation/types';
import {
  ProvisioningError,
  type StoredUserProfileRecord,
} from '../functions/src/provisioningCore';
import type { AuditEventRecord } from '../functions/src/rbac';
import type { TenantRecord } from '../functions/src/tenant/types';

function createInvitationHarness(options: {
  nowIso?: string;
  failEmail?: boolean;
} = {}) {
  let currentNow = new Date(options.nowIso ?? '2026-04-10T10:00:00.000Z');
  let failEmail = options.failEmail ?? false;
  let seq = 0;

  const tenants = new Map<string, TenantRecord>([
    [
      'tenant-a',
      {
        tenantId: 'tenant-a',
        name: 'Tech Tammina',
        status: 'ACTIVE',
        planCode: 'ENTERPRISE',
        primaryDomain: 'techtammina.com',
        ownerUid: 'uid-hr-a',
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
        ownerUid: 'uid-hr-b',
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
      'uid-hr-a',
      {
        uid: 'uid-hr-a',
        email: 'hr@techtammina.com',
        displayName: 'Priya HR',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-001',
      },
    ],
    [
      'uid-emp-a',
      {
        uid: 'uid-emp-a',
        email: 'ananya@techtammina.com',
        displayName: 'Ananya',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        tenantId: 'tenant-a',
        employeeId: 'EMP-002',
      },
    ],
    [
      'uid-hr-b',
      {
        uid: 'uid-hr-b',
        email: 'hr@apexglobal.com',
        displayName: 'Apex HR',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
        tenantId: 'tenant-b',
        employeeId: 'APX-001',
      },
    ],
  ]);

  const employees = new Map<string, EmployeeMasterRecord>([
    [
      buildEmployeeDocId('tenant-a', 'EMP-101'),
      {
        id: buildEmployeeDocId('tenant-a', 'EMP-101'),
        tenantId: 'tenant-a',
        employeeId: 'EMP-101',
        userUid: null,
        firstName: 'Rohan',
        lastName: 'Verma',
        displayName: 'Rohan Verma',
        workEmail: 'rohan.verma@techtammina.com',
        department: 'Engineering',
        designation: 'Senior Engineer',
        managerId: 'EMP-001',
        joiningDate: '2026-04-01',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        workLocation: 'Hyderabad',
        createdByUid: 'uid-hr-a',
        updatedByUid: 'uid-hr-a',
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    [
      buildEmployeeDocId('tenant-a', 'EMP-102'),
      {
        id: buildEmployeeDocId('tenant-a', 'EMP-102'),
        tenantId: 'tenant-a',
        employeeId: 'EMP-102',
        userUid: null,
        firstName: 'Meera',
        lastName: 'Nair',
        displayName: 'Meera Nair',
        workEmail: 'meera.nair@techtammina.com',
        department: 'Product',
        designation: 'Product Manager',
        managerId: 'EMP-001',
        joiningDate: '2026-04-02',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        workLocation: 'Bengaluru',
        createdByUid: 'uid-hr-a',
        updatedByUid: 'uid-hr-a',
        createdAt: '2026-04-02T00:00:00.000Z',
        updatedAt: '2026-04-02T00:00:00.000Z',
      },
    ],
  ]);

  const authUsers = new Map<string, InvitationAuthUserRecord>();
  const invitations = new Map<string, InvitationRecord>();
  const auditLogs: AuditEventRecord[] = [];
  const sentEmails: InvitationEmailPayload[] = [];
  const revokedTokensUids: string[] = [];

  const deps: InvitationCoreDependencies = {
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    getAuthUserByEmail: async (email) => {
      for (const u of authUsers.values()) {
        if (u.email === email) return u;
      }
      return null;
    },
    createAuthUser: async ({ email, disabled }) => {
      seq += 1;
      const uid = `uid-invited-${seq}`;
      authUsers.set(uid, {
        uid,
        email,
        emailVerified: false,
        disabled,
      });
      return { uid };
    },
    deleteAuthUser: async (uid) => {
      authUsers.delete(uid);
    },
    setAuthUserDisabled: async (uid, disabled) => {
      const existing = authUsers.get(uid);
      if (existing) {
        authUsers.set(uid, { ...existing, disabled });
      }
    },
    revokeRefreshTokens: async (uid) => {
      revokedTokensUids.push(uid);
    },
    generatePasswordResetLink: async (email) =>
      `https://auth.vetanos.test/reset?oobCode=secret-reset-${encodeURIComponent(email)}`,
    generateEmailVerificationLink: async (email) =>
      `https://auth.vetanos.test/verify?oobCode=secret-verify-${encodeURIComponent(email)}`,
    sendInvitationEmail: async (payload) => {
      if (failEmail) {
        throw new ProvisioningError('internal', 'SMTP webhook timeout');
      }
      sentEmails.push(payload);
    },
    generateInitialSecret: () => 'VetanOS-Secret-#9912',
    generateInvitationId: () => {
      seq += 1;
      return `inv_${seq}`;
    },
    runInvitationTransaction: async (fn) =>
      fn({
        getEmployee: async (docId) => employees.get(docId) ?? null,
        setEmployeeUserUid: async (docId, userUid) => {
          const emp = employees.get(docId);
          if (emp) {
            employees.set(docId, { ...emp, userUid });
          }
        },
        getUserProfile: async (uid) => users.get(uid) ?? null,
        setUserProfile: async (profile) => {
          users.set(profile.uid, profile);
        },
        updateUserProfileStatus: async (uid, status) => {
          const p = users.get(uid);
          if (p) {
            users.set(uid, { ...p, status });
          }
        },
        getInvitation: async (invitationId) => invitations.get(invitationId) ?? null,
        getActiveInvitationForEmployee: async (tenantId, employeeDocId) => {
          for (const inv of invitations.values()) {
            if (
              inv.tenantId === tenantId &&
              inv.employeeDocId === employeeDocId &&
              inv.status === 'INVITED'
            ) {
              return inv;
            }
          }
          return null;
        },
        setInvitation: async (inv) => {
          invitations.set(inv.invitationId, inv);
        },
        writeAuditEvent: async (event) => {
          auditLogs.push(event);
        },
      }),
    queryInvitations: async ({ tenantId, status, employeeId, limit, cursor }) => {
      const filtered = Array.from(invitations.values())
        .filter((inv) => {
          if (inv.tenantId !== tenantId) return false;
          if (status && inv.status !== status) return false;
          if (employeeId && inv.employeeId !== employeeId) return false;
          return true;
        })
        .sort((a, b) => {
          const cmp = b.createdAt.localeCompare(a.createdAt);
          return cmp !== 0 ? cmp : a.invitationId.localeCompare(b.invitationId);
        });
      let remaining = filtered;
      if (cursor) {
        const idx = remaining.findIndex((i) => i.invitationId === cursor);
        if (idx >= 0) remaining = remaining.slice(idx + 1);
      }
      const page = remaining.slice(0, limit);
      const nextCursor =
        remaining.length > limit && page.length > 0 ? page[page.length - 1].invitationId : null;
      return { invitations: page, nextCursor };
    },
    findInvitedInvitationForUid: async (uid) => {
      for (const inv of invitations.values()) {
        if (inv.targetUid === uid && inv.status === 'INVITED') {
          return inv;
        }
      }
      return null;
    },
    now: () => currentNow,
  };

  return {
    deps,
    users,
    employees,
    authUsers,
    invitations,
    auditLogs,
    sentEmails,
    revokedTokensUids,
    advanceMs: (ms: number) => {
      currentNow = new Date(currentNow.getTime() + ms);
    },
    setFailEmail: (next: boolean) => {
      failEmail = next;
    },
  };
}

describe('TASK 05.3 — Employee Invitation & Account Activation Lifecycle', () => {
  it('allows HR_ADMIN to invite an unlinked employee, sends OOB links, and never leaks secrets to Firestore/DTO/auditLogs', async () => {
    const h = createInvitationHarness();
    const dto = await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-101', role: 'EMPLOYEE' },
      h.deps
    );

    assert.equal(dto.status, 'INVITED');
    assert.equal(dto.employeeId, 'EMP-101');
    assert.equal(dto.workEmail, 'rohan.verma@techtammina.com');
    assert.equal(h.sentEmails.length, 1);
    assert.ok(h.sentEmails[0].passwordSetupLink.includes('oobCode='));
    assert.ok(h.sentEmails[0].emailVerificationLink.includes('oobCode='));

    const storedInv = h.invitations.get(dto.invitationId);
    assert.ok(storedInv);
    assert.equal(h.users.get(storedInv.targetUid)?.status, 'INACTIVE');
    assert.equal(h.employees.get(buildEmployeeDocId('tenant-a', 'EMP-101'))?.userUid, null);

    // Ensure zero OOB links or passwords appear anywhere in DTO, stored invitation, or audit logs
    const serialized = JSON.stringify({ dto, storedInv, auditLogs: h.auditLogs });
    assert.equal(serialized.includes('oobCode='), false);
    assert.equal(serialized.includes('VetanOS-Secret'), false);
    assert.equal(h.auditLogs.some((e) => e.eventType === 'invitation.sent'), true);
  });

  it('denies non-HR callers and cross-tenant invitation attempts', async () => {
    const h = createInvitationHarness();
    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-emp-a', email: 'ananya@techtammina.com', emailVerified: true },
        { employeeId: 'EMP-101', role: 'EMPLOYEE' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-hr-b', email: 'hr@apexglobal.com', emailVerified: true },
        { employeeId: 'EMP-101', role: 'EMPLOYEE' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'not-found'
    );

    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
        { employeeId: 'EMP-101', role: 'EMPLOYEE', tenantId: 'tenant-b' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('prevents duplicate active invitations and rejects cross-tenant existing Auth emails', async () => {
    const h = createInvitationHarness();
    await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-101', role: 'EMPLOYEE' },
      h.deps
    );

    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
        { employeeId: 'EMP-101', role: 'EMPLOYEE' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );

    // Pre-existing Auth account with Meera's email belonging to another tenant
    h.authUsers.set('uid-external', {
      uid: 'uid-external',
      email: 'meera.nair@techtammina.com',
      emailVerified: true,
      disabled: false,
    });
    h.users.set('uid-external', {
      uid: 'uid-external',
      email: 'meera.nair@techtammina.com',
      displayName: 'Meera External',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      tenantId: 'tenant-b',
      employeeId: 'APX-999',
    });
    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
        { employeeId: 'EMP-102', role: 'EMPLOYEE' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
    );
  });

  it('handles email delivery failure cleanly and allows resend after cooldown', async () => {
    const h = createInvitationHarness({ failEmail: true });
    await assert.rejects(
      executeInviteEmployee(
        { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
        { employeeId: 'EMP-101', role: 'EMPLOYEE' },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'internal'
    );
    const failedInv = Array.from(h.invitations.values())[0];
    assert.ok(failedInv);
    assert.equal(failedInv.status, 'FAILED');
    assert.equal(h.auditLogs.some((e) => e.eventType === 'invitation.failed'), true);

    h.setFailEmail(false);
    const resentDto = await executeResendInvitation(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { invitationId: failedInv.invitationId },
      h.deps
    );
    assert.equal(resentDto.status, 'INVITED');
    assert.equal(resentDto.attemptCount, 2);

    // Immediate second resend is blocked by 60s cooldown
    await assert.rejects(
      executeResendInvitation(
        { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
        { invitationId: failedInv.invitationId },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    h.advanceMs(61_000);
    const resentAgain = await executeResendInvitation(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { invitationId: failedInv.invitationId },
      h.deps
    );
    assert.equal(resentAgain.attemptCount, 3);
  });

  it('activates account atomically on verified login and prevents replay activation', async () => {
    const h = createInvitationHarness();
    const dto = await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-101', role: 'EMPLOYEE' },
      h.deps
    );
    const targetUid = h.invitations.get(dto.invitationId)!.targetUid;

    // Unverified email is rejected
    await assert.rejects(
      executeCompleteEmployeeActivation(
        { uid: targetUid, email: 'rohan.verma@techtammina.com', emailVerified: false },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Verified email activates atomically
    const activation = await executeCompleteEmployeeActivation(
      { uid: targetUid, email: 'rohan.verma@techtammina.com', emailVerified: true },
      h.deps
    );
    assert.equal(activation.activated, true);
    assert.equal(activation.employeeId, 'EMP-101');
    assert.equal(h.users.get(targetUid)?.status, 'ACTIVE');
    assert.equal(h.invitations.get(dto.invitationId)?.status, 'ACCEPTED');
    assert.equal(h.employees.get(buildEmployeeDocId('tenant-a', 'EMP-101'))?.userUid, targetUid);

    // Replay attempt fails cleanly
    await assert.rejects(
      executeCompleteEmployeeActivation(
        { uid: targetUid, email: 'rohan.verma@techtammina.com', emailVerified: true },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
  });

  it('rejects expired and revoked invitations and disables Auth on revocation', async () => {
    const h = createInvitationHarness();
    const dto1 = await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-101', role: 'EMPLOYEE' },
      h.deps
    );
    const uid1 = h.invitations.get(dto1.invitationId)!.targetUid;

    // Revoke EMP-101
    const revoked = await executeRevokeInvitation(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { invitationId: dto1.invitationId },
      h.deps
    );
    assert.equal(revoked.status, 'REVOKED');
    assert.equal(h.authUsers.get(uid1)?.disabled, true);
    assert.equal(h.revokedTokensUids.includes(uid1), true);

    await assert.rejects(
      executeCompleteEmployeeActivation(
        { uid: uid1, email: 'rohan.verma@techtammina.com', emailVerified: true },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );

    // Invite EMP-102 and let it expire (>72h)
    const dto2 = await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-102', role: 'EMPLOYEE' },
      h.deps
    );
    const uid2 = h.invitations.get(dto2.invitationId)!.targetUid;
    h.advanceMs(73 * 60 * 60 * 1000);

    await assert.rejects(
      executeCompleteEmployeeActivation(
        { uid: uid2, email: 'meera.nair@techtammina.com', emailVerified: true },
        h.deps
      ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
    );
    assert.equal(h.invitations.get(dto2.invitationId)?.status, 'EXPIRED');
  });

  it('lists invitations with tenant isolation, pagination, and safe DTO projection', async () => {
    const h = createInvitationHarness();
    await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-101', role: 'EMPLOYEE' },
      h.deps
    );
    h.advanceMs(1000);
    await executeInviteEmployee(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { employeeId: 'EMP-102', role: 'MANAGER' },
      h.deps
    );

    const page1 = await executeListInvitations(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { pageSize: 1 },
      h.deps
    );
    assert.equal(page1.invitations.length, 1);
    assert.equal(page1.hasMore, true);
    assert.ok(page1.nextCursor);
    assert.equal('targetUid' in page1.invitations[0], false);
    assert.equal('createdByUid' in page1.invitations[0], false);

    const page2 = await executeListInvitations(
      { uid: 'uid-hr-a', email: 'hr@techtammina.com', emailVerified: true },
      { pageSize: 1, cursor: page1.nextCursor },
      h.deps
    );
    assert.equal(page2.invitations.length, 1);
    assert.equal(page2.hasMore, false);
    assert.notEqual(page2.invitations[0].invitationId, page1.invitations[0].invitationId);

    // Tenant B HR sees 0 Tenant A invitations
    const tenantBList = await executeListInvitations(
      { uid: 'uid-hr-b', email: 'hr@apexglobal.com', emailVerified: true },
      {},
      h.deps
    );
    assert.equal(tenantBList.invitations.length, 0);
  });
});
