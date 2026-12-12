import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ASSIGNABLE_ROLES_BY_CALLER as FN_ASSIGNABLE_ROLES,
  AccountStatusDependencies,
  CallerAuthContext,
  ProvisionEmployeeInput,
  ProvisioningDependencies,
  ProvisioningError,
  RoleCode,
  StoredUserProfileRecord,
  UserAccountStatus,
  executeProvisionEmployeeAccount,
  executeUpdateEmployeeAccountStatus,
  verifyAuthorizedAdminCaller,
} from '../functions/src/provisioningCore';
import {
  ASSIGNABLE_ROLES_BY_CALLER as CLIENT_ASSIGNABLE_ROLES,
  canManageTargetAccount,
  validatePasswordStrength,
} from '../src/services/provisioningPolicy';

function makeCallerProfile(
  role: RoleCode,
  overrides: Partial<StoredUserProfileRecord> = {}
): StoredUserProfileRecord {
  return {
    uid: `uid-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@meridiancloud.in`,
    displayName: `Test ${role}`,
    tenantId: 'meridian-cloud',
    employeeId: 'emp-100',
    role,
    status: 'ACTIVE',
    ...overrides,
  };
}

function makeDeps(options: {
  callerProfile: StoredUserProfileRecord | null;
  createdUid?: string;
  createAuthError?: unknown;
  writeProfileError?: unknown;
  generatedPassword?: string;
}) {
  const createdAuthUsers: Array<{
    email: string;
    password: string;
    displayName: string;
    disabled: boolean;
  }> = [];
  const deletedAuthUids: string[] = [];
  const writtenProfiles: StoredUserProfileRecord[] = [];

  const deps: ProvisioningDependencies = {
    getCallerProfile: async () => options.callerProfile,
    createAuthUser: async (params) => {
      if (options.createAuthError) {
        throw options.createAuthError;
      }
      createdAuthUsers.push(params);
      return { uid: options.createdUid ?? 'uid-new-emp-001' };
    },
    deleteAuthUser: async (uid) => {
      deletedAuthUids.push(uid);
    },
    writeUserProfile: async (profile) => {
      if (options.writeProfileError) {
        throw options.writeProfileError;
      }
      writtenProfiles.push(profile);
    },
    generateInitialPassword: () => options.generatedPassword ?? 'Vetan#9284KxPq',
  };

  return { deps, createdAuthUsers, deletedAuthUids, writtenProfiles };
}

function makeStatusDeps(options: {
  profiles: Record<string, StoredUserProfileRecord>;
  initialAuthDisabled?: Record<string, boolean>;
  getAuthError?: unknown;
  setAuthError?: unknown;
  failRollback?: boolean;
  updateProfileError?: unknown;
}) {
  const authDisabledState: Record<string, boolean> = {
    ...(options.initialAuthDisabled ?? {}),
  };
  const authReadCalls: string[] = [];
  const authUpdateCalls: Array<{ uid: string; disabled: boolean }> = [];
  const firestoreStatusUpdates: Array<{ uid: string; status: UserAccountStatus }> = [];
  const revokedUids: string[] = [];

  const deps: AccountStatusDependencies = {
    getUserProfile: async (uid) => options.profiles[uid] ?? null,
    getAuthUserDisabled: async (uid) => {
      authReadCalls.push(uid);
      if (options.getAuthError) {
        throw options.getAuthError;
      }
      return authDisabledState[uid] ?? false;
    },
    setAuthUserDisabled: async (uid, disabled) => {
      // Simulate failure on the initial Auth write if configured
      if (options.setAuthError && authUpdateCalls.length === 0) {
        throw options.setAuthError;
      }
      // Simulate rollback failure on the second Auth write if configured
      if (options.failRollback && authUpdateCalls.length > 0) {
        throw new Error('Auth rollback failed');
      }
      authUpdateCalls.push({ uid, disabled });
      authDisabledState[uid] = disabled;
    },
    updateUserProfileStatus: async (uid, status) => {
      if (options.updateProfileError) {
        throw options.updateProfileError;
      }
      firestoreStatusUpdates.push({ uid, status });
      if (options.profiles[uid]) {
        options.profiles[uid] = { ...options.profiles[uid], status };
      }
    },
    revokeRefreshTokens: async (uid) => {
      revokedUids.push(uid);
    },
  };

  return {
    deps,
    authDisabledState,
    authReadCalls,
    authUpdateCalls,
    firestoreStatusUpdates,
    revokedUids,
  };
}

