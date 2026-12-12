import {
  AuditEventRecord,
  RoleCode,
  TrustedAuthPrincipal,
  authorizeAction,
  createSafeAuditEvent,
  isSupportedRole,
  isValidAccountStatus,
  roleHasPermission,
} from '../rbac';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
  normalizeEmail,
} from '../provisioningCore';
import { resolveAndVerifyOperationalTenant } from '../tenant/tenantCore';
import type { TenantRecord } from '../tenant/types';
import {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendancePunchResult,
  AttendanceRecordDoc,
  AttendanceScopeKind,
  AttendanceSnapshot,
  AttendanceStatus,
  CorrectableAttendanceStatus,
  ListAttendanceCorrectionsInput,
  ListAttendanceCorrectionsResult,
  ListAttendanceInput,
  ListAttendanceResult,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
  buildAttendanceId,
  isCorrectableAttendanceStatus,
  isValidAttendanceStatus,
  isValidBusinessDate,
  isValidCorrectionStatus,
  istDateAndTimeToUtcIso,
  resolveIstDateTime,
} from './types';

/**
 * Authoritative VetanOS Attendance Backend Core (TASK 04.3).
 *
 * Security & Concurrency Guarantees:
 * - Derives UID, tenantId, employeeId, and role strictly from verified Firebase Auth +
 *   stored Firestore `/users/{uid}` profile — NEVER trusts client-supplied authority fields.
 * - Reuses TASK 04.1 centralized RBAC (`authorizeAction` & `roleHasPermission`) with zero
 *   duplicate role matrices.
 * - Executes check-in, check-out, correction request, and correction review inside atomic
 *   transactions (`runTransaction`) to prevent duplicate punches or conflicting approvals.
 * - Enforces strict self-approval denial (even for `SUPER_ADMIN`) on attendance corrections.
 * - Enforces server-verified reporting-team boundaries for `MANAGER` (never trusts client team IDs).
 * - Emits sanitized immutable `AuditEventRecord` entries on every state-changing action.
 */

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const IDEMPOTENCY_KEY_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;
/** Late threshold in IST: 10:00 (600 minutes past midnight IST). */
const LATE_THRESHOLD_IST_MINUTES = 10 * 60;
/** Half-day minimum threshold: < 240 minutes (4 hours) on checkout. */
const HALF_DAY_MAX_MINUTES = 240;

export interface AttendanceTransactionContext {
  getAttendanceRecord: (attendanceId: string) => Promise<AttendanceRecordDoc | null>;
  setAttendanceRecord: (record: AttendanceRecordDoc) => Promise<void>;
  getCorrection: (correctionId: string) => Promise<AttendanceCorrectionDoc | null>;
  setCorrection: (correction: AttendanceCorrectionDoc) => Promise<void>;
  writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
}

export interface AttendanceCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById?: (tenantId: string) => Promise<TenantRecord | null>;
  /**
   * Server-resolved reporting subtree employee IDs for a MANAGER within a tenant.
   * Must NEVER be populated from client-supplied request payloads.
   */
  getDirectReportEmployeeIds: (tenantId: string, managerEmployeeId: string) => Promise<string[]>;
  /** Optional indicator of whether the tenant's trusted `/employees` reporting hierarchy exists. */
  isTeamHierarchyReady?: (tenantId: string) => Promise<boolean>;
  /** Executes read-then-write operations atomically (maps to Firestore `db.runTransaction`). */
  runTransaction: <T>(fn: (tx: AttendanceTransactionContext) => Promise<T>) => Promise<T>;
  /** Server-side filtered attendance query (scoped strictly inside `tenantId`). */
  queryAttendanceRecords: (params: {
    tenantId: string;
    employeeIds?: readonly string[];
    fromDate?: string;
    toDate?: string;
    status?: AttendanceStatus;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ records: AttendanceRecordDoc[]; nextCursor: string | null }>;
  /** Server-side filtered correction query (scoped strictly inside `tenantId`). */
  queryCorrections: (params: {
    tenantId: string;
    employeeIds?: readonly string[];
    status?: AttendanceCorrectionDoc['status'];
    limit: number;
    cursor?: string | null;
  }) => Promise<{ corrections: AttendanceCorrectionDoc[]; nextCursor: string | null }>;
  /** Authoritative server clock provider (injectable for deterministic tests). */
  now?: () => Date;
  /** Deterministic or UUID generator for correction document IDs. */
  generateCorrectionId?: () => string;
}

function getServerNow(deps: AttendanceCoreDependencies): Date {
  return deps.now ? deps.now() : new Date();
}

function validateIdempotencyKey(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(raw.trim())) {
    throw new ProvisioningError(
      'invalid-argument',
      'Idempotency key must be 8–64 alphanumeric, hyphen, or underscore characters.'
    );
  }
  return raw.trim();
}

