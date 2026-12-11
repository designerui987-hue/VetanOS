import { doc, getDoc } from 'firebase/firestore';
import { LEGAL_ENTITIES, Persona, RoleCode, TenantId } from '../data/vetanosSeed';
import { OperationType, getFirebaseDb, handleFirestoreError } from '../lib/firebase';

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
  SUPER_ADMIN: 'Platform Super Admin',
  TENANT_ADMIN: 'Tenant Admin',
  HR_ADMIN: 'HR Admin',
  MANAGER: 'Manager',
  PAYROLL_ADMIN: 'Payroll Admin (Maker)',
  PAYROLL_REVIEWER: 'Payroll Reviewer (Checker)',
  EMPLOYEE: 'Employee',
};

export type UserAccountStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: UserAccountStatus;
  createdAt: string;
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

function normalizeTimestampValue(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export function isSupportedRole(role: unknown): role is RoleCode {
  return typeof role === 'string' && (SUPPORTED_ROLES as readonly string[]).includes(role);
}

/**
 * Pure validator & resolver for raw Firestore /users/{uid} documents.
 * Enforces blueprint constraints, UID integrity, valid RBAC role, tenantId, and ACTIVE status.
 */
export function validateAndResolveUserProfile(
  expectedUid: string,
  raw: Record<string, unknown> | null | undefined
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
  const createdAt = normalizeTimestampValue(raw.createdAt);
  const updatedAt = normalizeTimestampValue(raw.updatedAt);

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
    !VALID_ID_PATTERN.test(employeeId) ||
    !createdAt ||
    !updatedAt
  ) {
    return {
      status: 'INVALID_PROFILE',
      profile: null,
      title: 'Incomplete Account Provisioning',
      message:
        'Your VetanOS user profile is missing required identity fields (UID, tenant, employee ID, or timestamps). Contact your HR administrator.',
    };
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
export async function fetchUserProfile(uid: string): Promise<ProfileResolutionResult> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(getFirebaseDb(), 'users', uid));
    if (!snap.exists()) {
      return validateAndResolveUserProfile(uid, null);
    }
    return validateAndResolveUserProfile(uid, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

const KNOWN_TENANT_NAMES: Record<TenantId, string> = {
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
    KNOWN_TENANT_NAMES[profile.tenantId as keyof typeof KNOWN_TENANT_NAMES] ??
    matchedEntity?.name ??
    profile.tenantId;

  return {
    id: `auth-${profile.uid}`,
    email: profile.email,
    name: profile.displayName,
    role: profile.role,
    roleLabel: ROLE_LABELS[profile.role],
    tenantId: profile.tenantId,
    tenantName,
    employeeId: profile.employeeId,
    summary: `Authenticated via Firebase · Tenant ${profile.tenantId}`,
  };
}
