import {
  DocumentSnapshot,
  Firestore,
  QueryConstraint,
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import { LEGAL_ENTITIES, Persona, RoleCode, TenantId } from '../data/vetanosSeed';
import { OperationType, getFirebaseDb, handleFirestoreError } from '../lib/firebase';
import { canCallerAssignRole } from '../rbac';

export const SUPPORTED_ROLES: readonly RoleCode[] = [
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
] as const;

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Tenant Super Admin',
  TENANT_ADMIN: 'Tenant Admin',
  HR_ADMIN: 'HR Admin',
  MANAGER: 'Manager',
  PAYROLL_ADMIN: 'Payroll Admin (Maker)',
  PAYROLL_REVIEWER: 'Payroll Reviewer (Checker)',
  EMPLOYEE: 'Employee',
};

export type UserAccountStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface FirestoreTimestampLike {
  toDate: () => Date;
  seconds?: number;
  nanoseconds?: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: UserAccountStatus;
  /** ISO-8601 representation converted strictly from a Firestore Timestamp field. */
  createdAt: string;
  /** ISO-8601 representation converted strictly from a Firestore Timestamp field. */
  updatedAt: string;
}

export type ProfileResolutionStatus =
  | 'ACTIVE'
  | 'MISSING_PROFILE'
  | 'INACTIVE_ACCOUNT'
  | 'SUSPENDED_ACCOUNT'
  | 'INVALID_ROLE'
  | 'INVALID_PROFILE';

export interface ProfileResolutionResult {
  status: ProfileResolutionStatus;
  profile: UserProfile | null;
  title: string;
  message: string;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const VALID_STATUSES: readonly UserAccountStatus[] = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];

/**
 * Canonical email normalization policy used consistently across Firebase Auth
 * and Firestore user profile verification: trim surrounding whitespace and
 * compare case-insensitively (lowercased).
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Strict Firestore Timestamp check.
 * Rejects plain ISO strings, numbers, null, or malformed objects so client
 * validation stays strictly aligned with `data.createdAt is timestamp` in
 * `firestore.rules`.
 */
export function isFirestoreTimestampLike(value: unknown): value is FirestoreTimestampLike {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (!('toDate' in value) || typeof (value as { toDate?: unknown }).toDate !== 'function') {
    return false;
  }
  try {
    const date = (value as { toDate: () => Date }).toDate();
    return date instanceof Date && Number.isFinite(date.getTime());
  } catch {
    return false;
  }
}

function parseFirestoreTimestamp(value: unknown): string | null {
  if (!isFirestoreTimestampLike(value)) {
    return null;
  }
  return value.toDate().toISOString();
}

export function isSupportedRole(role: unknown): role is RoleCode {
  return typeof role === 'string' && (SUPPORTED_ROLES as readonly string[]).includes(role);
}

/**
 * Pure validator & resolver for raw Firestore /users/{uid} documents.
 * Enforces blueprint constraints, UID integrity, normalized email alignment,
 * Firestore Timestamp fields, valid RBAC role, tenantId, and ACTIVE status.
 */