/**
 * Verifies the caller's Firebase Auth identity and loads their authoritative `/users/{uid}`
 * profile from Firestore. Never trusts client-supplied UID, email, role, tenantId, or employeeId.
 */
async function resolveVerifiedLiveCaller(
  callerAuth: CallerAuthContext | null,
  deps: AttendanceCoreDependencies
): Promise<{ principal: TrustedAuthPrincipal; profile: StoredUserProfileRecord }> {
  if (!callerAuth || typeof callerAuth.uid !== 'string' || !callerAuth.uid.trim()) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required.');
  }

  const uid = callerAuth.uid.trim();
  if (!VALID_ID_PATTERN.test(uid) || uid.length > 128) {
    throw new ProvisioningError('unauthenticated', 'Authenticated user identifier is invalid.');
  }

  if (callerAuth.emailVerified !== true) {
    throw new ProvisioningError(
      'failed-precondition',
      'Company email verification is required before accessing attendance operations.'
    );
  }

  const tokenEmail =
    typeof callerAuth.email === 'string' && callerAuth.email.trim()
      ? normalizeEmail(callerAuth.email)
      : '';
  if (!tokenEmail) {
    throw new ProvisioningError(
      'failed-precondition',
      'Authenticated token is missing a verified company email.'
    );
  }

  const profile = await deps.getUserProfile(uid);
  if (!profile) {
    throw new ProvisioningError(
      'permission-denied',
      'No provisioned VetanOS user profile found for your account.'
    );
  }

  if (profile.uid !== uid || normalizeEmail(profile.email) !== tokenEmail) {
    throw new ProvisioningError(
      'failed-precondition',
      'Stored user profile identity does not match authenticated credentials.'
    );
  }

  if (!isSupportedRole(profile.role)) {
    throw new ProvisioningError('permission-denied', 'User profile contains an unsupported role.');
  }

  if (!isValidAccountStatus(profile.status) || profile.status !== 'ACTIVE') {
    throw new ProvisioningError(
      'permission-denied',
      'Only ACTIVE employee accounts may access attendance operations.'
    );
  }

  if (
    !profile.tenantId ||
    !VALID_ID_PATTERN.test(profile.tenantId) ||
    !profile.employeeId ||
    !VALID_ID_PATTERN.test(profile.employeeId)
  ) {
    throw new ProvisioningError(
      'failed-precondition',
      'User profile is missing valid tenantId or employeeId bindings.'
    );
  }

  if (deps.getTenantById) {
    await resolveAndVerifyOperationalTenant(profile.tenantId, deps.getTenantById);
  }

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

  return { principal, profile };
}

/** Rejects attempts by clients to spoof a different tenantId or employeeId on self-service actions. */
function rejectSpoofedSelfTarget(
  profile: StoredUserProfileRecord,
  clientTenantId?: string,
  clientEmployeeId?: string
): void {
  if (clientTenantId !== undefined && clientTenantId.trim() !== profile.tenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant requests are strictly prohibited. Tenant membership is derived from your verified profile.'
    );
  }
  if (clientEmployeeId !== undefined && clientEmployeeId.trim() !== profile.employeeId) {
    throw new ProvisioningError(
      'permission-denied',
      'Employees may only punch or request corrections for their own verified employee identity.'
    );
  }
}

export function resolveAttendanceRegisterScope(role: RoleCode): AttendanceScopeKind {
  if (roleHasPermission(role, 'attendance.view_all')) return 'organization';
  if (roleHasPermission(role, 'attendance.view_team')) return 'team';
  if (roleHasPermission(role, 'attendance.view_own')) return 'self';
  return 'none';
}

function buildSnapshot(rec: AttendanceRecordDoc): AttendanceSnapshot {
  return {
    checkInAt: rec.checkInAt,
    checkOutAt: rec.checkOutAt,
    workedMinutes: rec.workedMinutes,
    attendanceStatus: rec.attendanceStatus,
    checkInState: rec.checkInState,
  };
}

// ============================================================================
// A. CHECK-IN (Transactional, Idempotent, Server-Timestamped)
// ============================================================================

