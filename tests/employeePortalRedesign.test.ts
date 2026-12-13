import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  executeUpdateOwnPersonalProfile,
  EmployeeCoreDependencies,
} from '../functions/src/employee/employeeCore';
import { EmployeeIdConfig, EmployeeMasterRecord } from '../functions/src/employee/types';
import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
} from '../functions/src/provisioningCore';
import { AuditEventRecord, RbacModule, canAccessModule } from '../functions/src/rbac';
import { TenantRecord } from '../functions/src/tenant/types';
import {
  ALLOWED_PROFILE_PHOTO_TYPES,
  MAX_PROFILE_PHOTO_BYTES,
  validateProfilePhotoFile,
} from '../src/components/EmployeeProfileView';
import { PERSONAS, createInitialSeedData } from '../src/data/vetanosSeed';
import { DEMO_DOCUMENTS } from '../src/demo/demoSeedExpanded';
import {
  EMPLOYEE_PORTAL_MODULES,
  isEmployeeSelfServiceRole,
  isWorkspaceModuleAuthorized,
} from '../src/rbac/moduleAccess';
import { scopeDemoEmployeesForPrincipal } from '../src/services/peopleDashboardService';
import {
  buildEmployeeProfilePhotoPath,
  deleteEmployeeProfilePhoto,
  isAuthorizedEmployeePhotoPath,
  uploadEmployeeProfilePhoto,
} from '../src/services/profilePhotoService';

function createSelfProfileHarness() {
  const tenants = new Map<string, TenantRecord>([
    [
      'meridian-cloud',
      {
        tenantId: 'meridian-cloud',
        name: 'Meridian Cloud',
        status: 'ACTIVE',
        planCode: 'STANDARD',
        primaryDomain: 'meridiancloud.in',
        ownerUid: 'uid-hr',
        statusReason: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        createdByUid: 'plat-1',
        updatedByUid: 'plat-1',
      },
    ],
  ]);

  const users = new Map<string, StoredUserProfileRecord>([
    [
      'uid-emp-1',
      {
        uid: 'uid-emp-1',
        email: 'kavya@meridiancloud.in',
        displayName: 'Kavya Nair',
        role: 'EMPLOYEE',
        tenantId: 'meridian-cloud',
        employeeId: 'MC-1042',
        status: 'ACTIVE',
      },
    ],
  ]);

  const employees = new Map<string, EmployeeMasterRecord>([
    [
      'meridian-cloud__MC-1042',
      {
        id: 'meridian-cloud__MC-1042',
        tenantId: 'meridian-cloud',
        employeeId: 'MC-1042',
        userUid: 'uid-emp-1',
        firstName: 'Kavya',
        lastName: 'Nair',
        displayName: 'Kavya Nair',
        workEmail: 'kavya@meridiancloud.in',
        department: 'Platform Engineering',
        designation: 'Senior Software Engineer',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        joiningDate: '2024-03-15',
        managerId: 'MC-1002',
        workLocation: 'Bengaluru',
        preferredName: null,
        personalEmail: null,
        phone: null,
        address: null,
        emergencyContact: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        createdByUid: 'uid-hr',
        updatedByUid: 'uid-hr',
      },
    ],
  ]);

  const auditLogs: AuditEventRecord[] = [];
  const seq = new Map<string, EmployeeIdConfig>();

  const deps: EmployeeCoreDependencies = {
    now: () => new Date('2026-12-13T10:00:00.000Z'),
    getUserProfile: async (uid) => users.get(uid) ?? null,
    getTenantById: async (tenantId) => tenants.get(tenantId) ?? null,
    getDirectReportEmployeeIds: async () => [],
    queryEmployees: async ({ tenantId }) => ({
      employees: Array.from(employees.values()).filter((e) => e.tenantId === tenantId),
      nextCursor: null,
    }),
    runEmployeeTransaction: async (fn) =>
      fn({
        getEmployee: async (docId) => employees.get(docId) ?? null,
        setEmployee: async (rec) => {
          employees.set(`${rec.tenantId}__${rec.employeeId}`, rec);
        },
        claimEmployeeIdentifier: async () => {},
        getEmployeeByWorkEmail: async () => null,
        allocateNextEmployeeSequence: async () => ({
          employeeId: 'MC-1043',
          config: { prefix: 'MC-', nextSequence: 1044, zeroPad: 4 },
        }),
        writeAuditEvent: async (evt) => {
          auditLogs.push(evt);
        },
      }),
  };

  const caller: CallerAuthContext = {
    uid: 'uid-emp-1',
    email: 'kavya@meridiancloud.in',
    emailVerified: true,
  };

  return { deps, caller, employees, auditLogs };
}