export function validateAndResolveUserProfile(
  expectedUid: string,
  raw: Record<string, unknown> | null | undefined,
  expectedEmail?: string | null
): ProfileResolutionResult {
  if (!raw) {
    return {
      status: 'MISSING_PROFILE',
      profile: null,
      title: 'Account Activation Pending',
      message:
        'Your account is awaiting HR administrator activation. No provisioned VetanOS profile was found for your sign-in identity.',
    };
  }

  const uid = typeof raw.uid === 'string' ? raw.uid.trim() : '';
  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const tenantId = typeof raw.tenantId === 'string' ? raw.tenantId.trim() : '';
  const employeeId = typeof raw.employeeId === 'string' ? raw.employeeId.trim() : '';
  const status = raw.status;
  const role = raw.role;
  const createdAt = parseFirestoreTimestamp(raw.createdAt);
  const updatedAt = parseFirestoreTimestamp(raw.updatedAt);

  if (
    !uid ||
    uid !== expectedUid ||
    uid.length > 128 ||
    !VALID_ID_PATTERN.test(uid) ||
    !email ||
    email.length < 3 ||
    email.length > 254 ||
    !displayName ||
    displayName.length > 120 ||
    !tenantId ||
    tenantId.length > 64 ||
    !VALID_ID_PATTERN.test(tenantId) ||
    !employeeId ||
    employeeId.length > 64 ||
    !VALID_ID_PATTERN.test(employeeId)
  ) {
    return {
      status: 'INVALID_PROFILE',
      profile: null,
      title: 'Incomplete Account Provisioning',
      message:
        'Your VetanOS user profile is missing required identity fields or has a UID mismatch. Contact your HR administrator.',
    };
  }

  if (!createdAt || !updatedAt) {
    return {
      status: 'INVALID_PROFILE',
      profile: null,
      title: 'Invalid Profile Timestamp Schema',
      message:
        'Your VetanOS user profile must store createdAt and updatedAt as Firestore Timestamp fields (plain text date strings are not accepted). Contact your HR administrator.',
    };
  }

  if (expectedEmail && expectedEmail.trim().length > 0) {
    if (normalizeEmail(email) !== normalizeEmail(expectedEmail)) {
      return {
        status: 'INVALID_PROFILE',
        profile: null,
        title: 'Identity Email Mismatch',
        message:
          'Your provisioned VetanOS profile email does not match your signed-in company email address. Contact your HR administrator.',
      };
    }
  }

  if (!isSupportedRole(role)) {
    return {
      status: 'INVALID_ROLE',
      profile: null,
      title: 'Unsupported Role Configuration',
      message:
        'Your provisioned account has an invalid or unsupported HRMS role. Contact your HR administrator to correct your access.',
    };
  }

  if (typeof status !== 'string' || !(VALID_STATUSES as readonly string[]).includes(status)) {
    return {
      status: 'INVALID_PROFILE',
      profile: null,
      title: 'Invalid Account Status',
      message:
        'Your account activation status is invalid. Contact your HR administrator for assistance.',
    };
  }

  const profile: UserProfile = {
    uid,
    email,
    displayName,
    tenantId,
    employeeId,
    role,
    status: status as UserAccountStatus,
    createdAt,
    updatedAt,
  };

  if (profile.status === 'INACTIVE') {
    return {
      status: 'INACTIVE_ACCOUNT',
      profile,
      title: 'Account Inactive',
      message:
        'Your account is awaiting HR administrator activation. Workspace access is enabled once your profile status is set to ACTIVE.',
    };
  }

  if (profile.status === 'SUSPENDED') {
    return {
      status: 'SUSPENDED_ACCOUNT',
      profile,
      title: 'Account Suspended',
      message:
        'Your VetanOS workspace access has been suspended. Please contact your HR or Tenant Administrator.',
    };
  }

  return {
    status: 'ACTIVE',
    profile,
    title: 'Active Profile Verified',
    message: 'Provisioned workspace access granted.',
  };
}

/**
 * Fetches and validates the signed-in user's provisioned profile from /users/{uid}.
 */
