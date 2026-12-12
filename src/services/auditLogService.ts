import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../lib/firebase';
import type { RoleCode } from '../rbac';

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILED';

export interface AuditLogDto {
  eventId: string;
  eventType: string;
  outcome: AuditOutcome;
  occurredAtIso: string;
  actorUid: string;
  actorRole: RoleCode | string;
  actorEmployeeId: string | null;
  targetResourceType: string;
  targetResourceId: string;
  targetEmployeeId: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export interface ListAuditLogsRequest {
  eventType?: string;
  outcome?: AuditOutcome | 'ALL';
  actorUid?: string;
  targetResourceType?: string;
  targetResourceId?: string;
  fromIso?: string;
  toIso?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListAuditLogsResponse {
  events: AuditLogDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function formatAuditLogError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'functions/permission-denied') {
    return message || 'You do not have permission to view tenant audit logs.';
  }
  if (code === 'functions/not-found') {
    return message || 'Audit log entry not found or service unavailable.';
  }
  if (code === 'functions/invalid-argument') {
    return message || 'Invalid audit log filter or pagination cursor.';
  }
  if (code === 'functions/unauthenticated') {
    return 'Your session has expired. Please sign in again.';
  }
  return message || 'Unable to load tenant audit logs.';
}

export async function callListAuditLogs(
  input: ListAuditLogsRequest = {}
): Promise<ListAuditLogsResponse> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<ListAuditLogsRequest, ListAuditLogsResponse>(
    functions,
    'listAuditLogs'
  );
  const res = await fn(input);
  return res.data;
}

export async function callGetAuditLogDetails(eventId: string): Promise<AuditLogDto> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<{ eventId: string }, AuditLogDto>(
    functions,
    'getAuditLogDetails'
  );
  const res = await fn({ eventId });
  return res.data;
}
