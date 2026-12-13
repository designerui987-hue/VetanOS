import { isValidBusinessDate } from '../attendance/types';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
  normalizeEmail,
} from '../provisioningCore';
import {
  AuditEventRecord,
  TrustedAuthPrincipal,
  authorizeAction,
  createSafeAuditEvent,
  isSupportedRole,
  isValidAccountStatus,
  roleHasPermission,
} from '../rbac';
import { resolveAndVerifyOperationalTenant } from '../tenant/tenantCore';
import type { TenantRecord } from '../tenant/types';
import {
  CreateEmployeeInput,
  DEFAULT_EMPLOYEE_ID_CONFIG,
  EmployeeDirectoryDto,
  EmployeeIdConfig,
  EmployeeListScope,
  EmployeeMasterRecord,
  EmploymentStatus,
  ListEmployeesInput,
  ListEmployeesResult,
  UpdateEmployeeInput,
  UpdateOwnPersonalProfileInput,
  buildEmployeeDocId,
  buildEmployeeIdentifierId,
  isValidEmploymentStatus,
  isValidEmploymentType,
} from './types';

/**
 * Authoritative Employee Master Data Core (TASK 05.2).
 *
 * Security & Integrity Guarantees:
 * - Derives caller UID, tenantId, employeeId, and role strictly from verified Firebase Auth +
 *   stored `/users/{uid}` profile; never trusts client-supplied tenantId.
 * - Verifies operational tenant status (`ACTIVE` or `TRIAL`) before every operation.
 * - Enforces atomic `(tenantId, employeeId)` uniqueness via `/employeeIdentifiers/{tenantId}__{empId}`
 *   inside Firestore transactions, plus configurable atomic sequence allocation.
 * - Enforces per-tenant `workEmail` uniqueness and same-tenant `managerId` validity.
 * - Projects `EmployeeDirectoryDto` without internal `createdByUid`/`updatedByUid` metadata.
 */

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_PREFIX_PATTERN = /^[A-Z0-9_-]{1,12}$/;
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

export interface EmployeeTransactionContext {
  getEmployee: (docId: string) => Promise<EmployeeMasterRecord | null>;
  setEmployee: (record: EmployeeMasterRecord) => Promise<void>;
  claimEmployeeIdentifier: (params: {
    identifierId: string;
    tenantId: string;
    employeeId: string;
  }) => Promise<void>;
  getEmployeeByWorkEmail: (tenantId: string, workEmail: string) => Promise<EmployeeMasterRecord | null>;
  allocateNextEmployeeSequence: (tenantId: string) => Promise<{
    employeeId: string;
    config: EmployeeIdConfig;
  }>;
  writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
}

export interface EmployeeCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  getDirectReportEmployeeIds: (tenantId: string, managerEmployeeId: string) => Promise<string[]>;
  runEmployeeTransaction: <T>(fn: (tx: EmployeeTransactionContext) => Promise<T>) => Promise<T>;
  queryEmployees: (params: {
    tenantId: string;
    employeeIds?: readonly string[];
    department?: string;
    employmentStatus?: EmploymentStatus;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ employees: EmployeeMasterRecord[]; nextCursor: string | null }>;
  now?: () => Date;
}

export function formatEmployeeIdFromSequence(config: EmployeeIdConfig, sequence: number): string {
  const prefix = VALID_PREFIX_PATTERN.test(config.prefix)
    ? config.prefix
    : DEFAULT_EMPLOYEE_ID_CONFIG.prefix;
  const zeroPad = Math.max(1, Math.min(8, Math.floor(config.zeroPad || 4)));
  return `${prefix}${String(sequence).padStart(zeroPad, '0')}`;
}

