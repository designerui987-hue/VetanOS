import {
  ApprovalStatus,
  AttendanceRecord,
  Employee,
  EmployeeStatus,
  LeaveRequest,
  LeaveTypeCode,
  NotificationItem,
  PayrollRunState,
  PayrollStage,
  Persona,
  SeedDataset,
  TenantId,
} from '../data/vetanosSeed';
import {
  calculateWorkedHours,
  formatIsoDateDisplay,
  isValidIsoDate,
  isValidTimeHHmm,
  parseTimeToMinutes,
} from '../utils/istDate';
import { roleHasPermission } from '../rbac';

export interface DomainTransitionResult {
  state: SeedDataset;
  ok: boolean;
  title: string;
  detail?: string;
  alreadyProcessed?: boolean;
}

export interface RoleCapabilities {
  canManagePeople: boolean;
  canUpdatePeople: boolean;
  canApproveLeave: boolean;
  canViewAllPayroll: boolean;
  canMakePayroll: boolean;
  canReviewPayroll: boolean;
  canLockPayroll: boolean;
  canExportPayroll: boolean;
  isEmployeeSelfService: boolean;
}

export function getRoleCapabilities(persona: Persona): RoleCapabilities {
  return {
    canManagePeople: roleHasPermission(persona.role, 'people.create'),
    canUpdatePeople: roleHasPermission(persona.role, 'people.update'),
    canApproveLeave: roleHasPermission(persona.role, 'leave.approve'),
    canViewAllPayroll: roleHasPermission(persona.role, 'payroll.view_all'),
    canMakePayroll: roleHasPermission(persona.role, 'payroll.prepare'),
    canReviewPayroll: roleHasPermission(persona.role, 'payroll.approve'),
    canLockPayroll: roleHasPermission(persona.role, 'payroll.lock'),
    canExportPayroll: roleHasPermission(persona.role, 'payroll.export'),
    isEmployeeSelfService: !roleHasPermission(persona.role, 'people.view_directory'),
  };
}

export function attendanceKey(tenantId: TenantId, employeeId: string, date: string): string {
  return `${tenantId}::${employeeId}::${date}`;
}

/**
 * Deduplicates attendance records by (tenantId, employeeId, date) while preserving
 * all distinct historical dates and keeping the first entry per composite key.
 */
export function deduplicateAttendance(records: AttendanceRecord[]): AttendanceRecord[] {
  const seen = new Set<string>();
  const result: AttendanceRecord[] = [];
  for (const rec of records) {
    if (!rec.date || !rec.employeeId || !rec.tenantId) continue;
    const key = attendanceKey(rec.tenantId, rec.employeeId, rec.date);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(rec);
  }
  return result;
}

/**
 * Checks whether targetEmployeeId reports directly or indirectly to managerEmployeeId
 * within the same tenant's employee list (cycle-safe; never allows self-approval).
 */
export function isInReportingSubtree(
  tenantEmployees: Employee[],
  managerEmployeeId: string | undefined,
  targetEmployeeId: string
): boolean {
  if (!managerEmployeeId || managerEmployeeId === targetEmployeeId) return false;
  const byId = new Map(tenantEmployees.map((e) => [e.id, e]));
  const visited = new Set<string>();
  let cur = byId.get(targetEmployeeId);
  while (cur && cur.managerId && !visited.has(cur.id)) {
    visited.add(cur.id);
    if (cur.managerId === managerEmployeeId) return true;
    cur = byId.get(cur.managerId);
  }
  return false;
}

export function canApproveEmployee(
  persona: Persona,
  tenantEmployees: Employee[],
  employeeId: string
): boolean {
  const target = tenantEmployees.find((e) => e.id === employeeId && e.tenantId === persona.tenantId);
  if (!target) return false;
  if (!roleHasPermission(persona.role, 'leave.approve')) {
    return false;
  }
  if (roleHasPermission(persona.role, 'leave.view_all')) {
    return true;
  }
  if (roleHasPermission(persona.role, 'leave.view_team')) {
    return isInReportingSubtree(tenantEmployees, persona.employeeId, employeeId);
  }
  return false;
}

// ============================================================================
// 1. PAYROLL MAKER-CHECKER STAGE PROTECTION
// ============================================================================

/** Payroll inputs (LOP days, tax regimes) are editable ONLY in DRAFT or CALCULATED stages. */
export function isPayrollInputsEditable(stage: PayrollStage): boolean {
  return stage === 'DRAFT' || stage === 'CALCULATED';
}

/** Payroll is permanently immutable once LOCKED or EXPORTED. */
export function isPayrollImmutable(stage: PayrollStage): boolean {
  return stage === 'LOCKED' || stage === 'EXPORTED';
}

/** Authorized Payroll Admins may reopen CALCULATED or REVIEWED cycles back to DRAFT. */
export function canReopenPayrollToDraft(stage: PayrollStage, canMakePayroll: boolean): boolean {
  return canMakePayroll && (stage === 'CALCULATED' || stage === 'REVIEWED');
}