export async function fetchUserProfile(
  uid: string,
  expectedEmail?: string | null
): Promise<ProfileResolutionResult> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(getFirebaseDb(), 'users', uid));
    if (!snap.exists()) {
      return validateAndResolveUserProfile(uid, null, expectedEmail);
    }
    return validateAndResolveUserProfile(
      uid,
      snap.data() as Record<string, unknown>,
      expectedEmail
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export type FirestoreCursorDisplayNameValue = string | number | boolean | null;

export interface UserProfilePageCursor {
  uid: string;
  displayName?: FirestoreCursorDisplayNameValue;
  /** Opaque Firestore DocumentSnapshot for lossless `startAfter(snapshot)` across any Firestore field type. */
  snapshot?: unknown;
}

export interface ListTenantUserProfilesOptions {
  pageSize?: number;
  cursor?: UserProfilePageCursor | null;
}

export interface TenantUserProfilesPageResult {
  profiles: UserProfile[];
  nextCursor: UserProfilePageCursor | null;
  hasMore: boolean;
}

const DEFAULT_USER_PROFILE_PAGE_SIZE = 30;
const MAX_USER_PROFILE_PAGE_SIZE = 100;

export function normalizeUserProfilePageSize(rawPageSize?: number): number {
  const floored =
    typeof rawPageSize === 'number' ? Math.floor(rawPageSize) : DEFAULT_USER_PROFILE_PAGE_SIZE;
  return Math.max(
    1,
    Math.min(
      MAX_USER_PROFILE_PAGE_SIZE,
      Number.isFinite(floored) ? floored : DEFAULT_USER_PROFILE_PAGE_SIZE
    )
  );
}

function isValidCursorDisplayNameValue(
  value: unknown
): value is FirestoreCursorDisplayNameValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return true;
  }
  return false;
}

function isValidDocumentSnapshotCursor(
  snapshot: unknown,
  expectedUid: string,
  expectedDb?: Firestore
): boolean {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return false;
  }
  if (expectedDb && !(snapshot instanceof DocumentSnapshot)) {
    return false;
  }
  const candidate = snapshot as {
    id?: unknown;
    exists?: unknown;
    data?: unknown;
    ref?: unknown;
  };
  const hasValidExists = expectedDb
    ? typeof candidate.exists === 'function'
    : typeof candidate.exists === 'function' || candidate.exists === true;

  if (
    typeof candidate.id !== 'string' ||
    candidate.id !== expectedUid ||
    !hasValidExists ||
    typeof candidate.data !== 'function'
  ) {
    return false;
  }

  const ref = candidate.ref as
    | {
        id?: unknown;
        path?: unknown;
        parent?: { id?: unknown } | null;
        firestore?: unknown;
      }
    | undefined;
  if (!ref || typeof ref !== 'object') {
    return false;
  }
  if (ref.id !== expectedUid || ref.path !== `users/${expectedUid}`) {
    return false;
  }
  if (!ref.parent || typeof ref.parent !== 'object' || ref.parent.id !== 'users') {
    return false;
  }
  if (!ref.firestore || typeof ref.firestore !== 'object') {
    return false;
  }
  if (expectedDb && ref.firestore !== expectedDb) {
    return false;
  }
  return true;
}

export function validateUserProfilePageCursor(
  cursor: unknown,
  expectedDb?: Firestore
): UserProfilePageCursor {
  if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
    throw new Error('Invalid user profile pagination cursor.');
  }
  const candidate = cursor as { displayName?: unknown; uid?: unknown; snapshot?: unknown };
  const uid = typeof candidate.uid === 'string' ? candidate.uid.trim() : '';
  if (!uid || !VALID_ID_PATTERN.test(uid)) {
    throw new Error('Invalid user profile pagination cursor UID.');
  }

  if (candidate.snapshot !== undefined) {
    if (!isValidDocumentSnapshotCursor(candidate.snapshot, uid, expectedDb)) {
      throw new Error('Invalid user profile pagination cursor snapshot.');
    }
    if (
      candidate.displayName !== undefined &&
      !isValidCursorDisplayNameValue(candidate.displayName)
    ) {
      throw new Error('Invalid user profile pagination cursor displayName.');
    }
    return {
      uid,
      snapshot: candidate.snapshot,
      ...(candidate.displayName !== undefined ? { displayName: candidate.displayName } : {}),
    };
  }

  if (!isValidCursorDisplayNameValue(candidate.displayName)) {
    throw new Error('Invalid user profile pagination cursor displayName.');
  }
  return {
    displayName: candidate.displayName,
    uid,
  };
}

