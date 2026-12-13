import { httpsCallable } from 'firebase/functions';
import type {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendanceCorrectionStatus,
  AttendancePunchResult,
  AttendanceRecordDoc,
  AttendanceScopeKind,
  AttendanceStatus,
  CorrectableAttendanceStatus,
  ListAttendanceCorrectionsInput,
  ListAttendanceCorrectionsResult,
  ListAttendanceInput,
  ListAttendanceResult,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
} from '../../functions/src/attendance/types';
import {
  ATTENDANCE_TIMEZONE,
  CORRECTABLE_TARGET_STATUSES,
  VALID_ATTENDANCE_STATUSES,
  VALID_CORRECTION_STATUSES,
  buildAttendanceId,
  formatUtcIsoToIstTime,
  isCorrectableAttendanceStatus,
  isValidAttendanceStatus,
  isValidBusinessDate,
  isValidCorrectionStatus,
  istDateAndTimeToUtcIso,
  resolveIstDateTime,
} from '../../functions/src/attendance/types';
import { AttendanceRecord, Employee } from '../data/vetanosSeed';
import { getFirebaseFunctions } from '../lib/firebase';
import {
  TrustedAuthPrincipal,
  roleHasPermission,
  validatePrincipalIntegrity,
} from '../rbac';
import { isInReportingSubtree } from '../state/hrmsDomain';

export {
  ATTENDANCE_TIMEZONE,
  CORRECTABLE_TARGET_STATUSES,
  VALID_ATTENDANCE_STATUSES,
  VALID_CORRECTION_STATUSES,
  buildAttendanceId,
  formatUtcIsoToIstTime,
  isCorrectableAttendanceStatus,
  isValidAttendanceStatus,
  isValidBusinessDate,
  isValidCorrectionStatus,
  istDateAndTimeToUtcIso,
  resolveIstDateTime,
};

export type {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendanceCorrectionStatus,
  AttendancePunchResult,
  AttendanceRecordDoc,
  AttendanceScopeKind,
  AttendanceStatus,
  CorrectableAttendanceStatus,
  ListAttendanceCorrectionsInput,
  ListAttendanceCorrectionsResult,
  ListAttendanceInput,
  ListAttendanceResult,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
};

export interface LiveAttendanceBackendError {
  unavailable: boolean;
  code: string;
  message: string;
}

export function classifyAttendanceCallableError(
  error: unknown,
  functionName: string
): LiveAttendanceBackendError {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : '';

  if (
    code === 'functions/not-found' ||
    code === 'functions/unavailable' ||
    code === 'functions/deadline-exceeded' ||
    rawMessage.toLowerCase().includes('cors') ||
    rawMessage.toLowerCase().includes('failed to fetch')
  ) {
    return {
      unavailable: true,
      code: code || 'functions/unavailable',
      message: `Live Attendance Cloud Function (${functionName}) is not yet deployed or reachable in this Firebase project. No demo records or fabricated metrics are shown.`,
    };
  }

  if (code === 'functions/permission-denied') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'You are not authorized to perform this attendance action.',
    };
  }
  if (code === 'functions/already-exists') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'An attendance entry or pending correction already exists for this work date.',
    };
  }
  if (code === 'functions/failed-precondition') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'Attendance state preconditions were not satisfied. Refresh and try again.',
    };
  }
  if (code === 'functions/invalid-argument') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'Please verify the attendance date, times, and reason and retry.',
    };
  }
  if (code === 'functions/unauthenticated') {
    return {
      unavailable: false,
      code,
      message: 'Your Firebase session expired. Sign in again to access Live attendance.',
    };
  }

  return {
    unavailable: false,
    code: code || 'functions/internal',
    message: rawMessage || `Unable to complete ${functionName}. Please retry.`,
  };
}

/** Resolves the caller's authorized Live attendance view scope via TASK 04.1 RBAC. */
export function resolveLiveAttendanceScope(
  principal: TrustedAuthPrincipal | null | undefined
): AttendanceScopeKind {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) return 'none';
  if (roleHasPermission(principal.role, 'attendance.view_all')) return 'organization';
  if (roleHasPermission(principal.role, 'attendance.view_team')) return 'team';
  if (roleHasPermission(principal.role, 'attendance.view_own')) return 'self';
  return 'none';
}