export function setEmployeeLopTransition(
  state: SeedDataset,
  persona: Persona,
  employeeId: string,
  lopDays: number
): DomainTransitionResult {
  const { canMakePayroll } = getRoleCapabilities(persona);
  const tenantId = persona.tenantId;
  const curRun = state.payrollByTenant[tenantId];

  if (!canMakePayroll) {
    return {
      state,
      ok: false,
      title: 'Permission required',
      detail: 'Only Payroll Admin or Admin roles can modify LOP days.',
    };
  }

  if (!curRun || !isPayrollInputsEditable(curRun.stage)) {
    const isFinal = curRun && isPayrollImmutable(curRun.stage);
    return {
      state,
      ok: false,
      title: isFinal ? 'Payroll cycle immutable' : 'Payroll reviewed — inputs read-only',
      detail: isFinal
        ? `LOP days cannot be modified once payroll is ${curRun.stage.toLowerCase()}.`
        : 'Checker review is approved. Reopen cycle to Draft before changing LOP days.',
    };
  }

  const empExists = state.employees.some(
    (e) => e.id === employeeId && e.tenantId === tenantId
  );
  if (!empExists) {
    return {
      state,
      ok: false,
      title: 'Employee not found',
      detail: 'Selected employee does not belong to the active tenant.',
    };
  }

  const safeLop = Number.isFinite(lopDays) ? Math.max(0, Math.min(15, Math.floor(lopDays))) : 0;

  const nextModifiedBy = curRun.modifiedBy?.includes(persona.name)
    ? curRun.modifiedBy
    : [...(curRun.modifiedBy ?? []), persona.name];

  return {
    state: {
      ...state,
      payrollByTenant: {
        ...state.payrollByTenant,
        [tenantId]: {
          ...curRun,
          modifiedBy: nextModifiedBy,
          lopDaysByEmployee: {
            ...curRun.lopDaysByEmployee,
            [employeeId]: safeLop,
          },
        },
      },
    },
    ok: true,
    title: 'LOP days updated',
    detail: `Updated to ${safeLop} day(s).`,
  };
}

export function toggleEmployeeTaxRegimeTransition(
  state: SeedDataset,
  persona: Persona,
  employeeId: string
): DomainTransitionResult {
  const { canMakePayroll, canManagePeople } = getRoleCapabilities(persona);
  const tenantId = persona.tenantId;
  const target = state.employees.find((e) => e.id === employeeId && e.tenantId === tenantId);

  if (!target) {
    return {
      state,
      ok: false,
      title: 'Employee not found',
      detail: 'Selected employee does not belong to the active tenant.',
    };
  }

  const isSelf = Boolean(persona.employeeId && persona.employeeId === employeeId);
  if (!canMakePayroll && !canManagePeople && !isSelf) {
    return {
      state,
      ok: false,
      title: 'Permission required',
      detail: 'Only Payroll Admin, HR Admin, or the employee can switch tax regime.',
    };
  }

  const curRun = state.payrollByTenant[tenantId];
  if (!curRun || !isPayrollInputsEditable(curRun.stage)) {
    const isFinal = curRun && isPayrollImmutable(curRun.stage);
    return {
      state,
      ok: false,
      title: isFinal ? 'Payroll cycle immutable' : 'Payroll reviewed — inputs read-only',
      detail: isFinal
        ? `Tax regimes cannot be modified once payroll is ${curRun.stage.toLowerCase()}.`
        : 'Checker review is approved. Reopen payroll to Draft before changing tax regimes.',
    };
  }

  const nextRegime = target.taxRegime === 'NEW' ? 'OLD' : 'NEW';
  return {
    state: {
      ...state,
      employees: state.employees.map((e) =>
        e.id === employeeId && e.tenantId === tenantId ? { ...e, taxRegime: nextRegime } : e
      ),
    },
    ok: true,
    title: 'Tax regime updated',
    detail: `${target.name} switched to ${nextRegime === 'NEW' ? 'New' : 'Old'} Regime. Monthly TDS recalculated.`,
  };
}

