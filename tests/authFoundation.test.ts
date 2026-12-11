import assert from 'node:assert/strict';
import test from 'node:test';
import { Timestamp } from 'firebase/firestore';
import {
  ProfileRequestCoordinator,
  resolveWorkspaceAccess,
  runSessionRevalidation,
} from '../src/context/AuthContext';
import {
  AuthUserSummary,
  PASSWORD_RESET_NEUTRAL_MESSAGE,
  executePasswordReset,
  formatAuthError,
} from '../src/services/authService';
import {
  ROLE_LABELS,
  SUPPORTED_ROLES,
  buildAuthenticatedPersona,
  isFirestoreTimestampLike,
  normalizeEmail,
  validateAndResolveUserProfile,
} from '../src/services/userProfileService';
import {
  DEMO_DATA_STORAGE_KEY,
  DEMO_SESSION_STORAGE_KEY,
  canRunDemoMutation,
  createEmptyLiveDataset,
  resolveInitialDatasetForMode,
  shouldPersistDemoStorage,
} from '../src/state/useHrmsStore';
import { createInitialSeedData } from '../src/data/vetanosSeed';

const SAMPLE_FIREBASE_USER: AuthUserSummary = {
  uid: 'uid_ananya_101',
  email: 'ananya.sharma@meridiancloud.in',
  displayName: 'Ananya Sharma',
  photoURL: null,
  emailVerified: true,
};

const SECOND_FIREBASE_USER: AuthUserSummary = {
  uid: 'uid_rohan_202',
  email: 'rohan.deshmukh@apexfintech.in',
  displayName: 'Rohan Deshmukh',
  photoURL: null,
  emailVerified: true,
};

function makeTimestamp(iso: string): Timestamp {
  return Timestamp.fromDate(new Date(iso));
}

function makeValidRawProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid: SAMPLE_FIREBASE_USER.uid,
    email: 'ananya.sharma@meridiancloud.in',
    displayName: 'Ananya Sharma',
    tenantId: 'meridian-cloud',
    employeeId: 'emp-102',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
    createdAt: makeTimestamp('2026-12-10T09:00:00.000Z'),
    updatedAt: makeTimestamp('2026-12-11T09:00:00.000Z'),
    ...overrides,
  };
}

test('1. Valid ACTIVE user profile with Firestore Timestamps resolves cleanly and grants live workspace access', () => {
  const profileResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile(),
    SAMPLE_FIREBASE_USER.email
  );

  assert.equal(profileResult.status, 'ACTIVE');
  assert.ok(profileResult.profile);
  assert.equal(profileResult.profile.uid, SAMPLE_FIREBASE_USER.uid);
  assert.equal(profileResult.profile.tenantId, 'meridian-cloud');
  assert.equal(profileResult.profile.role, 'HR_ADMIN');
  assert.equal(profileResult.profile.employeeId, 'emp-102');
  assert.equal(profileResult.profile.createdAt, '2026-12-10T09:00:00.000Z');
  assert.equal(profileResult.profile.updatedAt, '2026-12-11T09:00:00.000Z');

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

test('2. Timestamp validation strictly accepts Firestore Timestamps and rejects ISO strings or numbers', () => {
  assert.equal(isFirestoreTimestampLike(makeTimestamp('2026-12-11T10:30:00.000Z')), true);
  assert.equal(isFirestoreTimestampLike('2026-12-11T10:30:00.000Z'), false);
  assert.equal(isFirestoreTimestampLike(Date.now()), false);
  assert.equal(isFirestoreTimestampLike(null), false);
  assert.equal(isFirestoreTimestampLike({ toDate: () => new Date('invalid') }), false);

  // Plain ISO strings for createdAt/updatedAt must be rejected
  const isoStringResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({
      createdAt: '2026-12-10T09:00:00Z',
      updatedAt: '2026-12-11T09:00:00Z',
    }),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(isoStringResult.status, 'INVALID_PROFILE');
  assert.equal(isoStringResult.profile, null);
  assert.match(isoStringResult.message, /Firestore Timestamp/i);

  // Numeric epoch timestamps must also be rejected
  const numericResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({
      createdAt: 1796893200000,
      updatedAt: 1796979600000,
    }),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(numericResult.status, 'INVALID_PROFILE');
  assert.equal(numericResult.profile, null);
});

test('3. Missing Firestore user profile blocks workspace entry with HR activation message', () => {
  const profileResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    null,
    SAMPLE_FIREBASE_USER.email
  );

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

test('4. INACTIVE and SUSPENDED profiles are denied workspace entry', () => {
  const inactiveResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'INACTIVE' }),
    SAMPLE_FIREBASE_USER.email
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
    makeValidRawProfile({ status: 'SUSPENDED' }),
    SAMPLE_FIREBASE_USER.email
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

test('5. Invalid roles rejected, all 7 supported roles accepted, and SUPER_ADMIN labeled Tenant Super Admin', () => {
  assert.equal(ROLE_LABELS.SUPER_ADMIN, 'Tenant Super Admin');

  const invalidRoleResult = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ role: 'OWNER_ROOT' }),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(invalidRoleResult.status, 'INVALID_ROLE');
  assert.equal(invalidRoleResult.profile, null);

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
      makeValidRawProfile({ role }),
      SAMPLE_FIREBASE_USER.email
    );
    assert.equal(res.status, 'ACTIVE');
  }
});

