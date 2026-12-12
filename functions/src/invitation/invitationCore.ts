import { EmployeeMasterRecord, buildEmployeeDocId } from '../employee/types';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
  normalizeEmail,
} from '../provisioningCore';
import {
  AuditEventRecord,
  TrustedAuthPrincipal,
  authorizeAction,
  createSafeAuditEvent,
  isSupportedRole,
  isValidAccountStatus,
} from '../rbac';
import { resolveAndVerifyOperationalTenant } from '../tenant/tenantCore';
import type { TenantRecord } from '../tenant/types';
import type { EmailDeliveryAdapter } from './emailAdapter';
import {
  CompleteActivationResult,
  InvitationDto,
  InvitationRecord,
  InvitationStatus,
  InviteEmployeeInput,
  ListInvitationsInput,
  ListInvitationsResult,
  ResendInvitationInput,
  RevokeInvitationInput,
  isValidInvitationStatus,
} from './types';

/**
 * Authoritative Employee Invitation & Account Activation Core (TASK 05.3).
 *
 * Lifecycle:
 * - `PENDING_INVITATION` (employee exists with `userUid: null`, no active `INVITED` doc)
 * - `INVITED` (Auth user + INACTIVE `/users/{uid}` + `/invitations/{id}` created; OOB links emailed)
 * - `ACCEPTED` -> `ACTIVE` (self-activation after verified email + password setup)
 * - `REVOKED` (HR-revoked; Auth disabled + refresh tokens revoked)
 * - `EXPIRED` (past `expiresAt`; activation denied until HR resends/re-invites)
 * - `FAILED` (email delivery failed; safe retry via resend)
 */

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const INVITATION_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

export interface InvitationAuthUserRecord {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  disabled: boolean;
}

export interface InvitationTransactionContext {
  getEmployee: (employeeDocId: string) => Promise<EmployeeMasterRecord | null>;
  setEmployeeUserUid: (employeeDocId: string, userUid: string) => Promise<void>;
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  setUserProfile: (profile: StoredUserProfileRecord) => Promise<void>;
  updateUserProfileStatus: (uid: string, status: StoredUserProfileRecord['status']) => Promise<void>;
  getInvitation: (invitationId: string) => Promise<InvitationRecord | null>;
  getActiveInvitationForEmployee: (
    tenantId: string,
    employeeDocId: string
  ) => Promise<InvitationRecord | null>;
  setInvitation: (invitation: InvitationRecord) => Promise<void>;
  writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
}

export interface InvitationCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  getAuthUserByEmail: (email: string) => Promise<InvitationAuthUserRecord | null>;
  createAuthUser: (params: {
    email: string;
    password: string;
    displayName: string;
    disabled: boolean;
  }) => Promise<{ uid: string }>;
  deleteAuthUser: (uid: string) => Promise<void>;
  setAuthUserDisabled: (uid: string, disabled: boolean) => Promise<void>;
  revokeRefreshTokens: (uid: string) => Promise<void>;
  generatePasswordResetLink: (email: string) => Promise<string>;
  generateEmailVerificationLink: (email: string) => Promise<string>;
  sendInvitationEmail: EmailDeliveryAdapter;
  generateInitialSecret: () => string;
  generateInvitationId: () => string;
  runInvitationTransaction: <T>(fn: (tx: InvitationTransactionContext) => Promise<T>) => Promise<T>;
  queryInvitations: (params: {
    tenantId: string;
    status?: InvitationStatus;
    employeeId?: string;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ invitations: InvitationRecord[]; nextCursor: string | null }>;
  findInvitedInvitationForUid: (uid: string) => Promise<InvitationRecord | null>;
  now?: () => Date;
}