/**
 * Validates and slices `limit(pageSize + 1)` Firestore user documents into a
 * deterministic, tenant-isolated cursor page ordered alphabetically by `displayName`,
 * then `uid`.
 *
 * Uses the raw Firestore `DocumentSnapshot` when available so `startAfter(snapshot)`
 * preserves exact Firestore ordering across ALL Firestore value types (including
 * Maps, Arrays, Timestamps, >512-char strings, numbers, booleans, and null),
 * while falling back to lossless scalar `(displayName, uid)` tuples when no
 * snapshot handle is supplied.
 */
export function buildTenantUserProfilePage(
  docs: ReadonlyArray<{
    id: string;
    data: Record<string, unknown> | undefined;
    snapshot?: unknown;
  }>,
  tenantId: string,
  pageSize: number
): TenantUserProfilesPageResult {
  const examinedDocs = docs.slice(0, pageSize);
  const profiles: UserProfile[] = [];

  for (const d of examinedDocs) {
    const parsed = validateAndResolveUserProfile(d.id, d.data ?? null);
    if (parsed.profile && parsed.profile.tenantId === tenantId) {
      profiles.push(parsed.profile);
    }
  }

  const hasMore = docs.length > pageSize;
  const lastExamined = examinedDocs.length > 0 ? examinedDocs[examinedDocs.length - 1] : null;
  const rawDisplayName = lastExamined?.data?.displayName;

  let nextCursor: UserProfilePageCursor | null = null;
  if (hasMore && lastExamined) {
    if (lastExamined.snapshot !== undefined) {
      if (!isValidDocumentSnapshotCursor(lastExamined.snapshot, lastExamined.id)) {
        throw new Error('Invalid Firestore DocumentSnapshot cursor encountered.');
      }
      nextCursor = {
        uid: lastExamined.id,
        snapshot: lastExamined.snapshot,
        ...(isValidCursorDisplayNameValue(rawDisplayName) ? { displayName: rawDisplayName } : {}),
      };
    } else {
      if (!isValidCursorDisplayNameValue(rawDisplayName)) {
        throw new Error(
          'Cannot construct scalar pagination cursor from non-scalar displayName ordering value.'
        );
      }
      nextCursor = { displayName: rawDisplayName, uid: lastExamined.id };
    }
  }

  return {
    profiles,
    nextCursor,
    hasMore: nextCursor !== null,
  };
}

/**
 * Lists provisioned user profiles strictly scoped to the caller's tenant using
 * cursor pagination ordered alphabetically by `displayName` with `documentId()` tie-breaker.
 * Permitted only for ACTIVE SUPER_ADMIN, TENANT_ADMIN, and HR_ADMIN via firestore.rules.
 */
export async function listTenantUserProfiles(
  tenantId: string,
  options?: ListTenantUserProfilesOptions
): Promise<TenantUserProfilesPageResult> {
  const cleanTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
  if (!cleanTenantId || !VALID_ID_PATTERN.test(cleanTenantId)) {
    throw new Error('A valid tenantId is required to list tenant user profiles.');
  }

  const db = getFirebaseDb();
  const validatedCursor =
    options?.cursor !== undefined && options?.cursor !== null
      ? validateUserProfilePageCursor(options.cursor, db)
      : null;

  const pageSize = normalizeUserProfilePageSize(options?.pageSize);
  const path = 'users';
  try {
    const constraints: QueryConstraint[] = [
      where('tenantId', '==', cleanTenantId),
      orderBy('displayName', 'asc'),
      orderBy(documentId(), 'asc'),
    ];
    if (validatedCursor) {
      if (validatedCursor.snapshot !== undefined) {
        constraints.push(startAfter(validatedCursor.snapshot));
      } else {
        constraints.push(startAfter(validatedCursor.displayName, validatedCursor.uid));
      }
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db, 'users'), ...constraints);
    const snap = await getDocs(q);
    return buildTenantUserProfilePage(
      snap.docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
        snapshot: d,
      })),
      cleanTenantId,
      pageSize
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Updates ONLY the signed-in active user's own `displayName` and `updatedAt` timestamp.
 * Strictly mirrors `firestore.rules` `/users/{uid}` self-update allowlist
 * (never touches `role`, `tenantId`, `employeeId`, `status`, `email`, `uid`, or `createdAt`).
 */
