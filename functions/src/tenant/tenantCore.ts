import { ProvisioningError, normalizeEmail } from '../provisioningCore';
import { AuditEventRecord, createSafeAuditEvent } from '../rbac/auditEvents';
import {
  AssignPlatformAdminInput,
  CreateTenantInput,
  ListTenantsMetadataInput,
  ListTenantsMetadataResult,
  PlatformAdminRecord,
  PlatformPermission,
  PlatformRole,
  PlatformTargetAuthUser,
  TenantMetadataDto,
  TenantRecord,
  TenantStatus,
  UpdateTenantStatusInput,
  isPlatformRole,
  isTenantOperationalStatus,
  isValidTenantPlanCode,
  isValidTenantStatus,
} from './types';

/**
 * Authoritative Tenant Foundation & Platform Security Boundary (TASK 05.1).
 *
 * Security Invariants:
 * - Platform roles (`PLATFORM_SUPER_ADMIN`, `PLATFORM_SUPPORT`) are strictly isolated
 *   from tenant roles (`SUPER_ADMIN`, `TENANT_ADMIN`, etc.) and stored in `/platformAdmins/{uid}`.
 * - Tenant `SUPER_ADMIN` NEVER grants platform privileges.
 * - `PLATFORM_SUPPORT` has read-only metadata access and ZERO write or PII/payroll access.
 * - Every tenant-scoped operation resolves `tenantId` from the verified `/users/{uid}` profile
 *   and enforces that `/tenants/{tenantId}` exists and is in `ACTIVE` or `TRIAL` status.
 */

const VALID_TENANT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]$/;
const VALID_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const RESERVED_TENANT_IDS = new Set([
  'platform',
  'admin',
  'system',
  'root',
  'vetanos',
  'default',
  'null',
  'undefined',
]);

const DEFAULT_TENANT_PAGE_SIZE = 30;
const MAX_TENANT_PAGE_SIZE = 100;

export const PLATFORM_ROLE_PERMISSIONS: Readonly<
  Record<PlatformRole, readonly PlatformPermission[]>
> = {
  PLATFORM_SUPER_ADMIN: [
    'platform.tenants.create',
    'platform.tenants.update_status',
    'platform.tenants.view_metadata',
    'platform.admins.manage',
  ],
  PLATFORM_SUPPORT: ['platform.tenants.view_metadata'],
};

export const ALLOWED_TENANT_STATUS_TRANSITIONS: Readonly<
  Record<TenantStatus, readonly TenantStatus[]>
> = {
  PENDING: ['TRIAL', 'ACTIVE', 'CANCELLED'],
  TRIAL: ['ACTIVE', 'SUSPENDED', 'CANCELLED'],
  ACTIVE: ['SUSPENDED', 'CANCELLED'],
  SUSPENDED: ['ACTIVE', 'CANCELLED'],
  CANCELLED: [],
};

export interface PlatformCallerAuthContext {
  uid: string;
  email?: string;
  emailVerified?: boolean;
}

export interface TenantCoreDependencies {
  getPlatformAdmin: (uid: string) => Promise<PlatformAdminRecord | null>;
  getAuthUserByUid: (uid: string) => Promise<PlatformTargetAuthUser | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  runTenantTransaction: <T>(
    fn: (tx: {
      getTenant: (tenantId: string) => Promise<TenantRecord | null>;
      setTenant: (tenant: TenantRecord, options?: { createOnly?: boolean }) => Promise<void>;
      getPlatformAdmin: (uid: string) => Promise<PlatformAdminRecord | null>;
      setPlatformAdmin: (admin: PlatformAdminRecord) => Promise<void>;
      writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
    }) => Promise<T>
  ) => Promise<T>;
  listTenants?: (params: {
    limit: number;
    cursor?: string | null;
  }) => Promise<{ tenants: TenantRecord[]; nextCursor: string | null }>;
  now?: () => Date;
}

