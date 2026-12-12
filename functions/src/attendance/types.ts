import { RoleCode } from '../rbac';

/**
 * Canonical VetanOS Attendance Foundation data model & IST business-date utilities.
 *
 * Pure TypeScript (zero Node.js or firebase-admin imports) so both Firebase Cloud Functions
 * and the React frontend share identical types, statuses, and validation rules.
 *
 * Strict separation of statuses:
 * 1. AttendanceStatus: Daily business-date attendance state
 *    ('PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LATE' | 'ON_LEAVE' | 'HOLIDAY' | 'WEEK_OFF' | 'PENDING_CORRECTION').
 * 2. CheckInState: Punch session lifecycle for a workDate
 *    ('NOT_CHECKED_IN' | 'CHECKED_IN' | 'CHECKED_OUT').
 * 3. AttendanceCorrectionStatus: Separate approval state on /attendanceCorrections/{correctionId}
 *    ('PENDING' | 'APPROVED' | 'REJECTED').
 * 4. EmploymentStatus (HR employee lifecycle: 'ACTIVE' | 'PROBATION' | 'ON_LEAVE') — NOT stored here.
 * 5. UserAccountStatus (Firebase Auth access: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED') — NOT stored here.
 * 6. LeaveStatus (Leave approval lifecycle) — deferred to Leave task.
 */

export const ATTENDANCE_TIMEZONE = 'Asia/Kolkata' as const;

export const VALID_ATTENDANCE_STATUSES = [
  'PRESENT',
  'ABSENT',
  'HALF_DAY',
  'LATE',
  'ON_LEAVE',
  'HOLIDAY',
  'WEEK_OFF',
  'PENDING_CORRECTION',
] as const;

export type AttendanceStatus = (typeof VALID_ATTENDANCE_STATUSES)[number];

/** Target statuses allowed when requesting an attendance punch correction. */
export const CORRECTABLE_TARGET_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY'] as const;
export type CorrectableAttendanceStatus = (typeof CORRECTABLE_TARGET_STATUSES)[number];

export const VALID_CHECK_IN_STATES = ['NOT_CHECKED_IN', 'CHECKED_IN', 'CHECKED_OUT'] as const;
export type CheckInState = (typeof VALID_CHECK_IN_STATES)[number];

export const VALID_ATTENDANCE_SOURCES = [
  'WEB_SELF_SERVICE',
  'CORRECTION_APPROVED',
  'ADMIN_ADJUSTMENT',
] as const;
export type AttendanceSource = (typeof VALID_ATTENDANCE_SOURCES)[number];

export const VALID_CORRECTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type AttendanceCorrectionStatus = (typeof VALID_CORRECTION_STATUSES)[number];

export type AttendanceScopeKind = 'organization' | 'team' | 'self' | 'none';

export interface AttendanceRecordDoc {
  attendanceId: string;
  tenantId: string;
  employeeId: string;
  userUid: string;
  /** Business date in Asia/Kolkata (IST, UTC+05:30) formatted strictly as YYYY-MM-DD. */
  workDate: string;
  /** ISO-8601 UTC timestamp derived from authoritative server clock (null if not checked in). */
  checkInAt: string | null;
  /** ISO-8601 UTC timestamp derived from authoritative server clock (null if open/not checked out). */
  checkOutAt: string | null;
  /** Server-calculated worked duration in minutes (0 while open). */
  workedMinutes: number;
  attendanceStatus: AttendanceStatus;
  checkInState: CheckInState;
  source: AttendanceSource;
  latestCorrectionId: string | null;
  latestCorrectionStatus: AttendanceCorrectionStatus | null;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
  checkInIdempotencyKey?: string | null;
  checkOutIdempotencyKey?: string | null;
}

export interface AttendanceSnapshot {
  checkInAt: string | null;
  checkOutAt: string | null;
  workedMinutes: number;
  attendanceStatus: AttendanceStatus;
  checkInState: CheckInState;
}

export interface AttendanceCorrectionDoc {
  correctionId: string;
  attendanceId: string;
  tenantId: string;
  employeeId: string;
  requesterUid: string;
  workDate: string;
  originalSnapshot: AttendanceSnapshot;
  requestedCheckInAt: string;
  requestedCheckOutAt: string;
  requestedStatus: CorrectableAttendanceStatus;
  reason: string;
  status: AttendanceCorrectionStatus;
  createdAt: string;
  updatedAt: string;
  reviewedByUid: string | null;
  reviewedByRole: RoleCode | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  appliedSnapshot: AttendanceSnapshot | null;
}