export function toEmployeeDirectoryDto(record: EmployeeMasterRecord): EmployeeDirectoryDto {
  return {
    id: record.id,
    tenantId: record.tenantId,
    employeeId: record.employeeId,
    firstName: record.firstName,
    lastName: record.lastName,
    displayName: record.displayName,
    workEmail: record.workEmail,
    department: record.department,
    designation: record.designation,
    managerId: record.managerId,
    joiningDate: record.joiningDate,
    employmentType: record.employmentType,
    employmentStatus: record.employmentStatus,
    workLocation: record.workLocation,
    userUid: record.userUid,
    preferredName: record.preferredName ?? null,
    personalEmail: record.personalEmail ?? null,
    phone: record.phone ?? null,
    address: record.address ?? null,
    emergencyContact: record.emergencyContact ?? null,
    photoPath: record.photoPath ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function verifyEmployeeCaller(
  callerAuth: CallerAuthContext | null | undefined,
  deps: EmployeeCoreDependencies
): Promise<{ principal: TrustedAuthPrincipal; profile: StoredUserProfileRecord }> {
  const uid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !uid || uid.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    throw new ProvisioningError('unauthenticated', 'Authentication is required.');
  }
  if (!callerAuth.emailVerified) {
    throw new ProvisioningError('permission-denied', 'Email verification is required.');
  }
  const tokenEmail = typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (!tokenEmail || !BASIC_EMAIL_PATTERN.test(tokenEmail)) {
    throw new ProvisioningError('failed-precondition', 'Authenticated token lacks a valid email.');
  }

  const profile = await deps.getUserProfile(uid);
  if (!profile) {
    throw new ProvisioningError('permission-denied', 'No provisioned user profile found.');
  }
  if (profile.uid !== uid || normalizeEmail(profile.email) !== tokenEmail) {
    throw new ProvisioningError('failed-precondition', 'Profile identity mismatch.');
  }
  if (!isSupportedRole(profile.role) || !isValidAccountStatus(profile.status) || profile.status !== 'ACTIVE') {
    throw new ProvisioningError('permission-denied', 'Only ACTIVE accounts may access employee records.');
  }
  if (!profile.tenantId || !VALID_ID_PATTERN.test(profile.tenantId)) {
    throw new ProvisioningError('failed-precondition', 'Invalid tenant configuration.');
  }

  await resolveAndVerifyOperationalTenant(profile.tenantId, deps.getTenantById);

  const principal: TrustedAuthPrincipal = {
    uid: profile.uid,
    email: normalizeEmail(profile.email),
    emailVerified: true,
    tenantId: profile.tenantId,
    employeeId: profile.employeeId,
    role: profile.role,
    status: profile.status,
    sessionMode: 'live',
  };

  return { principal, profile };
}

function rejectCrossTenantInput(callerTenantId: string, suppliedTenantId?: string): void {
  if (suppliedTenantId !== undefined && suppliedTenantId.trim() !== callerTenantId) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant employee operations are strictly prohibited.'
    );
  }
}

