import type { RoleCode } from '../rbac';

/**
 * Canonical VetanOS Employee Invitation & Activation Types (TASK 05.3).
 *
 * Pure TypeScript with zero Node.js or firebase-admin imports.
 * Never includes Firebase OOB links, reset codes, or passwords in stored
 * records or callable DTOs.
 */

export const INVITATION_STATUSES = [
  'INVITED',
  'ACCEPTED',
  'EXPIRED',
  'REVOKED',
  'FAILED',
] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export interface InvitationRecord {
  invitationId: string;
  tenantId: string;
  employeeDocId: string;
  employeeId: string;
  workEmail: string;
  targetUid: string;
  role: RoleCode;
  status: InvitationStatus;
  expiresAt: string;
  sentAt: string | null;
  attemptCount: number;
  acceptedAt: string | null;
  revokedAt: string | null;
  lastErrorCode: string | null;
  createdByUid: string;
  updatedByUid: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Safe client-facing DTO for HR invitation tracking.
 * Excludes internal audit/operator UIDs and never contains tokens or links.
 */
export interface InvitationDto {
  invitationId: string;
  tenantId: string;
  employeeId: string;
  workEmail: string;
  role: RoleCode;
  status: InvitationStatus;
  expiresAt: string;
  sentAt: string | null;
  attemptCount: number;
  acceptedAt: string | null;
  revokedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InviteEmployeeInput {
  employeeId: string;
  role: RoleCode;
  /** Rejected if supplied and mismatched against caller's verified tenant. */
  tenantId?: string;
}

export interface ResendInvitationInput {
  invitationId: string;
  tenantId?: string;
}

export interface RevokeInvitationInput {
  invitationId: string;
  tenantId?: string;
}

export interface ListInvitationsInput {
  status?: InvitationStatus | 'ALL';
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListInvitationsResult {
  invitations: InvitationDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CompleteActivationResult {
  activated: boolean;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
}

export function isValidInvitationStatus(value: unknown): value is InvitationStatus {
  return typeof value === 'string' && (INVITATION_STATUSES as readonly string[]).includes(value);
}