test('6. UID mismatch and email mismatch are denied at both profile validation and workspace access gate', () => {
  // Normalized email equality policy accepts case/whitespace differences
  assert.equal(normalizeEmail('  Ananya.Sharma@MeridianCloud.IN '), 'ananya.sharma@meridiancloud.in');

  const normalizedMatch = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ email: '  ANANYA.SHARMA@MeridianCloud.IN  ' }),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(normalizedMatch.status, 'ACTIVE');

  // Profile validator rejects email mismatch
  const emailMismatchValidation = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ email: 'other.person@meridiancloud.in' }),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(emailMismatchValidation.status, 'INVALID_PROFILE');
  assert.equal(emailMismatchValidation.profile, null);

  // Defense-in-depth: even if an older ACTIVE profile for User A is passed while User B is signed in,
  // resolveWorkspaceAccess MUST deny access on UID mismatch!
  const userAProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile(),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(userAProfile.status, 'ACTIVE');

  const crossUserAccess = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SECOND_FIREBASE_USER,
    profileResult: userAProfile,
    authError: null,
  });
  assert.equal(crossUserAccess.canEnterWorkspace, false);
  assert.equal(crossUserAccess.liveStatus, 'access_denied');
  assert.match(crossUserAccess.denialTitle ?? '', /Identity Verification Mismatch/i);

  // Defense-in-depth: resolveWorkspaceAccess also denies if emails diverge for same UID
  const spoofedEmailAccess = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: { ...SAMPLE_FIREBASE_USER, email: 'different@meridiancloud.in' },
    profileResult: userAProfile,
    authError: null,
  });
  assert.equal(spoofedEmailAccess.canEnterWorkspace, false);
  assert.equal(spoofedEmailAccess.liveStatus, 'access_denied');
  assert.match(spoofedEmailAccess.denialTitle ?? '', /Identity Email Mismatch/i);
});