export async function executeCreateEmployee(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<CreateEmployeeInput> | null | undefined,
  deps: EmployeeCoreDependencies
): Promise<EmployeeDirectoryDto> {
  const { principal, profile } = await verifyEmployeeCaller(callerAuth, deps);

  const decision = authorizeAction(principal, 'people.create', {
    tenantId: profile.tenantId,
    environment: 'live',
  });
  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Employee payload is required.');
  }
  rejectCrossTenantInput(profile.tenantId, rawInput.tenantId);

  const firstName = typeof rawInput.firstName === 'string' ? rawInput.firstName.trim() : '';
  const lastName = typeof rawInput.lastName === 'string' ? rawInput.lastName.trim() : '';
  if (!firstName || firstName.length > 60 || !lastName || lastName.length > 60) {
    throw new ProvisioningError(
      'invalid-argument',
      'First name and last name are required (1–60 characters each).'
    );
  }

  const workEmail = typeof rawInput.workEmail === 'string' ? normalizeEmail(rawInput.workEmail) : '';
  if (!workEmail || workEmail.length > 254 || !BASIC_EMAIL_PATTERN.test(workEmail)) {
    throw new ProvisioningError('invalid-argument', 'A valid work email address is required.');
  }

  const department = typeof rawInput.department === 'string' ? rawInput.department.trim() : '';
  const designation = typeof rawInput.designation === 'string' ? rawInput.designation.trim() : '';
  const workLocation = typeof rawInput.workLocation === 'string' ? rawInput.workLocation.trim() : '';
  if (!department || department.length > 80 || !designation || designation.length > 80) {
    throw new ProvisioningError('invalid-argument', 'Department and designation are required.');
  }
  if (!workLocation || workLocation.length > 80) {
    throw new ProvisioningError('invalid-argument', 'Work location is required.');
  }

  const joiningDate = typeof rawInput.joiningDate === 'string' ? rawInput.joiningDate.trim() : '';
  if (!isValidBusinessDate(joiningDate)) {
    throw new ProvisioningError('invalid-argument', 'Joining date must be a valid YYYY-MM-DD date.');
  }

  const employmentType = rawInput.employmentType ?? 'FULL_TIME';
  if (!isValidEmploymentType(employmentType)) {
    throw new ProvisioningError('invalid-argument', 'Unsupported employmentType.');
  }

  const employmentStatus = rawInput.employmentStatus ?? 'ONBOARDING';
  if (!isValidEmploymentStatus(employmentStatus)) {
    throw new ProvisioningError('invalid-argument', 'Unsupported employmentStatus.');
  }

  const manualEmployeeId =
    typeof rawInput.employeeId === 'string' && rawInput.employeeId.trim().length > 0
      ? rawInput.employeeId.trim()
      : null;
  if (manualEmployeeId && !VALID_ID_PATTERN.test(manualEmployeeId)) {
    throw new ProvisioningError(
      'invalid-argument',
      'Employee ID must contain 1–64 alphanumeric, hyphen, or underscore characters.'
    );
  }

  const managerId =
    typeof rawInput.managerId === 'string' && rawInput.managerId.trim().length > 0
      ? rawInput.managerId.trim()
      : null;
  if (managerId && !VALID_ID_PATTERN.test(managerId)) {
    throw new ProvisioningError('invalid-argument', 'Invalid managerId format.');
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  const created = await deps.runEmployeeTransaction(async (tx) => {
    const emailConflict = await tx.getEmployeeByWorkEmail(profile.tenantId, workEmail);
    if (emailConflict) {
      throw new ProvisioningError(
        'already-exists',
        'An employee with this work email already exists in your organization.'
      );
    }

    const employeeId = manualEmployeeId
      ? manualEmployeeId
      : (await tx.allocateNextEmployeeSequence(profile.tenantId)).employeeId;

    if (managerId && managerId === employeeId) {
      throw new ProvisioningError('invalid-argument', 'An employee cannot report to themselves.');
    }

    if (managerId) {
      const managerDoc = await tx.getEmployee(buildEmployeeDocId(profile.tenantId, managerId));
      if (!managerDoc || managerDoc.tenantId !== profile.tenantId) {
        throw new ProvisioningError(
          'failed-precondition',
          'Selected reporting manager does not exist in your organization.'
        );
      }
    }

    const identifierId = buildEmployeeIdentifierId(profile.tenantId, employeeId);
    await tx.claimEmployeeIdentifier({
      identifierId,
      tenantId: profile.tenantId,
      employeeId,
    });

    const docId = buildEmployeeDocId(profile.tenantId, employeeId);
    const existing = await tx.getEmployee(docId);
    if (existing) {
      throw new ProvisioningError(
        'already-exists',
        `Employee ID "${employeeId}" already exists in your organization.`
      );
    }

    const record: EmployeeMasterRecord = {
      id: docId,
      tenantId: profile.tenantId,
      employeeId,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`.trim(),
      workEmail,
      department,
      designation,
      managerId,
      joiningDate,
      employmentType,
      employmentStatus,
      workLocation,
      userUid: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdByUid: profile.uid,
      updatedByUid: profile.uid,
    };

    await tx.setEmployee(record);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'employee.created',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: profile.uid,
          role: profile.role,
          tenantId: profile.tenantId,
          employeeId: profile.employeeId,
        },
        target: {
          resourceType: 'employee',
          resourceId: docId,
          tenantId: profile.tenantId,
          employeeId,
        },
        metadata: {
          department,
          designation,
          employmentType,
          employmentStatus,
        },
      })
    );

    return record;
  });

  return toEmployeeDirectoryDto(created);
}

export async function executeUpdateEmployee(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<UpdateEmployeeInput> | null | undefined,
  deps: EmployeeCoreDependencies
): Promise<EmployeeDirectoryDto> {
  const { principal, profile } = await verifyEmployeeCaller(callerAuth, deps);

  const decision = authorizeAction(principal, 'people.update', {
    tenantId: profile.tenantId,
    environment: 'live',
  });
  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Employee update payload is required.');
  }
  rejectCrossTenantInput(profile.tenantId, rawInput.tenantId);

  const employeeId = typeof rawInput.employeeId === 'string' ? rawInput.employeeId.trim() : '';
  if (!employeeId || !VALID_ID_PATTERN.test(employeeId)) {
    throw new ProvisioningError('invalid-argument', 'A valid employeeId is required.');
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const docId = buildEmployeeDocId(profile.tenantId, employeeId);

  const updated = await deps.runEmployeeTransaction(async (tx) => {
    const existing = await tx.getEmployee(docId);
    if (!existing || existing.tenantId !== profile.tenantId) {
      throw new ProvisioningError('not-found', 'Employee record was not found in your organization.');
    }

    const firstName =
      rawInput.firstName !== undefined ? rawInput.firstName.trim() : existing.firstName;
    const lastName =
      rawInput.lastName !== undefined ? rawInput.lastName.trim() : existing.lastName;
    if (!firstName || firstName.length > 60 || !lastName || lastName.length > 60) {
      throw new ProvisioningError(
        'invalid-argument',
        'First name and last name must be 1–60 characters.'
      );
    }

    const department =
      rawInput.department !== undefined ? rawInput.department.trim() : existing.department;
    const designation =
      rawInput.designation !== undefined ? rawInput.designation.trim() : existing.designation;
    const workLocation =
      rawInput.workLocation !== undefined ? rawInput.workLocation.trim() : existing.workLocation;
    if (!department || department.length > 80 || !designation || designation.length > 80 || !workLocation || workLocation.length > 80) {
      throw new ProvisioningError(
        'invalid-argument',
        'Department, designation, and work location must be 1–80 characters.'
      );
    }

    const employmentType = rawInput.employmentType ?? existing.employmentType;
    if (!isValidEmploymentType(employmentType)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported employmentType.');
    }

    const employmentStatus = rawInput.employmentStatus ?? existing.employmentStatus;
    if (!isValidEmploymentStatus(employmentStatus)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported employmentStatus.');
    }

    let managerId = existing.managerId;
    if (rawInput.managerId !== undefined) {
      managerId =
        typeof rawInput.managerId === 'string' && rawInput.managerId.trim().length > 0
          ? rawInput.managerId.trim()
          : null;
      if (managerId) {
        if (!VALID_ID_PATTERN.test(managerId)) {
          throw new ProvisioningError('invalid-argument', 'Invalid managerId format.');
        }
        if (managerId === employeeId) {
          throw new ProvisioningError('invalid-argument', 'An employee cannot report to themselves.');
        }
        const managerDoc = await tx.getEmployee(buildEmployeeDocId(profile.tenantId, managerId));
        if (!managerDoc || managerDoc.tenantId !== profile.tenantId) {
          throw new ProvisioningError(
            'failed-precondition',
            'Selected reporting manager does not exist in your organization.'
          );
        }
      }
    }

    const next: EmployeeMasterRecord = {
      ...existing,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`.trim(),
      department,
      designation,
      managerId,
      employmentType,
      employmentStatus,
      workLocation,
      updatedAt: nowIso,
      updatedByUid: profile.uid,
    };

    await tx.setEmployee(next);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'employee.updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: profile.uid,
          role: profile.role,
          tenantId: profile.tenantId,
          employeeId: profile.employeeId,
        },
        target: {
          resourceType: 'employee',
          resourceId: docId,
          tenantId: profile.tenantId,
          employeeId,
        },
        metadata: {
          department,
          designation,
          employmentType,
          employmentStatus,
        },
      })
    );

    return next;
  });

  return toEmployeeDirectoryDto(updated);
}