export function validateTenantId(rawTenantId: unknown): string {
  const tenantId = typeof rawTenantId === 'string' ? rawTenantId.trim().toLowerCase() : '';
  if (
    !tenantId ||
    tenantId.length < 3 ||
    tenantId.length > 64 ||
    !VALID_TENANT_ID_PATTERN.test(tenantId) ||
    RESERVED_TENANT_IDS.has(tenantId)
  ) {
    throw new ProvisioningError(
      'invalid-argument',
      'Tenant ID must be 3–64 lowercase alphanumeric, hyphen, or underscore characters and cannot use reserved names.'
    );
  }
  return tenantId;
}

export function platformRoleHasPermission(
  role: PlatformRole,
  permission: PlatformPermission
): boolean {
  return PLATFORM_ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Authorizes a platform-level caller strictly against `/platformAdmins/{uid}`.
 * Tenant roles (including tenant `SUPER_ADMIN`) are never accepted here.
 */
export async function verifyPlatformAdminCaller(
  callerAuth: PlatformCallerAuthContext | null | undefined,
  getPlatformAdmin: (uid: string) => Promise<PlatformAdminRecord | null>,
  requiredPermission: PlatformPermission
): Promise<PlatformAdminRecord> {
  const uid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !uid || !VALID_UID_PATTERN.test(uid)) {
    throw new ProvisioningError(
      'unauthenticated',
      'Authentication is required to perform platform administration operations.'
    );
  }

  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'permission-denied',
      'Platform administrator email must be verified.'
    );
  }

  const tokenEmail = typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (!tokenEmail || !BASIC_EMAIL_PATTERN.test(tokenEmail)) {
    throw new ProvisioningError(
      'failed-precondition',
      'Authenticated platform token is missing a valid email address.'
    );
  }

  const admin = await getPlatformAdmin(uid);
  if (!admin) {
    throw new ProvisioningError(
      'permission-denied',
      'Caller does not hold a server-verified VetanOS platform administrator record.'
    );
  }

  if (admin.uid !== uid || normalizeEmail(admin.email) !== tokenEmail) {
    throw new ProvisioningError(
      'permission-denied',
      'Authenticated identity does not match the platform administrator record.'
    );
  }

  if (admin.status !== 'ACTIVE') {
    throw new ProvisioningError(
      'permission-denied',
      `Platform administrator account is ${admin.status} and cannot perform platform actions.`
    );
  }

  if (!isPlatformRole(admin.platformRole)) {
    throw new ProvisioningError(
      'permission-denied',
      'Invalid platform administrator role.'
    );
  }

  if (!platformRoleHasPermission(admin.platformRole, requiredPermission)) {
    throw new ProvisioningError(
      'permission-denied',
      `Platform role ${admin.platformRole} is not permitted to perform ${requiredPermission}.`
    );
  }

  return {
    ...admin,
    email: normalizeEmail(admin.email),
  };
}

/**
 * Resolves and enforces tenant existence and operational status (`ACTIVE` or `TRIAL`)
 * for server-mediated tenant-scoped Cloud Functions.
 * Never accepts a client-supplied tenantId; callers must pass the verified profile's tenantId.
 */
export async function resolveAndVerifyOperationalTenant(
  verifiedProfileTenantId: string,
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>
): Promise<TenantRecord> {
  const tenantId = typeof verifiedProfileTenantId === 'string' ? verifiedProfileTenantId.trim() : '';
  if (!tenantId) {
    throw new ProvisioningError(
      'failed-precondition',
      'User profile is missing a valid organization tenant ID.'
    );
  }

  const tenant = await getTenantById(tenantId);
  if (!tenant || tenant.tenantId !== tenantId) {
    throw new ProvisioningError(
      'failed-precondition',
      'Organization tenant record does not exist or has not been onboarded.'
    );
  }

  if (tenant.status === 'SUSPENDED') {
    throw new ProvisioningError(
      'failed-precondition',
      'This organization account is currently suspended. Please contact VetanOS support.'
    );
  }

  if (tenant.status === 'CANCELLED') {
    throw new ProvisioningError(
      'failed-precondition',
      'This organization account has been cancelled.'
    );
  }

  if (tenant.status === 'PENDING' || !isTenantOperationalStatus(tenant.status)) {
    throw new ProvisioningError(
      'failed-precondition',
      'This organization account is pending activation and is not yet operational.'
    );
  }

  return tenant;
}

