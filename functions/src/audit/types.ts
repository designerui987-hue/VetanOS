import type {
  AuditEventOutcome,
  AuditEventTarget,
  AuditEventType,
  RoleCode,
} from '../rbac';
import type { PlatformRole } from '../tenant/types';

/**
 * Safe client-facing DTO for tenant-scoped `/auditLogs` viewing (TASK 05.4).
 * Never exposes raw Firestore document structures or cross-tenant / platform events.
 */
export interface AuditLogDto {
  eventId: string;
  eventType: AuditEventType;
  outcome: AuditEventOutcome;
  occurredAtIso: string;
  actorUid: string;
  actorRole: RoleCode | PlatformRole;
  actorEmployeeId: string | null;
  targetResourceType: AuditEventTarget['resourceType'];
  targetResourceId: string;
  targetEmployeeId: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export interface ListAuditLogsInput {
  tenantId?: string;
  eventType?: AuditEventType | 'ALL';
  outcome?: AuditEventOutcome | 'ALL';
  actorUid?: string;
  targetResourceType?: AuditEventTarget['resourceType'] | 'ALL';
  targetResourceId?: string;
  fromIso?: string;
  toIso?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListAuditLogsResult {
  events: AuditLogDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface GetAuditLogDetailsInput {
  eventId: string;
  tenantId?: string;
}
