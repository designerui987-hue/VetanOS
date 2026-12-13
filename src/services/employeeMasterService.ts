import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../lib/firebase';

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

export type EmployeeListScope = 'organization' | 'team' | 'self';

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

export interface CreateEmployeeRequest {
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
}

export interface UpdateEmployeeRequest {
  employeeId: string;
  firstName?: string;
  lastName?: string;
  department?: string;
  designation?: string;
  managerId?: string | null;
  employmentType?: EmploymentType;
  employmentStatus?: EmploymentStatus;
  workLocation?: string;
}

export interface ListEmployeesRequest {
  department?: string;
  employmentStatus?: EmploymentStatus | 'ALL';
  pageSize?: number;
  cursor?: string | null;
}

export interface ListEmployeesResponse {
  employees: EmployeeDirectoryDto[];
  nextCursor: string | null;
  hasMore: boolean;
  scope: EmployeeListScope;
}

export type EmployeeSortField = 'name_asc' | 'name_desc' | 'id_asc' | 'joining_desc';

export function formatEmployeeMasterError(error: unknown, operation = 'employee operation'): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'functions/permission-denied') {
    return message || 'You do not have permission to perform this employee operation.';
  }
  if (code === 'functions/already-exists') {
    return message || 'An employee with this Employee ID or work email already exists.';
  }
  if (code === 'functions/invalid-argument') {
    return message || 'Please verify all employee fields and formats.';
  }
  if (code === 'functions/not-found') {
    return message || 'The requested employee record was not found.';
  }
  if (code === 'functions/failed-precondition') {
    return message || 'Employee operation preconditions were not satisfied.';
  }
  if (code === 'functions/unauthenticated') {
    return 'Your session has expired. Please sign in again.';
  }
  return message || `Unable to complete ${operation}.`;
}

export function filterAndSortEmployees(
  employees: readonly EmployeeDirectoryDto[],
  params: {
    query?: string;
    department?: string;
    employmentStatus?: EmploymentStatus | 'ALL';
    sortBy?: EmployeeSortField;
  }
): EmployeeDirectoryDto[] {
  const q = (params.query ?? '').trim().toLowerCase();
  const dept = params.department && params.department !== 'ALL' ? params.department : null;
  const status =
    params.employmentStatus && params.employmentStatus !== 'ALL' ? params.employmentStatus : null;

  const filtered = employees.filter((e) => {
    if (dept && e.department !== dept) return false;
    if (status && e.employmentStatus !== status) return false;
    if (!q) return true;
    return (
      e.displayName.toLowerCase().includes(q) ||
      e.employeeId.toLowerCase().includes(q) ||
      e.workEmail.toLowerCase().includes(q) ||
      e.designation.toLowerCase().includes(q) ||
      e.department.toLowerCase().includes(q)
    );
  });

  const sortBy = params.sortBy ?? 'name_asc';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'name_desc') {
      const cmp = b.displayName.localeCompare(a.displayName);
      return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
    }
    if (sortBy === 'id_asc') {
      return a.employeeId.localeCompare(b.employeeId);
    }
    if (sortBy === 'joining_desc') {
      const cmp = b.joiningDate.localeCompare(a.joiningDate);
      return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
    }
    const cmp = a.displayName.localeCompare(b.displayName);
    return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
  });
}

export async function callListEmployees(
  input: ListEmployeesRequest = {}
): Promise<ListEmployeesResponse> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<ListEmployeesRequest, ListEmployeesResponse>(functions, 'listEmployees');
  const res = await fn(input);
  return res.data;
}

export async function callCreateEmployee(
  input: CreateEmployeeRequest
): Promise<EmployeeDirectoryDto> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<CreateEmployeeRequest, EmployeeDirectoryDto>(functions, 'createEmployee');
  const res = await fn(input);
  return res.data;
}

export async function callUpdateEmployee(
  input: UpdateEmployeeRequest
): Promise<EmployeeDirectoryDto> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<UpdateEmployeeRequest, EmployeeDirectoryDto>(functions, 'updateEmployee');
  const res = await fn(input);
  return res.data;
}

export interface UpdateOwnPersonalProfileRequest {
  preferredName?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  photoPath?: string | null;
}

export async function callUpdateOwnPersonalProfile(
  input: UpdateOwnPersonalProfileRequest
): Promise<EmployeeDirectoryDto> {
  const functions = getFirebaseFunctions();
  const fn = httpsCallable<UpdateOwnPersonalProfileRequest, EmployeeDirectoryDto>(
    functions,
    'updateOwnPersonalProfile'
  );
  const res = await fn(input);
  return res.data;
}