export function advancePayrollStageTransition(
  state: SeedDataset,
  persona: Persona,
  nextStage: PayrollStage,
  stamp: string
): DomainTransitionResult {
  const { canMakePayroll, canReviewPayroll, canLockPayroll, canExportPayroll } =
    getRoleCapabilities(persona);
  const tenantId = persona.tenantId;
  const cur = state.payrollByTenant[tenantId];
  if (!cur) {
    return {
      state,
      ok: false,
      title: 'Payroll run missing',
      detail: 'No payroll cycle found for the active tenant.',
    };
  }

  const curStage = cur.stage;

  // Enforce strict immutability once LOCKED or EXPORTED (only Bank Advice CSV export is permitted)
  if (nextStage === 'DRAFT' && isPayrollImmutable(curStage)) {
    return {
      state,
      ok: false,
      title: 'Payroll cycle immutable',
      detail: `A ${curStage.toLowerCase()} payroll cycle cannot be reopened to Draft.`,
    };
  }

  // Enforce maker/checker separation of duties: preparer or prior modifier cannot approve own run
  if (
    nextStage === 'REVIEWED' &&
    (cur.calculatedBy === persona.name || cur.modifiedBy?.includes(persona.name))
  ) {
    return {
      state,
      ok: false,
      title: 'Maker-checker separation required',
      detail:
        'A user who calculated or modified this payroll cycle cannot approve the same run. Switch to an independent Payroll Reviewer.',
    };
  }

  const allowed =
    (nextStage === 'DRAFT' && canReopenPayrollToDraft(curStage, canMakePayroll)) ||
    (nextStage === 'CALCULATED' && curStage === 'DRAFT' && canMakePayroll) ||
    (nextStage === 'REVIEWED' && curStage === 'CALCULATED' && canReviewPayroll) ||
    (nextStage === 'LOCKED' && curStage === 'REVIEWED' && canLockPayroll) ||
    (nextStage === 'EXPORTED' &&
      (curStage === 'LOCKED' || curStage === 'EXPORTED') &&
      canExportPayroll);

  if (!allowed) {
    return {
      state,
      ok: false,
      title: 'Role permission or stage order required',
      detail: `Current role (${persona.roleLabel}) cannot move payroll from ${curStage} to ${nextStage}.`,
    };
  }

  const updated: PayrollRunState = {
    ...cur,
    stage: nextStage,
    lastUpdated: stamp,
    calculatedBy:
      nextStage === 'DRAFT'
        ? undefined
        : nextStage === 'CALCULATED'
          ? persona.name
          : cur.calculatedBy,
    modifiedBy: nextStage === 'DRAFT' ? [] : cur.modifiedBy,
    reviewedBy:
      nextStage === 'DRAFT'
        ? undefined
        : nextStage === 'REVIEWED'
          ? persona.name
          : cur.reviewedBy,
    lockedBy: nextStage === 'LOCKED' ? persona.name : cur.lockedBy,
    exportedAt: nextStage === 'EXPORTED' ? stamp : cur.exportedAt,
  };

  const labels: Record<PayrollStage, string> = {
    DRAFT: 'Payroll reopened to Draft',
    CALCULATED: 'Payroll calculated for all active employees',
    REVIEWED: 'Checker review approved',
    LOCKED: 'Payroll cycle locked for disbursement',
    EXPORTED: 'Bank advice CSV exported',
  };

  const notif: NotificationItem = {
    id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    tenantId,
    title: `Payroll Stage: ${nextStage}`,
    detail: `${cur.monthLabel} cycle updated by ${persona.name}.`,
    timestamp: 'Just now',
    read: false,
    module: 'payroll',
    audience: ['ADMIN_HR', 'PAYROLL'],
  };

  return {
    state: {
      ...state,
      payrollByTenant: { ...state.payrollByTenant, [tenantId]: updated },
      notifications: [notif, ...state.notifications],
    },
    ok: true,
    title: labels[nextStage],
    detail: `${cur.monthLabel} · ${persona.name}`,
  };
}

// ============================================================================
// 2. EMPLOYEE NOTIFICATION PRIVACY & DASHBOARD APPROVAL QUEUE VISIBILITY
// ============================================================================

export function isNotificationVisibleToPersona(
  n: NotificationItem,
  persona: Persona,
  tenantEmployees: Employee[]
): boolean {
  if (n.tenantId !== persona.tenantId) return false;

  // Employees (self-service only) see ONLY notifications explicitly addressed to their own employeeId.
  // Tenant-level and legacy notifications without recipientEmployeeId are never shown to Employees.
  if (!roleHasPermission(persona.role, 'people.view_directory')) {
    return Boolean(persona.employeeId && n.recipientEmployeeId === persona.employeeId);
  }

  // Personal notifications addressed to a specific individual employee remain private to that employee.
  if (n.recipientEmployeeId) {
    return Boolean(persona.employeeId && n.recipientEmployeeId === persona.employeeId);
  }

  // Tenant-scoped operational notifications (no recipientEmployeeId):
  if (roleHasPermission(persona.role, 'people.create')) {
    return true;
  }

  if (roleHasPermission(persona.role, 'payroll.view_all')) {
    if (n.audience) return n.audience.includes('PAYROLL');
    return n.module === 'payroll';
  }

  if (roleHasPermission(persona.role, 'leave.view_team')) {
    const audienceOk = n.audience
      ? n.audience.includes('MANAGER')
      : n.module === 'leave' || n.module === 'attendance';
    if (!audienceOk) return false;
    if (n.subjectEmployeeId) {
      return isInReportingSubtree(tenantEmployees, persona.employeeId, n.subjectEmployeeId);
    }
    return true;
  }

  return false;
}

export function getVisibleNotifications(
  notifications: NotificationItem[],
  persona: Persona,
  tenantEmployees: Employee[]
): NotificationItem[] {
  return notifications.filter((n) => isNotificationVisibleToPersona(n, persona, tenantEmployees));
}

export function markNotificationReadTransition(
  state: SeedDataset,
  persona: Persona,
  notificationId: string
): SeedDataset {
  const tenantEmployees = state.employees.filter((e) => e.tenantId === persona.tenantId);
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      n.id === notificationId && isNotificationVisibleToPersona(n, persona, tenantEmployees)
        ? { ...n, read: true }
        : n
    ),
  };
}