/**
 * Creates a new customer tenant record atomically and emits an immutable audit event.
 * Restricted strictly to `PLATFORM_SUPER_ADMIN`.
 */
export async function executeCreateTenant(
  callerAuth: PlatformCallerAuthContext | null | undefined,
  rawInput: Partial<CreateTenantInput> | null | undefined,
  deps: TenantCoreDependencies
): Promise<TenantRecord> {
  const admin = await verifyPlatformAdminCaller(
    callerAuth,
    deps.getPlatformAdmin,
    'platform.tenants.create'
  );

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Tenant creation payload is required.');
  }

  const tenantId = validateTenantId(rawInput.tenantId);
  const name = typeof rawInput.name === 'string' ? rawInput.name.trim() : '';
  if (name.length < 2 || name.length > 120) {
    throw new ProvisioningError(
      'invalid-argument',
      'Organization name must be between 2 and 120 characters.'
    );
  }

  const initialStatus: TenantStatus = rawInput.initialStatus ?? 'PENDING';
  if (initialStatus !== 'PENDING' && initialStatus !== 'TRIAL' && initialStatus !== 'ACTIVE') {
    throw new ProvisioningError(
      'invalid-argument',
      'Initial tenant status must be PENDING, TRIAL, or ACTIVE.'
    );
  }

  const planCode = rawInput.planCode ?? (initialStatus === 'TRIAL' ? 'FREE_TRIAL' : 'STANDARD');
  if (!isValidTenantPlanCode(planCode)) {
    throw new ProvisioningError('invalid-argument', 'Unsupported tenant plan code.');
  }

  let primaryDomain: string | null = null;
  if (typeof rawInput.primaryDomain === 'string' && rawInput.primaryDomain.trim().length > 0) {
    const candidate = rawInput.primaryDomain.trim().toLowerCase();
    if (candidate.length > 253 || !DOMAIN_PATTERN.test(candidate)) {
      throw new ProvisioningError('invalid-argument', 'Invalid primary company domain.');
    }
    primaryDomain = candidate;
  }

  const ownerUid =
    typeof rawInput.ownerUid === 'string' && rawInput.ownerUid.trim().length > 0
      ? rawInput.ownerUid.trim()
      : null;
  if (ownerUid && !VALID_UID_PATTERN.test(ownerUid)) {
    throw new ProvisioningError('invalid-argument', 'Invalid ownerUid format.');
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTenantTransaction(async (tx) => {
    const existing = await tx.getTenant(tenantId);
    if (existing) {
      throw new ProvisioningError(
        'already-exists',
        `A tenant with ID "${tenantId}" already exists.`
      );
    }

    const tenant: TenantRecord = {
      tenantId,
      name,
      status: initialStatus,
      planCode,
      primaryDomain,
      ownerUid,
      statusReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdByUid: admin.uid,
      updatedByUid: admin.uid,
    };

    await tx.setTenant(tenant, { createOnly: true });
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'tenant.created',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: admin.uid,
          role: admin.platformRole,
          tenantId,
        },
        target: {
          resourceType: 'tenant',
          resourceId: tenantId,
          tenantId,
        },
        metadata: {
          tenantId,
          initialStatus,
          planCode,
        },
      })
    );

    return tenant;
  });
}

/**
 * Atomically transitions a tenant's lifecycle state and writes an audit event.
 * Restricted strictly to `PLATFORM_SUPER_ADMIN`.
 */