const VALID_INPUT: ProvisionEmployeeInput = {
  email: 'Priya.Nair@MeridianCloud.IN',
  displayName: 'Priya Nair',
  employeeId: 'emp-105',
  role: 'EMPLOYEE',
  tenantId: 'meridian-cloud',
  status: 'ACTIVE',
};

// ============================================================================
// PROVISIONING & ROLE MATRIX TESTS
// ============================================================================

test('1. Client and Cloud Function role assignment matrices stay strictly aligned', () => {
  assert.deepEqual(CLIENT_ASSIGNABLE_ROLES, FN_ASSIGNABLE_ROLES);
  assert.deepEqual(FN_ASSIGNABLE_ROLES.HR_ADMIN, [
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ]);
  assert.deepEqual(FN_ASSIGNABLE_ROLES.TENANT_ADMIN, [
    'HR_ADMIN',
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ]);
  assert.equal(FN_ASSIGNABLE_ROLES.SUPER_ADMIN.length, 8);
  assert.equal(FN_ASSIGNABLE_ROLES.TENANT_OWNER.length, 9);
  assert.equal(FN_ASSIGNABLE_ROLES.HR_EXECUTIVE.length, 0);
  assert.equal(FN_ASSIGNABLE_ROLES.EMPLOYEE.length, 0);
});

test('2. Unauthenticated callers and callers with unverified email are rejected', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN');
  const { deps, createdAuthUsers } = makeDeps({ callerProfile: hrProfile });

  await assert.rejects(
    () => executeProvisionEmployeeAccount(null, VALID_INPUT, deps),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'unauthenticated'
  );

  const unverifiedCaller: CallerAuthContext = {
    uid: hrProfile.uid,
    email: hrProfile.email,
    emailVerified: false,
  };
  await assert.rejects(
    () => executeProvisionEmployeeAccount(unverifiedCaller, VALID_INPUT, deps),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  assert.equal(createdAuthUsers.length, 0);
});