export async function executeListEmployees(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<ListEmployeesInput> | null | undefined,
  deps: EmployeeCoreDependencies
): Promise<ListEmployeesResult> {
  const { principal, profile } = await verifyEmployeeCaller(callerAuth, deps);

  let scope: EmployeeListScope;
  let employeeIdsFilter: string[] | undefined;

  if (roleHasPermission(principal.role, 'people.view_all')) {
    scope = 'organization';
  } else if (roleHasPermission(principal.role, 'people.view_team')) {
    scope = 'team';
    const directReports = await deps.getDirectReportEmployeeIds(
      profile.tenantId,
      profile.employeeId
    );
    employeeIdsFilter = Array.from(new Set([profile.employeeId, ...directReports]));
  } else if (roleHasPermission(principal.role, 'people.view_own')) {
    scope = 'self';
    employeeIdsFilter = [profile.employeeId];
  } else {
    throw new ProvisioningError('permission-denied', 'You do not have permission to view employees.');
  }

  const input = rawInput ?? {};
  const department =
    typeof input.department === 'string' && input.department.trim().length > 0
      ? input.department.trim()
      : undefined;

  let employmentStatus: EmploymentStatus | undefined;
  if (input.employmentStatus && input.employmentStatus !== 'ALL') {
    if (!isValidEmploymentStatus(input.employmentStatus)) {
      throw new ProvisioningError('invalid-argument', 'Unsupported employmentStatus filter.');
    }
    employmentStatus = input.employmentStatus;
  }

  const rawPageSize =
    typeof input.pageSize === 'number' ? Math.floor(input.pageSize) : DEFAULT_PAGE_SIZE;
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE_SIZE, Number.isFinite(rawPageSize) ? rawPageSize : DEFAULT_PAGE_SIZE)
  );

  const cursor =
    typeof input.cursor === 'string' && input.cursor.trim().length > 0 ? input.cursor.trim() : null;
  if (cursor && !VALID_ID_PATTERN.test(cursor)) {
    throw new ProvisioningError('invalid-argument', 'Invalid employee pagination cursor.');
  }

  const result = await deps.queryEmployees({
    tenantId: profile.tenantId,
    employeeIds: employeeIdsFilter,
    department,
    employmentStatus,
    limit,
    cursor,
  });

  const allowedSet = employeeIdsFilter ? new Set(employeeIdsFilter) : null;
  const safeEmployees = result.employees
    .filter((e) => e.tenantId === profile.tenantId && (!allowedSet || allowedSet.has(e.employeeId)))
    .map(toEmployeeDirectoryDto);

  return {
    employees: safeEmployees,
    nextCursor: result.nextCursor,
    hasMore: result.nextCursor !== null,
    scope,
  };
}