export async function executeUpdateTenantStatus(
  callerAuth: PlatformCallerAuthContext | null | undefined,
  rawInput: Partial<UpdateTenantStatusInput> | null | undefined,
  deps: TenantCoreDependencies
): Promise<TenantRecord> {
  const admin = await verifyPlatformAdminCaller(
    callerAuth,
    deps.getPlatformAdmin,
    'platform.tenants.update_status'
  );

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Tenant status update payload is required.');
  }

  const tenantId = validateTenantId(rawInput.tenantId);
  const nextStatus = rawInput.nextStatus;
  if (!isValidTenantStatus(nextStatus)) {
    throw new ProvisioningError('invalid-argument', 'Unsupported target tenant status.');
  }

  const reason = typeof rawInput.reason === 'string' ? rawInput.reason.trim().slice(0, 300) : '';
  if ((nextStatus === 'SUSPENDED' || nextStatus === 'CANCELLED') && reason.length < 3) {
    throw new ProvisioningError(
      'invalid-argument',
      'A reason (at least 3 characters) is required when suspending or cancelling a tenant.'
    );
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTenantTransaction(async (tx) => {
    const existing = await tx.getTenant(tenantId);
    if (!existing) {
      throw new ProvisioningError('not-found', `Tenant "${tenantId}" was not found.`);
    }

    const allowedNext = ALLOWED_TENANT_STATUS_TRANSITIONS[existing.status];
    if (!allowedNext.includes(nextStatus)) {
      throw new ProvisioningError(
        'failed-precondition',
        `Cannot transition tenant "${tenantId}" from ${existing.status} to ${nextStatus}.`
      );
    }

    const updated: TenantRecord = {
      ...existing,
      status: nextStatus,
      statusReason: reason || null,
      updatedAt: nowIso,
      updatedByUid: admin.uid,
    };

    await tx.setTenant(updated);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'tenant.status_changed',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: admin.uid,
          role: admin.platformRole,
          tenantId,
        },
        target: {
          resourceType: 'tenant',
          resourceId: tenantId,
          tenantId,
        },
        metadata: {
          previousStatus: existing.status,
          nextStatus,
          reason: reason || null,
        },
      })
    );

    return updated;
  });
}