export function generateClientIdempotencyKey(prefix: 'ci' | 'co', workDate: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${workDate.replace(/-/g, '')}_${rand}`;
}

export async function callAttendanceCheckIn(
  payload: AttendanceCheckInInput
): Promise<AttendancePunchResult> {
  const fn = httpsCallable<AttendanceCheckInInput, AttendancePunchResult>(
    getFirebaseFunctions(),
    'attendanceCheckIn'
  );
  const res = await fn(payload);
  return res.data;
}

export async function callAttendanceCheckOut(
  payload: AttendanceCheckOutInput
): Promise<AttendancePunchResult> {
  const fn = httpsCallable<AttendanceCheckOutInput, AttendancePunchResult>(
    getFirebaseFunctions(),
    'attendanceCheckOut'
  );
  const res = await fn(payload);
  return res.data;
}

export async function callListAttendanceRecords(
  payload: ListAttendanceInput
): Promise<ListAttendanceResult> {
  const fn = httpsCallable<ListAttendanceInput, ListAttendanceResult>(
    getFirebaseFunctions(),
    'listAttendanceRecords'
  );
  const res = await fn(payload);
  return res.data;
}

export async function callRequestAttendanceCorrection(
  payload: RequestAttendanceCorrectionInput
): Promise<AttendanceCorrectionDoc> {
  const fn = httpsCallable<RequestAttendanceCorrectionInput, AttendanceCorrectionDoc>(
    getFirebaseFunctions(),
    'requestAttendanceCorrection'
  );
  const res = await fn(payload);
  return res.data;
}

export async function callReviewAttendanceCorrection(
  payload: ReviewAttendanceCorrectionInput
): Promise<AttendanceCorrectionDoc> {
  const fn = httpsCallable<ReviewAttendanceCorrectionInput, AttendanceCorrectionDoc>(
    getFirebaseFunctions(),
    'reviewAttendanceCorrection'
  );
  const res = await fn(payload);
  return res.data;
}

export async function callListAttendanceCorrections(
  payload: ListAttendanceCorrectionsInput
): Promise<ListAttendanceCorrectionsResult> {
  const fn = httpsCallable<ListAttendanceCorrectionsInput, ListAttendanceCorrectionsResult>(
    getFirebaseFunctions(),
    'listAttendanceCorrections'
  );
  const res = await fn(payload);
  return res.data;
}

export function formatMinutesAsHours(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0.0h';
  return `${(minutes / 60).toFixed(1)}h`;
}

// ============================================================================
// DEMO PREVIEW RBAC-SCOPED ATTENDANCE HELPERS (STRICTLY ISOLATED FROM LIVE)
// ============================================================================

export function resolveDemoAttendanceScope(
  principal: TrustedAuthPrincipal | null | undefined
): AttendanceScopeKind {
  const integrity = validatePrincipalIntegrity(principal, 'demo_preview');
  if (!integrity.allowed || !principal) return 'none';
  if (roleHasPermission(principal.role, 'attendance.view_all')) return 'organization';
  if (roleHasPermission(principal.role, 'attendance.view_team')) return 'team';
  if (roleHasPermission(principal.role, 'attendance.view_own')) return 'self';
  return 'none';
}

/**
 * Enforces strict tenant, team, and self scoping on Demo Preview attendance logs
 * using TASK 04.1 centralized RBAC (`attendance.view_all` / `view_team` / `view_own`).
 */
export function scopeDemoAttendanceForPrincipal(
  principal: TrustedAuthPrincipal | null | undefined,
  allAttendance: readonly AttendanceRecord[],
  allEmployees: readonly Employee[]
): AttendanceRecord[] {
  const scope = resolveDemoAttendanceScope(principal);
  if (scope === 'none' || !principal) return [];

  const tenantEmployees = allEmployees.filter((e) => e.tenantId === principal.tenantId);
  const tenantAttendance = allAttendance.filter((a) => a.tenantId === principal.tenantId);

  if (scope === 'organization') {
    return tenantAttendance;
  }

  if (scope === 'team') {
    const teamIds = new Set<string>();
    if (principal.employeeId) {
      teamIds.add(principal.employeeId);
      for (const emp of tenantEmployees) {
        if (isInReportingSubtree(tenantEmployees, principal.employeeId, emp.id)) {
          teamIds.add(emp.id);
        }
      }
    }
    return tenantAttendance.filter((a) => teamIds.has(a.employeeId));
  }

  // `self` scope
  if (!principal.employeeId) return [];
  return tenantAttendance.filter((a) => a.employeeId === principal.employeeId);
}

export interface EmployeeMetaSummary {
  displayName: string;
  department: string;
}

export function filterAndSortLiveAttendance(
  records: readonly AttendanceRecordDoc[],
  employeeMeta: ReadonlyMap<string, EmployeeMetaSummary>,
  params: {
    query?: string;
    department?: string;
  }
): AttendanceRecordDoc[] {
  const q = (params.query ?? '').trim().toLowerCase();
  const dept = params.department && params.department !== 'ALL' ? params.department : null;

  return records
    .filter((r) => {
      const meta = employeeMeta.get(r.employeeId);
      if (dept && meta?.department !== dept) return false;
      if (!q) return true;
      return (
        r.employeeId.toLowerCase().includes(q) ||
        (meta?.displayName.toLowerCase().includes(q) ?? false) ||
        (meta?.department.toLowerCase().includes(q) ?? false)
      );
    })
    .sort((a, b) => {
      const dateCmp = b.workDate.localeCompare(a.workDate);
      return dateCmp !== 0 ? dateCmp : a.employeeId.localeCompare(b.employeeId);
    });
}