const ALLOWED_SELF_PROFILE_KEYS = new Set([
  'preferredName',
  'phone',
  'address',
  'emergencyContact',
  'photoPath',
  'tenantId',
]);

function validateOwnProfilePhotoPath(
  raw: unknown,
  tenantId: string,
  employeeId: string
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') {
    throw new ProvisioningError('invalid-argument', 'photoPath must be a string or null.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const expectedPrefix = `tenants/${tenantId}/employees/${employeeId}/profile/`;
  if (!trimmed.startsWith(expectedPrefix)) {
    throw new ProvisioningError(
      'permission-denied',
      'photoPath must reference only your own authorized profile-photo Storage folder.'
    );
  }
  const fileName = trimmed.slice(expectedPrefix.length);
  if (!fileName || fileName.length > 128 || fileName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(fileName)) {
    throw new ProvisioningError(
      'invalid-argument',
      'photoPath contains an invalid profile photo filename.'
    );
  }
  return trimmed;
}

function sanitizeOptionalPersonalField(
  raw: unknown,
  fieldName: string,
  maxLen: number
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new ProvisioningError('invalid-argument', `${fieldName} must be a string.`);
  }
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  if (clean.length > maxLen) {
    throw new ProvisioningError('invalid-argument', `${fieldName} cannot exceed ${maxLen} characters.`);
  }
  return clean;
}