test('3. Missing, INACTIVE, SUSPENDED, and non-HR/Admin callers are rejected', async () => {
  const callerAuth: CallerAuthContext = {
    uid: 'uid-caller',
    email: 'caller@meridiancloud.in',
    emailVerified: true,
  };

  // Missing caller profile
  const missing = makeDeps({ callerProfile: null });
  await assert.rejects(
    () => executeProvisionEmployeeAccount(callerAuth, VALID_INPUT, missing.deps),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  // Inactive & Suspended HR_ADMIN
  for (const status of ['INACTIVE', 'SUSPENDED'] as const) {
    const { deps } = makeDeps({
      callerProfile: makeCallerProfile('HR_ADMIN', {
        uid: callerAuth.uid,
        email: callerAuth.email,
        status,
      }),
    });
    await assert.rejects(
      () => executeProvisionEmployeeAccount(callerAuth, VALID_INPUT, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  }

  // Non-provisioning roles
  for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as const) {
    const { deps, createdAuthUsers } = makeDeps({
      callerProfile: makeCallerProfile(role, { uid: callerAuth.uid, email: callerAuth.email }),
    });
    await assert.rejects(
      () => executeProvisionEmployeeAccount(callerAuth, VALID_INPUT, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(createdAuthUsers.length, 0);
  }
});

test('4. Cross-tenant account provisioning is rejected for HR_ADMIN, TENANT_ADMIN, and SUPER_ADMIN', async () => {
  for (const callerRole of ['HR_ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN'] as const) {
    const callerProfile = makeCallerProfile(callerRole, { tenantId: 'meridian-cloud' });
    const callerAuth: CallerAuthContext = {
      uid: callerProfile.uid,
      email: callerProfile.email,
      emailVerified: true,
    };
    const { deps, createdAuthUsers, writtenProfiles } = makeDeps({ callerProfile });

    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(
          callerAuth,
          { ...VALID_INPUT, tenantId: 'apex-fintech' },
          deps
        ),
      (err: unknown) =>
        err instanceof ProvisioningError &&
        err.code === 'permission-denied' &&
        /cross-tenant/i.test(err.message)
    );

    assert.equal(createdAuthUsers.length, 0);
    assert.equal(writtenProfiles.length, 0);
  }
});

test('5. Role escalation is blocked strictly for HR_ADMIN and TENANT_ADMIN', async () => {
  // HR_ADMIN cannot assign HR_ADMIN, TENANT_ADMIN, or SUPER_ADMIN
  const hrProfile = makeCallerProfile('HR_ADMIN');
  const hrAuth: CallerAuthContext = {
    uid: hrProfile.uid,
    email: hrProfile.email,
    emailVerified: true,
  };
  for (const forbiddenRole of ['HR_ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN'] as const) {
    const { deps, createdAuthUsers } = makeDeps({ callerProfile: hrProfile });
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(hrAuth, { ...VALID_INPUT, role: forbiddenRole }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(createdAuthUsers.length, 0);
  }

  // TENANT_ADMIN can assign HR_ADMIN, but cannot assign TENANT_ADMIN or SUPER_ADMIN
  const tAdminProfile = makeCallerProfile('TENANT_ADMIN');
  const tAdminAuth: CallerAuthContext = {
    uid: tAdminProfile.uid,
    email: tAdminProfile.email,
    emailVerified: true,
  };
  const allowedHr = makeDeps({ callerProfile: tAdminProfile, createdUid: 'uid-new-hr' });
  const createdHr = await executeProvisionEmployeeAccount(
    tAdminAuth,
    { ...VALID_INPUT, role: 'HR_ADMIN' },
    allowedHr.deps
  );
  assert.equal(createdHr.role, 'HR_ADMIN');
  assert.equal(createdHr.tenantId, 'meridian-cloud');

  for (const forbiddenRole of ['TENANT_ADMIN', 'SUPER_ADMIN'] as const) {
    const { deps, createdAuthUsers } = makeDeps({ callerProfile: tAdminProfile });
    await assert.rejects(
      () =>
        executeProvisionEmployeeAccount(tAdminAuth, { ...VALID_INPUT, role: forbiddenRole }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(createdAuthUsers.length, 0);
  }

  // SUPER_ADMIN can assign SUPER_ADMIN within own tenant
  const superProfile = makeCallerProfile('SUPER_ADMIN');
  const superAuth: CallerAuthContext = {
    uid: superProfile.uid,
    email: superProfile.email,
    emailVerified: true,
  };
  const allowedSuper = makeDeps({ callerProfile: superProfile, createdUid: 'uid-new-super' });
  const createdSuper = await executeProvisionEmployeeAccount(
    superAuth,
    { ...VALID_INPUT, role: 'SUPER_ADMIN' },
    allowedSuper.deps
  );
  assert.equal(createdSuper.role, 'SUPER_ADMIN');
  assert.equal(createdSuper.tenantId, 'meridian-cloud');
});

test('6. Successful provisioning normalizes email, never persists passwords to Firestore, and supports custom/generated passwords', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN');
  const hrAuth: CallerAuthContext = {
    uid: hrProfile.uid,
    email: hrProfile.email,
    emailVerified: true,
  };

  // Auto-generated password flow
  const autoRun = makeDeps({
    callerProfile: hrProfile,
    createdUid: 'uid-priya-auto',
    generatedPassword: 'Vetan!8372AbCd',
  });
  const autoRes = await executeProvisionEmployeeAccount(hrAuth, VALID_INPUT, autoRun.deps);

  assert.equal(autoRes.uid, 'uid-priya-auto');
  assert.equal(autoRes.email, 'priya.nair@meridiancloud.in');
  assert.equal(autoRes.initialPassword, 'Vetan!8372AbCd');
  assert.equal(autoRes.passwordGenerated, true);
  assert.equal(autoRun.createdAuthUsers.length, 1);
  assert.equal(autoRun.createdAuthUsers[0].password, 'Vetan!8372AbCd');
  assert.equal(autoRun.writtenProfiles.length, 1);

  // Verify Firestore profile NEVER contains any password key or value
  const storedJson = JSON.stringify(autoRun.writtenProfiles[0]);
  assert.equal(storedJson.includes('Vetan!8372AbCd'), false);
  assert.equal('password' in autoRun.writtenProfiles[0], false);
  assert.equal('initialPassword' in autoRun.writtenProfiles[0], false);

  // Custom password flow
  const customRun = makeDeps({
    callerProfile: hrProfile,
    createdUid: 'uid-priya-custom',
  });
  const customRes = await executeProvisionEmployeeAccount(
    hrAuth,
    { ...VALID_INPUT, initialPassword: 'CustomPass2026!', status: 'INACTIVE' },
    customRun.deps
  );
  assert.equal(customRes.initialPassword, 'CustomPass2026!');
  assert.equal(customRes.passwordGenerated, false);
  assert.equal(customRes.status, 'INACTIVE');
  assert.equal(customRun.createdAuthUsers[0].disabled, true);
  assert.equal(JSON.stringify(customRun.writtenProfiles[0]).includes('CustomPass2026!'), false);

  // Weak custom password rejected
  const weakRun = makeDeps({ callerProfile: hrProfile });
  await assert.rejects(
    () =>
      executeProvisionEmployeeAccount(
        hrAuth,
        { ...VALID_INPUT, initialPassword: 'weak' },
        weakRun.deps
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
  );
  assert.ok(validatePasswordStrength('short1') !== null);
  assert.equal(validatePasswordStrength('VetanOS2026'), null);
});

test('7. Failed Firestore profile write automatically deletes (rolls back) the newly created Firebase Auth user', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN');
  const hrAuth: CallerAuthContext = {
    uid: hrProfile.uid,
    email: hrProfile.email,
    emailVerified: true,
  };
  const { deps, createdAuthUsers, deletedAuthUids, writtenProfiles } = makeDeps({
    callerProfile: hrProfile,
    createdUid: 'uid-orphan-candidate',
    writeProfileError: new Error('Firestore write failed'),
  });

  await assert.rejects(
    () => executeProvisionEmployeeAccount(hrAuth, VALID_INPUT, deps),
    (err: unknown) =>
      err instanceof ProvisioningError &&
      err.code === 'internal' &&
      /rolled back/i.test(err.message)
  );

  assert.equal(createdAuthUsers.length, 1);
  assert.equal(writtenProfiles.length, 0);
  assert.deepEqual(deletedAuthUids, ['uid-orphan-candidate']);
});

test('8. Duplicate Auth email returns already-exists without creating a profile or triggering rollback', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN');
  const hrAuth: CallerAuthContext = {
    uid: hrProfile.uid,
    email: hrProfile.email,
    emailVerified: true,
  };
  const { deps, deletedAuthUids, writtenProfiles } = makeDeps({
    callerProfile: hrProfile,
    createAuthError: { code: 'auth/email-already-exists' },
  });

  await assert.rejects(
    () => executeProvisionEmployeeAccount(hrAuth, VALID_INPUT, deps),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'already-exists'
  );
  assert.equal(writtenProfiles.length, 0);
  assert.equal(deletedAuthUids.length, 0);
});

test('9. Account management policy blocks self-deactivation, cross-tenant management, and peer/higher-role management', () => {
  assert.equal(
    canManageTargetAccount({
      callerUid: 'u-hr',
      callerTenantId: 'meridian-cloud',
      callerRole: 'HR_ADMIN',
      targetUid: 'u-emp',
      targetTenantId: 'meridian-cloud',
      targetRole: 'EMPLOYEE',
    }),
    true
  );

  for (const targetRole of ['HR_ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN'] as const) {
    assert.equal(
      canManageTargetAccount({
        callerUid: 'u-hr',
        callerTenantId: 'meridian-cloud',
        callerRole: 'HR_ADMIN',
        targetUid: 'u-other',
        targetTenantId: 'meridian-cloud',
        targetRole,
      }),
      false
    );
  }

  assert.equal(
    canManageTargetAccount({
      callerUid: 'u-super',
      callerTenantId: 'meridian-cloud',
      callerRole: 'SUPER_ADMIN',
      targetUid: 'u-super',
      targetTenantId: 'meridian-cloud',
      targetRole: 'SUPER_ADMIN',
    }),
    false
  );
  assert.equal(
    canManageTargetAccount({
      callerUid: 'u-super',
      callerTenantId: 'meridian-cloud',
      callerRole: 'SUPER_ADMIN',
      targetUid: 'u-apex-emp',
      targetTenantId: 'apex-fintech',
      targetRole: 'EMPLOYEE',
    }),
    false
  );
});

// ============================================================================
// OBJECTIVE C — SERVER-SIDE ADMINISTRATOR IDENTITY VALIDATION TESTS
// ============================================================================

test('10. Server identity validation accepts matching UID & normalized case-insensitive email', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN', {
    uid: 'uid-hr-exact',
    email: '  Ananya.Sharma@MeridianCloud.IN ',
  });

  const verified = await verifyAuthorizedAdminCaller(
    {
      uid: 'uid-hr-exact',
      email: 'ananya.sharma@meridiancloud.in',
      emailVerified: true,
    },
    async () => hrProfile
  );
  assert.equal(verified.uid, 'uid-hr-exact');
  assert.equal(verified.email, 'ananya.sharma@meridiancloud.in');
  assert.equal(verified.tenantId, 'meridian-cloud');
});

test('11. Server identity validation rejects UID mismatch, email mismatch, missing email, invalid role, unverified, and inactive callers', async () => {
  const hrProfile = makeCallerProfile('HR_ADMIN', {
    uid: 'uid-hr-1',
    email: 'hr@meridiancloud.in',
  });

  // UID mismatch between token and stored profile
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: 'hr@meridiancloud.in', emailVerified: true },
        async () => ({ ...hrProfile, uid: 'uid-different' })
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  // Email mismatch between token and stored profile
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: 'other@meridiancloud.in', emailVerified: true },
        async () => hrProfile
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  // Missing token email
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: undefined, emailVerified: true },
        async () => hrProfile
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'failed-precondition'
  );

  // Unverified caller
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: 'hr@meridiancloud.in', emailVerified: false },
        async () => hrProfile
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  // Inactive caller
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: 'hr@meridiancloud.in', emailVerified: true },
        async () => ({ ...hrProfile, status: 'INACTIVE' })
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );

  // Invalid role on stored profile
  await assert.rejects(
    () =>
      verifyAuthorizedAdminCaller(
        { uid: 'uid-hr-1', email: 'hr@meridiancloud.in', emailVerified: true },
        async () => ({ ...hrProfile, role: 'ROOT_OWNER' as RoleCode })
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
  );
});