test('7. ProfileRequestCoordinator rejects stale async profile responses on user switch or sign-out', async () => {
  const coordinator = new ProfileRequestCoordinator();

  // Simulate User A starting a slow profile request
  const tokenA = coordinator.beginRequest(SAMPLE_FIREBASE_USER.uid);
  assert.equal(coordinator.isCurrent(tokenA), true);

  // While User A's request is still in flight, Firebase switches to User B
  coordinator.setActiveUser(SECOND_FIREBASE_USER.uid);
  assert.equal(coordinator.isCurrent(tokenA), false);

  const tokenB = coordinator.beginRequest(SECOND_FIREBASE_USER.uid);
  assert.equal(coordinator.isCurrent(tokenB), true);
  assert.equal(coordinator.isCurrent(tokenA), false);

  // Simulate out-of-order async settlement (User B resolves first, then User A resolves late)
  let committedUid: string | null = null;
  await Promise.all([
    new Promise<void>((resolve) =>
      setTimeout(() => {
        if (coordinator.isCurrent(tokenA)) {
          committedUid = tokenA.uid;
        }
        resolve();
      }, 25)
    ),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        if (coordinator.isCurrent(tokenB)) {
          committedUid = tokenB.uid;
        }
        resolve();
      }, 5)
    ),
  ]);

  assert.equal(committedUid, SECOND_FIREBASE_USER.uid);

  // Signing out invalidates User B's in-flight request immediately
  const tokenB2 = coordinator.beginRequest(SECOND_FIREBASE_USER.uid);
  assert.equal(coordinator.isCurrent(tokenB2), true);
  coordinator.setActiveUser(null);
  assert.equal(coordinator.isCurrent(tokenB2), false);

  // Dispose invalidates everything
  const tokenC = coordinator.beginRequest('uid_c');
  coordinator.dispose();
  assert.equal(coordinator.isCurrent(tokenC), false);
});

test('8. Tenant identity resolution preserves exact provisioned tenantId without cross-tenant fallback', () => {
  const apexProfile = validateAndResolveUserProfile(
    'uid_apex_01',
    makeValidRawProfile({
      uid: 'uid_apex_01',
      email: 'meera@apexfintech.in',
      displayName: 'Meera Nair',
      tenantId: 'apex-fintech',
      employeeId: 'emp-201',
      role: 'TENANT_ADMIN',
    }),
    'meera@apexfintech.in'
  );
  assert.equal(apexProfile.status, 'ACTIVE');
  const apexPersona = buildAuthenticatedPersona(apexProfile.profile!);
  assert.equal(apexPersona.tenantId, 'apex-fintech');
  assert.equal(apexPersona.tenantName, 'Apex FinTech Solutions');
  assert.equal(apexPersona.role, 'TENANT_ADMIN');
  assert.equal(apexPersona.employeeId, 'emp-201');

  const customTenantProfile = validateAndResolveUserProfile(
    'uid_custom_01',
    makeValidRawProfile({
      uid: 'uid_custom_01',
      email: 'lead@acmeindia.in',
      displayName: 'Karthik Rao',
      tenantId: 'acme-india-hq',
      employeeId: 'emp-901',
      role: 'SUPER_ADMIN',
    }),
    'lead@acmeindia.in'
  );
  assert.equal(customTenantProfile.status, 'ACTIVE');
  const customPersona = buildAuthenticatedPersona(customTenantProfile.profile!);
  assert.equal(customPersona.tenantId, 'acme-india-hq');
  assert.equal(customPersona.tenantName, 'acme-india-hq');
  assert.equal(customPersona.roleLabel, 'Tenant Super Admin');
  assert.notEqual(customPersona.tenantId, 'meridian-cloud');
});

