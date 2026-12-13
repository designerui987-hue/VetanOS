import {
  AuditEventRecord,
  RoleCode,
  TrustedAuthPrincipal,
  authorizeAction,
  createSafeAuditEvent,
  isSupportedRole,
} from '../rbac';
import { TenantRecord, isTenantOperationalStatus } from '../tenant/types';
import {
  ApplyLeaveInput,
  ApplyLeaveResult,
  CancelLeaveInput,
  CancelLeaveResult,
  DeleteTenantHolidayInput,
  GetLeaveDashboardInput,
  GetLeaveDashboardResult,
  HalfDaySession,
  LEAVE_TIMEZONE,
  LeaveBalanceDoc,
  LeaveDayUnit,
  LeaveEntitlementMap,
  LeaveRequestDoc,
  LeaveScopeKind,
  LeaveStatus,
  ListLeaveRequestsInput,
  ListLeaveRequestsResult,
  ReviewLeaveInput,
  ReviewLeaveResult,
  TenantHolidayDoc,
  UpsertLeaveEntitlementInput,
  UpsertLeaveEntitlementResult,
  UpsertTenantHolidayInput,
  VALID_LEAVE_TYPES,
  buildHolidayId,
  buildLeaveBalanceId,
  calculateLeaveDays,
  createEmptyEntitlementMap,
  doLeaveRequestsOverlap,
  isValidDayUnit,
  isValidHalfDaySession,
  isValidLeaveDate,
  isValidLeaveStatus,
  isValidLeaveType,
  resolveIstBusinessDate,
} from './types';

export interface LeaveCallerAuth {
  uid: string;
  email?: string | null;
}

export interface StoredLeaveUserProfile {
  uid: string;
  tenantId: string;
  employeeId?: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

export class LeaveCoreError extends Error {
  public readonly code:
    | 'unauthenticated'
    | 'permission-denied'
    | 'invalid-argument'
    | 'failed-precondition'
    | 'not-found'
    | 'already-exists';