// ============================================================================
// OBJECTIVE B — TRUSTED ACCOUNT STATUS SYNCHRONIZATION TESTS
// ============================================================================

test('12. Authorized HR activates INACTIVE account: enables Firebase Auth and sets Firestore status to ACTIVE', async () => {
  const hr = makeCallerProfile('HR_ADMIN');
  const emp = makeCallerProfile('EMPLOYEE', {
    uid: 'uid-emp-1',
    email: 'vikram@meridiancloud.in',
    displayName: 'Vikram Iyer',
    status: 'INACTIVE',
  });
  const { deps, authDisabledState, firestoreStatusUpdates, revokedUids } = makeStatusDeps({
    profiles: { [hr.uid]: hr, [emp.uid]: emp },
    initialAuthDisabled: { [emp.uid]: true },
  });

  const res = await executeUpdateEmployeeAccountStatus(
    { uid: hr.uid, email: hr.email, emailVerified: true },
    { targetUid: emp.uid, nextStatus: 'ACTIVE' },
    deps
  );

  assert.equal(res.status, 'ACTIVE');
  assert.equal(res.previousStatus, 'INACTIVE');
  assert.equal(res.authDisabled, false);
  assert.equal(authDisabledState[emp.uid], false);
  assert.deepEqual(firestoreStatusUpdates, [{ uid: emp.uid, status: 'ACTIVE' }]);
  assert.equal(revokedUids.length, 0);
  // Safe response must never contain credential fields
  assert.equal('password' in res, false);
  assert.equal('initialPassword' in res, false);
});