export function markAllNotificationsReadTransition(
  state: SeedDataset,
  persona: Persona
): SeedDataset {
  const tenantEmployees = state.employees.filter((e) => e.tenantId === persona.tenantId);
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      isNotificationVisibleToPersona(n, persona, tenantEmployees) ? { ...n, read: true } : n
    ),
  };
}

/**
 * Returns pending leave & attendance regularization items scoped consistently to the active role:
 * - Super Admin / Tenant Admin / HR Admin: all tenant/entity pending requests
 * - Manager: pending requests within reporting subtree + own pending requests
 * - Employee / Payroll roles (non-leave-approvers): own pending requests only
 */
export function getRoleScopedPendingQueue(
  state: SeedDataset,
  persona: Persona,
  entityFilter: string = 'ALL'
): {
  pendingLeaves: LeaveRequest[];
  pendingRegularizations: AttendanceRecord[];
} {
  const tenantId = persona.tenantId;
  const tenantEmployees = state.employees.filter((e) => e.tenantId === tenantId);

  const inScope = (employeeId: string, entityId: string) => {
    const entityMatches = entityFilter === 'ALL' || entityId === entityFilter;
    if (
      roleHasPermission(persona.role, 'leave.approve') &&
      roleHasPermission(persona.role, 'leave.view_all')
    ) {
      return entityMatches;
    }
    if (
      roleHasPermission(persona.role, 'leave.approve') &&
      roleHasPermission(persona.role, 'leave.view_team')
    ) {
      const isSelf = Boolean(persona.employeeId && employeeId === persona.employeeId);
      if (isSelf) return true;
      return entityMatches && isInReportingSubtree(tenantEmployees, persona.employeeId, employeeId);
    }
    // Employee, Payroll Admin, Payroll Reviewer: self-only in approval queue
    return Boolean(persona.employeeId && employeeId === persona.employeeId);
  };

  const pendingLeaves = state.leaveRequests.filter(
    (l) => l.tenantId === tenantId && l.status === 'PENDING' && inScope(l.employeeId, l.entityId)
  );

  const pendingRegularizations = state.attendance.filter(
    (a) =>
      a.tenantId === tenantId &&
      a.regularization?.status === 'PENDING' &&
      inScope(a.employeeId, a.entityId)
  );

  return { pendingLeaves, pendingRegularizations };
}

// ============================================================================
// 3. LEAVE APPLICATION & IDEMPOTENT APPROVAL
// ============================================================================

export function applyLeaveTransition(
  state: SeedDataset,
  persona: Persona,
  input: {
    employeeId: string;
    type: LeaveTypeCode;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string;
  },
  todayIso: string
): DomainTransitionResult {
  const { isEmployeeSelfService } = getRoleCapabilities(persona);
  const tenantId = persona.tenantId;
  const targetEmpId =
    isEmployeeSelfService && persona.employeeId ? persona.employeeId : input.employeeId;

  const emp = state.employees.find((e) => e.id === targetEmpId && e.tenantId === tenantId);
  if (!emp) {
    return {
      state,
      ok: false,
      title: 'Employee not found',
      detail: 'Unable to submit leave for an employee outside the active tenant.',
    };
  }

  if (!isValidIsoDate(input.fromDate) || !isValidIsoDate(input.toDate) || input.toDate < input.fromDate) {
    return {
      state,
      ok: false,
      title: 'Invalid leave dates',
      detail: 'Please select valid start and end dates.',
    };
  }

  if (!Number.isFinite(input.days) || input.days <= 0 || input.days > emp.leaveBalance[input.type]) {
    return {
      state,
      ok: false,
      title: 'Leave balance error',
      detail: 'Requested days exceed available leave balance.',
    };
  }

  if (!input.reason.trim()) {
    return {
      state,
      ok: false,
      title: 'Reason required',
      detail: 'Please enter a brief reason for your leave application.',
    };
  }

  const stampId = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const req: LeaveRequest = {
    id: `lv-${stampId}`,
    tenantId,
    entityId: emp.entityId,
    employeeId: emp.id,
    type: input.type,
    fromDate: input.fromDate,
    toDate: input.toDate,
    days: input.days,
    reason: input.reason.trim(),
    status: 'PENDING',
    appliedOn: todayIso,
  };

  const approverNotif: NotificationItem = {
    id: `ntf-${stampId}-mgr`,
    tenantId,
    title: `Leave Application: ${emp.name}`,
    detail: `${input.days}d ${input.type} (${formatIsoDateDisplay(input.fromDate)} – ${formatIsoDateDisplay(input.toDate)})`,
    timestamp: 'Just now',
    read: false,
    module: 'leave',
    subjectEmployeeId: emp.id,
    audience: ['ADMIN_HR', 'MANAGER'],
  };

  const employeeNotif: NotificationItem = {
    id: `ntf-${stampId}-emp`,
    tenantId,
    title: 'Leave Application Submitted',
    detail: `Your ${input.days}d ${input.type} request (${formatIsoDateDisplay(input.fromDate)} – ${formatIsoDateDisplay(input.toDate)}) is pending approval.`,
    timestamp: 'Just now',
    read: false,
    module: 'leave',
    recipientEmployeeId: emp.id,
    audience: ['EMPLOYEE'],
  };

  return {
    state: {
      ...state,
      leaveRequests: [req, ...state.leaveRequests],
      notifications: [approverNotif, employeeNotif, ...state.notifications],
    },
    ok: true,
    title: 'Leave request submitted',
    detail: `${input.days} day(s) ${input.type} awaiting approval.`,
  };
}