test('9. Strict Live/Demo data & storage isolation: live session never accesses or persists demo data', () => {
  let demoLoaderCalls = 0;
  const spyLoadDemo = () => {
    demoLoaderCalls += 1;
    return createInitialSeedData();
  };

  // Live mode MUST NOT invoke demo loader and MUST start completely empty
  const liveDataset = resolveInitialDatasetForMode('live', spyLoadDemo);
  assert.equal(demoLoaderCalls, 0);
  assert.equal(liveDataset.employees.length, 0);
  assert.equal(liveDataset.attendance.length, 0);
  assert.equal(liveDataset.leaveRequests.length, 0);
  assert.equal(liveDataset.notifications.length, 0);
  assert.equal(Object.keys(liveDataset.payrollByTenant).length, 0);

  // Live mode MUST NEVER persist to demo localStorage or execute demo mutations
  assert.equal(shouldPersistDemoStorage('live'), false);
  assert.equal(canRunDemoMutation('live'), false);

  // Demo Preview mode uses dedicated keys, loads seeded dataset, and permits demo persistence/mutations
  assert.notEqual(DEMO_DATA_STORAGE_KEY, DEMO_SESSION_STORAGE_KEY);
  assert.match(DEMO_DATA_STORAGE_KEY, /demo_preview/);
  assert.match(DEMO_SESSION_STORAGE_KEY, /demo_preview/);
  assert.equal(shouldPersistDemoStorage('demo_preview'), true);
  assert.equal(canRunDemoMutation('demo_preview'), true);

  const demoDataset = resolveInitialDatasetForMode('demo_preview', spyLoadDemo);
  assert.equal(demoLoaderCalls, 1);
  assert.ok(demoDataset.employees.length > 0);
  assert.ok(Object.keys(demoDataset.payrollByTenant).length > 0);

  // Explicit empty live dataset helper always produces fresh empty arrays/maps
  const emptyCheck = createEmptyLiveDataset();
  assert.deepEqual(emptyCheck, {
    employees: [],
    attendance: [],
    leaveRequests: [],
    notifications: [],
    payrollByTenant: {},
  });

  // Demo Preview cannot override a real Firebase user with a missing profile
  const missingProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    null,
    SAMPLE_FIREBASE_USER.email
  );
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

test('10. Session restoration loading state and clean sign-out transition', () => {
  const booting = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: false,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(booting.canEnterWorkspace, false);
  assert.equal(booting.liveStatus, 'loading');

  const fetchingProfile = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: null,
    authError: null,
  });
  assert.equal(fetchingProfile.canEnterWorkspace, false);
  assert.equal(fetchingProfile.liveStatus, 'loading');

  const activeProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile(),
    SAMPLE_FIREBASE_USER.email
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

test('11. Email/Password error formatting returns safe, non-enumerating messages', () => {
  const invalidCred = formatAuthError({ code: 'auth/invalid-credential' });
  const wrongPass = formatAuthError({ code: 'auth/wrong-password' });
  const notFound = formatAuthError({ code: 'auth/user-not-found' });
  const invalidEmail = formatAuthError({ code: 'auth/invalid-email' });

  // All credential failures produce the exact same generic message (no email enumeration)
  assert.equal(invalidCred, wrongPass);
  assert.equal(invalidCred, notFound);
  assert.equal(invalidCred, invalidEmail);
  assert.doesNotMatch(invalidCred, /not found|does not exist|unregistered/i);

  assert.match(formatAuthError({ code: 'auth/user-disabled' }), /disabled/i);
  assert.match(formatAuthError({ code: 'auth/network-request-failed' }), /network error/i);
  assert.match(formatAuthError({ code: 'auth/operation-not-allowed' }), /Email\/Password/i);
  assert.match(formatAuthError({ code: 'auth/requires-recent-login' }), /current password/i);
});

test('12. Password reset handling never exposes whether an email address is registered', async () => {
  // Known account succeeds with neutral confirmation
  let sentTo: string | null = null;
  const okRes = await executePasswordReset('  ananya.sharma@meridiancloud.in ', async (email) => {
    sentTo = email;
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.message, PASSWORD_RESET_NEUTRAL_MESSAGE);
  assert.equal(sentTo, 'ananya.sharma@meridiancloud.in');

  // Unknown account (auth/user-not-found) returns the EXACT same neutral confirmation
  const unknownRes = await executePasswordReset('nobody@meridiancloud.in', async () => {
    throw { code: 'auth/user-not-found' };
  });
  assert.equal(unknownRes.ok, true);
  assert.equal(unknownRes.message, PASSWORD_RESET_NEUTRAL_MESSAGE);

  // Invalid email format fails client-side before sending
  let calledOnInvalid = false;
  const badFormat = await executePasswordReset('not-an-email', async () => {
    calledOnInvalid = true;
  });
  assert.equal(badFormat.ok, false);
  assert.equal(calledOnInvalid, false);

  // Genuine network error is reported safely
  const netErr = await executePasswordReset('ananya.sharma@meridiancloud.in', async () => {
    throw { code: 'auth/network-request-failed' };
  });
  assert.equal(netErr.ok, false);
  assert.match(netErr.message, /network error/i);
});

test('13. Unverified email blocks live workspace entry even when Firestore profile is ACTIVE', () => {
  const unverifiedUser: AuthUserSummary = {
    ...SAMPLE_FIREBASE_USER,
    emailVerified: false,
  };
  const activeProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile(),
    SAMPLE_FIREBASE_USER.email
  );
  assert.equal(activeProfile.status, 'ACTIVE');

  const blocked = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: unverifiedUser,
    profileResult: activeProfile,
    authError: null,
  });
  assert.equal(blocked.canEnterWorkspace, false);
  assert.equal(blocked.mode, 'live');
  assert.equal(blocked.liveStatus, 'email_unverified');
  assert.match(blocked.denialTitle ?? '', /Email Verification Required/i);

  // Once emailVerified becomes true, live workspace access is granted
  const verified = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: { ...unverifiedUser, emailVerified: true },
    profileResult: activeProfile,
    authError: null,
  });
  assert.equal(verified.canEnterWorkspace, true);
  assert.equal(verified.liveStatus, 'authenticated_active');
});

