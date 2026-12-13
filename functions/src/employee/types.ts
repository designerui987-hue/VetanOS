/**
 * Canonical VetanOS Employee Master Data Types (TASK 05.2).
 *
 * Pure TypeScript with zero Node.js or firebase-admin imports.
 * Separates HR master records (`/employees/{tenantId}__{employeeId}`) from
 * authentication profiles (`/users/{uid}`) so employees can exist prior to
 * account activation and maintain tenant-scoped unique Employee IDs.
 */

export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EMPLOYMENT_STATUSES = [
  'ONBOARDING',
  'ACTIVE',
  'PROBATION',
  'ON_NOTICE',
  'EXITED',
] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export interface EmployeeIdConfig {
  prefix: string;
  nextSequence: number;
  zeroPad: number;
}

export const DEFAULT_EMPLOYEE_ID_CONFIG: EmployeeIdConfig = {
  prefix: 'EMP-',
  nextSequence: 1001,
  zeroPad: 4,
};

export interface EmployeeMasterRecord {
  id: string;
  tenantId: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  displayName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerId: string | null;
  joiningDate: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  workLocation: string;
  userUid: string | null;
  preferredName?: string | null;
  personalEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  photoPath?: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
}

export interface EmployeeDirectoryDto {
  id: string;
  tenantId: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  displayName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerId: string | null;
  joiningDate: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  workLocation: string;
  userUid: string | null;
  preferredName?: string | null;
  personalEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  photoPath?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateOwnPersonalProfileInput {
  preferredName?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  photoPath?: string | null;
  tenantId?: string;
}

export interface CreateEmployeeInput {
  /** Optional: if omitted, allocated atomically from tenant `employeeIdConfig`. */
  employeeId?: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerId?: string | null;
  joiningDate: string;
  employmentType?: EmploymentType;
  employmentStatus?: EmploymentStatus;
  workLocation: string;
  /** Rejected if supplied and mismatched against caller's verified tenant. */
  tenantId?: string;
}

export interface UpdateEmployeeInput {
  employeeId: string;
  firstName?: string;
  lastName?: string;
  department?: string;
  designation?: string;
  managerId?: string | null;
  employmentType?: EmploymentType;
  employmentStatus?: EmploymentStatus;
  workLocation?: string;
  /** Rejected if supplied and mismatched against caller's verified tenant. */
  tenantId?: string;
}

export type EmployeeListScope = 'organization' | 'team' | 'self';

export interface ListEmployeesInput {
  department?: string;
  employmentStatus?: EmploymentStatus | 'ALL';
  pageSize?: number;
  cursor?: string | null;
}

export interface ListEmployeesResult {
  employees: EmployeeDirectoryDto[];
  nextCursor: string | null;
  hasMore: boolean;
  scope: EmployeeListScope;
}

export function buildEmployeeDocId(tenantId: string, employeeId: string): string {
  return `${tenantId}__${employeeId}`;
}

export function buildEmployeeIdentifierId(tenantId: string, employeeId: string): string {
  return `${tenantId}__${employeeId.trim().toLowerCase()}`;
}

export function isValidEmploymentType(value: unknown): value is EmploymentType {
  return typeof value === 'string' && (EMPLOYMENT_TYPES as readonly string[]).includes(value);
}

export function isValidEmploymentStatus(value: unknown): value is EmploymentStatus {
  return typeof value === 'string' && (EMPLOYMENT_STATUSES as readonly string[]).includes(value);
}
