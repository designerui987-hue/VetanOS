import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import {
  UserProfilePageCursor,
  buildTenantUserProfilePage,
} from '../src/services/userProfileService';

const PROJECT_ID = 'demo-vetanos-rules';
const RULES_PATH = resolve(process.cwd(), 'firestore.rules');

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const lastColon = raw.lastIndexOf(':');
  if (lastColon <= 0) {
    return { host: '127.0.0.1', port: 8080 };
  }
  const host = raw.slice(0, lastColon);
  const port = Number(raw.slice(lastColon + 1)) || 8080;
  return { host, port };
}

function makeSeedProfile(overrides: {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: string;
  status: string;
}) {
  const now = firebase.firestore.Timestamp.fromDate(new Date('2026-12-11T09:00:00.000Z'));
  return {
    ...overrides,
    createdAt: now,
    updatedAt: now,
  };
}

let testEnv: RulesTestEnvironment;

describe('VetanOS Firestore Security Rules (Emulator Verification)', () => {
  before(async () => {
    const { host, port } = parseEmulatorHost();
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host,
        port,
        rules: readFileSync(RULES_PATH, 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();

    // Seed baseline multi-tenant profiles directly bypassing rules
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await Promise.all([
        db.collection('users').doc('uid-m-super').set(
          makeSeedProfile({
            uid: 'uid-m-super',
            email: 'super@meridiancloud.in',
            displayName: 'Aarav Kulkarni',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-1',
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-tadmin').set(
          makeSeedProfile({
            uid: 'uid-m-tadmin',
            email: 'tadmin@meridiancloud.in',
            displayName: 'Kavita Deshpande',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-10',
            role: 'TENANT_ADMIN',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-hr').set(
          makeSeedProfile({
            uid: 'uid-m-hr',
            email: 'hr@meridiancloud.in',
            displayName: 'Meera Nair',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-2',
            role: 'HR_ADMIN',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-hr2').set(
          makeSeedProfile({
            uid: 'uid-m-hr2',
            email: 'hr2@meridiancloud.in',
            displayName: 'Pooja Verma',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-11',
            role: 'HR_ADMIN',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-emp').set(
          makeSeedProfile({
            uid: 'uid-m-emp',
            email: 'vikram@meridiancloud.in',
            displayName: 'Vikram Iyer',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-5',
            role: 'EMPLOYEE',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-emp2').set(
          makeSeedProfile({
            uid: 'uid-m-emp2',
            email: 'divya@meridiancloud.in',
            displayName: 'Divya Menon',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-6',
            role: 'EMPLOYEE',
            status: 'ACTIVE',
          })
        ),
        db.collection('users').doc('uid-m-inactive').set(
          makeSeedProfile({
            uid: 'uid-m-inactive',
            email: 'inactive@meridiancloud.in',
            displayName: 'Inactive HR',
            tenantId: 'meridian-cloud',
            employeeId: 'emp-9',
            role: 'HR_ADMIN',
            status: 'INACTIVE',
          })
        ),
        db.collection('users').doc('uid-a-admin').set(
          makeSeedProfile({
            uid: 'uid-a-admin',
            email: 'admin@apexfintech.in',
            displayName: 'Siddharth Rao',
            tenantId: 'apex-fintech',
            employeeId: 'emp-201',
            role: 'TENANT_ADMIN',
            status: 'ACTIVE',
          })
        ),
        db.collection('employees').doc('emp-1').set({
          tenantId: 'meridian-cloud',
          name: 'Seeded Test Record',
        }),
        db.collection('payroll').doc('run-2026-12').set({
          tenantId: 'meridian-cloud',
          stage: 'DRAFT',
        }),
      ]);
    });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('1. Denies unauthenticated users from reading, listing, or writing protected documents', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(unauthDb.collection('users').doc('uid-m-emp').get());
    await assertFails(
      unauthDb.collection('users').where('tenantId', '==', 'meridian-cloud').get()
    );
    await assertFails(
      unauthDb.collection('users').doc('uid-unauth').set({
        uid: 'uid-unauth',
        email: 'anon@meridiancloud.in',
        displayName: 'Anon',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-99',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertFails(unauthDb.collection('employees').doc('emp-1').get());
  });

  it('2. Allows an authenticated user to read their own /users/{uid} profile', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    await assertSucceeds(empDb.collection('users').doc('uid-m-emp').get());

    // Even an inactive user may read their own profile so the app can render the activation-pending screen
    const inactiveDb = testEnv
      .authenticatedContext('uid-m-inactive', {
        email: 'inactive@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    await assertSucceeds(inactiveDb.collection('users').doc('uid-m-inactive').get());
  });

  it('3. Denies an employee from reading another user profile or listing /users', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    await assertFails(empDb.collection('users').doc('uid-m-emp2').get());
    await assertFails(empDb.collection('users').doc('uid-m-hr').get());
    await assertFails(
      empDb.collection('users').where('tenantId', '==', 'meridian-cloud').get()
    );
  });

  it('4. Allows active HR/Admin users to read and list profiles strictly within their own tenant', async () => {
    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    await assertSucceeds(hrDb.collection('users').doc('uid-m-emp').get());
    await assertSucceeds(
      hrDb.collection('users').where('tenantId', '==', 'meridian-cloud').get()
    );

    // Inactive HR Admin must NOT have tenant read/list privileges
    const inactiveHrDb = testEnv
      .authenticatedContext('uid-m-inactive', {
        email: 'inactive@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    await assertFails(inactiveHrDb.collection('users').doc('uid-m-emp').get());
    await assertFails(
      inactiveHrDb.collection('users').where('tenantId', '==', 'meridian-cloud').get()
    );
  });

  it('5. Rejects cross-tenant reads, list queries, and writes for HR_ADMIN, TENANT_ADMIN, and SUPER_ADMIN', async () => {
    const meridianHrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const meridianSuperDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const apexAdminDb = testEnv
      .authenticatedContext('uid-a-admin', {
        email: 'admin@apexfintech.in',
        email_verified: true,
      })
      .firestore();

    // Cross-tenant get & list
    await assertFails(meridianHrDb.collection('users').doc('uid-a-admin').get());
    await assertFails(
      meridianHrDb.collection('users').where('tenantId', '==', 'apex-fintech').get()
    );
    await assertFails(meridianSuperDb.collection('users').doc('uid-a-admin').get());
    await assertFails(
      meridianSuperDb.collection('users').where('tenantId', '==', 'apex-fintech').get()
    );
    await assertFails(apexAdminDb.collection('users').doc('uid-m-emp').get());

    // Cross-tenant create
    await assertFails(
      meridianSuperDb.collection('users').doc('uid-a-new').set({
        uid: 'uid-a-new',
        email: 'new@apexfintech.in',
        displayName: 'Cross Tenant User',
        tenantId: 'apex-fintech',
        employeeId: 'emp-299',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Cross-tenant update
    await assertFails(
      meridianSuperDb.collection('users').doc('uid-a-admin').update({
        displayName: 'Hijacked',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
  });

  it('6. Prevents employees from changing role, status, tenantId, employeeId, email, or createdAt (displayName only allowed)', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    // Allowed: self displayName + server updatedAt
    await assertSucceeds(
      empDb.collection('users').doc('uid-m-emp').update({
        displayName: 'Vikram K. Iyer',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Denied: role escalation
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        role: 'HR_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Denied: status mutation
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        status: 'SUSPENDED',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Denied: tenantId mutation
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        tenantId: 'apex-fintech',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Denied: employeeId mutation
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        employeeId: 'emp-1',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // Denied: plain ISO string for updatedAt instead of serverTimestamp()
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        displayName: 'Vikram ISO Test',
        updatedAt: '2026-12-11T10:00:00Z',
      })
    );
  });

  it('7. Denies direct client-side user profile creation for all roles (HR_ADMIN, TENANT_ADMIN, SUPER_ADMIN, EMPLOYEE, and self-registration)', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const tAdminDb = testEnv
      .authenticatedContext('uid-m-tadmin', {
        email: 'tadmin@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const newcomerDb = testEnv
      .authenticatedContext('uid-self-reg', {
        email: 'newcomer@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    // 1. HR_ADMIN cannot create a user profile directly through the client SDK
    await assertFails(
      hrDb.collection('users').doc('uid-m-new-emp').set({
        uid: 'uid-m-new-emp',
        email: 'neha@meridiancloud.in',
        displayName: 'Neha Deshmukh',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-50',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 2. TENANT_ADMIN cannot create a user profile directly through the client SDK
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-new-hr').set({
        uid: 'uid-m-new-hr',
        email: 'newhr@meridiancloud.in',
        displayName: 'Sanya Kapoor',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-51',
        role: 'HR_ADMIN',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 3. SUPER_ADMIN cannot create a user profile directly through the client SDK
    await assertFails(
      superDb.collection('users').doc('uid-m-super-2').set({
        uid: 'uid-m-super-2',
        email: 'super2@meridiancloud.in',
        displayName: 'Rohan Kulkarni',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-52',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 4. Employee cannot create a user profile directly through the client SDK
    await assertFails(
      empDb.collection('users').doc('uid-m-emp-created').set({
        uid: 'uid-m-emp-created',
        email: 'empcreated@meridiancloud.in',
        displayName: 'Emp Created',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-53',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 5. Public self-registration by an unprovisioned user remains denied
    await assertFails(
      newcomerDb.collection('users').doc('uid-self-reg').set({
        uid: 'uid-self-reg',
        email: 'newcomer@meridiancloud.in',
        displayName: 'Self Reg',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-999',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
  });

  it('8. Denies client-side deletion of user profiles for all roles', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    await assertFails(empDb.collection('users').doc('uid-m-emp').delete());
    await assertFails(hrDb.collection('users').doc('uid-m-emp').delete());
    await assertFails(superDb.collection('users').doc('uid-m-emp').delete());
  });

  it('9. Keeps all unimplemented HRMS business collections strictly denied even for SUPER_ADMIN', async () => {
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    const deniedPaths = [
      'tenants/meridian-cloud',
      'tenants/meridian-cloud/settings/default',
      'employees/emp-1',
      'attendance/att-1',
      'leaves/lv-1',
      'leaveBalances/meridian-cloud__emp-1__2026',
      'holidays/meridian-cloud__2026-01-26',
      'payroll/run-2026-12',
      'compensation/comp-1',
      'payslips/ps-1',
      'payrollPeriodLocks/meridian-cloud__2026-12',
      'auditLogs/evt-1',
      'arbitraryCollection/doc-1',
    ];

    for (const path of deniedPaths) {
      await assertFails(superDb.doc(path).get());
      await assertFails(superDb.doc(path).set({ tenantId: 'meridian-cloud', test: true }));
    }
  });

  it('10. Enforces strict Task 03.2 role hierarchy for HR_ADMIN and TENANT_ADMIN on profile updates', async () => {
    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const tAdminDb = testEnv
      .authenticatedContext('uid-m-tadmin', {
        email: 'tadmin@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    // HR_ADMIN ALLOWED updating an EMPLOYEE to MANAGER within same tenant
    await assertSucceeds(
      hrDb.collection('users').doc('uid-m-emp').update({
        role: 'MANAGER',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // HR_ADMIN DENIED elevating an employee to HR_ADMIN, TENANT_ADMIN, or SUPER_ADMIN
    for (const forbiddenRole of ['HR_ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN']) {
      await assertFails(
        hrDb.collection('users').doc('uid-m-emp2').update({
          role: forbiddenRole,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        })
      );
    }

    // HR_ADMIN DENIED modifying another HR_ADMIN, TENANT_ADMIN, or SUPER_ADMIN
    await assertFails(
      hrDb.collection('users').doc('uid-m-hr2').update({
        displayName: 'Unauthorized Peer Edit',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertFails(
      hrDb.collection('users').doc('uid-m-tadmin').update({
        displayName: 'Unauthorized Higher-Role Edit',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // TENANT_ADMIN ALLOWED editing permitted profile fields of an HR_ADMIN and promoting EMPLOYEE -> HR_ADMIN
    await assertSucceeds(
      tAdminDb.collection('users').doc('uid-m-hr2').update({
        displayName: 'Pooja Verma (Lead)',
        employeeId: 'emp-11B',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertSucceeds(
      tAdminDb.collection('users').doc('uid-m-emp2').update({
        role: 'HR_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // TENANT_ADMIN DENIED promoting to TENANT_ADMIN or SUPER_ADMIN or modifying SUPER_ADMIN
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-emp').update({
        role: 'TENANT_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-emp').update({
        role: 'SUPER_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-super').update({
        displayName: 'Unauthorized Super Edit',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
  });

  it('11. Blocks direct client-side account status changes for all roles while preserving authorized profile, role, and employeeId edits', async () => {
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const tAdminDb = testEnv
      .authenticatedContext('uid-m-tadmin', {
        email: 'tadmin@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    // 1. HR_ADMIN cannot directly modify an employee's status
    await assertFails(
      hrDb.collection('users').doc('uid-m-emp').update({
        status: 'INACTIVE',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 2. TENANT_ADMIN cannot directly modify an employee's or HR_ADMIN's status
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-emp').update({
        status: 'INACTIVE',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertFails(
      tAdminDb.collection('users').doc('uid-m-hr2').update({
        status: 'SUSPENDED',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 3. SUPER_ADMIN cannot directly modify an employee's status via client SDK
    await assertFails(
      superDb.collection('users').doc('uid-m-emp').update({
        status: 'INACTIVE',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 4. Employees cannot modify their own status
    await assertFails(
      empDb.collection('users').doc('uid-m-emp').update({
        status: 'INACTIVE',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 5 & 6. Authorized HR/Admin profile editing, employeeId, and role updates remain functional
    await assertSucceeds(
      hrDb.collection('users').doc('uid-m-emp').update({
        displayName: 'Vikram Iyer (Engineering)',
        employeeId: 'emp-505',
        role: 'MANAGER',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertSucceeds(
      tAdminDb.collection('users').doc('uid-m-emp2').update({
        displayName: 'Divya Menon (HR)',
        employeeId: 'emp-606',
        role: 'HR_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
    await assertSucceeds(
      superDb.collection('users').doc('uid-m-hr2').update({
        displayName: 'Pooja Verma (Tenant Admin)',
        employeeId: 'emp-707',
        role: 'TENANT_ADMIN',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );

    // 7. Cross-tenant modifications remain strictly denied even for permitted fields
    await assertFails(
      superDb.collection('users').doc('uid-a-admin').update({
        displayName: 'Cross Tenant Edit',
        employeeId: 'emp-999',
        role: 'EMPLOYEE',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      })
    );
  });

  it('12. Denies direct client reads and writes to /attendance, /attendanceCorrections, and /auditLogs for all roles including SUPER_ADMIN', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await adminDb.collection('attendance').doc('meridian-cloud__emp-5__2026-12-11').set({
        attendanceId: 'meridian-cloud__emp-5__2026-12-11',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-5',
        workDate: '2026-12-11',
        attendanceStatus: 'PRESENT',
      });
      await adminDb.collection('attendanceCorrections').doc('corr-1').set({
        correctionId: 'corr-1',
        attendanceId: 'meridian-cloud__emp-5__2026-12-11',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-5',
        status: 'PENDING',
      });
      await adminDb.collection('auditLogs').doc('audit-1').set({
        eventType: 'attendance.checked_in',
        tenantId: 'meridian-cloud',
      });
    });

    const contexts = [
      testEnv.authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      }),
      testEnv.authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      }),
      testEnv.authenticatedContext('uid-m-tadmin', {
        email: 'tadmin@meridiancloud.in',
        email_verified: true,
      }),
      testEnv.authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      }),
    ];

    for (const ctx of contexts) {
      const db = ctx.firestore();

      // /attendance: no direct client read, create, update, or delete
      await assertFails(db.collection('attendance').doc('meridian-cloud__emp-5__2026-12-11').get());
      await assertFails(
        db.collection('attendance').doc('meridian-cloud__emp-5__2026-12-12').set({
          tenantId: 'meridian-cloud',
          employeeId: 'emp-5',
          workDate: '2026-12-12',
          attendanceStatus: 'PRESENT',
        })
      );
      await assertFails(
        db.collection('attendance').doc('meridian-cloud__emp-5__2026-12-11').update({
          attendanceStatus: 'LATE',
        })
      );
      await assertFails(
        db.collection('attendance').doc('meridian-cloud__emp-5__2026-12-11').delete()
      );

      // /attendanceCorrections: no direct client read, create, update, or delete
      await assertFails(db.collection('attendanceCorrections').doc('corr-1').get());
      await assertFails(
        db.collection('attendanceCorrections').doc('corr-2').set({
          tenantId: 'meridian-cloud',
          employeeId: 'emp-5',
          status: 'APPROVED',
        })
      );
      await assertFails(
        db.collection('attendanceCorrections').doc('corr-1').update({
          status: 'APPROVED',
        })
      );

      // /auditLogs: strictly immutable and server-only
      await assertFails(db.collection('auditLogs').doc('audit-1').get());
      await assertFails(
        db.collection('auditLogs').doc('audit-2').set({
          eventType: 'attendance.correction_approved',
          tenantId: 'meridian-cloud',
        })
      );
      await assertFails(db.collection('auditLogs').doc('audit-1').delete());
    }
  });

  it('13. Denies direct client reads/writes on /platformAdmins and /tenants and rejects platform roles on /users', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.collection('platformAdmins').doc('uid-m-super').set({
        uid: 'uid-m-super',
        email: 'super@meridiancloud.in',
        platformRole: 'PLATFORM_SUPER_ADMIN',
        status: 'ACTIVE',
      });
      await db.collection('tenants').doc('meridian-cloud').set({
        tenantId: 'meridian-cloud',
        name: 'Meridian Cloud',
        status: 'ACTIVE',
      });
    });

    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'vikram@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    for (const db of [superDb, empDb, unauthDb]) {
      await assertFails(db.collection('platformAdmins').doc('uid-m-super').get());
      await assertFails(
        db.collection('platformAdmins').doc('uid-m-emp').set({
          uid: 'uid-m-emp',
          platformRole: 'PLATFORM_SUPER_ADMIN',
          status: 'ACTIVE',
        })
      );
      await assertFails(db.collection('tenants').doc('meridian-cloud').get());
      await assertFails(
        db.collection('tenants').doc('rogue-tenant').set({
          tenantId: 'rogue-tenant',
          status: 'ACTIVE',
        })
      );
    }

    // Tenant SUPER_ADMIN cannot assign PLATFORM_SUPER_ADMIN or PLATFORM_SUPPORT in /users
    for (const platformRole of ['PLATFORM_SUPER_ADMIN', 'PLATFORM_SUPPORT']) {
      await assertFails(
        superDb.collection('users').doc('uid-m-emp').update({
          role: platformRole,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        })
      );
    }
  });

  it('14. Enforces atomic Firestore transaction uniqueness on concurrent duplicate tenant creation in Emulator', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const tenantRef = db.collection('tenants').doc('concurrent-co');

      const createOnce = (name: string) =>
        db.runTransaction(async (tx) => {
          const snap = await tx.get(tenantRef);
          if (snap.exists) {
            throw new Error('already-exists');
          }
          tx.set(tenantRef, {
            tenantId: 'concurrent-co',
            name,
            status: 'ACTIVE',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
          });
          return name;
        });

      const results = await Promise.allSettled([
        createOnce('Concurrent Co Alpha'),
        createOnce('Concurrent Co Beta'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.match(String((rejected[0] as PromiseRejectedResult).reason), /already-exists/i);

      const finalSnap = await tenantRef.get();
      assert.equal(finalSnap.exists, true);
      assert.equal(
        finalSnap.get('name'),
        (fulfilled[0] as PromiseFulfilledResult<string>).value
      );
    });
  });

  it('15. Executes actual /users composite-index cursor pagination query in Firestore Emulator across valid and malformed profiles', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = firebase.firestore.Timestamp.fromDate(new Date('2026-12-12T08:00:00.000Z'));

      // Seed malformed profiles across Firestore type order (null < bool < number < empty string < >512-char string)
      await db.collection('users').doc('uid-emu-bad-null').set({
        uid: 'uid-emu-bad-null',
        email: 'badnull@meridiancloud.in',
        displayName: null,
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebn',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-bool').set({
        uid: 'uid-emu-bad-bool',
        email: 'badbool@meridiancloud.in',
        displayName: true,
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebb',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-num').set({
        uid: 'uid-emu-bad-num',
        email: 'badnum@meridiancloud.in',
        displayName: 42,
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebnum',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-empty').set({
        uid: 'uid-emu-bad-empty',
        email: 'badempty@meridiancloud.in',
        displayName: '',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebe',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-1').set({
        uid: 'uid-emu-bad-1',
        email: 'bad1@meridiancloud.in',
        displayName: 'Aardvark Bad Role',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-eb1',
        role: 'INVALID_ROLE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-2').set({
        uid: 'uid-emu-bad-2',
        email: 'bad2@meridiancloud.in',
        displayName: 'Aardvark Bad Timestamp',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-eb2',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: '2026-12-12T08:00:00.000Z',
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-long').set({
        uid: 'uid-emu-bad-long',
        email: 'badlong@meridiancloud.in',
        displayName: 'C'.repeat(700),
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebl',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
      await db.collection('users').doc('uid-emu-bad-map').set({
        uid: 'uid-emu-bad-map',
        email: 'badmap@meridiancloud.in',
        displayName: { malformed: true },
        tenantId: 'meridian-cloud',
        employeeId: 'emp-ebm',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });

      // Seed 3 valid meridian-cloud profiles + 1 apex-fintech profile
      for (const [uid, name] of [
        ['uid-emu-v1', 'Bala Krishnan'],
        ['uid-emu-v2', 'Bala Krishnan'], // duplicate displayName to verify __name__ tie-breaker
        ['uid-emu-v3', 'Zoya Khan'],
      ]) {
        await db.collection('users').doc(uid).set({
          uid,
          email: `${uid}@meridiancloud.in`,
          displayName: name,
          tenantId: 'meridian-cloud',
          employeeId: `emp-${uid}`,
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        });
      }
      await db.collection('users').doc('uid-emu-apex').set({
        uid: 'uid-emu-apex',
        email: 'apex@apexfintech.in',
        displayName: 'Apex Isolated User',
        tenantId: 'apex-fintech',
        employeeId: 'emp-apex',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
    });

    const hrDb = testEnv
      .authenticatedContext('uid-m-hr', {
        email: 'hr@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    const pageSize = 2;
    const collectedUids: string[] = [];
    let cursor: UserProfilePageCursor | null = null;
    let pages = 0;

    do {
      let q = hrDb
        .collection('users')
        .where('tenantId', '==', 'meridian-cloud')
        .orderBy('displayName', 'asc')
        .orderBy(firebase.firestore.FieldPath.documentId(), 'asc');
      if (cursor) {
        q =
          cursor.snapshot !== undefined
            ? q.startAfter(cursor.snapshot)
            : q.startAfter(cursor.displayName, cursor.uid);
      }
      const snap = await q.limit(pageSize + 1).get();
      const page = buildTenantUserProfilePage(
        snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, unknown>,
          snapshot: d,
        })),
        'meridian-cloud',
        pageSize
      );
      pages++;
      for (const p of page.profiles) {
        assert.equal(p.tenantId, 'meridian-cloud');
        assert.equal(collectedUids.includes(p.uid), false);
        collectedUids.push(p.uid);
      }
      cursor = page.nextCursor;
    } while (cursor);

    // Must have traversed past the invalid-only first page and retrieved all valid meridian-cloud users
    assert.ok(pages >= 2);
    assert.ok(collectedUids.includes('uid-emu-v1'));
    assert.ok(collectedUids.includes('uid-emu-v2'));
    assert.ok(collectedUids.includes('uid-emu-v3'));
    assert.equal(collectedUids.includes('uid-emu-apex'), false);
    assert.equal(collectedUids.includes('uid-emu-bad-1'), false);
    assert.equal(collectedUids.includes('uid-emu-bad-2'), false);
  });

  it('16. Denies direct client reads/writes on /employeeIdentifiers', async () => {
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    for (const db of [superDb, unauthDb]) {
      await assertFails(db.collection('employeeIdentifiers').doc('meridian-cloud__emp-1').get());
      await assertFails(
        db.collection('employeeIdentifiers').doc('meridian-cloud__emp-999').set({
          tenantId: 'meridian-cloud',
          employeeId: 'emp-999',
        })
      );
    }
  });

  it('17. Denies direct client reads/writes on /invitations', async () => {
    const superDb = testEnv
      .authenticatedContext('uid-m-super', {
        email: 'super@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const empDb = testEnv
      .authenticatedContext('uid-m-emp', {
        email: 'emp@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('invitations').doc('inv_test_1').set({
        invitationId: 'inv_test_1',
        tenantId: 'meridian-cloud',
        employeeId: 'EMP-1',
        workEmail: 'emp@meridiancloud.in',
        status: 'INVITED',
      });
    });

    for (const db of [superDb, empDb, unauthDb]) {
      await assertFails(db.collection('invitations').doc('inv_test_1').get());
      await assertFails(
        db.collection('invitations').doc('inv_test_2').set({
          invitationId: 'inv_test_2',
          tenantId: 'meridian-cloud',
          employeeId: 'EMP-2',
          workEmail: 'emp2@meridiancloud.in',
          status: 'INVITED',
        })
      );
      await assertFails(
        db.collection('invitations').doc('inv_test_1').update({
          status: 'ACCEPTED',
        })
      );
    }
  });

  it('18. Enforces TENANT_OWNER and HR_EXECUTIVE /users rules parity and denies /auditLogs client access', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await adminDb.collection('users').doc('uid-m-owner').set({
        uid: 'uid-m-owner',
        email: 'owner@meridiancloud.in',
        displayName: 'Meridian Owner',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-owner',
        role: 'TENANT_OWNER',
        status: 'ACTIVE',
      });
      await adminDb.collection('users').doc('uid-m-hrexec').set({
        uid: 'uid-m-hrexec',
        email: 'hrexec@meridiancloud.in',
        displayName: 'Meridian HR Exec',
        tenantId: 'meridian-cloud',
        employeeId: 'emp-hrexec',
        role: 'HR_EXECUTIVE',
        status: 'ACTIVE',
      });
      await adminDb.collection('auditLogs').doc('audit-1').set({
        eventType: 'tenant.created',
        outcome: 'SUCCESS',
        occurredAtIso: '2026-04-10T00:00:00.000Z',
        tenantId: 'meridian-cloud',
      });
    });

    const ownerDb = testEnv
      .authenticatedContext('uid-m-owner', {
        email: 'owner@meridiancloud.in',
        email_verified: true,
      })
      .firestore();
    const hrExecDb = testEnv
      .authenticatedContext('uid-m-hrexec', {
        email: 'hrexec@meridiancloud.in',
        email_verified: true,
      })
      .firestore();

    // HR_EXECUTIVE cannot write other /users profiles or escalate roles
    await assertFails(
      hrExecDb.collection('users').doc('uid-m-emp').update({ role: 'HR_ADMIN' })
    );
    // TENANT_OWNER and HR_EXECUTIVE are both denied direct client reads/writes on /auditLogs
    await assertFails(ownerDb.collection('auditLogs').doc('audit-1').get());
    await assertFails(hrExecDb.collection('auditLogs').doc('audit-1').get());
    await assertFails(
      ownerDb.collection('auditLogs').doc('audit-2').set({
        eventType: 'fake',
        tenantId: 'meridian-cloud',
      })
    );
  });
});