export function toInvitationDto(record: InvitationRecord): InvitationDto {
  return {
    invitationId: record.invitationId,
    tenantId: record.tenantId,
    employeeId: record.employeeId,
    workEmail: record.workEmail,
    role: record.role,
    status: record.status,
    expiresAt: record.expiresAt,
    sentAt: record.sentAt,
    attemptCount: record.attemptCount,
    acceptedAt: record.acceptedAt,
    revokedAt: record.revokedAt,
    lastErrorCode: record.lastErrorCode,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function verifyHrInvitationCaller(
  callerAuth: CallerAuthContext | null | undefined,
  deps: InvitationCoreDependencies,
  requiredPermission: 'administration.provision_users' | 'administration.view_users'
): Promise<{
  principal: TrustedAuthPrincipal;
  profile: StoredUserProfileRecord;
  tenant: TenantRecord;
}> {
  const uid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !uid || !VALID_ID_PATTERN.test(uid)) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required.');
  }
  if (!callerAuth.emailVerified) {
    throw new ProvisioningError('permission-denied', 'Email verification is required.');
  }
  const tokenEmail = typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (!tokenEmail) {
    throw new ProvisioningError('failed-precondition', 'Authenticated token lacks a valid email.');
  }

  const profile = await deps.getUserProfile(uid);
  if (!profile) {
    throw new ProvisioningError('permission-denied', 'No provisioned administrator profile found.');
  }
  if (profile.uid !== uid || normalizeEmail(profile.email) !== tokenEmail) {
    throw new ProvisioningError('permission-denied', 'Profile identity mismatch.');
  }
  if (!isSupportedRole(profile.role) || !isValidAccountStatus(profile.status) || profile.status !== 'ACTIVE') {
    throw new ProvisioningError('permission-denied', 'Only ACTIVE accounts may manage invitations.');
  }

  const tenant = await resolveAndVerifyOperationalTenant(profile.tenantId, deps.getTenantById);

  const principal: TrustedAuthPrincipal = {
    uid: profile.uid,
    email: normalizeEmail(profile.email),
    emailVerified: true,
    tenantId: profile.tenantId,
    employeeId: profile.employeeId,
    role: profile.role,
    status: profile.status,
    sessionMode: 'live',
  };

  const decision = authorizeAction(principal, requiredPermission, {
    tenantId: profile.tenantId,
    environment: 'live',
  });
  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  return { principal, profile, tenant };
}

function rejectCrossTenant(callerTenantId: string, suppliedTenantId?: string): void {
  if (suppliedTenantId !== undefined && suppliedTenantId.trim() !== callerTenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant invitation operations are strictly prohibited.'
    );
  }
}

