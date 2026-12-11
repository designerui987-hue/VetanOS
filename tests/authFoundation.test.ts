import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveWorkspaceAccess } from '../src/context/AuthContext';
import { AuthUserSummary } from '../src/services/authService';
import {
  SUPPORTED_ROLES,
  buildAuthenticatedPersona,
  validateAndResolveUserProfile,
} from '../src/services/userProfileService';

const SAMPLE_FIREBASE_USER: AuthUserSummary = {
  uid: 'uid_ananya_101',
  email: 'ananya.sharma@meridiancloud.in',
  displayName: 'Ananya Sharma',
  photoURL: null,
  emailVerified: true,
};

function makeValidRawProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid: SAMPLE_FIREBASE_USER.uid,
    email: 'ananya.sharma@meridiancloud.in',
    displayName: 'Ananya Sharma',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-102',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-11T09:00:00Z',
    ...overrides,
  };
}

test('1. Valid ACTIVE user profile resolves cleanly and grants live workspace access', () => {
  const profileResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile()
  );

  assert.equal(profileResult.status, 'ACTIVE');
  assert.ok(profileResult.profile);
  assert.equal(profileResult.profile.uid, SAMPLE_FIREBASE_USER.uid);
  assert.equal(profileResult.profile.tenantId, 'meridian-cloud');
  assert.equal(profileResult.profile.role, 'HR_ADMIN');
  assert.equal(profileResult.profile.employeeId, 'emp-102');

  const access = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult,
    authError: null,
  });

  assert.equal(access.canEnterWorkspace, true);
  assert.equal(access.mode, 'live');
  assert.equal(access.liveStatus, 'authenticated_active');
  assert.equal(access.denialTitle, null);
  assert.equal(access.denialMessage, null);
});

test('1b. Firestore Timestamp-like createdAt/updatedAt objects are accepted', () => {
  const fakeTimestamp = { toDate: () => new Date('2026-12-11T10:30:00.000Z') };
  const profileResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({
      createdAt: fakeTimestamp,
      updatedAt: fakeTimestamp,
    })
  );

  assert.equal(profileResult.status, 'ACTIVE');
  assert.equal(profileResult.profile?.createdAt, '2026-12-11T10:30:00.000Z');
  assert.equal(profileResult.profile?.updatedAt, '2026-12-11T10:30:00.000Z');
});

test('2. Missing Firestore user profile blocks workspace entry with HR activation message', () => {
  const profileResult = validateAndResolveUserProfile(SAMPLE_FIREBASE_USER.uid, null);

  assert.equal(profileResult.status, 'MISSING_PROFILE');
  assert.equal(profileResult.profile, null);
  assert.match(profileResult.message, /awaiting HR administrator activation/i);

  const access = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult,
    authError: null,
  });

  assert.equal(access.canEnterWorkspace, false);
  assert.equal(access.mode, 'live');
  assert.equal(access.liveStatus, 'access_denied');
  assert.match(access.denialMessage ?? '', /awaiting HR administrator activation/i);
});

test('3. INACTIVE and SUSPENDED profiles are denied workspace entry', () => {
  const inactiveResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'INACTIVE' })
  );
  assert.equal(inactiveResult.status, 'INACTIVE_ACCOUNT');

  const inactiveAccess = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: inactiveResult,
    authError: null,
  });
  assert.equal(inactiveAccess.canEnterWorkspace, false);
  assert.equal(inactiveAccess.liveStatus, 'access_denied');
  assert.match(inactiveAccess.denialMessage ?? '', /awaiting HR administrator activation/i);

  const suspendedResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'SUSPENDED' })
  );
  assert.equal(suspendedResult.status, 'SUSPENDED_ACCOUNT');

  const suspendedAccess = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: suspendedResult,
    authError: null,
  });
  assert.equal(suspendedAccess.canEnterWorkspace, false);
  assert.equal(suspendedAccess.liveStatus, 'access_denied');
  assert.match(suspendedAccess.denialMessage ?? '', /suspended/i);
});