test('14. Demo Preview is strictly blocked while authReady is false and only opens when authReady && !firebaseUser', () => {
  // Even if demoPreviewEnabled is true, while authReady is false, app MUST stay in loading state
  const stillBooting = resolveWorkspaceAccess({
    demoPreviewEnabled: true,
    authReady: false,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(stillBooting.canEnterWorkspace, false);
  assert.equal(stillBooting.mode, 'live');
  assert.equal(stillBooting.liveStatus, 'loading');

  // Once authReady is true and firebaseUser is null, Demo Preview is permitted
  const demoAllowed = resolveWorkspaceAccess({
    demoPreviewEnabled: true,
    authReady: true,
    firebaseUser: null,
    profileResult: null,
    authError: null,
  });
  assert.equal(demoAllowed.canEnterWorkspace, true);
  assert.equal(demoAllowed.mode, 'demo_preview');
  assert.equal(demoAllowed.liveStatus, 'unauthenticated');
});

test('15. Session revalidation permits ACTIVE accounts and blocks INACTIVE or SUSPENDED accounts', async () => {
  const activeProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'ACTIVE' }),
    SAMPLE_FIREBASE_USER.email
  );
  const activeOutcome = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => SAMPLE_FIREBASE_USER,
    fetchProfile: async () => activeProfile,
  });
  assert.equal(activeOutcome.ok, true);
  assert.equal(activeOutcome.requiresSignOut, false);
  assert.equal(activeOutcome.authError, null);

  const activeDecision = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: activeOutcome.user,
    profileResult: activeOutcome.profileResult,
    authError: activeOutcome.authError,
  });
  assert.equal(activeDecision.canEnterWorkspace, true);
  assert.equal(activeDecision.liveStatus, 'authenticated_active');

  // Account deactivated while signed in -> blocks Live workspace immediately
  const inactiveProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'INACTIVE' }),
    SAMPLE_FIREBASE_USER.email
  );
  const inactiveOutcome = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => SAMPLE_FIREBASE_USER,
    fetchProfile: async () => inactiveProfile,
  });
  assert.equal(inactiveOutcome.ok, false);
  const inactiveDecision = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: inactiveOutcome.user,
    profileResult: inactiveOutcome.profileResult,
    authError: inactiveOutcome.authError,
  });
  assert.equal(inactiveDecision.canEnterWorkspace, false);
  assert.equal(inactiveDecision.liveStatus, 'access_denied');

  // Account suspended while signed in -> blocks Live workspace immediately
  const suspendedProfile = validateAndResolveUserProfile(
    SAMPLE_FIREBASE_USER.uid,
    makeValidRawProfile({ status: 'SUSPENDED' }),
    SAMPLE_FIREBASE_USER.email
  );
  const suspendedOutcome = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => SAMPLE_FIREBASE_USER,
    fetchProfile: async () => suspendedProfile,
  });
  assert.equal(suspendedOutcome.ok, false);
  const suspendedDecision = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: suspendedOutcome.user,
    profileResult: suspendedOutcome.profileResult,
    authError: suspendedOutcome.authError,
  });
  assert.equal(suspendedDecision.canEnterWorkspace, false);
  assert.equal(suspendedDecision.liveStatus, 'access_denied');
});