export async function updateOwnDisplayName(uid: string, displayName: string): Promise<void> {
  const cleanName = displayName.trim();
  if (!uid || !VALID_ID_PATTERN.test(uid)) {
    throw new Error('A valid user identity is required to update display name.');
  }
  if (!cleanName || cleanName.length > 120) {
    throw new Error('Display name must be between 1 and 120 characters.');
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(getFirebaseDb(), 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface TenantUserProfileUpdatePatch {
  displayName: string;
  employeeId: string;
  role: RoleCode;
}

/**
 * Updates permitted profile fields (`displayName`, `employeeId`, `role`, `updatedAt`)
 * for another same-tenant user within the caller's authorized role hierarchy.
 *
 * Strictly enforces `firestore.rules` boundaries:
 * - Cannot target self (self cannot change own role or employeeId).
 * - Cannot cross tenant boundaries or modify `tenantId`, `email`, `uid`, `createdAt`, or `status`.
 * - Account access `status` changes must exclusively use `updateEmployeeAccountStatus` Cloud Function.
 */
export async function updateTenantUserProfile(
  caller: UserProfile,
  target: UserProfile,
  patch: TenantUserProfileUpdatePatch
): Promise<void> {
  if (caller.status !== 'ACTIVE') {
    throw new Error('Only ACTIVE administrators may update employee profiles.');
  }
  if (caller.uid === target.uid) {
    throw new Error('Use self-service display name editing for your own profile.');
  }
  if (caller.tenantId !== target.tenantId) {
    throw new Error('Cross-tenant profile updates are strictly prohibited.');
  }
  if (!canCallerAssignRole(caller.role, target.role) || !canCallerAssignRole(caller.role, patch.role)) {
    throw new Error(
      `Role ${caller.role} is not authorized to manage ${target.role} or assign ${patch.role}.`
    );
  }

  const cleanName = patch.displayName.trim();
  const cleanEmployeeId = patch.employeeId.trim();

  if (!cleanName || cleanName.length > 120) {
    throw new Error('Employee full name must be between 1 and 120 characters.');
  }
  if (!cleanEmployeeId || cleanEmployeeId.length > 64 || !VALID_ID_PATTERN.test(cleanEmployeeId)) {
    throw new Error('Employee ID may only contain letters, numbers, hyphens, and underscores (1–64 chars).');
  }
  if (!isSupportedRole(patch.role)) {
    throw new Error('Selected role is not supported.');
  }

  const path = `users/${target.uid}`;
  try {
    await updateDoc(doc(getFirebaseDb(), 'users', target.uid), {
      displayName: cleanName,
      employeeId: cleanEmployeeId,
      role: patch.role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const KNOWN_TENANT_NAMES: Record<string, string> = {
  'meridian-cloud': 'Meridian Cloud Systems',
  'apex-fintech': 'Apex FinTech Solutions',
};

/**
 * Maps a validated, ACTIVE Firestore UserProfile into the workspace Persona identity.
 * Tenant ID, role, and employeeId are always derived strictly from the provisioned profile.
 */
export function buildAuthenticatedPersona(profile: UserProfile): Persona {
  const matchedEntity = LEGAL_ENTITIES.find((e) => e.tenantId === profile.tenantId);
  const tenantName =
    KNOWN_TENANT_NAMES[profile.tenantId] ?? matchedEntity?.name ?? profile.tenantId;

  return {
    id: `auth-${profile.uid}`,
    email: profile.email,
    name: profile.displayName,
    role: profile.role,
    roleLabel: ROLE_LABELS[profile.role],
    tenantId: profile.tenantId as TenantId,
    tenantName,
    employeeId: profile.employeeId,
    summary: `Authenticated via Firebase · Tenant ${profile.tenantId}`,
  };
}
