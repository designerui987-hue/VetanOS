import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
} from '../provisioningCore';
import {
  AuditEventOutcome,
  AuditEventRecord,
  AuditEventTarget,
  AuditEventType,
  TrustedAuthPrincipal,
  authorizeAction,
  isSupportedRole,
  isValidAccountStatus,
  sanitizeAuditMetadata,
} from '../rbac';
import { resolveAndVerifyOperationalTenant } from '../tenant/tenantCore';
import type { TenantRecord } from '../tenant/types';
import type {
  AuditLogDto,
  GetAuditLogDetailsInput,
  ListAuditLogsInput,
  ListAuditLogsResult,
} from './types';

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const VALID_OUTCOMES: readonly AuditEventOutcome[] = ['SUCCESS', 'DENIED', 'FAILED'];
const VALID_RESOURCE_TYPES: readonly AuditEventTarget['resourceType'][] = [
  'tenant',
  'platform_admin',
  'employee',
  'invitation',
  'user',
  'payroll_run',
  'attendance_record',
  'attendance_correction',
];

export interface StoredAuditLogRecord extends AuditEventRecord {
  eventId: string;
}

export interface AuditQueryFilter {
  tenantId: string;
  eventType?: AuditEventType;
  outcome?: AuditEventOutcome;
  actorUid?: string;
  targetResourceType?: AuditEventTarget['resourceType'];
  targetResourceId?: string;
  fromIso?: string;
  toIso?: string;
  limit: number;
  cursor?: string | null;
}

export interface AuditCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  queryAuditLogs: (
    filter: AuditQueryFilter
  ) => Promise<{ records: StoredAuditLogRecord[]; nextCursor: string | null }>;
  getAuditLogById: (eventId: string) => Promise<StoredAuditLogRecord | null>;
}

export function toAuditLogDto(record: StoredAuditLogRecord): AuditLogDto {
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    outcome: record.outcome,
    occurredAtIso: record.occurredAtIso,
    actorUid: record.actor.uid,
    actorRole: record.actor.role,
    actorEmployeeId: record.actor.employeeId ?? null,
    targetResourceType: record.target.resourceType,
    targetResourceId: record.target.resourceId,
    targetEmployeeId: record.target.employeeId ?? null,
    metadata: sanitizeAuditMetadata(record.metadata),
  };
}

function validateIsoTimestamp(raw: unknown, fieldName: string): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new ProvisioningError('invalid-argument', `${fieldName} must be an ISO timestamp string.`);
  }
  const trimmed = raw.trim();
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    throw new ProvisioningError('invalid-argument', `${fieldName} is not a valid ISO timestamp.`);
  }
  return new Date(ms).toISOString();
}

async function verifyAuditViewerCaller(
  callerAuth: CallerAuthContext | null | undefined,
  deps: AuditCoreDependencies
): Promise<{ profile: StoredUserProfileRecord; principal: TrustedAuthPrincipal }> {
  if (!callerAuth || typeof callerAuth.uid !== 'string' || !callerAuth.uid.trim()) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required.');
  }
  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your company email must be verified before viewing audit logs.'
    );
  }

  const profile = await deps.getUserProfile(callerAuth.uid.trim());
  if (!profile) {
    throw new ProvisioningError(
      'permission-denied',
      'No verified VetanOS user profile exists for your account.'
    );
  }
  if (!isSupportedRole(profile.role) || !isValidAccountStatus(profile.status)) {
    throw new ProvisioningError('permission-denied', 'Your account profile is invalid.');
  }
  if (profile.status !== 'ACTIVE') {
    throw new ProvisioningError('permission-denied', 'Only ACTIVE accounts may view audit logs.');
  }

  await resolveAndVerifyOperationalTenant(profile.tenantId, deps.getTenantById);

  const principal: TrustedAuthPrincipal = {
    uid: profile.uid,
    email: profile.email,
    emailVerified: true,
    tenantId: profile.tenantId,
    employeeId: profile.employeeId,
    role: profile.role,
    status: profile.status,
    sessionMode: 'live',
  };

  const decision = authorizeAction(principal, 'administration.view_audit_logs', {
    tenantId: profile.tenantId,
    environment: 'live',
  });
  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  return { profile, principal };
}