export async function executeAttendanceCheckIn(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<AttendanceCheckInInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<AttendancePunchResult> {
  const { principal, profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  rejectSpoofedSelfTarget(profile, input.tenantId, input.employeeId);

  const authz = authorizeAction(principal, 'attendance.check_in', {
    tenantId: profile.tenantId,
    targetUid: profile.uid,
    targetEmployeeId: profile.employeeId,
    environment: 'live',
    scope: 'self',
  });
  if (!authz.allowed) {
    throw new ProvisioningError('permission-denied', authz.message);
  }

  const idempotencyKey = validateIdempotencyKey(input.idempotencyKey);
  const serverNow = getServerNow(deps);
  const nowIso = serverNow.toISOString();
  const ist = resolveIstDateTime(serverNow);

  if (input.expectedWorkDate !== undefined && input.expectedWorkDate.trim() !== '') {
    const expected = input.expectedWorkDate.trim();
    if (!isValidBusinessDate(expected)) {
      throw new ProvisioningError(
        'invalid-argument',
        'expectedWorkDate must be a valid YYYY-MM-DD calendar date.'
      );
    }
    if (expected !== ist.workDate) {
      throw new ProvisioningError(
        'failed-precondition',
        `Check-in date mismatch: server IST business date is ${ist.workDate}, not ${expected}.`
      );
    }
  }

  const attendanceId = buildAttendanceId(profile.tenantId, profile.employeeId, ist.workDate);
  const initialStatus: AttendanceStatus =
    ist.minutesSinceMidnight > LATE_THRESHOLD_IST_MINUTES ? 'LATE' : 'PRESENT';

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getAttendanceRecord(attendanceId);

    if (existing) {
      // Safe idempotent retry if the exact same idempotencyKey was already committed
      if (
        idempotencyKey &&
        existing.checkInIdempotencyKey &&
        existing.checkInIdempotencyKey === idempotencyKey
      ) {
        return { record: existing, idempotentReplay: true };
      }

      if (existing.checkInState === 'CHECKED_IN' || existing.checkInAt !== null) {
        throw new ProvisioningError(
          'already-exists',
          existing.checkInState === 'CHECKED_OUT'
            ? `Attendance for ${ist.workDate} is already completed (checked out). Submit a correction request if an adjustment is required.`
            : `An open check-in session already exists for ${ist.workDate}.`
        );
      }
    }

    const record: AttendanceRecordDoc = {
      attendanceId,
      tenantId: profile.tenantId,
      employeeId: profile.employeeId,
      userUid: profile.uid,
      workDate: ist.workDate,
      checkInAt: nowIso,
      checkOutAt: null,
      workedMinutes: 0,
      attendanceStatus: initialStatus,
      checkInState: 'CHECKED_IN',
      source: 'WEB_SELF_SERVICE',
      latestCorrectionId: existing?.latestCorrectionId ?? null,
      latestCorrectionStatus: existing?.latestCorrectionStatus ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      createdByUid: existing?.createdByUid ?? profile.uid,
      updatedByUid: profile.uid,
      checkInIdempotencyKey: idempotencyKey,
      checkOutIdempotencyKey: null,
    };

    await tx.setAttendanceRecord(record);

    const auditEvent = createSafeAuditEvent({
      eventType: 'attendance.checked_in',
      outcome: 'SUCCESS',
      occurredAtIso: nowIso,
      actor: {
        uid: profile.uid,
        role: profile.role,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      target: {
        resourceType: 'attendance_record',
        resourceId: attendanceId,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      metadata: {
        workDate: ist.workDate,
        attendanceStatus: initialStatus,
        source: 'WEB_SELF_SERVICE',
      },
    });
    await tx.writeAuditEvent(auditEvent);

    return { record, idempotentReplay: false };
  });
}

// ============================================================================
// B. CHECK-OUT (Transactional, Idempotent, Preserves Original Check-In)
// ============================================================================

export async function executeAttendanceCheckOut(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<AttendanceCheckOutInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<AttendancePunchResult> {
  const { principal, profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  rejectSpoofedSelfTarget(profile, input.tenantId, input.employeeId);

  const authz = authorizeAction(principal, 'attendance.check_out', {
    tenantId: profile.tenantId,
    targetUid: profile.uid,
    targetEmployeeId: profile.employeeId,
    environment: 'live',
    scope: 'self',
  });
  if (!authz.allowed) {
    throw new ProvisioningError('permission-denied', authz.message);
  }

  const idempotencyKey = validateIdempotencyKey(input.idempotencyKey);
  const serverNow = getServerNow(deps);
  const nowIso = serverNow.toISOString();
  const ist = resolveIstDateTime(serverNow);

  const workDate =
    input.workDate !== undefined && input.workDate.trim() !== ''
      ? input.workDate.trim()
      : ist.workDate;

  if (!isValidBusinessDate(workDate)) {
    throw new ProvisioningError(
      'invalid-argument',
      'workDate must be a valid YYYY-MM-DD business date.'
    );
  }
  if (workDate !== ist.workDate) {
    throw new ProvisioningError(
      'failed-precondition',
      `Live check-out is only allowed for the active IST business date (${ist.workDate}). Use an attendance correction request for historical dates.`
    );
  }

  const attendanceId = buildAttendanceId(profile.tenantId, profile.employeeId, workDate);

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getAttendanceRecord(attendanceId);

    if (!existing || !existing.checkInAt || existing.checkInState === 'NOT_CHECKED_IN') {
      throw new ProvisioningError(
        'failed-precondition',
        `Cannot check out before checking in for ${workDate}.`
      );
    }

    if (existing.tenantId !== profile.tenantId || existing.employeeId !== profile.employeeId) {
      throw new ProvisioningError(
        'permission-denied',
        'Attendance record ownership mismatch.'
      );
    }

    // Safe idempotent replay if exact checkOutIdempotencyKey already committed
    if (
      existing.checkInState === 'CHECKED_OUT' &&
      idempotencyKey &&
      existing.checkOutIdempotencyKey &&
      existing.checkOutIdempotencyKey === idempotencyKey
    ) {
      return { record: existing, idempotentReplay: true };
    }

    if (existing.checkInState === 'CHECKED_OUT' || existing.checkOutAt !== null) {
      throw new ProvisioningError(
        'failed-precondition',
        `Check-out has already been recorded for ${workDate}. Submit a correction request if timing requires adjustment.`
      );
    }

    const checkInMs = Date.parse(existing.checkInAt);
    const checkOutMs = serverNow.getTime();
    if (!Number.isFinite(checkInMs) || checkOutMs <= checkInMs) {
      throw new ProvisioningError(
        'failed-precondition',
        'Invalid timestamp transition: check-out time must be strictly later than check-in time.'
      );
    }

    const workedMinutes = Math.max(1, Math.round((checkOutMs - checkInMs) / 60000));
    const finalStatus: AttendanceStatus =
      workedMinutes < HALF_DAY_MAX_MINUTES ? 'HALF_DAY' : existing.attendanceStatus;

    // Preserve original checkInAt, createdAt, and createdByUid immutably
    const updated: AttendanceRecordDoc = {
      ...existing,
      checkOutAt: nowIso,
      workedMinutes,
      attendanceStatus: finalStatus,
      checkInState: 'CHECKED_OUT',
      updatedAt: nowIso,
      updatedByUid: profile.uid,
      checkOutIdempotencyKey: idempotencyKey,
    };

    await tx.setAttendanceRecord(updated);

    const auditEvent = createSafeAuditEvent({
      eventType: 'attendance.checked_out',
      outcome: 'SUCCESS',
      occurredAtIso: nowIso,
      actor: {
        uid: profile.uid,
        role: profile.role,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      target: {
        resourceType: 'attendance_record',
        resourceId: attendanceId,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      metadata: {
        workDate,
        workedMinutes,
        attendanceStatus: finalStatus,
      },
    });
    await tx.writeAuditEvent(auditEvent);

    return { record: updated, idempotentReplay: false };
  });
}

// ============================================================================
// C. SCOPED ATTENDANCE REGISTER (Server-Side RBAC, Date/Status Filters, Pagination)
// ============================================================================

export async function executeListAttendanceRecords(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<ListAttendanceInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<ListAttendanceResult> {
  const { principal, profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  const scope = resolveAttendanceRegisterScope(profile.role);
  if (scope === 'none') {
    throw new ProvisioningError(
      'permission-denied',
      `Role ${profile.role} is not authorized to view attendance records.`
    );
  }

  const fromDate = input.fromDate?.trim() || undefined;
  const toDate = input.toDate?.trim() || undefined;
  if (fromDate && !isValidBusinessDate(fromDate)) {
    throw new ProvisioningError('invalid-argument', 'fromDate must be a valid YYYY-MM-DD date.');
  }
  if (toDate && !isValidBusinessDate(toDate)) {
    throw new ProvisioningError('invalid-argument', 'toDate must be a valid YYYY-MM-DD date.');
  }
  if (fromDate && toDate && fromDate > toDate) {
    throw new ProvisioningError('invalid-argument', 'fromDate cannot be later than toDate.');
  }

  let statusFilter: AttendanceStatus | undefined;
  if (input.status && input.status !== 'ALL') {
    if (!isValidAttendanceStatus(input.status)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported attendance status filter.');
    }
    statusFilter = input.status;
  }

  const rawPageSize = typeof input.pageSize === 'number' ? Math.floor(input.pageSize) : DEFAULT_PAGE_SIZE;
  const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, Number.isFinite(rawPageSize) ? rawPageSize : DEFAULT_PAGE_SIZE));

  const requestedEmployeeId = input.employeeId?.trim() || undefined;
  if (requestedEmployeeId && !VALID_ID_PATTERN.test(requestedEmployeeId)) {
    throw new ProvisioningError('invalid-argument', 'Invalid employeeId filter.');
  }

  const serverWorkDate = resolveIstDateTime(getServerNow(deps)).workDate;
  let employeeIdsFilter: string[] | undefined;
  let teamHierarchyReady = true;

  if (scope === 'self') {
    if (requestedEmployeeId && requestedEmployeeId !== profile.employeeId) {
      throw new ProvisioningError(
        'permission-denied',
        'Employees can only view their own attendance records.'
      );
    }
    const check = authorizeAction(principal, 'attendance.view_own', {
      tenantId: profile.tenantId,
      targetEmployeeId: profile.employeeId,
      environment: 'live',
    });
    if (!check.allowed) {
      throw new ProvisioningError('permission-denied', check.message);
    }
    employeeIdsFilter = [profile.employeeId];
  } else if (scope === 'team') {
    const directReports = await deps.getDirectReportEmployeeIds(
      profile.tenantId,
      profile.employeeId
    );
    teamHierarchyReady = deps.isTeamHierarchyReady
      ? await deps.isTeamHierarchyReady(profile.tenantId)
      : directReports.length > 0;

    const allowedTeamSet = new Set<string>([profile.employeeId, ...directReports]);
    if (requestedEmployeeId) {
      if (!allowedTeamSet.has(requestedEmployeeId)) {
        throw new ProvisioningError(
          'permission-denied',
          'Managers can only view attendance for themselves and their verified reporting team.'
        );
      }
      employeeIdsFilter = [requestedEmployeeId];
    } else {
      employeeIdsFilter = Array.from(allowedTeamSet);
    }
  } else {
    // Organization scope (`attendance.view_all`) strictly bound to caller's own tenant
    const check = authorizeAction(principal, 'attendance.view_all', {
      tenantId: profile.tenantId,
      environment: 'live',
    });
    if (!check.allowed) {
      throw new ProvisioningError('permission-denied', check.message);
    }
    if (requestedEmployeeId) {
      employeeIdsFilter = [requestedEmployeeId];
    }
  }

  const result = await deps.queryAttendanceRecords({
    tenantId: profile.tenantId,
    employeeIds: employeeIdsFilter,
    fromDate,
    toDate,
    status: statusFilter,
    limit,
    cursor: input.cursor ?? null,
  });

  // Defense-in-depth tenant & employee scope enforcement
  const allowedSet = employeeIdsFilter ? new Set(employeeIdsFilter) : null;
  const safeRecords = result.records.filter(
    (rec) =>
      rec.tenantId === profile.tenantId &&
      (!allowedSet || allowedSet.has(rec.employeeId))
  );

  return {
    records: safeRecords,
    nextCursor: result.nextCursor,
    scope,
    serverWorkDate,
    teamHierarchyReady,
  };
}

// ============================================================================
// D. ATTENDANCE CORRECTION REQUEST (Self-Only, Preserves Original Snapshot)
// ============================================================================

export async function executeRequestAttendanceCorrection(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<RequestAttendanceCorrectionInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<AttendanceCorrectionDoc> {
  const { principal, profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  rejectSpoofedSelfTarget(profile, input.tenantId, input.employeeId);

  const authz = authorizeAction(principal, 'attendance.request_regularization', {
    tenantId: profile.tenantId,
    targetUid: profile.uid,
    targetEmployeeId: profile.employeeId,
    environment: 'live',
    scope: 'self',
  });
  if (!authz.allowed) {
    throw new ProvisioningError('permission-denied', authz.message);
  }

  const workDate = typeof input.workDate === 'string' ? input.workDate.trim() : '';
  if (!isValidBusinessDate(workDate)) {
    throw new ProvisioningError('invalid-argument', 'workDate must be a valid YYYY-MM-DD date.');
  }

  const serverNow = getServerNow(deps);
  const nowIso = serverNow.toISOString();
  const serverWorkDate = resolveIstDateTime(serverNow).workDate;

  if (workDate > serverWorkDate) {
    throw new ProvisioningError(
      'invalid-argument',
      `Attendance corrections cannot be submitted for a future IST date (${workDate}).`
    );
  }

  const requestedCheckInIso = istDateAndTimeToUtcIso(
    workDate,
    typeof input.requestedCheckInTimeIst === 'string' ? input.requestedCheckInTimeIst : ''
  );
  const requestedCheckOutIso = istDateAndTimeToUtcIso(
    workDate,
    typeof input.requestedCheckOutTimeIst === 'string' ? input.requestedCheckOutTimeIst : ''
  );

  if (!requestedCheckInIso || !requestedCheckOutIso) {
    throw new ProvisioningError(
      'invalid-argument',
      'Requested check-in and check-out times must use valid 24-hour HH:mm IST format.'
    );
  }

  const reqInMs = Date.parse(requestedCheckInIso);
  const reqOutMs = Date.parse(requestedCheckOutIso);
  if (reqOutMs <= reqInMs) {
    throw new ProvisioningError(
      'invalid-argument',
      'Requested check-out time must be strictly later than check-in time on the same work date.'
    );
  }

  const requestedMinutes = Math.round((reqOutMs - reqInMs) / 60000);
  const defaultRequestedStatus: CorrectableAttendanceStatus =
    requestedMinutes < HALF_DAY_MAX_MINUTES ? 'HALF_DAY' : 'PRESENT';

  const requestedStatus: CorrectableAttendanceStatus =
    input.requestedStatus !== undefined
      ? (() => {
          if (!isCorrectableAttendanceStatus(input.requestedStatus)) {
            throw new ProvisioningError(
              'invalid-argument',
              'requestedStatus must be PRESENT, LATE, or HALF_DAY.'
            );
          }
          return input.requestedStatus;
        })()
      : defaultRequestedStatus;

  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 5 || reason.length > 500) {
    throw new ProvisioningError(
      'invalid-argument',
      'Please provide a correction reason between 5 and 500 characters.'
    );
  }

  const attendanceId = buildAttendanceId(profile.tenantId, profile.employeeId, workDate);
  const correctionId = deps.generateCorrectionId
    ? deps.generateCorrectionId()
    : `corr_${profile.tenantId}_${profile.employeeId}_${workDate}_${serverNow.getTime()}`;

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getAttendanceRecord(attendanceId);

    if (existing) {
      if (existing.tenantId !== profile.tenantId || existing.employeeId !== profile.employeeId) {
        throw new ProvisioningError(
          'permission-denied',
          'Cannot request correction against another employee or tenant record.'
        );
      }
      if (existing.latestCorrectionStatus === 'PENDING') {
        throw new ProvisioningError(
          'already-exists',
          `A pending attendance correction already exists for ${workDate}.`
        );
      }
      if (existing.latestCorrectionStatus === 'APPROVED') {
        throw new ProvisioningError(
          'failed-precondition',
          `Attendance for ${workDate} already has an approved correction and cannot be modified by self-service.`
        );
      }
    }

    const baseRecord: AttendanceRecordDoc = existing ?? {
      attendanceId,
      tenantId: profile.tenantId,
      employeeId: profile.employeeId,
      userUid: profile.uid,
      workDate,
      checkInAt: null,
      checkOutAt: null,
      workedMinutes: 0,
      attendanceStatus: 'ABSENT',
      checkInState: 'NOT_CHECKED_IN',
      source: 'WEB_SELF_SERVICE',
      latestCorrectionId: null,
      latestCorrectionStatus: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdByUid: profile.uid,
      updatedByUid: profile.uid,
      checkInIdempotencyKey: null,
      checkOutIdempotencyKey: null,
    };

    const originalSnapshot = buildSnapshot(baseRecord);

    const correction: AttendanceCorrectionDoc = {
      correctionId,
      attendanceId,
      tenantId: profile.tenantId,
      employeeId: profile.employeeId,
      requesterUid: profile.uid,
      workDate,
      originalSnapshot,
      requestedCheckInAt: requestedCheckInIso,
      requestedCheckOutAt: requestedCheckOutIso,
      requestedStatus,
      reason,
      status: 'PENDING',
      createdAt: nowIso,
      updatedAt: nowIso,
      reviewedByUid: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewReason: null,
      appliedSnapshot: null,
    };

    const updatedAttendance: AttendanceRecordDoc = {
      ...baseRecord,
      attendanceStatus: 'PENDING_CORRECTION',
      latestCorrectionId: correctionId,
      latestCorrectionStatus: 'PENDING',
      updatedAt: nowIso,
      updatedByUid: profile.uid,
    };

    await tx.setCorrection(correction);
    await tx.setAttendanceRecord(updatedAttendance);

    const auditEvent = createSafeAuditEvent({
      eventType: 'attendance.correction_requested',
      outcome: 'SUCCESS',
      occurredAtIso: nowIso,
      actor: {
        uid: profile.uid,
        role: profile.role,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      target: {
        resourceType: 'attendance_correction',
        resourceId: correctionId,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      metadata: {
        attendanceId,
        workDate,
        requestedStatus,
        originalStatus: originalSnapshot.attendanceStatus,
      },
    });
    await tx.writeAuditEvent(auditEvent);

    return correction;
  });
}

// ============================================================================
// E. ATTENDANCE CORRECTION REVIEW (Anti-Self-Approval, Transactional, Audited)
// ============================================================================

export async function executeReviewAttendanceCorrection(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<ReviewAttendanceCorrectionInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<AttendanceCorrectionDoc> {
  const { principal, profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  const correctionId = typeof input.correctionId === 'string' ? input.correctionId.trim() : '';
  if (!correctionId || !VALID_ID_PATTERN.test(correctionId) || correctionId.length > 160) {
    throw new ProvisioningError('invalid-argument', 'A valid correctionId is required.');
  }

  const decision = input.decision;
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    throw new ProvisioningError(
      'invalid-argument',
      'Decision must be strictly APPROVED or REJECTED.'
    );
  }

  const reviewReason = typeof input.reviewReason === 'string' ? input.reviewReason.trim() : '';
  if (decision === 'REJECTED' && (reviewReason.length < 3 || reviewReason.length > 500)) {
    throw new ProvisioningError(
      'invalid-argument',
      'A rejection reason (3–500 characters) is required when rejecting an attendance correction.'
    );
  }
  if (reviewReason.length > 500) {
    throw new ProvisioningError('invalid-argument', 'Review reason must be 500 characters or fewer.');
  }

  // Verify base permission before resolving team membership
  if (!roleHasPermission(profile.role, 'attendance.review_regularization')) {
    throw new ProvisioningError(
      'permission-denied',
      `Role ${profile.role} is not authorized to review attendance corrections.`
    );
  }

  // Pre-load server-verified direct reports if caller is MANAGER
  const directReports =
    profile.role === 'MANAGER'
      ? await deps.getDirectReportEmployeeIds(profile.tenantId, profile.employeeId)
      : undefined;

  const serverNow = getServerNow(deps);
  const nowIso = serverNow.toISOString();

  return deps.runTransaction(async (tx) => {
    const correction = await tx.getCorrection(correctionId);
    if (!correction) {
      throw new ProvisioningError('not-found', 'Attendance correction request was not found.');
    }

    // Strict tenant isolation (applies unconditionally including SUPER_ADMIN)
    if (correction.tenantId !== profile.tenantId) {
      throw new ProvisioningError(
        'permission-denied',
        'Cross-tenant attendance correction reviews are strictly prohibited.'
      );
    }

    // Strict self-approval denial (applies unconditionally including SUPER_ADMIN)
    if (
      correction.requesterUid === profile.uid ||
      correction.employeeId === profile.employeeId
    ) {
      throw new ProvisioningError(
        'permission-denied',
        'Self-approval is strictly prohibited. Another authorized reviewer must decide your correction request.'
      );
    }

    // Centralized RBAC action check including team scope for MANAGER
    const authz = authorizeAction(principal, 'attendance.review_regularization', {
      tenantId: correction.tenantId,
      targetUid: correction.requesterUid,
      targetEmployeeId: correction.employeeId,
      teamEmployeeIds: directReports,
      scope: profile.role === 'MANAGER' ? 'team' : 'organization',
      disallowSelf: true,
      environment: 'live',
    });
    if (!authz.allowed) {
      throw new ProvisioningError('permission-denied', authz.message);
    }

    // Prevent duplicate or conflicting approvals/rejections
    if (correction.status !== 'PENDING') {
      throw new ProvisioningError(
        'failed-precondition',
        `Correction request has already been ${correction.status.toLowerCase()} and cannot be decided again.`
      );
    }

    const attendance = await tx.getAttendanceRecord(correction.attendanceId);
    if (!attendance || attendance.tenantId !== profile.tenantId) {
      throw new ProvisioningError(
        'not-found',
        'Associated attendance record was not found in the active tenant.'
      );
    }

    let appliedSnapshot: AttendanceSnapshot | null = null;
    let nextAttendance: AttendanceRecordDoc;

    if (decision === 'APPROVED') {
      const reqInMs = Date.parse(correction.requestedCheckInAt);
      const reqOutMs = Date.parse(correction.requestedCheckOutAt);
      if (!Number.isFinite(reqInMs) || !Number.isFinite(reqOutMs) || reqOutMs <= reqInMs) {
        throw new ProvisioningError(
          'failed-precondition',
          'Cannot approve correction with invalid requested timestamps.'
        );
      }
      const workedMinutes = Math.max(1, Math.round((reqOutMs - reqInMs) / 60000));
      nextAttendance = {
        ...attendance,
        checkInAt: correction.requestedCheckInAt,
        checkOutAt: correction.requestedCheckOutAt,
        workedMinutes,
        attendanceStatus: correction.requestedStatus,
        checkInState: 'CHECKED_OUT',
        source: 'CORRECTION_APPROVED',
        latestCorrectionId: correction.correctionId,
        latestCorrectionStatus: 'APPROVED',
        updatedAt: nowIso,
        updatedByUid: profile.uid,
      };
      appliedSnapshot = buildSnapshot(nextAttendance);
    } else {
      // Rejection MUST preserve original attendance values strictly intact
      nextAttendance = {
        ...attendance,
        checkInAt: correction.originalSnapshot.checkInAt,
        checkOutAt: correction.originalSnapshot.checkOutAt,
        workedMinutes: correction.originalSnapshot.workedMinutes,
        attendanceStatus: correction.originalSnapshot.attendanceStatus,
        checkInState: correction.originalSnapshot.checkInState,
        latestCorrectionId: correction.correctionId,
        latestCorrectionStatus: 'REJECTED',
        updatedAt: nowIso,
        updatedByUid: profile.uid,
      };
    }

    const updatedCorrection: AttendanceCorrectionDoc = {
      ...correction,
      status: decision,
      reviewedByUid: profile.uid,
      reviewedByRole: profile.role,
      reviewedAt: nowIso,
      reviewReason: reviewReason || (decision === 'APPROVED' ? 'Approved by reviewer' : ''),
      appliedSnapshot,
      updatedAt: nowIso,
    };

    await tx.setAttendanceRecord(nextAttendance);
    await tx.setCorrection(updatedCorrection);

    const auditEvent = createSafeAuditEvent({
      eventType:
        decision === 'APPROVED'
          ? 'attendance.correction_approved'
          : 'attendance.correction_rejected',
      outcome: 'SUCCESS',
      occurredAtIso: nowIso,
      actor: {
        uid: profile.uid,
        role: profile.role,
        tenantId: profile.tenantId,
        employeeId: profile.employeeId,
      },
      target: {
        resourceType: 'attendance_correction',
        resourceId: correction.correctionId,
        tenantId: correction.tenantId,
        employeeId: correction.employeeId,
      },
      metadata: {
        attendanceId: correction.attendanceId,
        workDate: correction.workDate,
        decision,
        beforeStatus: correction.originalSnapshot.attendanceStatus,
        afterStatus: nextAttendance.attendanceStatus,
      },
    });
    await tx.writeAuditEvent(auditEvent);

    return updatedCorrection;
  });
}

// ============================================================================
// F. SCOPED CORRECTION QUEUE & AUDIT HISTORY
// ============================================================================

export async function executeListAttendanceCorrections(
  callerAuth: CallerAuthContext | null,
  rawInput: Partial<ListAttendanceCorrectionsInput> | null | undefined,
  deps: AttendanceCoreDependencies
): Promise<ListAttendanceCorrectionsResult> {
  const { profile } = await resolveVerifiedLiveCaller(callerAuth, deps);
  const input = rawInput ?? {};

  const canReview = roleHasPermission(profile.role, 'attendance.review_regularization');
  const scope: AttendanceScopeKind =
    canReview && roleHasPermission(profile.role, 'attendance.view_all')
      ? 'organization'
      : canReview && roleHasPermission(profile.role, 'attendance.view_team')
        ? 'team'
        : roleHasPermission(profile.role, 'attendance.view_own')
          ? 'self'
          : 'none';

  if (scope === 'none') {
    throw new ProvisioningError(
      'permission-denied',
      `Role ${profile.role} is not authorized to view attendance corrections.`
    );
  }

  let statusFilter: AttendanceCorrectionDoc['status'] | undefined;
  if (input.status && input.status !== 'ALL') {
    if (!isValidCorrectionStatus(input.status)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported correction status filter.');
    }
    statusFilter = input.status;
  }

  const rawLimit = typeof input.pageSize === 'number' ? Math.floor(input.pageSize) : DEFAULT_PAGE_SIZE;
  const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, Number.isFinite(rawLimit) ? rawLimit : DEFAULT_PAGE_SIZE));

  const requestedEmployeeId = input.employeeId?.trim() || undefined;
  let employeeIdsFilter: string[] | undefined;
  let teamHierarchyReady = true;

  if (scope === 'self') {
    if (requestedEmployeeId && requestedEmployeeId !== profile.employeeId) {
      throw new ProvisioningError(
        'permission-denied',
        'You may only view your own attendance correction history.'
      );
    }
    employeeIdsFilter = [profile.employeeId];
  } else if (scope === 'team') {
    const directReports = await deps.getDirectReportEmployeeIds(
      profile.tenantId,
      profile.employeeId
    );
    teamHierarchyReady = deps.isTeamHierarchyReady
      ? await deps.isTeamHierarchyReady(profile.tenantId)
      : directReports.length > 0;

    const allowed = new Set<string>([profile.employeeId, ...directReports]);
    if (requestedEmployeeId) {
      if (!allowed.has(requestedEmployeeId)) {
        throw new ProvisioningError(
          'permission-denied',
          'Managers can only inspect corrections for their verified reporting team.'
        );
      }
      employeeIdsFilter = [requestedEmployeeId];
    } else {
      employeeIdsFilter = Array.from(allowed);
    }
  } else if (requestedEmployeeId) {
    employeeIdsFilter = [requestedEmployeeId];
  }

  const result = await deps.queryCorrections({
    tenantId: profile.tenantId,
    employeeIds: employeeIdsFilter,
    status: statusFilter,
    limit,
    cursor: input.cursor ?? null,
  });

  const allowedSet = employeeIdsFilter ? new Set(employeeIdsFilter) : null;
  const corrections = result.corrections.filter(
    (c) =>
      c.tenantId === profile.tenantId &&
      (!allowedSet || allowedSet.has(c.employeeId))
  );

  return {
    corrections,
    nextCursor: result.nextCursor,
    scope,
    canReviewAny: canReview,
    teamHierarchyReady,
  };
}