test('16. Session revalidation fails closed on Firestore fetch errors and Auth disable/revocation', async () => {
  // Firestore network/rules error fails closed
  const firestoreFailOutcome = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => SAMPLE_FIREBASE_USER,
    fetchProfile: async () => {
      throw new Error('Firestore network timeout');
    },
  });
  assert.equal(firestoreFailOutcome.ok, false);
  assert.equal(firestoreFailOutcome.profileResult, null);
  assert.ok(firestoreFailOutcome.authError);

  const firestoreFailDecision = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: firestoreFailOutcome.user,
    profileResult: firestoreFailOutcome.profileResult,
    authError: firestoreFailOutcome.authError,
  });
  assert.equal(firestoreFailDecision.canEnterWorkspace, false);
  assert.equal(firestoreFailDecision.liveStatus, 'auth_error');

  // Firebase Auth user-disabled error forces sign-out and fails closed
  const disabledAuthOutcome = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => {
      throw { code: 'auth/user-disabled' };
    },
    fetchProfile: async () => {
      throw new Error('should not fetch profile after disabled auth');
    },
  });
  assert.equal(disabledAuthOutcome.ok, false);
  assert.equal(disabledAuthOutcome.requiresSignOut, true);
  assert.equal(disabledAuthOutcome.user, null);
  assert.match(disabledAuthOutcome.authError ?? '', /disabled/i);

  // Generic Auth reload error fails closed
  const reloadNetFail = await runSessionRevalidation({
    currentUser: SAMPLE_FIREBASE_USER,
    reloadAuthUser: async () => {
      throw { code: 'auth/network-request-failed' };
    },
    fetchProfile: async () => {
      throw new Error('should not fetch profile after reload error');
    },
  });
  assert.equal(reloadNetFail.ok, false);
  assert.equal(reloadNetFail.requiresSignOut, false);
  const reloadDecision = resolveWorkspaceAccess({
    demoPreviewEnabled: false,
    authReady: true,
    firebaseUser: reloadNetFail.user,
    profileResult: reloadNetFail.profileResult,
    authError: reloadNetFail.authError,
  });
  assert.equal(reloadDecision.canEnterWorkspace, false);
  assert.equal(reloadDecision.liveStatus, 'auth_error');
});

test('17. Stale session revalidation cannot overwrite a newer user and Demo Preview stays isolated', async () => {
  const coordinator = new ProfileRequestCoordinator();
  const tokenUserA = coordinator.beginRequest(SAMPLE_FIREBASE_USER.uid);

  // Switch active session to User B before User A's revalidation finishes
  const tokenUserB = coordinator.beginRequest(SECOND_FIREBASE_USER.uid);
  assert.equal(coordinator.isCurrent(tokenUserA), false);
  assert.equal(coordinator.isCurrent(tokenUserB), true);

  // Demo Preview remains strictly unavailable whenever a Firebase user is present (even if revalidation fails)
  const deniedWithDemoFlag = resolveWorkspaceAccess({
    demoPreviewEnabled: true,
    authReady: true,
    firebaseUser: SAMPLE_FIREBASE_USER,
    profileResult: null,
    authError: 'Unable to verify your VetanOS account status from Firestore.',
  });
  assert.equal(deniedWithDemoFlag.canEnterWorkspace, false);
  assert.equal(deniedWithDemoFlag.mode, 'live');
  assert.equal(deniedWithDemoFlag.liveStatus, 'auth_error');
});