test('13. Authorized HR deactivates ACTIVE account: disables Firebase Auth, revokes refresh tokens, and sets Firestore INACTIVE', async () => {
  const hr = makeCallerProfile('HR_ADMIN');
  const emp = makeCallerProfile('EMPLOYEE', {
    uid: 'uid-emp-2',
    email: 'divya@meridiancloud.in',
    displayName: 'Divya Menon',
    status: 'ACTIVE',
  });
  const { deps, authDisabledState, firestoreStatusUpdates, revokedUids } = makeStatusDeps({
    profiles: { [hr.uid]: hr, [emp.uid]: emp },
    initialAuthDisabled: { [emp.uid]: false },
  });

  const res = await executeUpdateEmployeeAccountStatus(
    { uid: hr.uid, email: hr.email, emailVerified: true },
    { targetUid: emp.uid, nextStatus: 'INACTIVE' },
    deps
  );

  assert.equal(res.status, 'INACTIVE');
  assert.equal(res.previousStatus, 'ACTIVE');
  assert.equal(res.authDisabled, true);
  assert.equal(authDisabledState[emp.uid], true);
  assert.deepEqual(firestoreStatusUpdates, [{ uid: emp.uid, status: 'INACTIVE' }]);
  assert.deepEqual(revokedUids, [emp.uid]);
});

