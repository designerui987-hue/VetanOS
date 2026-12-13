import { RoleCode } from './permissions';
import type { PlatformRole } from '../tenant/types';

/**
 * Auditability foundation for sensitive VetanOS RBAC actions.
 *
 * NOTE: This module defines the canonical audit-event schema and sanitization builder.
 * Live persistent Firestore audit-log storage and log viewers will be connected when
 * dedicated server-owned `/auditLogs` persistence is enabled in a later phase.
 */

export type AuditEventType =
  | 'tenant.created'
  | 'tenant.status_changed'
  | 'platform_admin.assigned'
  | 'platform_admin.status_changed'
  | 'employee.created'
  | 'employee.updated'
  | 'employee.self_profile_updated'
  | 'invitation.sent'
  | 'invitation.resent'
  | 'invitation.revoked'
  | 'invitation.accepted'
  | 'invitation.failed'
  | 'user.provisioned'
  | 'user.role_changed'
  | 'user.status_changed'
  | 'attendance.checked_in'
  | 'attendance.checked_out'
  | 'attendance.correction_requested'
  | 'attendance.correction_approved'
  | 'attendance.correction_rejected'
  | 'leave.applied'
  | 'leave.cancelled'
  | 'leave.approved'
  | 'leave.rejected'
  | 'leave.entitlement_updated'
  | 'leave.holiday_updated'
  | 'compensation.updated'
  | 'payroll.prepared'
  | 'payroll.calculated'
  | 'payroll.submitted'
  | 'payroll.reviewed'
  | 'payroll.approved'
  | 'payroll.rejected'
  | 'payroll.locked'
  | 'payroll.exported'
  | 'payslip.generated';

export type AuditEventOutcome = 'SUCCESS' | 'DENIED' | 'FAILED';

export interface AuditEventActor {
  uid: string;
  role: RoleCode | PlatformRole;
  tenantId: string;
  employeeId?: string;
}

export interface AuditEventTarget {
  resourceType:
    | 'tenant'
    | 'platform_admin'
    | 'employee'
    | 'invitation'
    | 'user'
    | 'payroll_run'
    | 'compensation_structure'
    | 'payslip'
    | 'attendance_record'
    | 'attendance_correction'
    | 'leave_request'
    | 'leave_balance'
    | 'leave_holiday';
  resourceId: string;
  tenantId: string;
  employeeId?: string;
}

export interface AuditEventRecord {
  eventType: AuditEventType;
  outcome: AuditEventOutcome;
  occurredAtIso: string;
  tenantId: string;
  actor: AuditEventActor;
  target: AuditEventTarget;
  /** Strictly sanitized non-sensitive metadata (never passwords, tokens, or raw PII). */
  metadata: Record<string, string | number | boolean | null>;
}

/**
 * Lowercase substrings of field names that must NEVER appear inside audit metadata.
 */
const FORBIDDEN_AUDIT_KEY_FRAGMENTS: readonly string[] = [
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
  'credential',
  'authheader',
  'authorization',
  'cookie',
  'sessionid',
  'pan',
  'aadhaar',
  'aadhar',
  'bankaccount',
  'accountnumber',
  'ifsc',
  'phone',
  'mobile',
  'address',
  'salary',
  'ctc',
];

function isForbiddenAuditKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
  return FORBIDDEN_AUDIT_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

/**
 * Strips forbidden credential/secret/PII keys and non-primitive payloads from audit metadata.
 * Ensures sensitive values (such as initial passwords or auth tokens) can NEVER be emitted.
 */
export function sanitizeAuditMetadata(
  rawMetadata?: Record<string, unknown>
): Record<string, string | number | boolean | null> {
  if (!rawMetadata || typeof rawMetadata !== 'object') {
    return {};
  }

  const sanitized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(rawMetadata)) {
    if (!key || isForbiddenAuditKey(key)) {
      continue;
    }
    if (value === null) {
      sanitized[key] = null;
    } else if (typeof value === 'boolean') {
      sanitized[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value;
    } else if (typeof value === 'string') {
      // Truncate long strings defensively to keep audit records bounded
      sanitized[key] = value.trim().slice(0, 160);
    }
  }
  return sanitized;
}

export function createSafeAuditEvent(params: {
  eventType: AuditEventType;
  outcome: AuditEventOutcome;
  actor: AuditEventActor;
  target: AuditEventTarget;
  metadata?: Record<string, unknown>;
  occurredAtIso?: string;
}): AuditEventRecord {
  const actor: AuditEventActor = {
    uid: params.actor.uid.trim(),
    role: params.actor.role,
    tenantId: params.actor.tenantId.trim(),
    ...(params.actor.employeeId ? { employeeId: params.actor.employeeId.trim() } : {}),
  };

  const target: AuditEventTarget = {
    resourceType: params.target.resourceType,
    resourceId: params.target.resourceId.trim(),
    tenantId: params.target.tenantId.trim(),
    ...(params.target.employeeId ? { employeeId: params.target.employeeId.trim() } : {}),
  };

  return {
    eventType: params.eventType,
    outcome: params.outcome,
    occurredAtIso: params.occurredAtIso ?? new Date().toISOString(),
    tenantId: actor.tenantId,
    actor,
    target,
    metadata: sanitizeAuditMetadata(params.metadata),
  };
}