export async function executeInviteEmployee(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<InviteEmployeeInput> | null | undefined,
  deps: InvitationCoreDependencies
): Promise<InvitationDto> {
  const { principal, profile, tenant } = await verifyHrInvitationCaller(
    callerAuth,
    deps,
    'administration.provision_users'
  );

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Invitation payload is required.');
  }
  rejectCrossTenant(profile.tenantId, rawInput.tenantId);

  const employeeId = typeof rawInput.employeeId === 'string' ? rawInput.employeeId.trim() : '';
  if (!employeeId || !VALID_ID_PATTERN.test(employeeId)) {
    throw new ProvisioningError('invalid-argument', 'A valid employeeId is required.');
  }

  const role = rawInput.role;
  if (!isSupportedRole(role)) {
    throw new ProvisioningError('invalid-argument', 'A valid VetanOS role must be selected.');
  }

  const roleDecision = authorizeAction(principal, 'administration.assign_roles', {
    tenantId: profile.tenantId,
    targetRole: role,
    environment: 'live',
  });
  if (!roleDecision.allowed) {
    throw new ProvisioningError('permission-denied', roleDecision.message);
  }

  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();
  const expiresAtIso = new Date(nowDate.getTime() + INVITATION_TTL_MS).toISOString();
  const employeeDocId = buildEmployeeDocId(profile.tenantId, employeeId);

  // Step 1: Validate employee eligibility & resolve/create Auth identity safely
  const precheck = await deps.runInvitationTransaction(async (tx) => {
    const emp = await tx.getEmployee(employeeDocId);
    if (!emp || emp.tenantId !== profile.tenantId) {
      throw new ProvisioningError('not-found', 'Employee master record was not found.');
    }
    if (emp.employmentStatus === 'EXITED') {
      throw new ProvisioningError(
        'failed-precondition',
        'Exited employees cannot be invited to activate an account.'
      );
    }
    if (emp.userUid) {
      throw new ProvisioningError(
        'already-exists',
        'This employee record is already linked to a user account.'
      );
    }
    const existingInvite = await tx.getActiveInvitationForEmployee(profile.tenantId, employeeDocId);
    if (existingInvite && existingInvite.status === 'INVITED') {
      throw new ProvisioningError(
        'already-exists',
        'An active invitation already exists for this employee. Use resend or revoke instead.'
      );
    }
    return emp;
  });

  const workEmail = normalizeEmail(precheck.workEmail);
  let targetUid: string;
  let createdNewAuthUser = false;

  const existingAuth = await deps.getAuthUserByEmail(workEmail);
  if (existingAuth) {
    // Safe reuse check: only allow if no conflicting /users/{uid} profile in another tenant/employee
    const existingProfile = await deps.runInvitationTransaction(async (tx) =>
      tx.getUserProfile(existingAuth.uid)
    );
    if (existingProfile) {
      if (
        existingProfile.tenantId !== profile.tenantId ||
        existingProfile.employeeId !== employeeId
      ) {
        throw new ProvisioningError(
          'already-exists',
          'A Firebase Authentication account with this email already belongs to another employee or organization.'
        );
      }
      if (existingProfile.status === 'ACTIVE') {
        throw new ProvisioningError(
          'already-exists',
          'This employee already has an ACTIVE user profile.'
        );
      }
    }
    if (existingAuth.disabled) {
      await deps.setAuthUserDisabled(existingAuth.uid, false);
    }
    targetUid = existingAuth.uid;
  } else {
    const created = await deps.createAuthUser({
      email: workEmail,
      password: deps.generateInitialSecret(),
      displayName: precheck.displayName,
      disabled: false,
    });
    targetUid = created.uid;
    createdNewAuthUser = true;
  }

  const invitationId = deps.generateInvitationId();

  // Step 2: Atomically write INACTIVE /users/{uid} + INVITED /invitations/{id}
  let createdInvitation: InvitationRecord;
  try {
    createdInvitation = await deps.runInvitationTransaction(async (tx) => {
      const emp = await tx.getEmployee(employeeDocId);
      if (!emp || emp.userUid) {
        throw new ProvisioningError(
          'already-exists',
          'Employee was concurrently linked to an account.'
        );
      }
      const dupInvite = await tx.getActiveInvitationForEmployee(profile.tenantId, employeeDocId);
      if (dupInvite && dupInvite.status === 'INVITED') {
        throw new ProvisioningError(
          'already-exists',
          'An active invitation was concurrently created for this employee.'
        );
      }

      const existingProfile = await tx.getUserProfile(targetUid);
      if (!existingProfile) {
        await tx.setUserProfile({
          uid: targetUid,
          email: workEmail,
          displayName: precheck.displayName,
          tenantId: profile.tenantId,
          employeeId,
          role,
          status: 'INACTIVE',
        });
      }

      const inv: InvitationRecord = {
        invitationId,
        tenantId: profile.tenantId,
        employeeDocId,
        employeeId,
        workEmail,
        targetUid,
        role,
        status: 'INVITED',
        expiresAt: expiresAtIso,
        sentAt: nowIso,
        attemptCount: 1,
        acceptedAt: null,
        revokedAt: null,
        lastErrorCode: null,
        createdByUid: profile.uid,
        updatedByUid: profile.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await tx.setInvitation(inv);
      await tx.writeAuditEvent(
        createSafeAuditEvent({
          eventType: 'invitation.sent',
          outcome: 'SUCCESS',
          occurredAtIso: nowIso,
          actor: {
            uid: profile.uid,
            role: profile.role,
            tenantId: profile.tenantId,
            employeeId: profile.employeeId,
          },
          target: {
            resourceType: 'invitation',
            resourceId: invitationId,
            tenantId: profile.tenantId,
            employeeId,
          },
          metadata: { role, attemptCount: 1 },
        })
      );
      return inv;
    });
  } catch (err) {
    if (createdNewAuthUser) {
      try {
        await deps.deleteAuthUser(targetUid);
      } catch {
        // Best-effort Auth rollback
      }
    }
    throw err;
  }

  // Step 3: Generate Firebase Admin links in memory & deliver via EmailDeliveryAdapter
  try {
    const [passwordSetupLink, emailVerificationLink] = await Promise.all([
      deps.generatePasswordResetLink(workEmail),
      deps.generateEmailVerificationLink(workEmail),
    ]);
    await deps.sendInvitationEmail({
      toEmail: workEmail,
      employeeName: precheck.displayName,
      tenantName: tenant.name,
      passwordSetupLink,
      emailVerificationLink,
      expiresAtIso,
    });
  } catch (err) {
    const errCode =
      err instanceof ProvisioningError ? err.code : 'email_delivery_failed';
    await deps.runInvitationTransaction(async (tx) => {
      const current = await tx.getInvitation(invitationId);
      if (current && current.status === 'INVITED') {
        await tx.setInvitation({
          ...current,
          status: 'FAILED',
          lastErrorCode: errCode,
          updatedAt: nowIso,
          updatedByUid: profile.uid,
        });
        await tx.writeAuditEvent(
          createSafeAuditEvent({
            eventType: 'invitation.failed',
            outcome: 'FAILED',
            occurredAtIso: nowIso,
            actor: {
              uid: profile.uid,
              role: profile.role,
              tenantId: profile.tenantId,
              employeeId: profile.employeeId,
            },
            target: {
              resourceType: 'invitation',
              resourceId: invitationId,
              tenantId: profile.tenantId,
              employeeId,
            },
            metadata: { errorCode: errCode },
          })
        );
      }
    });
    throw err;
  }

  return toInvitationDto(createdInvitation);
}