/**
 * Strictly idempotent leave decision transition evaluated against latest state:
 * - Only PENDING requests may transition to APPROVED or REJECTED.
 * - Balance is deducted strictly once upon PENDING -> APPROVED.
 * - Rejection never deducts balance.
 */
export function decideLeaveTransition(
  state: SeedDataset,
  persona: Persona,
  leaveId: string,
  decision: 'APPROVED' | 'REJECTED'
): DomainTransitionResult {
  const tenantId = persona.tenantId;
  const target = state.leaveRequests.find((l) => l.id === leaveId && l.tenantId === tenantId);

  if (!target) {
    return {
      state,
      ok: false,
      title: 'Leave request not found',
      detail: 'The leave request does not exist in the active tenant.',
    };
  }

  if (target.status !== 'PENDING') {
    return {
      state,
      ok: false,
      alreadyProcessed: true,
      title: 'Leave request already processed',
      detail: `This request was already ${target.status.toLowerCase()} and cannot be modified again.`,
    };
  }

  const tenantEmployees = state.employees.filter((e) => e.tenantId === tenantId);
  if (!canApproveEmployee(persona, tenantEmployees, target.employeeId)) {
    return {
      state,
      ok: false,
      title: 'Approval restricted',
      detail: 'You can only decide leave requests within your approval scope.',
    };
  }

  const targetEmp = tenantEmployees.find((e) => e.id === target.employeeId);
  if (!targetEmp) {
    return {
      state,
      ok: false,
      title: 'Employee not found',
      detail: 'Employee record not found in active tenant.',
    };
  }

  const stampId = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const decisionNotif: NotificationItem = {
    id: `ntf-${stampId}-lvdec`,
    tenantId,
    title: decision === 'APPROVED' ? 'Leave Request Approved' : 'Leave Request Rejected',
    detail: `${target.days}d ${target.type} (${formatIsoDateDisplay(target.fromDate)} – ${formatIsoDateDisplay(target.toDate)}) was ${decision.toLowerCase()} by ${persona.name}.`,
    timestamp: 'Just now',
    read: false,
    module: 'leave',
    recipientEmployeeId: target.employeeId,
    audience: ['EMPLOYEE'],
  };

  const nextLeaveRequests = state.leaveRequests.map((l) =>
    l.id === leaveId && l.tenantId === tenantId && l.status === 'PENDING'
      ? { ...l, status: decision as ApprovalStatus, decidedBy: persona.name }
      : l
  );

  const nextEmployees =
    decision === 'APPROVED'
      ? state.employees.map((e) =>
          e.id === target.employeeId && e.tenantId === tenantId
            ? {
                ...e,
                leaveBalance: {
                  ...e.leaveBalance,
                  [target.type]: Math.max(0, e.leaveBalance[target.type] - target.days),
                },
              }
            : e
        )
      : state.employees;

  return {
    state: {
      ...state,
      leaveRequests: nextLeaveRequests,
      employees: nextEmployees,
      notifications: [decisionNotif, ...state.notifications],
    },
    ok: true,
    title: decision === 'APPROVED' ? 'Leave approved' : 'Leave rejected',
    detail:
      decision === 'APPROVED'
        ? `Deducted ${target.days}d ${target.type} from ${targetEmp.name}'s balance.`
        : `${targetEmp.name} notified of rejection. Leave balance unchanged.`,
  };
}

// ============================================================================
// 4. ATTENDANCE CLOCK-IN/OUT & REGULARIZATION VALIDATION
// ============================================================================

export interface RegularizationInput {
  employeeId: string;
  date?: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  reason: string;
}

export interface RegularizationValidationResult {
  valid: boolean;
  error?: string;
  employee?: Employee;
  date?: string;
  workedHours?: number;
}