export function toTenantMetadataDto(record: TenantRecord): TenantMetadataDto {
  return {
    tenantId: record.tenantId,
    name: record.name,
    status: record.status,
    planCode: record.planCode,
    primaryDomain: record.primaryDomain,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Lists non-PII tenant metadata with bounded cursor pagination for
 * `PLATFORM_SUPER_ADMIN` or `PLATFORM_SUPPORT`.
 */
export async function executeListTenantsMetadata(
  callerAuth: PlatformCallerAuthContext | null | undefined,
  deps: TenantCoreDependencies,
  rawInput?: Partial<ListTenantsMetadataInput> | null
): Promise<ListTenantsMetadataResult> {
  await verifyPlatformAdminCaller(
    callerAuth,
    deps.getPlatformAdmin,
    'platform.tenants.view_metadata'
  );

  const rawPageSize =
    rawInput && typeof rawInput.pageSize === 'number'
      ? Math.floor(rawInput.pageSize)
      : DEFAULT_TENANT_PAGE_SIZE;
  const limit = Math.max(
    1,
    Math.min(
      MAX_TENANT_PAGE_SIZE,
      Number.isFinite(rawPageSize) ? rawPageSize : DEFAULT_TENANT_PAGE_SIZE
    )
  );

  let cursor: string | null = null;
  if (rawInput?.cursor !== undefined && rawInput.cursor !== null && rawInput.cursor !== '') {
    cursor = validateTenantId(rawInput.cursor);
  }

  if (!deps.listTenants) {
    return { tenants: [], nextCursor: null };
  }
  const result = await deps.listTenants({ limit, cursor });
  return {
    tenants: result.tenants.map(toTenantMetadataDto),
    nextCursor: result.nextCursor,
  };
}

/**
 * Assigns or updates a platform administrator record in `/platformAdmins/{uid}`.
 * Restricted strictly to an already-active `PLATFORM_SUPER_ADMIN`.
 * Verifies the target user directly against Firebase Authentication (`getAuthUserByUid`).
 * Prevents self-demotion or self-deactivation.
 */
export async function executeAssignPlatformAdmin(
  callerAuth: PlatformCallerAuthContext | null | undefined,
  rawInput: Partial<AssignPlatformAdminInput> | null | undefined,
  deps: TenantCoreDependencies
): Promise<PlatformAdminRecord> {
  const actor = await verifyPlatformAdminCaller(
    callerAuth,
    deps.getPlatformAdmin,
    'platform.admins.manage'
  );

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Platform admin payload is required.');
  }

  const targetUid = typeof rawInput.targetUid === 'string' ? rawInput.targetUid.trim() : '';
  if (!targetUid || !VALID_UID_PATTERN.test(targetUid)) {
    throw new ProvisioningError('invalid-argument', 'Valid targetUid is required.');
  }

  const platformRole = rawInput.platformRole;
  if (!isPlatformRole(platformRole)) {
    throw new ProvisioningError('invalid-argument', 'Invalid platform role.');
  }

  const status = rawInput.status ?? 'ACTIVE';
  if (status !== 'ACTIVE' && status !== 'INACTIVE' && status !== 'SUSPENDED') {
    throw new ProvisioningError('invalid-argument', 'Invalid platform admin status.');
  }

  if (targetUid === actor.uid && (platformRole !== actor.platformRole || status !== 'ACTIVE')) {
    throw new ProvisioningError(
      'permission-denied',
      'Platform administrators cannot demote or deactivate their own active platform account.'
    );
  }

  // Authoritative Firebase Admin Auth verification of the target user
  const authUser = await deps.getAuthUserByUid(targetUid);
  if (!authUser) {
    throw new ProvisioningError(
      'not-found',
      'Target Firebase Authentication user does not exist.'
    );
  }

  if (authUser.uid !== targetUid) {
    throw new ProvisioningError(
      'failed-precondition',
      'Target Firebase Authentication UID mismatch.'
    );
  }

  if (authUser.disabled) {
    throw new ProvisioningError(
      'failed-precondition',
      'Target Firebase Authentication account is disabled and cannot be assigned platform privileges.'
    );
  }

  if (!authUser.emailVerified) {
    throw new ProvisioningError(
      'failed-precondition',
      'Target Firebase Authentication email must be verified before assigning platform privileges.'
    );
  }

  const authEmail =
    typeof authUser.email === 'string' ? normalizeEmail(authUser.email) : '';
  if (!authEmail || !BASIC_EMAIL_PATTERN.test(authEmail)) {
    throw new ProvisioningError(
      'failed-precondition',
      'Target Firebase Authentication account is missing a valid email address.'
    );
  }

  if (typeof rawInput.email === 'string' && rawInput.email.trim().length > 0) {
    if (normalizeEmail(rawInput.email) !== authEmail) {
      throw new ProvisioningError(
        'invalid-argument',
        'Requested email does not match the verified Firebase Authentication account email.'
      );
    }
  }

  const authDisplayName =
    typeof authUser.displayName === 'string' ? authUser.displayName.trim() : '';
  const requestedDisplayName =
    typeof rawInput.displayName === 'string' ? rawInput.displayName.trim() : '';

  let authoritativeDisplayName: string;
  if (authDisplayName.length > 0) {
    authoritativeDisplayName = authDisplayName.slice(0, 120);
  } else {
    if (!requestedDisplayName || requestedDisplayName.length > 120) {
      throw new ProvisioningError(
        'invalid-argument',
        'Target user has no display name in Firebase Authentication; provide a valid display name (1–120 characters).'
      );
    }
    authoritativeDisplayName = requestedDisplayName;
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTenantTransaction(async (tx) => {
    const existing = await tx.getPlatformAdmin(targetUid);
    const record: PlatformAdminRecord = {
      uid: authUser.uid,
      email: authEmail,
      displayName: authoritativeDisplayName,
      platformRole,
      status,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      createdByUid: existing?.createdByUid ?? actor.uid,
      updatedByUid: actor.uid,
    };

    await tx.setPlatformAdmin(record);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: existing ? 'platform_admin.status_changed' : 'platform_admin.assigned',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.platformRole,
          tenantId: 'platform',
        },
        target: {
          resourceType: 'platform_admin',
          resourceId: authUser.uid,
          tenantId: 'platform',
        },
        metadata: {
          platformRole,
          status,
        },
      })
    );

    return record;
  });
}