export async function executeResendInvitation(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ResendInvitationInput> | null | undefined,
  deps: InvitationCoreDependencies
): Promise<InvitationDto> {
  const { profile, tenant } = await verifyHrInvitationCaller(
    callerAuth,
    deps,
    'administration.provision_users'
  );
  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Resend payload is required.');
  }
  rejectCrossTenant(profile.tenantId, rawInput.tenantId);

  const invitationId =
    typeof rawInput.invitationId === 'string' ? rawInput.invitationId.trim() : '';
  if (!invitationId || !VALID_ID_PATTERN.test(invitationId)) {
    throw new ProvisioningError('invalid-argument', 'Valid invitationId is required.');
  }

  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();
  const nextExpiresAt = new Date(nowDate.getTime() + INVITATION_TTL_MS).toISOString();

  const { updatedInvite, employeeName } = await deps.runInvitationTransaction(async (tx) => {
    const inv = await tx.getInvitation(invitationId);
    if (!inv || inv.tenantId !== profile.tenantId) {
      throw new ProvisioningError('not-found', 'Invitation was not found.');
    }
    if (inv.status === 'ACCEPTED' || inv.status === 'REVOKED') {
      throw new ProvisioningError(
        'failed-precondition',
        `Cannot resend an invitation with status ${inv.status}.`
      );
    }
    if (inv.sentAt && inv.status === 'INVITED') {
      const elapsed = nowDate.getTime() - Date.parse(inv.sentAt);
      if (Number.isFinite(elapsed) && elapsed < RESEND_COOLDOWN_MS) {
        throw new ProvisioningError(
          'failed-precondition',
          'Please wait at least 60 seconds before resending this invitation.'
        );
      }
    }

    const emp = await tx.getEmployee(inv.employeeDocId);
    if (!emp || emp.userUid) {
      throw new ProvisioningError(
        'failed-precondition',
        'Employee is missing or already linked to an active account.'
      );
    }

    const next: InvitationRecord = {
      ...inv,
      status: 'INVITED',
      expiresAt: nextExpiresAt,
      sentAt: nowIso,
      attemptCount: inv.attemptCount + 1,
      lastErrorCode: null,
      updatedAt: nowIso,
      updatedByUid: profile.uid,
    };
    await tx.setInvitation(next);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'invitation.resent',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: profile.uid,
          role: profile.role,
          tenantId: profile.tenantId,
          employeeId: profile.employeeId,
        },
        target: {
          resourceType: 'invitation',
          resourceId: invitationId,
          tenantId: profile.tenantId,
          employeeId: inv.employeeId,
        },
        metadata: { attemptCount: next.attemptCount },
      })
    );

    return { updatedInvite: next, employeeName: emp.displayName };
  });

  const [passwordSetupLink, emailVerificationLink] = await Promise.all([
    deps.generatePasswordResetLink(updatedInvite.workEmail),
    deps.generateEmailVerificationLink(updatedInvite.workEmail),
  ]);
  await deps.sendInvitationEmail({
    toEmail: updatedInvite.workEmail,
    employeeName,
    tenantName: tenant.name,
    passwordSetupLink,
    emailVerificationLink,
    expiresAtIso: nextExpiresAt,
  });

  return toInvitationDto(updatedInvite);
}

