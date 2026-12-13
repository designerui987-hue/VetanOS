import { RoleCode } from '../rbac';

/**
 * Canonical VetanOS Leave Foundation data model & IST business-date utilities.
 *
 * Pure TypeScript (zero Node.js or firebase-admin imports) so both Firebase Cloud Functions
 * and the React frontend share identical types, statuses, and validation rules.
 */

export const LEAVE_TIMEZONE = 'Asia/Kolkata' as const;

export const VALID_LEAVE_TYPES = ['PL', 'CL', 'SL', 'CO'] as const;
export type LeaveTypeCode = (typeof VALID_LEAVE_TYPES)[number];

export const LEAVE_TYPE_LABELS: Record<LeaveTypeCode, string> = {
  PL: 'Privilege Leave',
  CL: 'Casual Leave',
  SL: 'Sick Leave',
  CO: 'Compensatory Off',
};

export const VALID_LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type LeaveStatus = (typeof VALID_LEAVE_STATUSES)[number];

export const VALID_DAY_UNITS = ['FULL_DAY', 'HALF_DAY'] as const;
export type LeaveDayUnit = (typeof VALID_DAY_UNITS)[number];

export const VALID_HALF_DAY_SESSIONS = ['FIRST_HALF', 'SECOND_HALF'] as const;
export type HalfDaySession = (typeof VALID_HALF_DAY_SESSIONS)[number];

export type LeaveScopeKind = 'organization' | 'team' | 'self' | 'none';

export interface LeaveEntitlementBucket {
  allocated: number;
  used: number;
  pending: number;
  available: number;
}

export type LeaveEntitlementMap = Record<LeaveTypeCode, LeaveEntitlementBucket>;

export interface LeaveBalanceDoc {
  balanceId: string;
  tenantId: string;
  employeeId: string;
  leaveYear: number;
  entitlements: LeaveEntitlementMap;
  updatedAt: string;
  updatedByUid: string;
}

export interface TenantHolidayDoc {
  holidayId: string;
  tenantId: string;
  date: string; // YYYY-MM-DD in Asia/Kolkata
  name: string;
  state: string;
  optional: boolean;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
}

export interface LeaveRequestDoc {
  leaveId: string;
  tenantId: string;
  employeeId: string;
  requesterUid: string;
  leaveType: LeaveTypeCode;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  dayUnit: LeaveDayUnit;
  halfDaySession: HalfDaySession | null;
  days: number;
  leaveYear: number;
  reason: string;
  status: LeaveStatus;
  createdAt: string;
  updatedAt: string;
  reviewedByUid: string | null;
  reviewedByRole: RoleCode | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  cancelledByUid: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  idempotencyKey?: string | null;
}

export interface ApplyLeaveInput {
  leaveType: LeaveTypeCode;
  fromDate: string;
  toDate: string;
  dayUnit?: LeaveDayUnit;
  halfDaySession?: HalfDaySession | null;
  reason: string;
  idempotencyKey?: string;
  tenantId?: string;
  employeeId?: string;
}

export interface ApplyLeaveResult {
  request: LeaveRequestDoc;
  balance: LeaveBalanceDoc;
  idempotentReplay: boolean;
}

export interface CancelLeaveInput {
  leaveId: string;
  cancellationReason?: string;
  tenantId?: string;
}

export interface CancelLeaveResult {
  request: LeaveRequestDoc;
  balance: LeaveBalanceDoc | null;
}

export interface ReviewLeaveInput {
  leaveId: string;
  decision: 'APPROVED' | 'REJECTED';
  reviewComment?: string;
  tenantId?: string;
}

export interface ReviewLeaveResult {
  request: LeaveRequestDoc;
  balance: LeaveBalanceDoc | null;
}