export async function executeListAuditLogs(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ListAuditLogsInput> | null | undefined,
  deps: AuditCoreDependencies
): Promise<ListAuditLogsResult> {
  const { profile } = await verifyAuditViewerCaller(callerAuth, deps);
  const input = rawInput ?? {};

  if (input.tenantId !== undefined && input.tenantId.trim() !== profile.tenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant audit log access is strictly prohibited.'
    );
  }

  const eventType =
    typeof input.eventType === 'string' &&
    input.eventType.trim() !== '' &&
    input.eventType !== 'ALL'
      ? (input.eventType.trim() as AuditEventType)
      : undefined;

  let outcome: AuditEventOutcome | undefined;
  if (input.outcome && input.outcome !== 'ALL') {
    if (!(VALID_OUTCOMES as readonly string[]).includes(input.outcome)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported audit outcome filter.');
    }
    outcome = input.outcome;
  }

  const actorUid =
    typeof input.actorUid === 'string' && input.actorUid.trim() !== ''
      ? input.actorUid.trim()
      : undefined;
  if (actorUid && !VALID_ID_PATTERN.test(actorUid)) {
    throw new ProvisioningError('invalid-argument', 'Invalid actorUid filter.');
  }

  let targetResourceType: AuditEventTarget['resourceType'] | undefined;
  if (input.targetResourceType && input.targetResourceType !== 'ALL') {
    if (!(VALID_RESOURCE_TYPES as readonly string[]).includes(input.targetResourceType)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported targetResourceType filter.');
    }
    targetResourceType = input.targetResourceType;
  }

  const targetResourceId =
    typeof input.targetResourceId === 'string' && input.targetResourceId.trim() !== ''
      ? input.targetResourceId.trim()
      : undefined;
  if (targetResourceId && !VALID_ID_PATTERN.test(targetResourceId)) {
    throw new ProvisioningError('invalid-argument', 'Invalid targetResourceId filter.');
  }

  const activeEqualityFilters = [
    eventType,
    outcome,
    actorUid,
    targetResourceType,
    targetResourceId,
  ].filter((v) => v !== undefined).length;
  if (activeEqualityFilters > 1) {
    throw new ProvisioningError(
      'invalid-argument',
      'At most one equality filter (eventType, outcome, actorUid, targetResourceType, or targetResourceId) may be applied per query.'
    );
  }

  const fromIso = validateIsoTimestamp(input.fromIso, 'fromIso');
  const toIso = validateIsoTimestamp(input.toIso, 'toIso');
  if (fromIso && toIso && fromIso > toIso) {
    throw new ProvisioningError('invalid-argument', 'fromIso must be earlier than or equal to toIso.');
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

  const res = await deps.queryAuditLogs({
    tenantId: profile.tenantId,
    eventType,
    outcome,
    actorUid,
    targetResourceType,
    targetResourceId,
    fromIso,
    toIso,
    limit,
    cursor,
  });

  const safeEvents = res.records
    .filter(
      (r) =>
        r.tenantId === profile.tenantId &&
        r.tenantId !== '__platform__' &&
        r.target.tenantId === profile.tenantId
    )
    .map(toAuditLogDto);

  return {
    events: safeEvents,
    nextCursor: res.nextCursor,
    hasMore: res.nextCursor !== null,
  };
}

export async function executeGetAuditLogDetails(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<GetAuditLogDetailsInput> | null | undefined,
  deps: AuditCoreDependencies
): Promise<AuditLogDto> {
  const { profile } = await verifyAuditViewerCaller(callerAuth, deps);
  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Audit eventId is required.');
  }
  if (rawInput.tenantId !== undefined && rawInput.tenantId.trim() !== profile.tenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant audit log access is strictly prohibited.'
    );
  }

  const eventId = typeof rawInput.eventId === 'string' ? rawInput.eventId.trim() : '';
  if (!eventId || !VALID_ID_PATTERN.test(eventId)) {
    throw new ProvisioningError('invalid-argument', 'A valid audit eventId is required.');
  }

  const record = await deps.getAuditLogById(eventId);
  if (
    !record ||
    record.tenantId !== profile.tenantId ||
    record.tenantId === '__platform__' ||
    record.target.tenantId !== profile.tenantId
  ) {
    throw new ProvisioningError('not-found', 'Audit log entry was not found.');
  }

  return toAuditLogDto(record);
}