test('4. Invalid or unsupported role and UID mismatches are rejected', () => {
  const invalidRoleResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ role: 'OWNER_ROOT' })
  );
  assert.equal(invalidRoleResult.status, 'INVALID_ROLE');
  assert.equal(invalidRoleResult.profile, null);

  const access = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: invalidRoleResult,
    authError: null,
  });
  assert.equal(access.canEnterWorkspace, false);
  assert.equal(access.liveStatus, 'access_denied');

  // UID mismatch inside document must also be rejected
  const mismatchResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ uid: 'some_other_uid' })
  );
  assert.equal(mismatchResult.status, 'INVALID_PROFILE');
  assert.equal(mismatchResult.profile, null);

  // Confirm all 7 required HRMS roles are supported
  for (const role of [
    'SUPER_ADMIN',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ]) {
    assert.ok(SUPPORTED_ROLES.includes(role as (typeof SUPPORTED_ROLES)[number]));
    const res = validateAndResolveUserProfile(
      SAMPLE_FIREBASE_USER.uid,
      makeValidRawProfile({ role })
    );
    assert.equal(res.status, 'ACTIVE');
  }
});

test('5. Tenant identity resolution preserves exact provisioned tenantId without cross-tenant fallback', () => {
  const apexProfile = validateAndResolveUserProfile(
    'uid_apex_01',
    makeValidRawProfile({
      uid: 'uid_apex_01',
      email: 'meera@apexfintech.in',
      displayName: 'Meera Nair',
      tenantId: 'apex-fintech',
      employeeId: 'emp-201',
      role: 'TENANT_ADMIN',
    })
  );
  assert.equal(apexProfile.status, 'ACTIVE');
  const apexPersona = buildAuthenticatedPersona(apexProfile.profile!);
  assert.equal(apexPersona.tenantId, 'apex-fintech');
  assert.equal(apexPersona.tenantName, 'Apex FinTech Solutions');
  assert.equal(apexPersona.role, 'TENANT_ADMIN');
  assert.equal(apexPersona.employeeId, 'emp-201');

  // Custom provisioned tenant must NEVER fall back to meridian-cloud
  const customTenantProfile = validateAndResolveUserProfile(
    'uid_custom_01',
    makeValidRawProfile({
      uid: 'uid_custom_01',
      email: 'lead@acmeindia.in',
      displayName: 'Karthik Rao',
      tenantId: 'acme-india-hq',
      employeeId: 'emp-901',
      role: 'HR_ADMIN',
    })
  );
  assert.equal(customTenantProfile.status, 'ACTIVE');
  const customPersona = buildAuthenticatedPersona(customTenantProfile.profile!);
  assert.equal(customPersona.tenantId, 'acme-india-hq');
  assert.equal(customPersona.tenantName, 'acme-india-hq');
  assert.notEqual(customPersona.tenantId, 'meridian-cloud');
});

test('6. Demo Preview isolation: works only when signed out and can NEVER override real Firebase auth', () => {
  // Explicitly enabled while unauthenticated -> allowed as demo_preview only
  const demoOnly = resolveWorkspaceAccess({
    demoPreviewEnabled: true,
    authReady: true,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(demoOnly.canEnterWorkspace, true);
  assert.equal(demoOnly.mode, 'demo_preview');

  // Once a real Firebase user is signed in with a missing profile, Demo Preview CANNOT bypass access denial
  const missingProfile = validateAndResolveUserProfile(SAMPLE_FIREBASE_USER.uid, null);
  const blockedLive = resolveWorkspaceAccess({
    demoPreviewEnabled: true,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: missingProfile,
    authError: null,
  });
  assert.equal(blockedLive.canEnterWorkspace, false);
  assert.equal(blockedLive.mode, 'live');
  assert.equal(blockedLive.liveStatus, 'access_denied');
});

test('7. Session restoration loading state and clean sign-out transition', () => {
  // Initial load before onAuthStateChanged resolves -> loading, blocked
  const booting = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: false,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(booting.canEnterWorkspace, false);
  assert.equal(booting.liveStatus, 'loading');

  // Firebase user restored, Firestore profile fetch in progress -> loading, blocked
  const fetchingProfile = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: null,
    authError: null,
  });
  assert.equal(fetchingProfile.canEnterWorkspace, false);
  assert.equal(fetchingProfile.liveStatus, 'loading');

  // Restored active session -> allowed
  const activeProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile()
  );
  const restored = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: activeProfile,
    authError: null,
  });
  assert.equal(restored.canEnterWorkspace, true);
  assert.equal(restored.liveStatus, 'authenticated_active');

  // After sign-out -> unauthenticated, blocked
  const signedOut = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(signedOut.canEnterWorkspace, false);
  assert.equal(signedOut.mode, 'live');
  assert.equal(signedOut.liveStatus, 'unauthenticated');
});