export interface ListLeaveRequestsInput {
  status?: LeaveStatus | 'ALL';
  fromDate?: string;
  toDate?: string;
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListLeaveRequestsResult {
  requests: LeaveRequestDoc[];
  nextCursor: string | null;
  scope: LeaveScopeKind;
  serverDate: string;
  teamHierarchyUnavailable?: boolean;
}

export interface GetLeaveDashboardInput {
  leaveYear?: number;
  employeeId?: string;
}

export interface GetLeaveDashboardResult {
  serverDate: string;
  leaveYear: number;
  scope: LeaveScopeKind;
  employeeId: string | null;
  balance: LeaveBalanceDoc | null;
  balanceConfigured: boolean;
  holidays: TenantHolidayDoc[];
  onLeaveToday: LeaveRequestDoc[];
}

export interface UpsertLeaveEntitlementInput {
  employeeId: string;
  leaveYear: number;
  allocated: Partial<Record<LeaveTypeCode, number>>;
  tenantId?: string;
}

export interface UpsertLeaveEntitlementResult {
  balance: LeaveBalanceDoc;
}

export interface UpsertTenantHolidayInput {
  date: string;
  name: string;
  state?: string;
  optional?: boolean;
  tenantId?: string;
}

export interface DeleteTenantHolidayInput {
  date: string;
  tenantId?: string;
}

export function isValidLeaveType(value: unknown): value is LeaveTypeCode {
  return typeof value === 'string' && (VALID_LEAVE_TYPES as readonly string[]).includes(value);
}

export function isValidLeaveStatus(value: unknown): value is LeaveStatus {
  return typeof value === 'string' && (VALID_LEAVE_STATUSES as readonly string[]).includes(value);
}

export function isValidDayUnit(value: unknown): value is LeaveDayUnit {
  return typeof value === 'string' && (VALID_DAY_UNITS as readonly string[]).includes(value);
}

export function isValidHalfDaySession(value: unknown): value is HalfDaySession {
  return typeof value === 'string' && (VALID_HALF_DAY_SESSIONS as readonly string[]).includes(value);
}

/**
 * Validates strict YYYY-MM-DD calendar dates (including leap years).
 */
export function isValidLeaveDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Resolves the authoritative business date in Asia/Kolkata (IST, UTC+05:30).
 */
export function resolveIstBusinessDate(now: Date = new Date()): string {
  const istMs = now.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function buildLeaveBalanceId(tenantId: string, employeeId: string, leaveYear: number): string {
  return `${tenantId}__${employeeId}__${leaveYear}`;
}

export function buildHolidayId(tenantId: string, date: string): string {
  return `${tenantId}__${date}`;
}

export function createEmptyEntitlementMap(): LeaveEntitlementMap {
  return {
    PL: { allocated: 0, used: 0, pending: 0, available: 0 },
    CL: { allocated: 0, used: 0, pending: 0, available: 0 },
    SL: { allocated: 0, used: 0, pending: 0, available: 0 },
    CO: { allocated: 0, used: 0, pending: 0, available: 0 },
  };
}

export function enumerateDateRangeInclusive(fromDate: string, toDate: string): string[] {
  if (!isValidLeaveDate(fromDate) || !isValidLeaveDate(toDate) || toDate < fromDate) {
    return [];
  }
  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  const cur = new Date(Date.UTC(y1, m1 - 1, d1));
  const end = new Date(Date.UTC(y2, m2 - 1, d2));
  const out: string[] = [];
  while (cur.getTime() <= end.getTime()) {
    const yyyy = cur.getUTCFullYear();
    const mm = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(cur.getUTCDate()).padStart(2, '0');
    out.push(`${yyyy}-${mm}-${dd}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
    if (out.length > 366) {
      break;
    }
  }
  return out;
}

/**
 * Calculates authoritative leave days across an inclusive YYYY-MM-DD range,
 * excluding configured tenant holidays (non-optional). Half-day requests on
 * a single non-holiday date evaluate to 0.5.
 */
export function calculateLeaveDays(
  fromDate: string,
  toDate: string,
  dayUnit: LeaveDayUnit,
  holidayDates: ReadonlySet<string> = new Set()
): number {
  const dates = enumerateDateRangeInclusive(fromDate, toDate);
  if (dates.length === 0) return 0;
  const workingDates = dates.filter((d) => !holidayDates.has(d));
  if (workingDates.length === 0) return 0;
  if (dayUnit === 'HALF_DAY') {
    return fromDate === toDate && workingDates.length === 1 ? 0.5 : 0;
  }
  return workingDates.length;
}

export function doLeaveRequestsOverlap(
  a: Pick<LeaveRequestDoc, 'fromDate' | 'toDate' | 'dayUnit' | 'halfDaySession'>,
  b: Pick<LeaveRequestDoc, 'fromDate' | 'toDate' | 'dayUnit' | 'halfDaySession'>
): boolean {
  if (a.toDate < b.fromDate || b.toDate < a.fromDate) {
    return false;
  }
  if (
    a.dayUnit === 'HALF_DAY' &&
    b.dayUnit === 'HALF_DAY' &&
    a.fromDate === a.toDate &&
    b.fromDate === b.toDate &&
    a.fromDate === b.fromDate &&
    a.halfDaySession &&
    b.halfDaySession &&
    a.halfDaySession !== b.halfDaySession
  ) {
    return false;
  }
  return true;
}