test('14. Suspending an account preserves SUSPENDED in Firestore while disabling Firebase Authentication', async () => {
  const tAdmin = makeCallerProfile('TENANT_ADMIN');
  const hr = makeCallerProfile('HR_ADMIN', {
    uid: 'uid-hr-target',
    email: 'meera@meridiancloud.in',
    displayName: 'Meera Nair',
    status: 'ACTIVE',
  });
  const { deps, authDisabledState, firestoreStatusUpdates, revokedUids } = makeStatusDeps({
    profiles: { [tAdmin.uid]: tAdmin, [hr.uid]: hr },
    initialAuthDisabled: { [hr.uid]: false },
  });

  const res = await executeUpdateEmployeeAccountStatus(
    { uid: tAdmin.uid, email: tAdmin.email, emailVerified: true },
    { targetUid: hr.uid, nextStatus: 'SUSPENDED' },
    deps
  );

  assert.equal(res.status, 'SUSPENDED');
  assert.equal(res.authDisabled, true);
  assert.equal(authDisabledState[hr.uid], true);
  assert.deepEqual(firestoreStatusUpdates, [{ uid: hr.uid, status: 'SUSPENDED' }]);
  assert.deepEqual(revokedUids, [hr.uid]);
});

test('15. Account status rejects unauthorized roles, cross-tenant targets, self-deactivation, and peer/higher-role targets', async () => {
  const superAdmin = makeCallerProfile('SUPER_ADMIN');
  const tenantAdmin = makeCallerProfile('TENANT_ADMIN');
  const hr1 = makeCallerProfile('HR_ADMIN', { uid: 'uid-hr-1', email: 'hr1@meridiancloud.in' });
  const hr2 = makeCallerProfile('HR_ADMIN', { uid: 'uid-hr-2', email: 'hr2@meridiancloud.in' });
  const manager = makeCallerProfile('MANAGER');
  const emp = makeCallerProfile('EMPLOYEE', { uid: 'uid-emp-m', email: 'emp@meridiancloud.in' });
  const apexEmp = makeCallerProfile('EMPLOYEE', {
    uid: 'uid-emp-apex',
    email: 'emp@apexfintech.in',
    tenantId: 'apex-fintech',
  });

  const allProfiles: Record<string, StoredUserProfileRecord> = {
    [superAdmin.uid]: superAdmin,
    [tenantAdmin.uid]: tenantAdmin,
    [hr1.uid]: hr1,
    [hr2.uid]: hr2,
    [manager.uid]: manager,
    [emp.uid]: emp,
    [apexEmp.uid]: apexEmp,
  };

  // Unauthorized role (MANAGER) cannot change EMPLOYEE status
  {
    const { deps, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
      profiles: { ...allProfiles },
    });
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: manager.uid, email: manager.email, emailVerified: true },
          { targetUid: emp.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(authUpdateCalls.length, 0);
    assert.equal(firestoreStatusUpdates.length, 0);
  }

  // Cross-tenant modification rejected even for SUPER_ADMIN
  {
    const { deps, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
      profiles: { ...allProfiles },
    });
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
          { targetUid: apexEmp.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(authUpdateCalls.length, 0);
    assert.equal(firestoreStatusUpdates.length, 0);
  }

  // Self-deactivation rejected
  {
    const { deps, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
      profiles: { ...allProfiles },
    });
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
          { targetUid: superAdmin.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(authUpdateCalls.length, 0);
    assert.equal(firestoreStatusUpdates.length, 0);
  }

  // Peer / higher-role restrictions: HR_ADMIN cannot modify peer HR_ADMIN, TENANT_ADMIN, or SUPER_ADMIN
  for (const target of [hr2, tenantAdmin, superAdmin]) {
    const { deps, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
      profiles: { ...allProfiles },
    });
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: hr1.uid, email: hr1.email, emailVerified: true },
          { targetUid: target.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(authUpdateCalls.length, 0);
    assert.equal(firestoreStatusUpdates.length, 0);
  }

  // TENANT_ADMIN cannot modify SUPER_ADMIN
  {
    const { deps, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
      profiles: { ...allProfiles },
    });
    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: tenantAdmin.uid, email: tenantAdmin.email, emailVerified: true },
          { targetUid: superAdmin.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
    assert.equal(authUpdateCalls.length, 0);
    assert.equal(firestoreStatusUpdates.length, 0);
  }
});