export async function executeRevokeInvitation(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<RevokeInvitationInput> | null | undefined,
  deps: InvitationCoreDependencies
): Promise<InvitationDto> {
  const { profile } = await verifyHrInvitationCaller(
    callerAuth,
    deps,
    'administration.provision_users'
  );
  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Revoke payload is required.');
  }
  rejectCrossTenant(profile.tenantId, rawInput.tenantId);

  const invitationId =
    typeof rawInput.invitationId === 'string' ? rawInput.invitationId.trim() : '';
  if (!invitationId || !VALID_ID_PATTERN.test(invitationId)) {
    throw new ProvisioningError('invalid-argument', 'Valid invitationId is required.');
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  const revoked = await deps.runInvitationTransaction(async (tx) => {
    const inv = await tx.getInvitation(invitationId);
    if (!inv || inv.tenantId !== profile.tenantId) {
      throw new ProvisioningError('not-found', 'Invitation was not found.');
    }
    if (inv.status === 'ACCEPTED') {
      throw new ProvisioningError(
        'failed-precondition',
        'Cannot revoke an invitation that has already been accepted.'
      );
    }
    if (inv.status === 'REVOKED') {
      throw new ProvisioningError('failed-precondition', 'Invitation is already revoked.');
    }

    const next: InvitationRecord = {
      ...inv,
      status: 'REVOKED',
      revokedAt: nowIso,
      updatedAt: nowIso,
      updatedByUid: profile.uid,
    };
    await tx.setInvitation(next);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'invitation.revoked',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: profile.uid,
          role: profile.role,
          tenantId: profile.tenantId,
          employeeId: profile.employeeId,
        },
        target: {
          resourceType: 'invitation',
          resourceId: invitationId,
          tenantId: profile.tenantId,
          employeeId: inv.employeeId,
        },
        metadata: { previousStatus: inv.status },
      })
    );
    return next;
  });

  await deps.setAuthUserDisabled(revoked.targetUid, true);
  await deps.revokeRefreshTokens(revoked.targetUid);

  return toInvitationDto(revoked);
}

export async function executeListInvitations(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ListInvitationsInput> | null | undefined,
  deps: InvitationCoreDependencies
): Promise<ListInvitationsResult> {
  const { profile } = await verifyHrInvitationCaller(
    callerAuth,
    deps,
    'administration.view_users'
  );

  const input = rawInput ?? {};
  let statusFilter: InvitationStatus | undefined;
  if (input.status && input.status !== 'ALL') {
    if (!isValidInvitationStatus(input.status)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported invitation status filter.');
    }
    statusFilter = input.status;
  }

  const employeeId =
    typeof input.employeeId === 'string' && input.employeeId.trim().length > 0
      ? input.employeeId.trim()
      : undefined;
  if (employeeId && !VALID_ID_PATTERN.test(employeeId)) {
    throw new ProvisioningError('invalid-argument', 'Invalid employeeId filter.');
  }

  const rawPageSize =
    typeof input.pageSize === 'number' ? Math.floor(input.pageSize) : DEFAULT_PAGE_SIZE;
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE_SIZE, Number.isFinite(rawPageSize) ? rawPageSize : DEFAULT_PAGE_SIZE)
  );
  const cursor =
    typeof input.cursor === 'string' && input.cursor.trim().length > 0 ? input.cursor.trim() : null;
  if (cursor && !VALID_ID_PATTERN.test(cursor)) {
    throw new ProvisioningError('invalid-argument', 'Invalid pagination cursor.');
  }

  const res = await deps.queryInvitations({
    tenantId: profile.tenantId,
    status: statusFilter,
    employeeId,
    limit,
    cursor,
  });

  const safeInvitations = res.invitations
    .filter((i) => i.tenantId === profile.tenantId)
    .map(toInvitationDto);

  return {
    invitations: safeInvitations,
    nextCursor: res.nextCursor,
    hasMore: res.nextCursor !== null,
  };
}