export function validateRegularizationInput(params: {
  employees: Employee[];
  attendance: AttendanceRecord[];
  persona: Persona;
  input: RegularizationInput;
  todayIso: string;
}): RegularizationValidationResult {
  const { employees, attendance, persona, input, todayIso } = params;
  const { isEmployeeSelfService } = getRoleCapabilities(persona);
  const tenantId = persona.tenantId;

  // Employee self-service ownership check
  if (isEmployeeSelfService) {
    if (!persona.employeeId) {
      return { valid: false, error: 'Your user profile is not linked to an employee record.' };
    }
    if (input.employeeId && input.employeeId !== persona.employeeId) {
      return { valid: false, error: 'Employees can only submit regularization requests for themselves.' };
    }
  }

  const targetEmpId = isEmployeeSelfService ? persona.employeeId : input.employeeId?.trim();
  if (!targetEmpId) {
    return { valid: false, error: 'Please select a valid employee.' };
  }

  const employee = employees.find((e) => e.id === targetEmpId && e.tenantId === tenantId);
  if (!employee) {
    return { valid: false, error: 'Employee does not exist in the active tenant.' };
  }

  const date = input.date?.trim() ?? '';
  if (!date || !isValidIsoDate(date)) {
    return { valid: false, error: 'Please select a valid calendar attendance date (YYYY-MM-DD).' };
  }

  if (date > todayIso) {
    return { valid: false, error: 'Attendance regularization cannot be submitted for a future date.' };
  }

  const checkIn = input.requestedCheckIn?.trim() ?? '';
  const checkOut = input.requestedCheckOut?.trim() ?? '';
  if (!isValidTimeHHmm(checkIn) || !isValidTimeHHmm(checkOut)) {
    return {
      valid: false,
      error: 'Check-in and check-out must use valid 24-hour HH:mm format (00:00–23:59).',
    };
  }

  const inMins = parseTimeToMinutes(checkIn);
  const outMins = parseTimeToMinutes(checkOut);
  if (inMins === null || outMins === null || outMins <= inMins) {
    return {
      valid: false,
      error: 'Check-out time must be later than check-in time on the same attendance day.',
    };
  }

  if (!input.reason || !input.reason.trim()) {
    return { valid: false, error: 'Please provide a brief reason for the regularization request.' };
  }

  const existing = attendance.find(
    (a) => a.tenantId === tenantId && a.employeeId === employee.id && a.date === date
  );
  if (existing?.regularization?.status === 'PENDING') {
    return {
      valid: false,
      error: `A pending regularization request already exists for ${formatIsoDateDisplay(date)}.`,
    };
  }

  const workedHours = calculateWorkedHours(checkIn, checkOut);
  if (workedHours <= 0) {
    return { valid: false, error: 'Calculated worked hours must be greater than zero.' };
  }

  return { valid: true, employee, date, workedHours };
}

export function submitRegularizationTransition(
  state: SeedDataset,
  persona: Persona,
  input: RegularizationInput,
  todayIso: string
): DomainTransitionResult {
  const check = validateRegularizationInput({
    employees: state.employees,
    attendance: state.attendance,
    persona,
    input,
    todayIso,
  });

  if (!check.valid || !check.employee || !check.date) {
    return {
      state,
      ok: false,
      title: 'Regularization validation failed',
      detail: check.error ?? 'Invalid regularization details.',
    };
  }

  const emp = check.employee;
  const targetDate = check.date;
  const tenantId = persona.tenantId;
  const cleanIn = input.requestedCheckIn.trim();
  const cleanOut = input.requestedCheckOut.trim();
  const cleanReason = input.reason.trim();

  const matchIdx = state.attendance.findIndex(
    (a) => a.tenantId === tenantId && a.employeeId === emp.id && a.date === targetDate
  );

  const nextAttendance =
    matchIdx >= 0
      ? state.attendance.map((a, idx) =>
          idx === matchIdx
            ? {
                ...a,
                regularization: {
                  reason: cleanReason,
                  requestedCheckIn: cleanIn,
                  requestedCheckOut: cleanOut,
                  status: 'PENDING' as ApprovalStatus,
                },
              }
            : a
        )
      : deduplicateAttendance([
          {
            id: `att-${emp.id}-${targetDate}`,
            tenantId,
            entityId: emp.entityId,
            employeeId: emp.id,
            date: targetDate,
            checkIn: null,
            checkOut: null,
            workedHours: 0,
            shift: emp.shift,
            status: 'ABSENT' as const,
            regularization: {
              reason: cleanReason,
              requestedCheckIn: cleanIn,
              requestedCheckOut: cleanOut,
              status: 'PENDING' as ApprovalStatus,
            },
          },
          ...state.attendance,
        ]);

  const stampId = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const approverNotif: NotificationItem = {
    id: `ntf-${stampId}-regmgr`,
    tenantId,
    title: 'Attendance Regularization Requested',
    detail: `${emp.name} requested ${cleanIn}–${cleanOut} for ${formatIsoDateDisplay(targetDate)}.`,
    timestamp: 'Just now',
    read: false,
    module: 'attendance',
    subjectEmployeeId: emp.id,
    audience: ['ADMIN_HR', 'MANAGER'],
  };

  const employeeNotif: NotificationItem = {
    id: `ntf-${stampId}-regemp`,
    tenantId,
    title: 'Regularization Submitted',
    detail: `Your ${cleanIn}–${cleanOut} request for ${formatIsoDateDisplay(targetDate)} is pending approval.`,
    timestamp: 'Just now',
    read: false,
    module: 'attendance',
    recipientEmployeeId: emp.id,
    audience: ['EMPLOYEE'],
  };

  return {
    state: {
      ...state,
      attendance: nextAttendance,
      notifications: [approverNotif, employeeNotif, ...state.notifications],
    },
    ok: true,
    title: 'Regularization submitted',
    detail: `${formatIsoDateDisplay(targetDate)} (${cleanIn}–${cleanOut}) queued for approval.`,
  };
}