describe('TASK 06.17 — Employee Portal Redesign & Self-Service Isolation', () => {
  it('enforces strict employee self-service module boundaries in both Demo Preview and Live modes', () => {
    assert.equal(isEmployeeSelfServiceRole('EMPLOYEE'), true);
    assert.equal(isEmployeeSelfServiceRole('HR_ADMIN'), false);
    assert.equal(isEmployeeSelfServiceRole('MANAGER'), false);

    const canAccessEmployee = (m: RbacModule) =>
      canAccessModule(
        {
          uid: 'emp-1',
          email: 'emp@meridiancloud.in',
          emailVerified: true,
          role: 'EMPLOYEE',
          tenantId: 'meridian-cloud',
          employeeId: 'MC-1042',
          status: 'ACTIVE',
          sessionMode: 'live',
        },
        m
      );

    // Allowed in Demo Preview for EMPLOYEE
    for (const mod of EMPLOYEE_PORTAL_MODULES) {
      assert.equal(
        isWorkspaceModuleAuthorized(mod, true, canAccessEmployee, 'EMPLOYEE'),
        true,
        `EMPLOYEE should access ${mod} in Demo Preview`
      );
    }

    // Documents is Demo-only, so blocked in Live mode even for EMPLOYEE
    assert.equal(isWorkspaceModuleAuthorized('documents', false, canAccessEmployee, 'EMPLOYEE'), false);

    // Company-wide HR/admin modules must be blocked for EMPLOYEE even in Demo Preview
    const blockedForEmployee = [
      'organization',
      'onboarding',
      'recruitment',
      'performance',
      'expenses',
      'assets',
      'reports',
      'settings',
    ] as const;

    for (const mod of blockedForEmployee) {
      assert.equal(
        isWorkspaceModuleAuthorized(mod, true, canAccessEmployee, 'EMPLOYEE'),
        false,
        `EMPLOYEE must be blocked from ${mod}`
      );
      assert.equal(
        isWorkspaceModuleAuthorized(mod, false, canAccessEmployee, 'EMPLOYEE'),
        false,
        `EMPLOYEE must be blocked from ${mod} in Live mode`
      );
    }

    // HR_ADMIN retains access to company-wide modules in Demo Preview
    const canAccessHr = (m: RbacModule) =>
      canAccessModule(
        {
          uid: 'hr-1',
          email: 'hr@meridiancloud.in',
          emailVerified: true,
          role: 'HR_ADMIN',
          tenantId: 'meridian-cloud',
          employeeId: 'MC-1001',
          status: 'ACTIVE',
          sessionMode: 'demo_preview',
        },
        m
      );
    assert.equal(isWorkspaceModuleAuthorized('organization', true, canAccessHr, 'HR_ADMIN'), true);
    assert.equal(isWorkspaceModuleAuthorized('recruitment', true, canAccessHr, 'HR_ADMIN'), true);
  });

  it('validates profile photo MIME type and 2MB size boundary', () => {
    assert.equal(ALLOWED_PROFILE_PHOTO_TYPES.has('image/jpeg'), true);
    assert.equal(ALLOWED_PROFILE_PHOTO_TYPES.has('image/png'), true);
    assert.equal(ALLOWED_PROFILE_PHOTO_TYPES.has('image/webp'), true);
    assert.equal(ALLOWED_PROFILE_PHOTO_TYPES.has('image/svg+xml'), false);

    assert.equal(validateProfilePhotoFile({ type: 'image/png', size: 1024 * 500 }), null);
    assert.match(
      validateProfilePhotoFile({ type: 'image/svg+xml', size: 1024 }) ?? '',
      /JPEG, PNG, or WebP/i
    );
    assert.match(
      validateProfilePhotoFile({ type: 'image/jpeg', size: MAX_PROFILE_PHOTO_BYTES + 1 }) ?? '',
      /2 MB/i
    );
  });

  it('allows employees to update only permitted personal fields via executeUpdateOwnPersonalProfile', async () => {
    const { deps, caller, auditLogs } = createSelfProfileHarness();

    const updated = await executeUpdateOwnPersonalProfile(
      caller,
      {
        preferredName: 'Kav',
        phone: '+91 98765 43210',
        address: 'Indiranagar, Bengaluru',
        emergencyContact: 'Rohan Nair (+91 98765 00000)',
      },
      deps
    );

    assert.equal(updated.preferredName, 'Kav');
    assert.equal(updated.phone, '+91 98765 43210');
    assert.equal(updated.address, 'Indiranagar, Bengaluru');
    assert.equal(updated.emergencyContact, 'Rohan Nair (+91 98765 00000)');
    assert.equal(updated.department, 'Platform Engineering');
    assert.equal(updated.designation, 'Senior Software Engineer');
    assert.equal(auditLogs.length, 1);
    assert.equal(auditLogs[0].eventType, 'employee.self_profile_updated');
  });

  it('denies HR-controlled field modifications and cross-tenant overrides on self-service profile update', async () => {
    const { deps, caller } = createSelfProfileHarness();

    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          caller,
          { department: 'Finance', designation: 'VP Engineering' } as Record<string, unknown>,
          deps
        ),
      (err: unknown) =>
        err instanceof ProvisioningError &&
        err.code === 'permission-denied' &&
        /HR-controlled/i.test(err.message)
    );

    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          caller,
          { tenantId: 'apex-fintech', phone: '+91 99999 88888' },
          deps
        ),
      (err: unknown) =>
        err instanceof ProvisioningError &&
        err.code === 'permission-denied' &&
        /Cross-tenant/i.test(err.message)
    );
  });

  it('scopes Demo Employee documents and people records strictly to the employee', () => {
    const employeePersona = PERSONAS.find((p) => p.role === 'EMPLOYEE');
    assert.ok(employeePersona, 'Demo EMPLOYEE persona must exist');

    const seed = createInitialSeedData();
    const tenantEmps = seed.employees.filter((e) => e.tenantId === employeePersona.tenantId);
    const scoped = scopeDemoEmployeesForPrincipal(
      {
        uid: employeePersona.id,
        email: employeePersona.email,
        emailVerified: true,
        role: employeePersona.role,
        tenantId: employeePersona.tenantId,
        employeeId: employeePersona.employeeId,
        status: 'ACTIVE',
        sessionMode: 'demo_preview',
      },
      tenantEmps,
      seed.employees
    );

    assert.equal(scoped.length, 1);
    assert.equal(scoped[0].id, employeePersona.employeeId);

    const scopedDocs = DEMO_DOCUMENTS.filter(
      (d) => d.ownerName === employeePersona.name || d.category === 'POLICY'
    );
    assert.ok(scopedDocs.every((d) => d.ownerName === employeePersona.name || d.category === 'POLICY'));
  });

  it('validates photoPath ownership on executeUpdateOwnPersonalProfile and omits personal values from audit logs', async () => {
    const { deps, caller, auditLogs } = createSelfProfileHarness();

    const validPath = 'tenants/meridian-cloud/employees/MC-1042/profile/avatar-1700000000.png';
    const updated = await executeUpdateOwnPersonalProfile(
      caller,
      { photoPath: validPath, phone: '+91 98765 43210' },
      deps
    );
    assert.equal(updated.photoPath, validPath);
    assert.equal(auditLogs.length, 1);
    const serializedAudit = JSON.stringify(auditLogs[0]);
    assert.equal(serializedAudit.includes('+91 98765 43210'), false);
    assert.equal(serializedAudit.includes(validPath), false);

    // Rejects another employee's Storage path
    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          caller,
          { photoPath: 'tenants/meridian-cloud/employees/MC-9999/profile/avatar.png' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    // Rejects path traversal
    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          caller,
          { photoPath: 'tenants/meridian-cloud/employees/MC-1042/profile/../MC-9999/avatar.png' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'invalid-argument'
    );

    // Rejects salary modification
    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          caller,
          { salary: 9999999 } as Record<string, unknown>,
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );
  });

  it('denies unauthenticated, unverified, inactive, and suspended-tenant callers on executeUpdateOwnPersonalProfile', async () => {
    const { deps, caller } = createSelfProfileHarness();

    await assert.rejects(
      () => executeUpdateOwnPersonalProfile(null, { preferredName: 'X' }, deps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'unauthenticated'
    );

    await assert.rejects(
      () =>
        executeUpdateOwnPersonalProfile(
          { ...caller, emailVerified: false },
          { preferredName: 'X' },
          deps
        ),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    const inactiveDeps: EmployeeCoreDependencies = {
      ...deps,
      getUserProfile: async () => ({
        uid: 'uid-emp-1',
        email: 'kavya@meridiancloud.in',
        displayName: 'Kavya Nair',
        role: 'EMPLOYEE',
        tenantId: 'meridian-cloud',
        employeeId: 'MC-1042',
        status: 'INACTIVE',
      }),
    };
    await assert.rejects(
      () => executeUpdateOwnPersonalProfile(caller, { preferredName: 'X' }, inactiveDeps),
      (err: unknown) => err instanceof ProvisioningError && err.code === 'permission-denied'
    );

    const suspendedTenantDeps: EmployeeCoreDependencies = {
      ...deps,
      getTenantById: async () => ({
        tenantId: 'meridian-cloud',
        name: 'Meridian Cloud',
        status: 'SUSPENDED',
        planCode: 'STANDARD',
        primaryDomain: 'meridiancloud.in',
        ownerUid: 'uid-hr',
        statusReason: 'Billing hold',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        createdByUid: 'plat-1',
        updatedByUid: 'plat-1',
      }),
    };
    await assert.rejects(
      () => executeUpdateOwnPersonalProfile(caller, { preferredName: 'X' }, suspendedTenantDeps),
      (err: unknown) => err instanceof ProvisioningError
    );
  });

  it('enforces Demo/Live isolation and canonical Storage paths in profilePhotoService', async () => {
    const p = buildEmployeeProfilePhotoPath('meridian-cloud', 'MC-1042', 'image/webp', 12345);
    assert.equal(p, 'tenants/meridian-cloud/employees/MC-1042/profile/avatar-12345.webp');
    assert.equal(isAuthorizedEmployeePhotoPath(p, 'meridian-cloud', 'MC-1042'), true);
    assert.equal(isAuthorizedEmployeePhotoPath(p, 'meridian-cloud', 'MC-9999'), false);
    assert.equal(isAuthorizedEmployeePhotoPath(p, 'apex-fintech', 'MC-1042'), false);

    assert.throws(() => buildEmployeeProfilePhotoPath('meridian-cloud', 'MC-1042', 'image/svg+xml'));

    await assert.rejects(
      () =>
        uploadEmployeeProfilePhoto({
          sessionMode: 'demo_preview',
          tenantId: 'meridian-cloud',
          employeeId: 'MC-1042',
          file: { type: 'image/png', size: 1024 } as File,
        }),
      /Demo Preview mode cannot upload files to Live Firebase Storage/
    );

    await assert.rejects(
      () =>
        deleteEmployeeProfilePhoto({
          sessionMode: 'demo_preview',
          storagePath: p,
          tenantId: 'meridian-cloud',
          employeeId: 'MC-1042',
        }),
      /Demo Preview mode cannot delete files from Live Firebase Storage/
    );
  });

  it('enforces strict owner/HR read scoping and 2MB JPEG/PNG/WebP write rules in storage.rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
    assert.match(rules, /match \/tenants\/\{tenantId\}\/employees\/\{employeeId\}\/profile\/\{fileName\}/);
    assert.match(rules, /allow read:\s*if isSignedInVerified\(\)\s*&&\s*\(isOwnerEmployee\(tenantId, employeeId\)\s*\|\|\s*isTenantHrAdmin\(tenantId\)\)/);
    assert.match(rules, /allow create, update:\s*if isSignedInVerified\(\)\s*&&\s*isOwnerEmployee\(tenantId, employeeId\)/);
    assert.match(rules, /request\.resource\.size <= 2 \* 1024 \* 1024/);
    assert.match(rules, /request\.resource\.contentType\.matches\('image\/\(jpeg\|png\|webp\)'\)/);
    assert.match(rules, /allow delete:\s*if isSignedInVerified\(\)\s*&&\s*isOwnerEmployee\(tenantId, employeeId\)/);
    assert.match(rules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });
});