/**
 * Self-activation callable executed when an invited employee signs in with a
 * verified email and completes password setup. Atomically links `employees/{id}.userUid`,
 * marks `/invitations/{id}` as `ACCEPTED`, and activates `/users/{uid}.status = 'ACTIVE'`.
 */
export async function executeCompleteEmployeeActivation(
  callerAuth: CallerAuthContext | null | undefined,
  deps: InvitationCoreDependencies
): Promise<CompleteActivationResult> {
  const uid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !uid || !VALID_ID_PATTERN.test(uid)) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required.');
  }
  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your company email must be verified before activating your VetanOS account.'
    );
  }
  const tokenEmail = typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (!tokenEmail) {
    throw new ProvisioningError('failed-precondition', 'Authenticated token lacks a valid email.');
  }

  const candidateInvite = await deps.findInvitedInvitationForUid(uid);
  if (!candidateInvite) {
    throw new ProvisioningError(
      'failed-precondition',
      'No pending invitation found for your account. Please contact your HR administrator.'
    );
  }

  // Verify operational tenant before activating
  await resolveAndVerifyOperationalTenant(candidateInvite.tenantId, deps.getTenantById);

  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();

  return deps.runInvitationTransaction(async (tx) => {
    const inv = await tx.getInvitation(candidateInvite.invitationId);
    if (!inv || inv.targetUid !== uid) {
      throw new ProvisioningError('permission-denied', 'Invitation identity mismatch.');
    }
    if (normalizeEmail(inv.workEmail) !== tokenEmail) {
      throw new ProvisioningError(
        'permission-denied',
        'Authenticated email does not match the invited company email.'
      );
    }
    if (inv.status === 'REVOKED') {
      throw new ProvisioningError(
        'failed-precondition',
        'This invitation has been revoked by your HR administrator.'
      );
    }
    if (inv.status === 'ACCEPTED') {
      throw new ProvisioningError('failed-precondition', 'This invitation has already been used.');
    }
    if (inv.status !== 'INVITED') {
      throw new ProvisioningError(
        'failed-precondition',
        `Invitation cannot be activated from status ${inv.status}.`
      );
    }
    if (Date.parse(inv.expiresAt) <= nowDate.getTime()) {
      await tx.setInvitation({
        ...inv,
        status: 'EXPIRED',
        updatedAt: nowIso,
        updatedByUid: uid,
      });
      throw new ProvisioningError(
        'failed-precondition',
        'This invitation has expired. Please ask your HR administrator to resend it.'
      );
    }

    const emp = await tx.getEmployee(inv.employeeDocId);
    if (!emp || emp.tenantId !== inv.tenantId) {
      throw new ProvisioningError('not-found', 'Linked employee master record was not found.');
    }
    if (emp.userUid && emp.userUid !== uid) {
      throw new ProvisioningError(
        'already-exists',
        'Employee record is already linked to a different user account.'
      );
    }

    const userProfile = await tx.getUserProfile(uid);
    if (
      !userProfile ||
      userProfile.tenantId !== inv.tenantId ||
      userProfile.employeeId !== inv.employeeId
    ) {
      throw new ProvisioningError(
        'failed-precondition',
        'User profile binding does not match the invitation.'
      );
    }
    if (userProfile.status === 'SUSPENDED') {
      throw new ProvisioningError(
        'permission-denied',
        'Your account has been suspended. Please contact your HR administrator.'
      );
    }

    await tx.setEmployeeUserUid(inv.employeeDocId, uid);
    await tx.updateUserProfileStatus(uid, 'ACTIVE');
    await tx.setInvitation({
      ...inv,
      status: 'ACCEPTED',
      acceptedAt: nowIso,
      updatedAt: nowIso,
      updatedByUid: uid,
    });
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'invitation.accepted',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid,
          role: userProfile.role,
          tenantId: inv.tenantId,
          employeeId: inv.employeeId,
        },
        target: {
          resourceType: 'invitation',
          resourceId: inv.invitationId,
          tenantId: inv.tenantId,
          employeeId: inv.employeeId,
        },
        metadata: { role: inv.role },
      })
    );

    return {
      activated: true,
      tenantId: inv.tenantId,
      employeeId: inv.employeeId,
      role: userProfile.role,
    };
  });
}