export function decideRegularizationTransition(
  state: SeedDataset,
  persona: Persona,
  attendanceId: string,
  decision: 'APPROVED' | 'REJECTED'
): DomainTransitionResult {
  const tenantId = persona.tenantId;
  const target = state.attendance.find((a) => a.id === attendanceId && a.tenantId === tenantId);

  if (!target || !target.regularization) {
    return {
      state,
      ok: false,
      title: 'Regularization not found',
      detail: 'No matching attendance regularization record found in active tenant.',
    };
  }

  if (target.regularization.status !== 'PENDING') {
    return {
      state,
      ok: false,
      alreadyProcessed: true,
      title: 'Regularization already processed',
      detail: `This regularization request was already ${target.regularization.status.toLowerCase()}.`,
    };
  }

  const tenantEmployees = state.employees.filter((e) => e.tenantId === tenantId);
  if (!canApproveEmployee(persona, tenantEmployees, target.employeeId)) {
    return {
      state,
      ok: false,
      title: 'Approval restricted',
      detail: 'You can only decide regularization requests within your approval scope.',
    };
  }

  const approvedHours = calculateWorkedHours(
    target.regularization.requestedCheckIn,
    target.regularization.requestedCheckOut
  );

  if (decision === 'APPROVED' && approvedHours <= 0) {
    return {
      state,
      ok: false,
      title: 'Invalid regularization times',
      detail: 'Cannot approve regularization because requested check-out is not later than check-in.',
    };
  }

  const stampId = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const decisionNotif: NotificationItem = {
    id: `ntf-${stampId}-regdec`,
    tenantId,
    title:
      decision === 'APPROVED'
        ? 'Attendance Regularization Approved'
        : 'Attendance Regularization Rejected',
    detail: `Your ${target.regularization.requestedCheckIn}–${target.regularization.requestedCheckOut} request for ${formatIsoDateDisplay(target.date)} was ${decision.toLowerCase()} by ${persona.name}.`,
    timestamp: 'Just now',
    read: false,
    module: 'attendance',
    recipientEmployeeId: target.employeeId,
    audience: ['EMPLOYEE'],
  };

  return {
    state: {
      ...state,
      attendance: state.attendance.map((a) => {
        if (
          a.id !== attendanceId ||
          a.tenantId !== tenantId ||
          !a.regularization ||
          a.regularization.status !== 'PENDING'
        ) {
          return a;
        }
        return {
          ...a,
          checkIn: decision === 'APPROVED' ? a.regularization.requestedCheckIn : a.checkIn,
          checkOut: decision === 'APPROVED' ? a.regularization.requestedCheckOut : a.checkOut,
          status: decision === 'APPROVED' ? 'PRESENT' : a.status,
          workedHours: decision === 'APPROVED' ? approvedHours : a.workedHours,
          regularization: { ...a.regularization, status: decision },
        };
      }),
      notifications: [decisionNotif, ...state.notifications],
    },
    ok: true,
    title: decision === 'APPROVED' ? 'Regularization approved' : 'Regularization rejected',
    detail: `Attendance log for ${formatIsoDateDisplay(target.date)} updated.`,
  };
}

export function clockToggleSelfTransition(
  state: SeedDataset,
  persona: Persona,
  todayIso: string,
  currentTime: string
): DomainTransitionResult {
  const tenantId = persona.tenantId;
  const tenantEmployees = state.employees.filter((e) => e.tenantId === tenantId);
  const targetEmpId = persona.employeeId ?? tenantEmployees[0]?.id;
  if (!targetEmpId) {
    return { state, ok: false, title: 'Employee not found' };
  }

  const emp = tenantEmployees.find((e) => e.id === targetEmpId);
  if (!emp) {
    return { state, ok: false, title: 'Employee not found' };
  }

  const existingToday = state.attendance.find(
    (a) => a.tenantId === tenantId && a.employeeId === targetEmpId && a.date === todayIso
  );

  if (!existingToday) {
    const created: AttendanceRecord = {
      id: `att-${emp.id}-${todayIso}`,
      tenantId,
      entityId: emp.entityId,
      employeeId: emp.id,
      date: todayIso,
      checkIn: currentTime,
      checkOut: null,
      workedHours: 0.1,
      shift: emp.shift,
      status: 'PRESENT',
    };
    return {
      state: {
        ...state,
        attendance: deduplicateAttendance([created, ...state.attendance]),
      },
      ok: true,
      title: 'Clocked in',
      detail: `${emp.name} checked in at ${currentTime} IST (${formatIsoDateDisplay(todayIso)})`,
    };
  }

  if (!existingToday.checkIn) {
    return {
      state: {
        ...state,
        attendance: state.attendance.map((a) =>
          a.id === existingToday.id && a.date === todayIso
            ? { ...a, checkIn: currentTime, status: 'PRESENT', workedHours: 0.1 }
            : a
        ),
      },
      ok: true,
      title: 'Clocked in',
      detail: `Recorded at ${currentTime} IST (${formatIsoDateDisplay(todayIso)})`,
    };
  }

  if (!existingToday.checkOut) {
    const rawHours = calculateWorkedHours(existingToday.checkIn, currentTime);
    const computedHours = rawHours > 0 ? rawHours : 0.1;
    return {
      state: {
        ...state,
        attendance: state.attendance.map((a) =>
          a.id === existingToday.id && a.date === todayIso
            ? { ...a, checkOut: currentTime, workedHours: computedHours }
            : a
        ),
      },
      ok: true,
      title: 'Clocked out',
      detail: `Shift logged through ${currentTime} IST (${computedHours.toFixed(1)}h on ${formatIsoDateDisplay(todayIso)})`,
    };
  }

  return {
    state: {
      ...state,
      attendance: state.attendance.map((a) =>
        a.id === existingToday.id && a.date === todayIso ? { ...a, checkOut: null } : a
      ),
    },
    ok: true,
    title: 'Shift resumed',
    detail: `Active check-in reopened for ${formatIsoDateDisplay(todayIso)}.`,
  };
}

