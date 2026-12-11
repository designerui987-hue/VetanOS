import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ASSIGNABLE_ROLES_BY_CALLER as FN_ASSIGNABLE_ROLES,
  CallerAuthContext,
  ProvisionEmployeeInput,
  ProvisioningDependencies,
  ProvisioningError,
  RoleCode,
  StoredUserProfileRecord,
  executeProvisionEmployeeAccount,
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

const VALID_INPUT: ProvisionEmployeeInput = {
  email: 'Priya.Nair@MeridianCloud.IN',
  displayName: 'Priya Nair',
  employeeId: 'emp-105',
  role: 'EMPLOYEE',
  tenantId: 'meridian-cloud',
  status: 'ACTIVE',
};

test('1. Client and Cloud Function role assignment matrices stay strictly aligned', () => {
  assert.deepEqual(CLIENT_ASSIGNABLE_ROLES, FN_ASSIGNABLE_ROLES);
  assert.deepEqual(FN_ASSIGNABLE_ROLES.HR_ADMIN, [
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ]);
  assert.deepEqual(FN_ASSIGNABLE_ROLES.TENANT_ADMIN, [
    'HR_ADMIN',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE',
  ]);
  assert.equal(FN_ASSIGNABLE_ROLES.SUPER_ADMIN.length, 7);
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
      callerProfile: makeCallerProfile('HR_ADMIN', { uid: callerAuth.uid, status }),
    });
    await assert.rejects(
      () => executeProvisionEmployeeAccount(callerAuth, VALID_INPUT, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  }

  // Non-provisioning roles
  for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as const) {
    const { deps, createdAuthUsers } = makeDeps({
      callerProfile: makeCallerProfile(role, { uid: callerAuth.uid }),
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
  // HR_ADMIN can manage EMPLOYEE in same tenant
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

  // HR_ADMIN cannot manage another HR_ADMIN, TENANT_ADMIN, or SUPER_ADMIN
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

  // SUPER_ADMIN cannot deactivate self or manage another tenant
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