test('16. Firebase Auth update failure aborts cleanly without touching Firestore', async () => {
  const hr = makeCallerProfile('HR_ADMIN');
  const emp = makeCallerProfile('EMPLOYEE', { uid: 'uid-emp-authfail', status: 'ACTIVE' });
  const { deps, authDisabledState, firestoreStatusUpdates } = makeStatusDeps({
    profiles: { [hr.uid]: hr, [emp.uid]: emp },
    initialAuthDisabled: { [emp.uid]: false },
    setAuthError: new Error('Auth service unavailable'),
  });

  await assert.rejects(
    () =>
      executeUpdateEmployeeAccountStatus(
        { uid: hr.uid, email: hr.email, emailVerified: true },
        { targetUid: emp.uid, nextStatus: 'INACTIVE' },
        deps
      ),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'internal'
  );

  assert.equal(authDisabledState[emp.uid], false);
  assert.equal(firestoreStatusUpdates.length, 0);
});

test('17. Firestore update failure rolls back Firebase Auth disabled state and never reports success', async () => {
  const hr = makeCallerProfile('HR_ADMIN');
  const emp = makeCallerProfile('EMPLOYEE', { uid: 'uid-emp-rollback', status: 'ACTIVE' });
  const { deps, authDisabledState, authUpdateCalls, firestoreStatusUpdates } = makeStatusDeps({
    profiles: { [hr.uid]: hr, [emp.uid]: emp },
    initialAuthDisabled: { [emp.uid]: false },
    updateProfileError: new Error('Firestore write failed'),
  });

  await assert.rejects(
    () =>
      executeUpdateEmployeeAccountStatus(
        { uid: hr.uid, email: hr.email, emailVerified: true },
        { targetUid: emp.uid, nextStatus: 'INACTIVE' },
        deps
      ),
    (err: unknown) =>
      err instanceof ProvisioningError &&
      err.code === 'internal' &&
      /rolled back/i.test(err.message)
  );

  // First call disabled Auth (true), second call compensated back to original (false)
  assert.deepEqual(authUpdateCalls, [
    { uid: emp.uid, disabled: true },
    { uid: emp.uid, disabled: false },
  ]);
  assert.equal(authDisabledState[emp.uid], false);
  assert.equal(firestoreStatusUpdates.length, 0);

  // Even when compensation itself fails, error surfaces clearly and never reports success
  const failedCompensation = makeStatusDeps({
    profiles: { [hr.uid]: hr, [emp.uid]: emp },
    initialAuthDisabled: { [emp.uid]: false },
    updateProfileError: new Error('Firestore write failed'),
    failRollback: true,
  });

  await assert.rejects(
    () =>
      executeUpdateEmployeeAccountStatus(
        { uid: hr.uid, email: hr.email, emailVerified: true },
        { targetUid: emp.uid, nextStatus: 'INACTIVE' },
        failedCompensation.deps
      ),
    (err: unknown) =>
      err instanceof ProvisioningError &&
      err.code === 'internal' &&
      /reconcile/i.test(err.message)
  );
});