/**
 * Allows an authenticated ACTIVE employee to update ONLY their own permitted
 * personal fields (`preferredName`, `phone`, `address`, `emergencyContact`).
 * Strictly rejects any HR-controlled or privileged field (`employeeId`, `department`,
 * `designation`, `managerId`, `employmentStatus`, `joiningDate`, `role`, `uid`, `workEmail`).
 */
export async function executeUpdateOwnPersonalProfile(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<UpdateOwnPersonalProfileInput> | null | undefined,
  deps: EmployeeCoreDependencies
): Promise<EmployeeDirectoryDto> {
  const { principal, profile } = await verifyEmployeeCaller(callerAuth, deps);

  if (!roleHasPermission(principal.role, 'people.view_own')) {
    throw new ProvisioningError(
      'permission-denied',
      'You do not have permission to update your personal profile.'
    );
  }

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Personal profile payload is required.');
  }

  for (const key of Object.keys(rawInput as Record<string, unknown>)) {
    if (!ALLOWED_SELF_PROFILE_KEYS.has(key)) {
      throw new ProvisioningError(
        'permission-denied',
        `Field '${key}' is HR-controlled or restricted and cannot be modified via self-service.`
      );
    }
  }

  if (
    typeof rawInput.tenantId === 'string' &&
    rawInput.tenantId.trim() !== profile.tenantId
  ) {
    throw new ProvisioningError(
      'permission-denied',
      'Cross-tenant access denied: tenantId does not match your authenticated tenant.'
    );
  }

  const preferredName = sanitizeOptionalPersonalField(rawInput.preferredName, 'preferredName', 80);
  const phone = sanitizeOptionalPersonalField(rawInput.phone, 'phone', 30);
  const address = sanitizeOptionalPersonalField(rawInput.address, 'address', 240);
  const emergencyContact = sanitizeOptionalPersonalField(
    rawInput.emergencyContact,
    'emergencyContact',
    120
  );

  const employeeId = typeof profile.employeeId === 'string' ? profile.employeeId.trim() : '';
  if (!employeeId) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your user profile is not linked to an employeeId.'
    );
  }

  const photoPath = validateOwnProfilePhotoPath(
    rawInput.photoPath,
    profile.tenantId,
    employeeId
  );

  const docId = buildEmployeeDocId(profile.tenantId, employeeId);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  const updated = await deps.runEmployeeTransaction(async (tx) => {
    const existing = await tx.getEmployee(docId);
    if (!existing || existing.tenantId !== profile.tenantId) {
      throw new ProvisioningError('not-found', 'Your employee master record could not be found.');
    }

    const updatedFields: string[] = [];
    const next: EmployeeMasterRecord = {
      ...existing,
      updatedAt: nowIso,
      updatedByUid: principal.uid,
    };

    if (preferredName !== undefined) {
      next.preferredName = preferredName;
      updatedFields.push('preferredName');
    }
    if (phone !== undefined) {
      next.phone = phone;
      updatedFields.push('phone');
    }
    if (address !== undefined) {
      next.address = address;
      updatedFields.push('address');
    }
    if (emergencyContact !== undefined) {
      next.emergencyContact = emergencyContact;
      updatedFields.push('emergencyContact');
    }
    if (photoPath !== undefined) {
      next.photoPath = photoPath;
      updatedFields.push('photoPath');
    }

    await tx.setEmployee(next);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'employee.self_profile_updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: principal.uid,
          role: principal.role,
          tenantId: profile.tenantId,
          employeeId,
        },
        target: {
          resourceType: 'employee',
          resourceId: docId,
          tenantId: profile.tenantId,
          employeeId,
        },
        metadata: {
          updatedFieldCount: updatedFields.length,
        },
      })
    );

    return next;
  });

  return toEmployeeDirectoryDto(updated);
}