// ============================================================================
// 5. PEOPLE FOUNDATION — DEMO PREVIEW EMPLOYEE PROFILE UPDATE
// ============================================================================

export interface EmployeeProfileEditInput {
  name: string;
  designation: string;
  department: Employee['department'];
  status: EmployeeStatus;
  shift: Employee['shift'];
  managerId: string | null;
  /** Rejected if supplied with a different tenantId (tenant reassignment prohibited). */
  tenantId?: TenantId;
}

const VALID_EMPLOYMENT_STATUSES: readonly EmployeeStatus[] = ['ACTIVE', 'PROBATION', 'ON_LEAVE'];

/**
 * Updates editable HR employment fields on a Demo Preview employee record.
 * - Strictly enforces `people.update` permission and tenant isolation.
 * - Rejects tenant reassignment and invalid/circular reporting manager links.
 * - Does NOT alter authentication account access status (employment status is separate).
 */
export function updateEmployeeTransition(
  state: SeedDataset,
  persona: Persona,
  employeeId: string,
  input: EmployeeProfileEditInput
): DomainTransitionResult {
  if (!roleHasPermission(persona.role, 'people.update')) {
    return {
      state,
      ok: false,
      title: 'Permission required',
      detail: 'Only authorized HR or Tenant Administrators can edit employee records.',
    };
  }

  const tenantId = persona.tenantId;
  const target = state.employees.find((e) => e.id === employeeId && e.tenantId === tenantId);
  if (!target) {
    return {
      state,
      ok: false,
      title: 'Employee not found',
      detail: 'Employee does not belong to the active tenant.',
    };
  }

  if (input.tenantId !== undefined && input.tenantId !== target.tenantId) {
    return {
      state,
      ok: false,
      title: 'Tenant reassignment prohibited',
      detail: 'Employees cannot be reassigned across tenants.',
    };
  }

  const cleanName = input.name.trim();
  const cleanDesignation = input.designation.trim();
  if (!cleanName || cleanName.length > 120 || !cleanDesignation || cleanDesignation.length > 120) {
    return {
      state,
      ok: false,
      title: 'Invalid employee details',
      detail: 'Full name and designation are required (max 120 characters).',
    };
  }

  if (!VALID_EMPLOYMENT_STATUSES.includes(input.status)) {
    return {
      state,
      ok: false,
      title: 'Invalid employment status',
      detail: 'Employment status must be ACTIVE, PROBATION, or ON_LEAVE.',
    };
  }

  const tenantEmployees = state.employees.filter((e) => e.tenantId === tenantId);
  let resolvedManagerId: string | null = null;
  if (input.managerId) {
    if (input.managerId === target.id) {
      return {
        state,
        ok: false,
        title: 'Invalid reporting manager',
        detail: 'An employee cannot report to themselves.',
      };
    }
    const mgrExists = tenantEmployees.some((e) => e.id === input.managerId);
    if (!mgrExists) {
      return {
        state,
        ok: false,
        title: 'Invalid reporting manager',
        detail: 'Reporting manager must belong to the same tenant.',
      };
    }
    if (isInReportingSubtree(tenantEmployees, target.id, input.managerId)) {
      return {
        state,
        ok: false,
        title: 'Circular reporting line',
        detail: 'Selected manager currently reports under this employee.',
      };
    }
    resolvedManagerId = input.managerId;
  }

  const updatedEmployees = state.employees.map((e) =>
    e.id === employeeId && e.tenantId === tenantId
      ? {
          ...e,
          name: cleanName,
          designation: cleanDesignation,
          department: input.department,
          status: input.status,
          shift: input.shift,
          managerId: resolvedManagerId,
        }
      : e
  );

  return {
    state: {
      ...state,
      employees: updatedEmployees,
    },
    ok: true,
    title: 'Employee profile updated',
    detail: `${cleanName} (${target.code}) updated. Employment status is managed independently of account login status.`,
  };
}
