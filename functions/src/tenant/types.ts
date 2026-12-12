/**
 * Canonical VetanOS Multi-Tenant SaaS Tenant & Platform Boundary Types (TASK 05.1).
 *
 * Pure TypeScript with zero Node.js or firebase-admin imports so both
 * Cloud Functions and future frontend admin surfaces can share exact types.
 */

export const TENANT_STATUSES = [
  'PENDING',
  'TRIAL',
  'ACTIVE',
  'SUSPENDED',
  'CANCELLED',
] as const;

export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const OPERATIONAL_TENANT_STATUSES: readonly TenantStatus[] = ['TRIAL', 'ACTIVE'] as const;

export const TENANT_PLAN_CODES = ['FREE_TRIAL', 'STANDARD', 'ENTERPRISE'] as const;

export type TenantPlanCode = (typeof TENANT_PLAN_CODES)[number];

/**
 * Separate platform-level authorization roles.
 * MUST NEVER be added to tenant `RoleCode` (`functions/src/rbac/permissions.ts`),
 * and tenant `SUPER_ADMIN` MUST NEVER map to `PLATFORM_SUPER_ADMIN`.
 */
export const PLATFORM_ROLES = ['PLATFORM_SUPER_ADMIN', 'PLATFORM_SUPPORT'] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export type PlatformAdminStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export type PlatformPermission =
  | 'platform.tenants.create'
  | 'platform.tenants.update_status'
  | 'platform.tenants.view_metadata'
  | 'platform.admins.manage';

export interface PlatformTargetAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  disabled: boolean;
  displayName: string | null;
}

export interface ListTenantsMetadataInput {
  pageSize?: number;
  cursor?: string | null;
}

export interface TenantMetadataDto {
  tenantId: string;
  name: string;
  status: TenantStatus;
  planCode: TenantPlanCode;
  primaryDomain: string | null;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListTenantsMetadataResult {
  tenants: TenantMetadataDto[];
  nextCursor: string | null;
}

export interface TenantRecord {
  tenantId: string;
  name: string;
  status: TenantStatus;
  planCode: TenantPlanCode;
  primaryDomain: string | null;
  ownerUid: string | null;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
}

export interface PlatformAdminRecord {
  uid: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  status: PlatformAdminStatus;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
}

export interface CreateTenantInput {
  tenantId: string;
  name: string;
  initialStatus?: 'PENDING' | 'TRIAL' | 'ACTIVE';
  planCode?: TenantPlanCode;
  primaryDomain?: string | null;
  ownerUid?: string | null;
}

export interface UpdateTenantStatusInput {
  tenantId: string;
  nextStatus: TenantStatus;
  reason?: string;
}

export interface AssignPlatformAdminInput {
  targetUid: string;
  email?: string;
  displayName?: string;
  platformRole: PlatformRole;
  status?: PlatformAdminStatus;
}

export function isValidTenantStatus(value: unknown): value is TenantStatus {
  return typeof value === 'string' && (TENANT_STATUSES as readonly string[]).includes(value);
}

export function isTenantOperationalStatus(status: unknown): status is 'TRIAL' | 'ACTIVE' {
  return status === 'TRIAL' || status === 'ACTIVE';
}

export function isValidTenantPlanCode(value: unknown): value is TenantPlanCode {
  return typeof value === 'string' && (TENANT_PLAN_CODES as readonly string[]).includes(value);
}

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && (PLATFORM_ROLES as readonly string[]).includes(value);
}