  constructor(code: LeaveCoreError['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'LeaveCoreError';
  }
}

export interface LeaveTransactionContext {
  getLeaveRequest: (leaveId: string) => Promise<LeaveRequestDoc | null>;
  setLeaveRequest: (request: LeaveRequestDoc) => Promise<void>;
  findEmployeeLeaveRequests: (tenantId: string, employeeId: string) => Promise<LeaveRequestDoc[]>;
  getLeaveBalance: (balanceId: string) => Promise<LeaveBalanceDoc | null>;
  setLeaveBalance: (balance: LeaveBalanceDoc) => Promise<void>;
  getHoliday: (holidayId: string) => Promise<TenantHolidayDoc | null>;
  setHoliday: (holiday: TenantHolidayDoc) => Promise<void>;
  deleteHoliday: (holidayId: string) => Promise<void>;
  listHolidaysForYear: (tenantId: string, year: number) => Promise<TenantHolidayDoc[]>;
  writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
}

export interface LeaveCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredLeaveUserProfile | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  getDirectReportEmployeeIds: (tenantId: string, managerEmployeeId: string) => Promise<string[]>;
  isTeamHierarchyReady?: (tenantId: string) => Promise<boolean>;
  employeeExistsInTenant?: (tenantId: string, employeeId: string) => Promise<boolean>;
  runTransaction: <T>(fn: (tx: LeaveTransactionContext) => Promise<T>) => Promise<T>;
  queryLeaveRequests: (params: {
    tenantId: string;
    employeeIds: string[] | null;
    status?: LeaveStatus;
    fromDate?: string;
    toDate?: string;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ requests: LeaveRequestDoc[]; nextCursor: string | null }>;
  getLeaveBalanceReadonly: (balanceId: string) => Promise<LeaveBalanceDoc | null>;
  listHolidaysReadonly: (tenantId: string, year: number) => Promise<TenantHolidayDoc[]>;
  listOnLeaveTodayReadonly: (
    tenantId: string,
    serverDate: string,
    employeeIds: string[] | null
  ) => Promise<LeaveRequestDoc[]>;
  generateLeaveId?: () => string;
  now?: () => Date;
}

interface VerifiedLeaveActor {
  uid: string;
  email: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
}

function defaultGenerateLeaveId(): string {
  return `lv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeIdempotencyKey(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new LeaveCoreError('invalid-argument', 'idempotencyKey must be a string.');
  }
  const clean = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(clean)) {
    throw new LeaveCoreError(
      'invalid-argument',
      'idempotencyKey must be 8-64 alphanumeric, underscore, or hyphen characters.'
    );
  }
  return clean;
}

function sanitizeText(raw: unknown, fieldName: string, minLen: number, maxLen: number): string {
  if (typeof raw !== 'string') {
    throw new LeaveCoreError('invalid-argument', `${fieldName} must be a string.`);
  }
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (clean.length < minLen || clean.length > maxLen) {
    throw new LeaveCoreError(
      'invalid-argument',
      `${fieldName} must be between ${minLen} and ${maxLen} characters.`
    );
  }
  return clean;
}

function roundHalfDay(n: number): number {
  return Math.round(n * 2) / 2;
}

async function resolveVerifiedActor(
  auth: LeaveCallerAuth | null,
  deps: LeaveCoreDependencies,
  clientTenantId?: string,
  clientEmployeeId?: string
): Promise<VerifiedLeaveActor> {
  if (!auth || !auth.uid) {
    throw new LeaveCoreError('unauthenticated', 'Authentication is required for leave operations.');
  }

  const profile = await deps.getUserProfile(auth.uid);
  if (!profile) {
    throw new LeaveCoreError(
      'permission-denied',
      'No active VetanOS user profile is linked to this account.'
    );
  }
  if (profile.status !== 'ACTIVE') {
    throw new LeaveCoreError(
      'permission-denied',
      `Your account is currently ${profile.status.toLowerCase()}. Contact your HR administrator.`
    );
  }
  if (!isSupportedRole(profile.role)) {
    throw new LeaveCoreError('permission-denied', 'Assigned user role is invalid.');
  }

  const tenantId = typeof profile.tenantId === 'string' ? profile.tenantId.trim() : '';
  if (!tenantId) {
    throw new LeaveCoreError('permission-denied', 'User profile is missing a verified tenantId.');
  }

  if (clientTenantId !== undefined && clientTenantId.trim() !== tenantId) {
    throw new LeaveCoreError(
      'permission-denied',
      'Cross-tenant access denied: tenantId does not match your authenticated tenant.'
    );
  }

  const tenant = await deps.getTenantById(tenantId);
  if (!tenant || !isTenantOperationalStatus(tenant.status)) {
    throw new LeaveCoreError(
      'failed-precondition',
      'Tenant workspace is not active. Contact your platform or company administrator.'
    );
  }

  const employeeId = typeof profile.employeeId === 'string' ? profile.employeeId.trim() : '';
  if (!employeeId) {
    throw new LeaveCoreError(
      'failed-precondition',
      'Your user profile is not linked to an employeeId yet.'
    );
  }

  if (clientEmployeeId !== undefined && clientEmployeeId.trim() !== employeeId) {
    throw new LeaveCoreError(
      'permission-denied',
      'You cannot override employeeId on self-service leave requests.'
    );
  }

  return {
    uid: auth.uid,
    email: typeof auth.email === 'string' && auth.email.trim() ? auth.email.trim() : `${auth.uid}@vetanos.local`,
    tenantId,
    employeeId,
    role: profile.role,
  };
}

function toPrincipal(actor: VerifiedLeaveActor): TrustedAuthPrincipal {
  return {
    uid: actor.uid,
    email: actor.email,
    emailVerified: true,
    role: actor.role,
    tenantId: actor.tenantId,
    employeeId: actor.employeeId,
    status: 'ACTIVE',
    sessionMode: 'live',
  };
}

async function resolveLeaveScope(
  actor: VerifiedLeaveActor,
  deps: LeaveCoreDependencies
): Promise<{
  scope: LeaveScopeKind;
  employeeIds: string[] | null;
  teamHierarchyUnavailable: boolean;
}> {
  const principal = toPrincipal(actor);
  const canViewAll = authorizeAction(principal, 'leave.view_all', {
    tenantId: actor.tenantId,
  }).allowed;

  if (canViewAll) {
    return { scope: 'organization', employeeIds: null, teamHierarchyUnavailable: false };
  }

  const canViewTeam = authorizeAction(principal, 'leave.view_team', {
    tenantId: actor.tenantId,
  }).allowed;

  if (canViewTeam) {
    const reports = await deps.getDirectReportEmployeeIds(actor.tenantId, actor.employeeId);
    const hierarchyReady = deps.isTeamHierarchyReady
      ? await deps.isTeamHierarchyReady(actor.tenantId)
      : true;
    const merged = Array.from(new Set([actor.employeeId, ...reports]));
    return {
      scope: 'team',
      employeeIds: merged,
      teamHierarchyUnavailable: !hierarchyReady && reports.length === 0,
    };
  }

  const canViewOwn = authorizeAction(principal, 'leave.view_own', {
    tenantId: actor.tenantId,
    targetEmployeeId: actor.employeeId,
  }).allowed;

  if (canViewOwn) {
    return { scope: 'self', employeeIds: [actor.employeeId], teamHierarchyUnavailable: false };
  }

  return { scope: 'none', employeeIds: [], teamHierarchyUnavailable: false };
}

export async function executeGetLeaveDashboard(
  auth: LeaveCallerAuth | null,
  input: Partial<GetLeaveDashboardInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<GetLeaveDashboardResult> {
  const actor = await resolveVerifiedActor(auth, deps);
  const now = deps.now ? deps.now() : new Date();
  const serverDate = resolveIstBusinessDate(now);
  const defaultYear = Number(serverDate.slice(0, 4));
  const leaveYear =
    typeof input?.leaveYear === 'number' &&
    Number.isInteger(input.leaveYear) &&
    input.leaveYear >= 2000 &&
    input.leaveYear <= 2100
      ? input.leaveYear
      : defaultYear;

  const resolvedScope = await resolveLeaveScope(actor, deps);
  if (resolvedScope.scope === 'none') {
    throw new LeaveCoreError('permission-denied', 'You do not have permission to view leave data.');
  }

  let targetEmployeeId = actor.employeeId;
  if (typeof input?.employeeId === 'string' && input.employeeId.trim()) {
    const requested = input.employeeId.trim();
    if (requested !== actor.employeeId) {
      if (resolvedScope.scope === 'self') {
        throw new LeaveCoreError(
          'permission-denied',
          'You are only authorized to view your own leave balance.'
        );
      }
      if (
        resolvedScope.scope === 'team' &&
        (!resolvedScope.employeeIds || !resolvedScope.employeeIds.includes(requested))
      ) {
        throw new LeaveCoreError(
          'permission-denied',
          'You can only view leave balances for your direct reports.'
        );
      }
    }
    targetEmployeeId = requested;
  }

  const balanceId = buildLeaveBalanceId(actor.tenantId, targetEmployeeId, leaveYear);
  const [balance, holidays, onLeaveToday] = await Promise.all([
    deps.getLeaveBalanceReadonly(balanceId),
    deps.listHolidaysReadonly(actor.tenantId, leaveYear),
    deps.listOnLeaveTodayReadonly(actor.tenantId, serverDate, resolvedScope.employeeIds),
  ]);

  return {
    serverDate,
    leaveYear,
    scope: resolvedScope.scope,
    employeeId: targetEmployeeId,
    balance,
    balanceConfigured: balance !== null,
    holidays,
    onLeaveToday,
  };
}

export async function executeApplyLeave(
  auth: LeaveCallerAuth | null,
  input: Partial<ApplyLeaveInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<ApplyLeaveResult> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId, input?.employeeId);

  const authz = authorizeAction(toPrincipal(actor), 'leave.apply', {
    tenantId: actor.tenantId,
    targetEmployeeId: actor.employeeId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  if (!isValidLeaveType(input?.leaveType)) {
    throw new LeaveCoreError('invalid-argument', 'Leave type must be one of PL, CL, SL, or CO.');
  }
  if (!isValidLeaveDate(input?.fromDate) || !isValidLeaveDate(input?.toDate)) {
    throw new LeaveCoreError('invalid-argument', 'fromDate and toDate must be valid YYYY-MM-DD dates.');
  }
  if (input.toDate < input.fromDate) {
    throw new LeaveCoreError('invalid-argument', 'toDate must be on or after fromDate.');
  }

  const fromYear = Number(input.fromDate.slice(0, 4));
  const toYear = Number(input.toDate.slice(0, 4));
  if (fromYear !== toYear) {
    throw new LeaveCoreError(
      'invalid-argument',
      'Leave requests cannot span across calendar years. Please submit separate requests per leave year.'
    );
  }

  const dayUnit: LeaveDayUnit = input?.dayUnit ?? 'FULL_DAY';
  if (!isValidDayUnit(dayUnit)) {
    throw new LeaveCoreError('invalid-argument', 'dayUnit must be FULL_DAY or HALF_DAY.');
  }

  let halfDaySession: HalfDaySession | null = null;
  if (dayUnit === 'HALF_DAY') {
    if (input.fromDate !== input.toDate) {
      throw new LeaveCoreError(
        'invalid-argument',
        'Half-day leave can only be applied for a single date (fromDate must equal toDate).'
      );
    }
    if (!isValidHalfDaySession(input?.halfDaySession)) {
      throw new LeaveCoreError(
        'invalid-argument',
        'halfDaySession must be FIRST_HALF or SECOND_HALF for half-day leave.'
      );
    }
    halfDaySession = input.halfDaySession;
  }

  const reason = sanitizeText(input?.reason, 'reason', 3, 500);
  const idempotencyKey = normalizeIdempotencyKey(input?.idempotencyKey);

  const now = deps.now ? deps.now() : new Date();
  const nowIso = now.toISOString();
  const leaveType = input.leaveType;
  const fromDate = input.fromDate;
  const toDate = input.toDate;
  const leaveYear = fromYear;
  const balanceId = buildLeaveBalanceId(actor.tenantId, actor.employeeId, leaveYear);
  const generateId = deps.generateLeaveId ?? defaultGenerateLeaveId;

  return deps.runTransaction(async (tx) => {
    const existingRequests = await tx.findEmployeeLeaveRequests(actor.tenantId, actor.employeeId);

    if (idempotencyKey) {
      const replay = existingRequests.find(
        (r) => r.idempotencyKey === idempotencyKey && r.status !== 'CANCELLED'
      );
      if (replay) {
        const currentBalance =
          (await tx.getLeaveBalance(balanceId)) ?? {
            balanceId,
            tenantId: actor.tenantId,
            employeeId: actor.employeeId,
            leaveYear,
            entitlements: createEmptyEntitlementMap(),
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          };
        return { request: replay, balance: currentBalance, idempotentReplay: true };
      }
    }

    const holidays = await tx.listHolidaysForYear(actor.tenantId, leaveYear);
    const nonOptionalHolidayDates = new Set(
      holidays.filter((h) => !h.optional).map((h) => h.date)
    );

    const days = calculateLeaveDays(fromDate, toDate, dayUnit, nonOptionalHolidayDates);
    if (days <= 0) {
      throw new LeaveCoreError(
        'failed-precondition',
        'Selected date range contains only configured holidays and results in 0 leave days.'
      );
    }

    const overlapping = existingRequests.find(
      (r) =>
        (r.status === 'PENDING' || r.status === 'APPROVED') &&
        doLeaveRequestsOverlap(r, { fromDate, toDate, dayUnit, halfDaySession })
    );
    if (overlapping) {
      throw new LeaveCoreError(
        'already-exists',
        `Overlapping ${overlapping.status.toLowerCase()} leave request already exists (${overlapping.fromDate} to ${overlapping.toDate}).`
      );
    }

    const balance = await tx.getLeaveBalance(balanceId);
    if (!balance) {
      throw new LeaveCoreError(
        'failed-precondition',
        `No leave entitlement is configured for ${leaveYear}. Ask your HR administrator to configure your leave balance.`
      );
    }

    const bucket = balance.entitlements[leaveType];
    if (!bucket || bucket.available < days) {
      const avail = bucket ? bucket.available : 0;
      throw new LeaveCoreError(
        'failed-precondition',
        `Insufficient ${leaveType} balance: ${avail} day(s) available, ${days} day(s) requested.`
      );
    }

    const nextPending = roundHalfDay(bucket.pending + days);
    const nextAvailable = roundHalfDay(Math.max(0, bucket.allocated - bucket.used - nextPending));
    const updatedBalance: LeaveBalanceDoc = {
      ...balance,
      entitlements: {
        ...balance.entitlements,
        [leaveType]: {
          ...bucket,
          pending: nextPending,
          available: nextAvailable,
        },
      },
      updatedAt: nowIso,
      updatedByUid: actor.uid,
    };

    const request: LeaveRequestDoc = {
      leaveId: generateId(),
      tenantId: actor.tenantId,
      employeeId: actor.employeeId,
      requesterUid: actor.uid,
      leaveType,
      fromDate,
      toDate,
      dayUnit,
      halfDaySession,
      days,
      leaveYear,
      reason,
      status: 'PENDING',
      createdAt: nowIso,
      updatedAt: nowIso,
      reviewedByUid: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewComment: null,
      cancelledByUid: null,
      cancelledAt: null,
      cancellationReason: null,
      idempotencyKey,
    };

    await tx.setLeaveRequest(request);
    await tx.setLeaveBalance(updatedBalance);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'leave.applied',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_request',
          resourceId: request.leaveId,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        metadata: {
          leaveType,
          fromDate,
          toDate,
          dayUnit,
          days,
          timezone: LEAVE_TIMEZONE,
        },
      })
    );

    return { request, balance: updatedBalance, idempotentReplay: false };
  });
}

export async function executeCancelLeave(
  auth: LeaveCallerAuth | null,
  input: Partial<CancelLeaveInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<CancelLeaveResult> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId);
  const leaveId = sanitizeText(input?.leaveId, 'leaveId', 4, 128);
  const cancellationReason =
    input?.cancellationReason && input.cancellationReason.trim()
      ? sanitizeText(input.cancellationReason, 'cancellationReason', 2, 300)
      : null;

  const authz = authorizeAction(toPrincipal(actor), 'leave.cancel_own', {
    tenantId: actor.tenantId,
    targetEmployeeId: actor.employeeId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  const now = deps.now ? deps.now() : new Date();
  const nowIso = now.toISOString();
  const serverDate = resolveIstBusinessDate(now);

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getLeaveRequest(leaveId);
    if (!existing || existing.tenantId !== actor.tenantId) {
      throw new LeaveCoreError('not-found', 'Leave request not found in your tenant.');
    }
    if (existing.employeeId !== actor.employeeId && existing.requesterUid !== actor.uid) {
      throw new LeaveCoreError(
        'permission-denied',
        'You can only cancel your own leave requests.'
      );
    }
    if (existing.status === 'CANCELLED' || existing.status === 'REJECTED') {
      throw new LeaveCoreError(
        'failed-precondition',
        `Cannot cancel a leave request that is already ${existing.status.toLowerCase()}.`
      );
    }
    if (existing.status === 'APPROVED' && existing.fromDate < serverDate) {
      throw new LeaveCoreError(
        'failed-precondition',
        'Approved leave that has already started cannot be self-cancelled. Contact HR.'
      );
    }

    const balanceId = buildLeaveBalanceId(
      existing.tenantId,
      existing.employeeId,
      existing.leaveYear
    );
    const balance = await tx.getLeaveBalance(balanceId);
    let updatedBalance: LeaveBalanceDoc | null = null;

    if (balance) {
      const bucket = balance.entitlements[existing.leaveType];
      const nextPending =
        existing.status === 'PENDING'
          ? roundHalfDay(Math.max(0, bucket.pending - existing.days))
          : bucket.pending;
      const nextUsed =
        existing.status === 'APPROVED'
          ? roundHalfDay(Math.max(0, bucket.used - existing.days))
          : bucket.used;
      const nextAvailable = roundHalfDay(
        Math.max(0, bucket.allocated - nextUsed - nextPending)
      );
      updatedBalance = {
        ...balance,
        entitlements: {
          ...balance.entitlements,
          [existing.leaveType]: {
            ...bucket,
            pending: nextPending,
            used: nextUsed,
            available: nextAvailable,
          },
        },
        updatedAt: nowIso,
        updatedByUid: actor.uid,
      };
      await tx.setLeaveBalance(updatedBalance);
    }

    const updatedRequest: LeaveRequestDoc = {
      ...existing,
      status: 'CANCELLED',
      updatedAt: nowIso,
      cancelledByUid: actor.uid,
      cancelledAt: nowIso,
      cancellationReason,
    };
    await tx.setLeaveRequest(updatedRequest);

    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'leave.cancelled',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_request',
          resourceId: updatedRequest.leaveId,
          tenantId: actor.tenantId,
          employeeId: existing.employeeId,
        },
        metadata: {
          previousStatus: existing.status,
          leaveType: existing.leaveType,
          days: existing.days,
        },
      })
    );

    return { request: updatedRequest, balance: updatedBalance };
  });
}

export async function executeReviewLeave(
  auth: LeaveCallerAuth | null,
  input: Partial<ReviewLeaveInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<ReviewLeaveResult> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId);
  const leaveId = sanitizeText(input?.leaveId, 'leaveId', 4, 128);
  const decision = input?.decision;
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    throw new LeaveCoreError('invalid-argument', 'decision must be APPROVED or REJECTED.');
  }

  const reviewComment =
    input?.reviewComment && input.reviewComment.trim()
      ? sanitizeText(input.reviewComment, 'reviewComment', 1, 400)
      : null;

  const requiredPermission = decision === 'APPROVED' ? 'leave.approve' : 'leave.reject';
  const authz = authorizeAction(toPrincipal(actor), requiredPermission, {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  const scope = await resolveLeaveScope(actor, deps);
  const now = deps.now ? deps.now() : new Date();
  const nowIso = now.toISOString();

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getLeaveRequest(leaveId);
    if (!existing || existing.tenantId !== actor.tenantId) {
      throw new LeaveCoreError('not-found', 'Leave request not found in your tenant.');
    }

    if (existing.employeeId === actor.employeeId || existing.requesterUid === actor.uid) {
      throw new LeaveCoreError(
        'permission-denied',
        'Self-approval or self-rejection of leave requests is prohibited.'
      );
    }

    if (scope.scope !== 'organization') {
      if (
        scope.scope !== 'team' ||
        !scope.employeeIds ||
        !scope.employeeIds.includes(existing.employeeId)
      ) {
        throw new LeaveCoreError(
          'permission-denied',
          'You can only review leave requests for your verified direct reports.'
        );
      }
    }

    if (existing.status !== 'PENDING') {
      throw new LeaveCoreError(
        'failed-precondition',
        `Leave request has already been ${existing.status.toLowerCase()}.`
      );
    }

    const balanceId = buildLeaveBalanceId(
      existing.tenantId,
      existing.employeeId,
      existing.leaveYear
    );
    const balance = await tx.getLeaveBalance(balanceId);
    let updatedBalance: LeaveBalanceDoc | null = null;

    if (balance) {
      const bucket = balance.entitlements[existing.leaveType];
      const nextPending = roundHalfDay(Math.max(0, bucket.pending - existing.days));
      const nextUsed =
        decision === 'APPROVED'
          ? roundHalfDay(bucket.used + existing.days)
          : bucket.used;
      const nextAvailable = roundHalfDay(
        Math.max(0, bucket.allocated - nextUsed - nextPending)
      );
      updatedBalance = {
        ...balance,
        entitlements: {
          ...balance.entitlements,
          [existing.leaveType]: {
            ...bucket,
            pending: nextPending,
            used: nextUsed,
            available: nextAvailable,
          },
        },
        updatedAt: nowIso,
        updatedByUid: actor.uid,
      };
      await tx.setLeaveBalance(updatedBalance);
    }

    const updatedRequest: LeaveRequestDoc = {
      ...existing,
      status: decision,
      updatedAt: nowIso,
      reviewedByUid: actor.uid,
      reviewedByRole: actor.role,
      reviewedAt: nowIso,
      reviewComment,
    };
    await tx.setLeaveRequest(updatedRequest);

    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: decision === 'APPROVED' ? 'leave.approved' : 'leave.rejected',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_request',
          resourceId: updatedRequest.leaveId,
          tenantId: actor.tenantId,
          employeeId: existing.employeeId,
        },
        metadata: {
          leaveType: existing.leaveType,
          days: existing.days,
          decision,
        },
      })
    );

    return { request: updatedRequest, balance: updatedBalance };
  });
}

export async function executeListLeaveRequests(
  auth: LeaveCallerAuth | null,
  input: Partial<ListLeaveRequestsInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<ListLeaveRequestsResult> {
  const actor = await resolveVerifiedActor(auth, deps);
  const scope = await resolveLeaveScope(actor, deps);
  if (scope.scope === 'none') {
    throw new LeaveCoreError('permission-denied', 'You do not have permission to view leave requests.');
  }

  let statusFilter: LeaveStatus | undefined;
  if (input?.status && input.status !== 'ALL') {
    if (!isValidLeaveStatus(input.status)) {
      throw new LeaveCoreError('invalid-argument', 'Invalid leave status filter.');
    }
    statusFilter = input.status;
  }

  if (input?.fromDate && !isValidLeaveDate(input.fromDate)) {
    throw new LeaveCoreError('invalid-argument', 'fromDate must be YYYY-MM-DD.');
  }
  if (input?.toDate && !isValidLeaveDate(input.toDate)) {
    throw new LeaveCoreError('invalid-argument', 'toDate must be YYYY-MM-DD.');
  }

  let employeeIds = scope.employeeIds;
  if (typeof input?.employeeId === 'string' && input.employeeId.trim()) {
    const requestedEmp = input.employeeId.trim();
    if (employeeIds && !employeeIds.includes(requestedEmp)) {
      throw new LeaveCoreError(
        'permission-denied',
        'Requested employeeId is outside your authorized leave scope.'
      );
    }
    employeeIds = [requestedEmp];
  }

  const rawLimit = typeof input?.pageSize === 'number' ? Math.floor(input.pageSize) : 25;
  const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 25));
  const now = deps.now ? deps.now() : new Date();
  const serverDate = resolveIstBusinessDate(now);

  const page = await deps.queryLeaveRequests({
    tenantId: actor.tenantId,
    employeeIds,
    status: statusFilter,
    fromDate: input?.fromDate,
    toDate: input?.toDate,
    limit,
    cursor: input?.cursor ?? null,
  });

  return {
    requests: page.requests,
    nextCursor: page.nextCursor,
    scope: scope.scope,
    serverDate,
    teamHierarchyUnavailable: scope.teamHierarchyUnavailable,
  };
}

export async function executeUpsertLeaveEntitlement(
  auth: LeaveCallerAuth | null,
  input: Partial<UpsertLeaveEntitlementInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<UpsertLeaveEntitlementResult> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId);
  const authz = authorizeAction(toPrincipal(actor), 'leave.manage_policy', {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  const targetEmployeeId = sanitizeText(input?.employeeId, 'employeeId', 2, 64);
  if (
    typeof input?.leaveYear !== 'number' ||
    !Number.isInteger(input.leaveYear) ||
    input.leaveYear < 2000 ||
    input.leaveYear > 2100
  ) {
    throw new LeaveCoreError('invalid-argument', 'leaveYear must be a valid integer year.');
  }
  const leaveYear = input.leaveYear;

  if (deps.employeeExistsInTenant) {
    const exists = await deps.employeeExistsInTenant(actor.tenantId, targetEmployeeId);
    if (!exists) {
      throw new LeaveCoreError(
        'not-found',
        `Employee ${targetEmployeeId} does not exist in your tenant.`
      );
    }
  }

  const allocatedInput = input?.allocated;
  if (!allocatedInput || typeof allocatedInput !== 'object') {
    throw new LeaveCoreError('invalid-argument', 'allocated entitlements object is required.');
  }

  const now = deps.now ? deps.now() : new Date();
  const nowIso = now.toISOString();
  const balanceId = buildLeaveBalanceId(actor.tenantId, targetEmployeeId, leaveYear);

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getLeaveBalance(balanceId);
    const entitlements: LeaveEntitlementMap = existing
      ? {
          PL: { ...existing.entitlements.PL },
          CL: { ...existing.entitlements.CL },
          SL: { ...existing.entitlements.SL },
          CO: { ...existing.entitlements.CO },
        }
      : createEmptyEntitlementMap();

    for (const type of VALID_LEAVE_TYPES) {
      const val = allocatedInput[type];
      if (val === undefined) continue;
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 365) {
        throw new LeaveCoreError(
          'invalid-argument',
          `Allocated ${type} days must be a finite number between 0 and 365.`
        );
      }
      const rounded = roundHalfDay(val);
      const bucket = entitlements[type];
      if (rounded < bucket.used + bucket.pending) {
        throw new LeaveCoreError(
          'failed-precondition',
          `Allocated ${type} (${rounded}) cannot be less than used (${bucket.used}) + pending (${bucket.pending}).`
        );
      }
      entitlements[type] = {
        ...bucket,
        allocated: rounded,
        available: roundHalfDay(Math.max(0, rounded - bucket.used - bucket.pending)),
      };
    }

    const updated: LeaveBalanceDoc = {
      balanceId,
      tenantId: actor.tenantId,
      employeeId: targetEmployeeId,
      leaveYear,
      entitlements,
      updatedAt: nowIso,
      updatedByUid: actor.uid,
    };

    await tx.setLeaveBalance(updated);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'leave.entitlement_updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_balance',
          resourceId: balanceId,
          tenantId: actor.tenantId,
          employeeId: targetEmployeeId,
        },
        metadata: {
          leaveYear,
          plAllocated: entitlements.PL.allocated,
          clAllocated: entitlements.CL.allocated,
          slAllocated: entitlements.SL.allocated,
          coAllocated: entitlements.CO.allocated,
        },
      })
    );

    return { balance: updated };
  });
}

export async function executeUpsertTenantHoliday(
  auth: LeaveCallerAuth | null,
  input: Partial<UpsertTenantHolidayInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<TenantHolidayDoc> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId);
  const authz = authorizeAction(toPrincipal(actor), 'leave.manage_policy', {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  if (!isValidLeaveDate(input?.date)) {
    throw new LeaveCoreError('invalid-argument', 'Holiday date must be a valid YYYY-MM-DD date.');
  }
  const date = input.date;
  const name = sanitizeText(input?.name, 'name', 2, 120);
  const state =
    input?.state && input.state.trim()
      ? sanitizeText(input.state, 'state', 2, 60)
      : 'National';
  const optional = Boolean(input?.optional);
  const holidayId = buildHolidayId(actor.tenantId, date);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getHoliday(holidayId);
    const holiday: TenantHolidayDoc = {
      holidayId,
      tenantId: actor.tenantId,
      date,
      name,
      state,
      optional,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      createdByUid: existing?.createdByUid ?? actor.uid,
    };

    await tx.setHoliday(holiday);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'leave.holiday_updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_holiday',
          resourceId: holidayId,
          tenantId: actor.tenantId,
        },
        metadata: {
          action: existing ? 'UPDATED' : 'CREATED',
          date,
          optional,
        },
      })
    );

    return holiday;
  });
}

export async function executeDeleteTenantHoliday(
  auth: LeaveCallerAuth | null,
  input: Partial<DeleteTenantHolidayInput> | undefined,
  deps: LeaveCoreDependencies
): Promise<{ deleted: true; date: string }> {
  const actor = await resolveVerifiedActor(auth, deps, input?.tenantId);
  const authz = authorizeAction(toPrincipal(actor), 'leave.manage_policy', {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new LeaveCoreError('permission-denied', authz.message);
  }

  if (!isValidLeaveDate(input?.date)) {
    throw new LeaveCoreError('invalid-argument', 'Holiday date must be a valid YYYY-MM-DD date.');
  }
  const date = input.date;
  const holidayId = buildHolidayId(actor.tenantId, date);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const existing = await tx.getHoliday(holidayId);
    if (!existing || existing.tenantId !== actor.tenantId) {
      throw new LeaveCoreError('not-found', 'Holiday not found for this tenant.');
    }
    await tx.deleteHoliday(holidayId);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'leave.holiday_updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'leave_holiday',
          resourceId: holidayId,
          tenantId: actor.tenantId,
        },
        metadata: {
          action: 'DELETED',
          date,
        },
      })
    );
    return { deleted: true as const, date };
  });
}