test('18. Unsupported, missing, or malformed existing target status is rejected with failed-precondition before any Auth, Firestore, or token revocation call', async () => {
  const hr = makeCallerProfile('HR_ADMIN');

  const invalidCases: Array<{ label: string; status: unknown }> = [
    { label: 'unsupported string', status: 'DELETED' },
    { label: 'unsupported legacy string', status: 'PENDING_ACTIVATION' },
    { label: 'missing status (undefined)', status: undefined },
    { label: 'empty string status', status: '' },
    { label: 'malformed lowercase status', status: 'active' },
    { label: 'malformed null status', status: null },
    { label: 'malformed numeric status', status: 1 },
  ];

  for (const testCase of invalidCases) {
    const malformedEmp = makeCallerProfile('EMPLOYEE', {
      uid: 'uid-emp-bad-status',
      email: 'badstatus@meridiancloud.in',
      status: testCase.status as UserAccountStatus,
    });
    const { deps, authReadCalls, authUpdateCalls, firestoreStatusUpdates, revokedUids } =
      makeStatusDeps({
        profiles: { [hr.uid]: hr, [malformedEmp.uid]: malformedEmp },
      });

    await assert.rejects(
      () =>
        executeUpdateEmployeeAccountStatus(
          { uid: hr.uid, email: hr.email, emailVerified: true },
          { targetUid: malformedEmp.uid, nextStatus: 'INACTIVE' },
          deps
        ),
      (err: unknown) =>
        err instanceof ProvisioningError &&
        err.code === 'failed-precondition' &&
        /existing account status/i.test(err.message),
      `Expected failed-precondition for ${testCase.label}`
    );

    assert.equal(authReadCalls.length, 0, `Auth should not be read for ${testCase.label}`);
    assert.equal(authUpdateCalls.length, 0, `Auth should not be updated for ${testCase.label}`);
    assert.equal(
      firestoreStatusUpdates.length,
      0,
      `Firestore should not be updated for ${testCase.label}`
    );
    assert.equal(revokedUids.length, 0, `Tokens should not be revoked for ${testCase.label}`);
  }
});