export interface AttendanceCheckInInput {
  /** Optional client workDate validated strictly against server IST date to catch clock skew. */
  expectedWorkDate?: string;
  /** Optional idempotency key (8–64 safe chars) so safe retries never duplicate check-ins. */
  idempotencyKey?: string;
  /** Client must never override authority; rejected if supplied and mismatched. */
  tenantId?: string;
  employeeId?: string;
}

export interface AttendanceCheckOutInput {
  /** Optional workDate (defaults to current server IST date). */
  workDate?: string;
  /** Optional idempotency key (8–64 safe chars) so safe retries never duplicate check-outs. */
  idempotencyKey?: string;
  /** Client must never override authority; rejected if supplied and mismatched. */
  tenantId?: string;
  employeeId?: string;
}

export interface AttendancePunchResult {
  record: AttendanceRecordDoc;
  idempotentReplay: boolean;
}

export interface ListAttendanceInput {
  fromDate?: string;
  toDate?: string;
  status?: AttendanceStatus | 'ALL';
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListAttendanceResult {
  records: AttendanceRecordDoc[];
  nextCursor: string | null;
  scope: AttendanceScopeKind;
  serverWorkDate: string;
  /** Explicit signal when a MANAGER has no server-verified direct reports yet. */
  teamHierarchyReady: boolean;
}

export interface RequestAttendanceCorrectionInput {
  workDate: string;
  /** Requested check-in in IST 24-hour HH:mm format (converted server-side with +05:30 offset). */
  requestedCheckInTimeIst: string;
  /** Requested check-out in IST 24-hour HH:mm format (converted server-side with +05:30 offset). */
  requestedCheckOutTimeIst: string;
  requestedStatus?: CorrectableAttendanceStatus;
  reason: string;
  /** Rejected if supplied and mismatched against caller's verified identity. */
  tenantId?: string;
  employeeId?: string;
}

export interface ReviewAttendanceCorrectionInput {
  correctionId: string;
  decision: 'APPROVED' | 'REJECTED';
  reviewReason: string;
}

export interface ListAttendanceCorrectionsInput {
  status?: AttendanceCorrectionStatus | 'ALL';
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListAttendanceCorrectionsResult {
  corrections: AttendanceCorrectionDoc[];
  nextCursor: string | null;
  scope: AttendanceScopeKind;
  canReviewAny: boolean;
  teamHierarchyReady: boolean;
}

export function isValidAttendanceStatus(value: unknown): value is AttendanceStatus {
  return (
    typeof value === 'string' &&
    (VALID_ATTENDANCE_STATUSES as readonly string[]).includes(value)
  );
}

export function isCorrectableAttendanceStatus(
  value: unknown
): value is CorrectableAttendanceStatus {
  return (
    typeof value === 'string' &&
    (CORRECTABLE_TARGET_STATUSES as readonly string[]).includes(value)
  );
}

export function isValidCorrectionStatus(value: unknown): value is AttendanceCorrectionStatus {
  return (
    typeof value === 'string' &&
    (VALID_CORRECTION_STATUSES as readonly string[]).includes(value)
  );
}

/** Deterministic composite attendance document ID guaranteeing uniqueness per (tenant, employee, workDate). */
export function buildAttendanceId(
  tenantId: string,
  employeeId: string,
  workDate: string
): string {
  return `${tenantId}__${employeeId}__${workDate}`;
}

/** Validates a real calendar date formatted strictly as YYYY-MM-DD. */
export function isValidBusinessDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/** Resolves authoritative IST (Asia/Kolkata, UTC+05:30) business date & minute-of-day from a UTC Date. */
export function resolveIstDateTime(date: Date): {
  workDate: string;
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
} {
  // IST is fixed UTC+05:30 with no daylight-saving transitions.
  const istMs = date.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  return {
    workDate: `${year}-${month}-${day}`,
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Converts a validated IST business date (YYYY-MM-DD) and 24-hour HH:mm time into an ISO-8601 UTC string.
 * Returns null if either input is invalid.
 */
export function istDateAndTimeToUtcIso(workDate: string, timeHHmm: string): string | null {
  if (!isValidBusinessDate(workDate)) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeHHmm.trim());
  if (!match) return null;
  const hour = match[1];
  const minute = match[2];
  const parsed = new Date(`${workDate}T${hour}:${minute}:00+05:30`);
  if (!Number.isFinite(parsed.getTime())) return null;
  return parsed.toISOString();
}

/** Formats an ISO-8601 UTC timestamp into IST 24-hour HH:mm display string. */
export function formatUtcIsoToIstTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime())) return null;
  const parts = resolveIstDateTime(parsed);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}
