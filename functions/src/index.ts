import { randomInt, randomUUID } from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldPath,
  FieldValue,
  Query,
  QueryDocumentSnapshot,
  Timestamp,
  getFirestore,
} from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import {
  AttendanceCoreDependencies,
  executeAttendanceCheckIn,
  executeAttendanceCheckOut,
  executeListAttendanceCorrections,
  executeListAttendanceRecords,
  executeRequestAttendanceCorrection,
  executeReviewAttendanceCorrection,
} from './attendance/attendanceCore';
import {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendanceRecordDoc,
  AttendanceSnapshot,
  ListAttendanceCorrectionsInput,
  ListAttendanceInput,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
} from './attendance/types';
import {
  LeaveCoreDependencies,
  LeaveCoreError,
  executeApplyLeave,
  executeCancelLeave,
  executeDeleteTenantHoliday,
  executeGetLeaveDashboard,
  executeListLeaveRequests,
  executeReviewLeave,
  executeUpsertLeaveEntitlement,
  executeUpsertTenantHoliday,
} from './leave/leaveCore';
import {
  ApplyLeaveInput,
  CancelLeaveInput,
  DeleteTenantHolidayInput,
  GetLeaveDashboardInput,
  LeaveBalanceDoc,
  LeaveRequestDoc,
  ListLeaveRequestsInput,
  ReviewLeaveInput,
  TenantHolidayDoc,
  UpsertLeaveEntitlementInput,
  UpsertTenantHolidayInput,
  createEmptyEntitlementMap,
} from './leave/types';
import {
  PayrollCoreDependencies,
  PayrollCoreError,
  executeCalculatePayrollRun,
  executeExportPayrollRun,
  executeListPayrollRuns,
  executeListPayslips,
  executeListSalaryStructures,
  executeLockPayrollRun,
  executePreparePayrollRun,
  executeReviewPayrollRun,
  executeSubmitPayrollForReview,
  executeUpsertSalaryStructure,
} from './payroll/payrollCore';
import type {
  CalculatePayrollRunInput,
  ExportPayrollRunInput,
  ListPayrollRunsInput,
  ListPayslipsInput,
  ListSalaryStructuresInput,
  LockPayrollRunInput,
  PayrollPeriodLockDoc,
  PayrollRunDoc,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
} from './payroll/types';
import {
  CallerAuthContext,
  ProvisionEmployeeInput,
  ProvisioningError,
  StoredUserProfileRecord,
  UpdateEmployeeAccountStatusInput,
  UserAccountStatus,
  executeProvisionEmployeeAccount,
  executeUpdateEmployeeAccountStatus,
} from './provisioningCore';
import { type AuditEventRecord, isValidAccountStatus } from './rbac';
import {
  TenantCoreDependencies,
  executeAssignPlatformAdmin,
  executeCreateTenant,
  executeListTenantsMetadata,
  executeUpdateTenantStatus,
} from './tenant/tenantCore';
import type {
  AssignPlatformAdminInput,
  CreateTenantInput,
  ListTenantsMetadataInput,
  PlatformAdminRecord,
  TenantRecord,
  UpdateTenantStatusInput,
} from './tenant/types';
import {
  EmployeeCoreDependencies,
  executeCreateEmployee,
  executeListEmployees,
  executeUpdateEmployee,
  executeUpdateOwnPersonalProfile,
  formatEmployeeIdFromSequence,
} from './employee/employeeCore';
import {
  CreateEmployeeInput,
  DEFAULT_EMPLOYEE_ID_CONFIG,
  EmployeeIdConfig,
  EmployeeMasterRecord,
  ListEmployeesInput,
  UpdateEmployeeInput,
  UpdateOwnPersonalProfileInput,
} from './employee/types';
import {
  AuditCoreDependencies,
  StoredAuditLogRecord,
  executeGetAuditLogDetails,
  executeListAuditLogs,
} from './audit/auditCore';
import type { GetAuditLogDetailsInput, ListAuditLogsInput } from './audit/types';
import { createWebhookEmailDeliveryAdapter } from './invitation/emailAdapter';
import {
  InvitationCoreDependencies,
  executeCompleteEmployeeActivation,
  executeInviteEmployee,
  executeListInvitations,
  executeResendInvitation,
  executeRevokeInvitation,
} from './invitation/invitationCore';
import {
  InvitationRecord,
  InvitationStatus,
  InviteEmployeeInput,
  ListInvitationsInput,
  ResendInvitationInput,
  RevokeInvitationInput,
  isValidInvitationStatus,
} from './invitation/types';

/**
 * Exposed Firebase Cloud Functions v2 callables:
 * - `provisionEmployeeAccount`
 * - `updateEmployeeAccountStatus`
 * - `attendanceCheckIn`
 * - `attendanceCheckOut`
 * - `listAttendanceRecords`
 * - `requestAttendanceCorrection`
 * - `reviewAttendanceCorrection`
 * - `listAttendanceCorrections`
 *
 * Note on Payroll Authorization (`./payrollAuthorizationCore.ts`):
 * `executeAuthorizePayrollTransition` is intentionally kept as a tested server-side
 * authorization core and is NOT exported as an `onCall` callable here until a real
 * tenant-scoped payroll Firestore schema and persistence layer exist (`/payroll` remains
 * strictly deny-by-default).
 *
 * Must match firebase-applet-config.json `firestoreDatabaseId` consistently across
 * frontend, Cloud Functions, emulator, and deployment configuration.
 */
const FIRESTORE_DATABASE_ID =
  process.env.VETANOS_FIRESTORE_DATABASE_ID ||
  'ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179';

const emailWebhookKey = defineSecret('VETANOS_EMAIL_WEBHOOK_KEY');

function getAdminApp() {
  return getApps().length > 0 ? getApp() : initializeApp();
}

function getNamedFirestore() {
  return getFirestore(getAdminApp(), FIRESTORE_DATABASE_ID);
}

function extractCallerAuth(
  auth: { uid: string; token: Record<string, unknown> } | undefined
): CallerAuthContext | null {
  if (!auth) return null;
  return {
    uid: auth.uid,
    email: typeof auth.token.email === 'string' ? auth.token.email : undefined,
    emailVerified: auth.token.email_verified === true,
  };
}

async function fetchStoredUserProfile(uid: string): Promise<StoredUserProfileRecord | null> {
  const snap = await getNamedFirestore().collection('users').doc(uid).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!data) return null;
  return {
    uid: typeof data.uid === 'string' ? data.uid : '',
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    role: data.role,
    status: data.status,
  } as StoredUserProfileRecord;
}

function parseFirestoreTenantDoc(docId: string, data: Record<string, unknown>): TenantRecord {
  return {
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : docId,
    name: typeof data.name === 'string' ? data.name : '',
    status: data.status as TenantRecord['status'],
    planCode: (data.planCode as TenantRecord['planCode']) ?? 'STANDARD',
    primaryDomain: typeof data.primaryDomain === 'string' ? data.primaryDomain : null,
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : null,
    statusReason: typeof data.statusReason === 'string' ? data.statusReason : null,
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

async function fetchStoredTenantRecord(tenantId: string): Promise<TenantRecord | null> {
  const snap = await getNamedFirestore().collection('tenants').doc(tenantId).get();
  if (!snap.exists) return null;
  const data = snap.data();
  return data ? parseFirestoreTenantDoc(snap.id, data) : null;
}

function parseFirestorePlatformAdminDoc(
  docId: string,
  data: Record<string, unknown>
): PlatformAdminRecord {
  return {
    uid: typeof data.uid === 'string' ? data.uid : docId,
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    platformRole: data.platformRole as PlatformAdminRecord['platformRole'],
    status: data.status as PlatformAdminRecord['status'],
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

async function fetchStoredPlatformAdmin(uid: string): Promise<PlatformAdminRecord | null> {
  const snap = await getNamedFirestore().collection('platformAdmins').doc(uid).get();
  if (!snap.exists) return null;
  const data = snap.data();
  return data ? parseFirestorePlatformAdminDoc(snap.id, data) : null;
}

async function writeAuditEventToFirestore(event: AuditEventRecord): Promise<void> {
  await getNamedFirestore()
    .collection('auditLogs')
    .doc()
    .set({
      ...event,
      createdAt: FieldValue.serverTimestamp(),
    });
}

function parseFirestoreEmployeeDoc(
  docId: string,
  data: Record<string, unknown>
): EmployeeMasterRecord {
  return {
    id: typeof data.id === 'string' ? data.id : docId,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    firstName: typeof data.firstName === 'string' ? data.firstName : '',
    lastName: typeof data.lastName === 'string' ? data.lastName : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    workEmail: typeof data.workEmail === 'string' ? data.workEmail : '',
    department: typeof data.department === 'string' ? data.department : '',
    designation: typeof data.designation === 'string' ? data.designation : '',
    managerId: typeof data.managerId === 'string' ? data.managerId : null,
    joiningDate: typeof data.joiningDate === 'string' ? data.joiningDate : '',
    employmentType: (data.employmentType as EmployeeMasterRecord['employmentType']) ?? 'FULL_TIME',
    employmentStatus:
      (data.employmentStatus as EmployeeMasterRecord['employmentStatus']) ?? 'ONBOARDING',
    workLocation: typeof data.workLocation === 'string' ? data.workLocation : '',
    userUid: typeof data.userUid === 'string' ? data.userUid : null,
    preferredName: typeof data.preferredName === 'string' ? data.preferredName : null,
    personalEmail: typeof data.personalEmail === 'string' ? data.personalEmail : null,
    phone: typeof data.phone === 'string' ? data.phone : null,
    address: typeof data.address === 'string' ? data.address : null,
    emergencyContact: typeof data.emergencyContact === 'string' ? data.emergencyContact : null,
    photoPath: typeof data.photoPath === 'string' ? data.photoPath : null,
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

function buildEmployeeDeps(): EmployeeCoreDependencies {
  const db = getNamedFirestore();
  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    getDirectReportEmployeeIds: async (tenantId: string, managerEmployeeId: string) => {
      const q: Query = db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('managerId', '==', managerEmployeeId);
      const docs = await fetchAllMatchingDocs(q, 500);
      const uniqueIds = new Set<string>();
      for (const d of docs) {
        const empId = d.get('employeeId');
        const resolved = typeof empId === 'string' && empId.trim() ? empId.trim() : d.id;
        if (resolved) uniqueIds.add(resolved);
      }
      return Array.from(uniqueIds).sort((a, b) => a.localeCompare(b));
    },
    runEmployeeTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getEmployee: async (docId: string) => {
            const snap = await tx.get(db.collection('employees').doc(docId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreEmployeeDoc(snap.id, data) : null;
          },
          setEmployee: async (record: EmployeeMasterRecord) => {
            tx.set(db.collection('employees').doc(record.id), {
              ...record,
              createdAt: Timestamp.fromDate(new Date(record.createdAt)),
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          claimEmployeeIdentifier: async ({ identifierId, tenantId, employeeId }) => {
            const ref = db.collection('employeeIdentifiers').doc(identifierId);
            const snap = await tx.get(ref);
            if (snap.exists) {
              throw new ProvisioningError(
                'already-exists',
                `Employee ID "${employeeId}" already exists in your organization.`
              );
            }
            tx.create(ref, {
              tenantId,
              employeeId,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
          getEmployeeByWorkEmail: async (tenantId: string, workEmail: string) => {
            const q = db
              .collection('employees')
              .where('tenantId', '==', tenantId)
              .where('workEmail', '==', workEmail)
              .limit(1);
            const snap = await tx.get(q);
            if (snap.empty) return null;
            const d = snap.docs[0];
            return parseFirestoreEmployeeDoc(d.id, d.data());
          },
          allocateNextEmployeeSequence: async (tenantId: string) => {
            const tenantRef = db.collection('tenants').doc(tenantId);
            const tenantSnap = await tx.get(tenantRef);
            const rawCfg = tenantSnap.get('employeeIdConfig') as
              | Partial<EmployeeIdConfig>
              | undefined;
            const cfg: EmployeeIdConfig = {
              prefix:
                typeof rawCfg?.prefix === 'string' && rawCfg.prefix.trim()
                  ? rawCfg.prefix.trim().toUpperCase()
                  : DEFAULT_EMPLOYEE_ID_CONFIG.prefix,
              nextSequence:
                typeof rawCfg?.nextSequence === 'number' && Number.isFinite(rawCfg.nextSequence)
                  ? Math.max(1, Math.floor(rawCfg.nextSequence))
                  : DEFAULT_EMPLOYEE_ID_CONFIG.nextSequence,
              zeroPad:
                typeof rawCfg?.zeroPad === 'number' && Number.isFinite(rawCfg.zeroPad)
                  ? Math.max(1, Math.min(8, Math.floor(rawCfg.zeroPad)))
                  : DEFAULT_EMPLOYEE_ID_CONFIG.zeroPad,
            };
            const employeeId = formatEmployeeIdFromSequence(cfg, cfg.nextSequence);
            tx.update(tenantRef, {
              employeeIdConfig: {
                ...cfg,
                nextSequence: cfg.nextSequence + 1,
              },
              updatedAt: FieldValue.serverTimestamp(),
            });
            return { employeeId, config: cfg };
          },
          writeAuditEvent: async (event: AuditEventRecord) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
    queryEmployees: async ({
      tenantId,
      employeeIds,
      department,
      employmentStatus,
      limit: maxLimit,
      cursor,
    }) => {
      let q: Query = db.collection('employees').where('tenantId', '==', tenantId);
      if (employeeIds && employeeIds.length === 1) {
        q = q.where('employeeId', '==', employeeIds[0]);
      }
      const docs = await fetchAllMatchingDocs(q);
      const allowedSet = employeeIds ? new Set(employeeIds) : null;

      const employees = docs
        .map((d) => parseFirestoreEmployeeDoc(d.id, d.data()))
        .filter((e) => {
          if (e.tenantId !== tenantId) return false;
          if (allowedSet && !allowedSet.has(e.employeeId)) return false;
          if (department && e.department !== department) return false;
          if (employmentStatus && e.employmentStatus !== employmentStatus) return false;
          return true;
        })
        .sort((a, b) => {
          const nameCmp = a.displayName.localeCompare(b.displayName);
          return nameCmp !== 0 ? nameCmp : a.employeeId.localeCompare(b.employeeId);
        });

      const { items: page, nextCursor } = paginateSortedByCursor(
        employees,
        (e) => e.employeeId,
        maxLimit,
        cursor
      );
      return { employees: page, nextCursor };
    },
  };
}

function parseFirestoreAuditDoc(
  docId: string,
  data: Record<string, unknown>
): StoredAuditLogRecord {
  const actorRaw =
    data.actor && typeof data.actor === 'object' ? (data.actor as Record<string, unknown>) : {};
  const targetRaw =
    data.target && typeof data.target === 'object' ? (data.target as Record<string, unknown>) : {};
  const metadataRaw =
    data.metadata && typeof data.metadata === 'object'
      ? (data.metadata as Record<string, string | number | boolean | null>)
      : {};

  return {
    eventId: docId,
    eventType: data.eventType as StoredAuditLogRecord['eventType'],
    outcome: data.outcome as StoredAuditLogRecord['outcome'],
    occurredAtIso:
      typeof data.occurredAtIso === 'string'
        ? data.occurredAtIso
        : toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    actor: {
      uid: typeof actorRaw.uid === 'string' ? actorRaw.uid : '',
      role: actorRaw.role as StoredAuditLogRecord['actor']['role'],
      tenantId: typeof actorRaw.tenantId === 'string' ? actorRaw.tenantId : '',
      ...(typeof actorRaw.employeeId === 'string' ? { employeeId: actorRaw.employeeId } : {}),
    },
    target: {
      resourceType: targetRaw.resourceType as StoredAuditLogRecord['target']['resourceType'],
      resourceId: typeof targetRaw.resourceId === 'string' ? targetRaw.resourceId : '',
      tenantId: typeof targetRaw.tenantId === 'string' ? targetRaw.tenantId : '',
      ...(typeof targetRaw.employeeId === 'string' ? { employeeId: targetRaw.employeeId } : {}),
    },
    metadata: metadataRaw,
  };
}

function buildAuditDeps(): AuditCoreDependencies {
  const db = getNamedFirestore();
  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    queryAuditLogs: async ({
      tenantId,
      eventType,
      outcome,
      actorUid,
      targetResourceType,
      targetResourceId,
      fromIso,
      toIso,
      limit,
      cursor,
    }) => {
      let q: Query = db.collection('auditLogs').where('tenantId', '==', tenantId);
      if (eventType) {
        q = q.where('eventType', '==', eventType);
      } else if (outcome) {
        q = q.where('outcome', '==', outcome);
      } else if (actorUid) {
        q = q.where('actor.uid', '==', actorUid);
      } else if (targetResourceType) {
        q = q.where('target.resourceType', '==', targetResourceType);
      } else if (targetResourceId) {
        q = q.where('target.resourceId', '==', targetResourceId);
      }
      if (fromIso) {
        q = q.where('occurredAtIso', '>=', fromIso);
      }
      if (toIso) {
        q = q.where('occurredAtIso', '<=', toIso);
      }
      q = q.orderBy('occurredAtIso', 'desc').orderBy(FieldPath.documentId(), 'asc');

      if (cursor) {
        const cursorSnap = await db.collection('auditLogs').doc(cursor).get();
        if (!cursorSnap.exists || cursorSnap.get('tenantId') !== tenantId) {
          throw new ProvisioningError('invalid-argument', 'Invalid pagination cursor.');
        }
        q = q.startAfter(cursorSnap);
      }

      const snap = await q.limit(limit + 1).get();
      const hasMore = snap.docs.length > limit;
      const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
      const records = pageDocs.map((d) => parseFirestoreAuditDoc(d.id, d.data()));
      const nextCursor = hasMore && records.length > 0 ? records[records.length - 1].eventId : null;
      return { records, nextCursor };
    },
    getAuditLogById: async (eventId: string) => {
      const snap = await db.collection('auditLogs').doc(eventId).get();
      if (!snap.exists) return null;
      const data = snap.data();
      return data ? parseFirestoreAuditDoc(snap.id, data) : null;
    },
  };
}

function parseFirestoreInvitationDoc(
  docId: string,
  data: Record<string, unknown>
): InvitationRecord {
  const statusRaw = typeof data.status === 'string' ? data.status : 'FAILED';
  return {
    invitationId: typeof data.invitationId === 'string' ? data.invitationId : docId,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeDocId: typeof data.employeeDocId === 'string' ? data.employeeDocId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    workEmail: typeof data.workEmail === 'string' ? data.workEmail : '',
    role: data.role as InvitationRecord['role'],
    targetUid: typeof data.targetUid === 'string' ? data.targetUid : '',
    status: (isValidInvitationStatus(statusRaw) ? statusRaw : 'FAILED') as InvitationStatus,
    expiresAt: toIsoStringOrNull(data.expiresAt) ?? new Date(0).toISOString(),
    sentAt: toIsoStringOrNull(data.sentAt),
    attemptCount: typeof data.attemptCount === 'number' ? data.attemptCount : 0,
    acceptedAt: toIsoStringOrNull(data.acceptedAt),
    revokedAt: toIsoStringOrNull(data.revokedAt),
    lastErrorCode: typeof data.lastErrorCode === 'string' ? data.lastErrorCode : null,
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

function buildInvitationDeps(options?: {
  bindEmailSecret?: boolean;
}): InvitationCoreDependencies {
  const db = getNamedFirestore();
  const adminAuth = getAuth(getAdminApp());
  const appUrl = process.env.APP_URL?.trim();
  const actionCodeSettings = appUrl ? { url: appUrl, handleCodeInApp: false } : undefined;

  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    getAuthUserByEmail: async (email: string) => {
      try {
        const userRecord = await adminAuth.getUserByEmail(email);
        return {
          uid: userRecord.uid,
          email: userRecord.email ?? null,
          emailVerified: userRecord.emailVerified === true,
          disabled: userRecord.disabled === true,
        };
      } catch (err: unknown) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-not-found') {
          return null;
        }
        throw err;
      }
    },
    createAuthUser: async ({ email, password, displayName, disabled }) => {
      const created = await adminAuth.createUser({
        email,
        password,
        displayName,
        disabled,
        emailVerified: false,
      });
      return { uid: created.uid };
    },
    deleteAuthUser: async (uid: string) => {
      await adminAuth.deleteUser(uid);
    },
    setAuthUserDisabled: async (uid: string, disabled: boolean) => {
      await adminAuth.updateUser(uid, { disabled });
    },
    revokeRefreshTokens: async (uid: string) => {
      await adminAuth.revokeRefreshTokens(uid);
    },
    generatePasswordResetLink: async (email: string) =>
      adminAuth.generatePasswordResetLink(email, actionCodeSettings),
    generateEmailVerificationLink: async (email: string) =>
      adminAuth.generateEmailVerificationLink(email, actionCodeSettings),
    sendInvitationEmail: createWebhookEmailDeliveryAdapter(
      options?.bindEmailSecret ? emailWebhookKey.value() : undefined
    ),
    generateInitialSecret: generateSecureInitialPassword,
    generateInvitationId: () => `inv_${randomUUID().replace(/-/g, '')}`,
    runInvitationTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getEmployee: async (employeeDocId: string) => {
            const snap = await tx.get(db.collection('employees').doc(employeeDocId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreEmployeeDoc(snap.id, data) : null;
          },
          setEmployeeUserUid: async (employeeDocId: string, userUid: string) => {
            tx.update(db.collection('employees').doc(employeeDocId), {
              userUid,
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          getUserProfile: async (uid: string) => {
            const snap = await tx.get(db.collection('users').doc(uid));
            if (!snap.exists) return null;
            const data = snap.data();
            if (!data) return null;
            return {
              uid: typeof data.uid === 'string' ? data.uid : snap.id,
              email: typeof data.email === 'string' ? data.email : '',
              displayName: typeof data.displayName === 'string' ? data.displayName : '',
              role: data.role as StoredUserProfileRecord['role'],
              status: (isValidAccountStatus(data.status)
                ? data.status
                : 'INACTIVE') as UserAccountStatus,
              tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
              employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
            };
          },
          setUserProfile: async (profile: StoredUserProfileRecord) => {
            tx.set(db.collection('users').doc(profile.uid), {
              ...profile,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          updateUserProfileStatus: async (uid: string, status: StoredUserProfileRecord['status']) => {
            tx.update(db.collection('users').doc(uid), {
              status,
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          getInvitation: async (invitationId: string) => {
            const snap = await tx.get(db.collection('invitations').doc(invitationId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreInvitationDoc(snap.id, data) : null;
          },
          getActiveInvitationForEmployee: async (tenantId: string, employeeDocId: string) => {
            const q = db
              .collection('invitations')
              .where('tenantId', '==', tenantId)
              .where('employeeDocId', '==', employeeDocId)
              .where('status', '==', 'INVITED')
              .limit(1);
            const snap = await tx.get(q);
            if (snap.empty) return null;
            const d = snap.docs[0];
            return parseFirestoreInvitationDoc(d.id, d.data());
          },
          setInvitation: async (invitation: InvitationRecord) => {
            tx.set(db.collection('invitations').doc(invitation.invitationId), {
              ...invitation,
              expiresAt: Timestamp.fromDate(new Date(invitation.expiresAt)),
              sentAt: invitation.sentAt ? Timestamp.fromDate(new Date(invitation.sentAt)) : null,
              acceptedAt: invitation.acceptedAt
                ? Timestamp.fromDate(new Date(invitation.acceptedAt))
                : null,
              revokedAt: invitation.revokedAt
                ? Timestamp.fromDate(new Date(invitation.revokedAt))
                : null,
              createdAt: Timestamp.fromDate(new Date(invitation.createdAt)),
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          writeAuditEvent: async (event: AuditEventRecord) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
    queryInvitations: async ({ tenantId, status, employeeId, limit: maxLimit, cursor }) => {
      let q: Query = db.collection('invitations').where('tenantId', '==', tenantId);
      if (employeeId) {
        q = q.where('employeeId', '==', employeeId);
      }
      const docs = await fetchAllMatchingDocs(q);
      const invitations = docs
        .map((d) => parseFirestoreInvitationDoc(d.id, d.data()))
        .filter((inv) => {
          if (inv.tenantId !== tenantId) return false;
          if (status && inv.status !== status) return false;
          if (employeeId && inv.employeeId !== employeeId) return false;
          return true;
        })
        .sort((a, b) => {
          const createdCmp = b.createdAt.localeCompare(a.createdAt);
          return createdCmp !== 0 ? createdCmp : a.invitationId.localeCompare(b.invitationId);
        });

      const { items: page, nextCursor } = paginateSortedByCursor(
        invitations,
        (inv) => inv.invitationId,
        maxLimit,
        cursor
      );
      return { invitations: page, nextCursor };
    },
    findInvitedInvitationForUid: async (uid: string) => {
      const snap = await db
        .collection('invitations')
        .where('targetUid', '==', uid)
        .where('status', '==', 'INVITED')
        .limit(1)
        .get();
      if (snap.empty) return null;
      const d = snap.docs[0];
      return parseFirestoreInvitationDoc(d.id, d.data());
    },
  };
}

function buildTenantDeps(): TenantCoreDependencies {
  const db = getNamedFirestore();
  const adminAuth = getAuth(getAdminApp());
  return {
    getPlatformAdmin: fetchStoredPlatformAdmin,
    getAuthUserByUid: async (uid: string) => {
      try {
        const userRecord = await adminAuth.getUser(uid);
        return {
          uid: userRecord.uid,
          email: userRecord.email ?? null,
          emailVerified: userRecord.emailVerified === true,
          disabled: userRecord.disabled === true,
          displayName: userRecord.displayName ?? null,
        };
      } catch (err: unknown) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-not-found') {
          return null;
        }
        throw err;
      }
    },
    getTenantById: fetchStoredTenantRecord,
    listTenants: async ({ limit, cursor }) => {
      let q: Query = db.collection('tenants').orderBy(FieldPath.documentId());
      if (cursor) {
        q = q.startAfter(cursor);
      }
      const snap = await q.limit(limit + 1).get();
      const hasMore = snap.docs.length > limit;
      const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
      const tenants = pageDocs.map((d) => parseFirestoreTenantDoc(d.id, d.data()));
      const nextCursor =
        hasMore && tenants.length > 0 ? tenants[tenants.length - 1].tenantId : null;
      return { tenants, nextCursor };
    },
    runTenantTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getTenant: async (tenantId: string) => {
            const snap = await tx.get(db.collection('tenants').doc(tenantId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreTenantDoc(snap.id, data) : null;
          },
          setTenant: async (tenant: TenantRecord, options?: { createOnly?: boolean }) => {
            const ref = db.collection('tenants').doc(tenant.tenantId);
            const payload = {
              ...tenant,
              createdAt: Timestamp.fromDate(new Date(tenant.createdAt)),
              updatedAt: FieldValue.serverTimestamp(),
            };
            if (options?.createOnly) {
              tx.create(ref, payload);
            } else {
              tx.set(ref, payload);
            }
          },
          getPlatformAdmin: async (uid: string) => {
            const snap = await tx.get(db.collection('platformAdmins').doc(uid));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestorePlatformAdminDoc(snap.id, data) : null;
          },
          setPlatformAdmin: async (admin: PlatformAdminRecord) => {
            tx.set(db.collection('platformAdmins').doc(admin.uid), {
              ...admin,
              createdAt: Timestamp.fromDate(new Date(admin.createdAt)),
              updatedAt: FieldValue.serverTimestamp(),
            });
          },
          writeAuditEvent: async (event: AuditEventRecord) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
  };
}

function toIsoStringOrNull(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  return null;
}

function parseFirestoreAttendanceDoc(
  docId: string,
  data: Record<string, unknown>
): AttendanceRecordDoc {
  return {
    attendanceId: typeof data.attendanceId === 'string' ? data.attendanceId : docId,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    userUid: typeof data.userUid === 'string' ? data.userUid : '',
    workDate: typeof data.workDate === 'string' ? data.workDate : '',
    checkInAt: toIsoStringOrNull(data.checkInAt),
    checkOutAt: toIsoStringOrNull(data.checkOutAt),
    workedMinutes: typeof data.workedMinutes === 'number' ? data.workedMinutes : 0,
    attendanceStatus: data.attendanceStatus as AttendanceRecordDoc['attendanceStatus'],
    checkInState: data.checkInState as AttendanceRecordDoc['checkInState'],
    source: data.source as AttendanceRecordDoc['source'],
    latestCorrectionId: typeof data.latestCorrectionId === 'string' ? data.latestCorrectionId : null,
    latestCorrectionStatus:
      (data.latestCorrectionStatus as AttendanceRecordDoc['latestCorrectionStatus']) ?? null,
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
    checkInIdempotencyKey:
      typeof data.checkInIdempotencyKey === 'string' ? data.checkInIdempotencyKey : null,
    checkOutIdempotencyKey:
      typeof data.checkOutIdempotencyKey === 'string' ? data.checkOutIdempotencyKey : null,
  };
}

function serializeAttendanceDocForFirestore(record: AttendanceRecordDoc): Record<string, unknown> {
  return {
    attendanceId: record.attendanceId,
    tenantId: record.tenantId,
    employeeId: record.employeeId,
    userUid: record.userUid,
    workDate: record.workDate,
    checkInAt: record.checkInAt ? Timestamp.fromDate(new Date(record.checkInAt)) : null,
    checkOutAt: record.checkOutAt ? Timestamp.fromDate(new Date(record.checkOutAt)) : null,
    workedMinutes: record.workedMinutes,
    attendanceStatus: record.attendanceStatus,
    checkInState: record.checkInState,
    source: record.source,
    latestCorrectionId: record.latestCorrectionId,
    latestCorrectionStatus: record.latestCorrectionStatus,
    createdAt: Timestamp.fromDate(new Date(record.createdAt)),
    updatedAt: FieldValue.serverTimestamp(),
    createdByUid: record.createdByUid,
    updatedByUid: record.updatedByUid,
    checkInIdempotencyKey: record.checkInIdempotencyKey ?? null,
    checkOutIdempotencyKey: record.checkOutIdempotencyKey ?? null,
  };
}

function parseSnapshot(raw: unknown): AttendanceSnapshot {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    checkInAt: toIsoStringOrNull(s.checkInAt),
    checkOutAt: toIsoStringOrNull(s.checkOutAt),
    workedMinutes: typeof s.workedMinutes === 'number' ? s.workedMinutes : 0,
    attendanceStatus: s.attendanceStatus as AttendanceSnapshot['attendanceStatus'],
    checkInState: s.checkInState as AttendanceSnapshot['checkInState'],
  };
}

function parseFirestoreCorrectionDoc(
  docId: string,
  data: Record<string, unknown>
): AttendanceCorrectionDoc {
  return {
    correctionId: typeof data.correctionId === 'string' ? data.correctionId : docId,
    attendanceId: typeof data.attendanceId === 'string' ? data.attendanceId : '',
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    requesterUid: typeof data.requesterUid === 'string' ? data.requesterUid : '',
    workDate: typeof data.workDate === 'string' ? data.workDate : '',
    originalSnapshot: parseSnapshot(data.originalSnapshot),
    requestedCheckInAt: toIsoStringOrNull(data.requestedCheckInAt) ?? '',
    requestedCheckOutAt: toIsoStringOrNull(data.requestedCheckOutAt) ?? '',
    requestedStatus: data.requestedStatus as AttendanceCorrectionDoc['requestedStatus'],
    reason: typeof data.reason === 'string' ? data.reason : '',
    status: data.status as AttendanceCorrectionDoc['status'],
    createdAt: toIsoStringOrNull(data.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoStringOrNull(data.updatedAt) ?? new Date(0).toISOString(),
    reviewedByUid: typeof data.reviewedByUid === 'string' ? data.reviewedByUid : null,
    reviewedByRole: (data.reviewedByRole as AttendanceCorrectionDoc['reviewedByRole']) ?? null,
    reviewedAt: toIsoStringOrNull(data.reviewedAt),
    reviewReason: typeof data.reviewReason === 'string' ? data.reviewReason : null,
    appliedSnapshot: data.appliedSnapshot ? parseSnapshot(data.appliedSnapshot) : null,
  };
}

function serializeCorrectionDocForFirestore(
  corr: AttendanceCorrectionDoc
): Record<string, unknown> {
  return {
    correctionId: corr.correctionId,
    attendanceId: corr.attendanceId,
    tenantId: corr.tenantId,
    employeeId: corr.employeeId,
    requesterUid: corr.requesterUid,
    workDate: corr.workDate,
    originalSnapshot: corr.originalSnapshot,
    requestedCheckInAt: Timestamp.fromDate(new Date(corr.requestedCheckInAt)),
    requestedCheckOutAt: Timestamp.fromDate(new Date(corr.requestedCheckOutAt)),
    requestedStatus: corr.requestedStatus,
    reason: corr.reason,
    status: corr.status,
    createdAt: Timestamp.fromDate(new Date(corr.createdAt)),
    updatedAt: FieldValue.serverTimestamp(),
    reviewedByUid: corr.reviewedByUid,
    reviewedByRole: corr.reviewedByRole,
    reviewedAt: corr.reviewedAt ? Timestamp.fromDate(new Date(corr.reviewedAt)) : null,
    reviewReason: corr.reviewReason,
    appliedSnapshot: corr.appliedSnapshot,
  };
}

/**
 * Fetches all Firestore documents matching a tenant-scoped query in bounded batches
 * using `startAfter` so large collections are never silently truncated at 300/500 docs.
 */
async function fetchAllMatchingDocs(
  baseQuery: Query,
  batchSize = 500
): Promise<QueryDocumentSnapshot[]> {
  const docs: QueryDocumentSnapshot[] = [];
  let lastDoc: QueryDocumentSnapshot | null = null;

  while (true) {
    const pagedQuery: Query = lastDoc
      ? baseQuery.startAfter(lastDoc).limit(batchSize)
      : baseQuery.limit(batchSize);
    const snap = await pagedQuery.get();
    if (snap.empty) {
      break;
    }
    docs.push(...snap.docs);
    if (snap.docs.length < batchSize) {
      break;
    }
    lastDoc = snap.docs[snap.docs.length - 1];
  }

  return docs;
}

/**
 * Slices a deterministically sorted list using an opaque document-ID cursor.
 */
function paginateSortedByCursor<T>(
  sortedItems: readonly T[],
  getId: (item: T) => string,
  limit: number,
  cursor?: string | null
): { items: T[]; nextCursor: string | null } {
  let remaining = sortedItems;
  if (cursor) {
    const idx = remaining.findIndex((item) => getId(item) === cursor);
    if (idx >= 0) {
      remaining = remaining.slice(idx + 1);
    }
  }
  const page = remaining.slice(0, limit);
  const nextCursor =
    remaining.length > limit && page.length > 0 ? getId(page[page.length - 1]) : null;
  return { items: page, nextCursor };
}

function buildAttendanceDeps(): AttendanceCoreDependencies {
  const db = getNamedFirestore();
  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    /**
     * Resolves verified reporting relationships strictly from server-owned `/employees`
     * documents (never client-supplied IDs) using bounded batch traversal (no 200-doc cap).
     * Returns `[]` safely when `/employees` has not yet been populated for the tenant.
     */
    getDirectReportEmployeeIds: async (tenantId: string, managerEmployeeId: string) => {
      const q: Query = db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('managerId', '==', managerEmployeeId);
      const docs = await fetchAllMatchingDocs(q, 500);
      const uniqueIds = new Set<string>();
      for (const d of docs) {
        const empId = d.get('employeeId');
        const resolved = typeof empId === 'string' && empId.trim() ? empId.trim() : d.id;
        if (resolved) {
          uniqueIds.add(resolved);
        }
      }
      return Array.from(uniqueIds).sort((a, b) => a.localeCompare(b));
    },
    isTeamHierarchyReady: async (tenantId: string) => {
      const snap = await db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .limit(1)
        .get();
      return !snap.empty;
    },
    runTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getAttendanceRecord: async (attendanceId: string) => {
            const snap = await tx.get(db.collection('attendance').doc(attendanceId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreAttendanceDoc(snap.id, data) : null;
          },
          setAttendanceRecord: async (record: AttendanceRecordDoc) => {
            tx.set(
              db.collection('attendance').doc(record.attendanceId),
              serializeAttendanceDocForFirestore(record)
            );
          },
          getCorrection: async (correctionId: string) => {
            const snap = await tx.get(db.collection('attendanceCorrections').doc(correctionId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreCorrectionDoc(snap.id, data) : null;
          },
          setCorrection: async (correction: AttendanceCorrectionDoc) => {
            tx.set(
              db.collection('attendanceCorrections').doc(correction.correctionId),
              serializeCorrectionDocForFirestore(correction)
            );
          },
          writeAuditEvent: async (event) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
    queryAttendanceRecords: async ({
      tenantId,
      employeeIds,
      fromDate,
      toDate,
      status,
      limit: maxLimit,
      cursor,
    }) => {
      // Query strictly inside tenantId; apply server-side scope, date, status, and cursor pagination
      let q: Query = db.collection('attendance').where('tenantId', '==', tenantId);
      if (employeeIds && employeeIds.length === 1) {
        q = q.where('employeeId', '==', employeeIds[0]);
      }
      const docs = await fetchAllMatchingDocs(q);
      const allowedSet = employeeIds ? new Set(employeeIds) : null;

      const records = docs
        .map((d) => parseFirestoreAttendanceDoc(d.id, d.data()))
        .filter((r) => {
          if (r.tenantId !== tenantId) return false;
          if (allowedSet && !allowedSet.has(r.employeeId)) return false;
          if (fromDate && r.workDate < fromDate) return false;
          if (toDate && r.workDate > toDate) return false;
          if (status && r.attendanceStatus !== status) return false;
          return true;
        })
        .sort((a, b) => {
          const dateCmp = b.workDate.localeCompare(a.workDate);
          return dateCmp !== 0 ? dateCmp : a.employeeId.localeCompare(b.employeeId);
        });

      const { items: page, nextCursor } = paginateSortedByCursor(
        records,
        (r) => r.attendanceId,
        maxLimit,
        cursor
      );
      return { records: page, nextCursor };
    },
    queryCorrections: async ({ tenantId, employeeIds, status, limit: maxLimit, cursor }) => {
      let q: Query = db.collection('attendanceCorrections').where('tenantId', '==', tenantId);
      if (employeeIds && employeeIds.length === 1) {
        q = q.where('employeeId', '==', employeeIds[0]);
      }
      const docs = await fetchAllMatchingDocs(q);
      const allowedSet = employeeIds ? new Set(employeeIds) : null;

      const corrections = docs
        .map((d) => parseFirestoreCorrectionDoc(d.id, d.data()))
        .filter((c) => {
          if (c.tenantId !== tenantId) return false;
          if (allowedSet && !allowedSet.has(c.employeeId)) return false;
          if (status && c.status !== status) return false;
          return true;
        })
        .sort((a, b) => {
          const createdCmp = b.createdAt.localeCompare(a.createdAt);
          return createdCmp !== 0 ? createdCmp : a.correctionId.localeCompare(b.correctionId);
        });

      const { items: page, nextCursor } = paginateSortedByCursor(
        corrections,
        (c) => c.correctionId,
        maxLimit,
        cursor
      );
      return { corrections: page, nextCursor };
    },
    generateCorrectionId: () => `corr_${randomUUID().replace(/-/g, '')}`,
  };
}

function mapAttendanceError(err: unknown, fallbackMessage: string): never {
  if (err instanceof ProvisioningError) {
    throw new HttpsError(err.code, err.message);
  }
  throw new HttpsError('internal', fallbackMessage);
}

/**
 * Generates a cryptographically secure 14-character initial password
 * containing uppercase, lowercase, digits, and safe special characters.
 */
function generateSecureInitialPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[randomInt(upper.length)],
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
    digits[randomInt(digits.length)],
    symbols[randomInt(symbols.length)],
  ];

  while (chars.length < 14) {
    chars.push(all[randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export const provisionEmployeeAccount = onCall<Partial<ProvisionEmployeeInput>>(
  { region: 'us-central1' },
  async (request) => {
    const adminAuth = getAuth(getAdminApp());
    const db = getNamedFirestore();
    const callerAuth = extractCallerAuth(request.auth);

    try {
      return await executeProvisionEmployeeAccount(callerAuth, request.data, {
        getCallerProfile: fetchStoredUserProfile,
        getTenantById: fetchStoredTenantRecord,
        createAuthUser: async ({ email, password, displayName, disabled }) => {
          const created = await adminAuth.createUser({
            email,
            password,
            displayName,
            emailVerified: false,
            disabled,
          });
          return { uid: created.uid };
        },
        deleteAuthUser: async (uid: string) => {
          await adminAuth.deleteUser(uid);
        },
        writeUserProfile: async (profile: StoredUserProfileRecord) => {
          await db.collection('users').doc(profile.uid).set({
            uid: profile.uid,
            email: profile.email,
            displayName: profile.displayName,
            tenantId: profile.tenantId,
            employeeId: profile.employeeId,
            role: profile.role,
            status: profile.status,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        },
        generateInitialPassword: generateSecureInitialPassword,
        onAuditEvent: writeAuditEventToFirestore,
      });
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while provisioning the employee account.');
    }
  }
);

export const updateEmployeeAccountStatus = onCall<Partial<UpdateEmployeeAccountStatusInput>>(
  { region: 'us-central1' },
  async (request) => {
    const adminAuth = getAuth(getAdminApp());
    const db = getNamedFirestore();
    const callerAuth = extractCallerAuth(request.auth);

    try {
      return await executeUpdateEmployeeAccountStatus(callerAuth, request.data, {
        getUserProfile: fetchStoredUserProfile,
        getTenantById: fetchStoredTenantRecord,
        getAuthUserDisabled: async (uid: string) => {
          const userRecord = await adminAuth.getUser(uid);
          return userRecord.disabled === true;
        },
        setAuthUserDisabled: async (uid: string, disabled: boolean) => {
          await adminAuth.updateUser(uid, { disabled });
        },
        updateUserProfileStatus: async (uid: string, status: UserAccountStatus) => {
          await db.collection('users').doc(uid).update({
            status,
            updatedAt: FieldValue.serverTimestamp(),
          });
        },
        revokeRefreshTokens: async (uid: string) => {
          await adminAuth.revokeRefreshTokens(uid);
        },
        onAuditEvent: writeAuditEventToFirestore,
      });
    } catch (err: unknown) {
      mapAttendanceError(
        err,
        'An unexpected error occurred while synchronizing employee account status.'
      );
    }
  }
);

export const attendanceCheckIn = onCall<Partial<AttendanceCheckInInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeAttendanceCheckIn(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while recording check-in.');
    }
  }
);

export const attendanceCheckOut = onCall<Partial<AttendanceCheckOutInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeAttendanceCheckOut(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while recording check-out.');
    }
  }
);

export const listAttendanceRecords = onCall<Partial<ListAttendanceInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListAttendanceRecords(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while loading attendance records.');
    }
  }
);

export const requestAttendanceCorrection = onCall<Partial<RequestAttendanceCorrectionInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeRequestAttendanceCorrection(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(
        err,
        'An unexpected error occurred while submitting the attendance correction request.'
      );
    }
  }
);

export const reviewAttendanceCorrection = onCall<Partial<ReviewAttendanceCorrectionInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeReviewAttendanceCorrection(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(
        err,
        'An unexpected error occurred while reviewing the attendance correction request.'
      );
    }
  }
);

export const listAttendanceCorrections = onCall<Partial<ListAttendanceCorrectionsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListAttendanceCorrections(
        extractCallerAuth(request.auth),
        request.data,
        buildAttendanceDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(
        err,
        'An unexpected error occurred while loading attendance correction records.'
      );
    }
  }
);

export const createTenant = onCall<Partial<CreateTenantInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeCreateTenant(
        extractCallerAuth(request.auth),
        request.data,
        buildTenantDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while creating the tenant.');
    }
  }
);

export const updateTenantStatus = onCall<Partial<UpdateTenantStatusInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpdateTenantStatus(
        extractCallerAuth(request.auth),
        request.data,
        buildTenantDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while updating tenant status.');
    }
  }
);

export const listTenantsMetadata = onCall<Partial<ListTenantsMetadataInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListTenantsMetadata(
        extractCallerAuth(request.auth),
        buildTenantDeps(),
        request.data
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while listing tenant metadata.');
    }
  }
);

export const assignPlatformAdmin = onCall<Partial<AssignPlatformAdminInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeAssignPlatformAdmin(
        extractCallerAuth(request.auth),
        request.data,
        buildTenantDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while managing platform administrator.');
    }
  }
);

export const createEmployee = onCall<Partial<CreateEmployeeInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeCreateEmployee(
        extractCallerAuth(request.auth),
        request.data,
        buildEmployeeDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while creating employee record.');
    }
  }
);

export const updateEmployee = onCall<Partial<UpdateEmployeeInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpdateEmployee(
        extractCallerAuth(request.auth),
        request.data,
        buildEmployeeDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while updating employee record.');
    }
  }
);

export const listEmployees = onCall<Partial<ListEmployeesInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListEmployees(
        extractCallerAuth(request.auth),
        request.data,
        buildEmployeeDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while listing employee records.');
    }
  }
);

export const updateOwnPersonalProfile = onCall<Partial<UpdateOwnPersonalProfileInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpdateOwnPersonalProfile(
        extractCallerAuth(request.auth),
        request.data,
        buildEmployeeDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while updating your personal profile.');
    }
  }
);

export const listAuditLogs = onCall<Partial<ListAuditLogsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListAuditLogs(
        extractCallerAuth(request.auth),
        request.data,
        buildAuditDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while listing audit logs.');
    }
  }
);

export const getAuditLogDetails = onCall<Partial<GetAuditLogDetailsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeGetAuditLogDetails(
        extractCallerAuth(request.auth),
        request.data,
        buildAuditDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while loading audit log details.');
    }
  }
);

export const inviteEmployee = onCall<Partial<InviteEmployeeInput>>(
  { region: 'us-central1', secrets: [emailWebhookKey] },
  async (request) => {
    try {
      return await executeInviteEmployee(
        extractCallerAuth(request.auth),
        request.data,
        buildInvitationDeps({ bindEmailSecret: true })
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while inviting the employee.');
    }
  }
);

export const resendEmployeeInvitation = onCall<Partial<ResendInvitationInput>>(
  { region: 'us-central1', secrets: [emailWebhookKey] },
  async (request) => {
    try {
      return await executeResendInvitation(
        extractCallerAuth(request.auth),
        request.data,
        buildInvitationDeps({ bindEmailSecret: true })
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while resending the invitation.');
    }
  }
);

export const revokeEmployeeInvitation = onCall<Partial<RevokeInvitationInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeRevokeInvitation(
        extractCallerAuth(request.auth),
        request.data,
        buildInvitationDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while revoking the invitation.');
    }
  }
);

export const listEmployeeInvitations = onCall<Partial<ListInvitationsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListInvitations(
        extractCallerAuth(request.auth),
        request.data,
        buildInvitationDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while listing employee invitations.');
    }
  }
);

export const completeEmployeeActivation = onCall<Record<string, never>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeCompleteEmployeeActivation(
        extractCallerAuth(request.auth),
        buildInvitationDeps()
      );
    } catch (err: unknown) {
      mapAttendanceError(err, 'An unexpected error occurred while completing account activation.');
    }
  }
);

function mapLeaveError(err: unknown, fallbackMessage: string): never {
  if (err instanceof LeaveCoreError || err instanceof ProvisioningError) {
    throw new HttpsError(err.code, err.message);
  }
  throw new HttpsError('internal', fallbackMessage);
}

function parseFirestoreLeaveRequestDoc(
  id: string,
  data: Record<string, unknown>
): LeaveRequestDoc {
  return {
    leaveId: typeof data.leaveId === 'string' ? data.leaveId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    requesterUid: typeof data.requesterUid === 'string' ? data.requesterUid : '',
    leaveType: (data.leaveType as LeaveRequestDoc['leaveType']) ?? 'PL',
    fromDate: typeof data.fromDate === 'string' ? data.fromDate : '',
    toDate: typeof data.toDate === 'string' ? data.toDate : '',
    dayUnit: (data.dayUnit as LeaveRequestDoc['dayUnit']) ?? 'FULL_DAY',
    halfDaySession: (data.halfDaySession as LeaveRequestDoc['halfDaySession']) ?? null,
    days: typeof data.days === 'number' ? data.days : 0,
    leaveYear: typeof data.leaveYear === 'number' ? data.leaveYear : 0,
    reason: typeof data.reason === 'string' ? data.reason : '',
    status: (data.status as LeaveRequestDoc['status']) ?? 'PENDING',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    reviewedByUid: typeof data.reviewedByUid === 'string' ? data.reviewedByUid : null,
    reviewedByRole: (data.reviewedByRole as LeaveRequestDoc['reviewedByRole']) ?? null,
    reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : null,
    reviewComment: typeof data.reviewComment === 'string' ? data.reviewComment : null,
    cancelledByUid: typeof data.cancelledByUid === 'string' ? data.cancelledByUid : null,
    cancelledAt: typeof data.cancelledAt === 'string' ? data.cancelledAt : null,
    cancellationReason: typeof data.cancellationReason === 'string' ? data.cancellationReason : null,
    idempotencyKey: typeof data.idempotencyKey === 'string' ? data.idempotencyKey : null,
  };
}

function parseFirestoreLeaveBalanceDoc(
  id: string,
  data: Record<string, unknown>
): LeaveBalanceDoc {
  const base = createEmptyEntitlementMap();
  const rawEnt =
    data.entitlements && typeof data.entitlements === 'object'
      ? (data.entitlements as Record<string, Record<string, unknown>>)
      : {};
  for (const key of ['PL', 'CL', 'SL', 'CO'] as const) {
    const b = rawEnt[key];
    if (b && typeof b === 'object') {
      base[key] = {
        allocated: typeof b.allocated === 'number' ? b.allocated : 0,
        used: typeof b.used === 'number' ? b.used : 0,
        pending: typeof b.pending === 'number' ? b.pending : 0,
        available: typeof b.available === 'number' ? b.available : 0,
      };
    }
  }
  return {
    balanceId: typeof data.balanceId === 'string' ? data.balanceId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    leaveYear: typeof data.leaveYear === 'number' ? data.leaveYear : 0,
    entitlements: base,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

function parseFirestoreHolidayDoc(
  id: string,
  data: Record<string, unknown>
): TenantHolidayDoc {
  return {
    holidayId: typeof data.holidayId === 'string' ? data.holidayId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    date: typeof data.date === 'string' ? data.date : '',
    name: typeof data.name === 'string' ? data.name : '',
    state: typeof data.state === 'string' ? data.state : 'National',
    optional: Boolean(data.optional),
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
  };
}

function buildLeaveDeps(): LeaveCoreDependencies {
  const db = getNamedFirestore();
  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    getDirectReportEmployeeIds: async (tenantId: string, managerEmployeeId: string) => {
      const q: Query = db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('managerId', '==', managerEmployeeId);
      const docs = await fetchAllMatchingDocs(q, 500);
      const uniqueIds = new Set<string>();
      for (const d of docs) {
        const empId = d.get('employeeId');
        const resolved = typeof empId === 'string' && empId.trim() ? empId.trim() : d.id;
        if (resolved) uniqueIds.add(resolved);
      }
      return Array.from(uniqueIds).sort((a, b) => a.localeCompare(b));
    },
    isTeamHierarchyReady: async (tenantId: string) => {
      const snap = await db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .limit(1)
        .get();
      return !snap.empty;
    },
    employeeExistsInTenant: async (tenantId: string, employeeId: string) => {
      const snap = await db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('employeeId', '==', employeeId)
        .limit(1)
        .get();
      return !snap.empty;
    },
    runTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getLeaveRequest: async (leaveId: string) => {
            const snap = await tx.get(db.collection('leaves').doc(leaveId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreLeaveRequestDoc(snap.id, data) : null;
          },
          setLeaveRequest: async (request: LeaveRequestDoc) => {
            tx.set(db.collection('leaves').doc(request.leaveId), { ...request });
          },
          findEmployeeLeaveRequests: async (tenantId: string, employeeId: string) => {
            const snap = await tx.get(
              db
                .collection('leaves')
                .where('tenantId', '==', tenantId)
                .where('employeeId', '==', employeeId)
            );
            return snap.docs.map((d) => parseFirestoreLeaveRequestDoc(d.id, d.data()));
          },
          getLeaveBalance: async (balanceId: string) => {
            const snap = await tx.get(db.collection('leaveBalances').doc(balanceId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreLeaveBalanceDoc(snap.id, data) : null;
          },
          setLeaveBalance: async (balance: LeaveBalanceDoc) => {
            tx.set(db.collection('leaveBalances').doc(balance.balanceId), { ...balance });
          },
          getHoliday: async (holidayId: string) => {
            const snap = await tx.get(db.collection('holidays').doc(holidayId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreHolidayDoc(snap.id, data) : null;
          },
          setHoliday: async (holiday: TenantHolidayDoc) => {
            tx.set(db.collection('holidays').doc(holiday.holidayId), { ...holiday });
          },
          deleteHoliday: async (holidayId: string) => {
            tx.delete(db.collection('holidays').doc(holidayId));
          },
          listHolidaysForYear: async (tenantId: string, year: number) => {
            const snap = await tx.get(
              db
                .collection('holidays')
                .where('tenantId', '==', tenantId)
                .where('date', '>=', `${year}-01-01`)
                .where('date', '<=', `${year}-12-31`)
            );
            return snap.docs
              .map((d) => parseFirestoreHolidayDoc(d.id, d.data()))
              .sort((a, b) => a.date.localeCompare(b.date));
          },
          writeAuditEvent: async (event) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
    queryLeaveRequests: async ({
      tenantId,
      employeeIds,
      status,
      fromDate,
      toDate,
      limit: maxLimit,
      cursor,
    }) => {
      let q: Query = db.collection('leaves').where('tenantId', '==', tenantId);
      if (employeeIds && employeeIds.length === 1) {
        q = q.where('employeeId', '==', employeeIds[0]);
      } else if (status) {
        q = q.where('status', '==', status);
      }
      const docs = await fetchAllMatchingDocs(q);
      const allowedSet = employeeIds ? new Set(employeeIds) : null;
      const filtered = docs
        .map((d) => parseFirestoreLeaveRequestDoc(d.id, d.data()))
        .filter((r) => {
          if (r.tenantId !== tenantId) return false;
          if (allowedSet && !allowedSet.has(r.employeeId)) return false;
          if (status && r.status !== status) return false;
          if (fromDate && r.toDate < fromDate) return false;
          if (toDate && r.fromDate > toDate) return false;
          return true;
        })
        .sort((a, b) => {
          const byFrom = b.fromDate.localeCompare(a.fromDate);
          if (byFrom !== 0) return byFrom;
          const byCreated = b.createdAt.localeCompare(a.createdAt);
          return byCreated !== 0 ? byCreated : a.leaveId.localeCompare(b.leaveId);
        });
      const page = paginateSortedByCursor(filtered, (r) => r.leaveId, maxLimit, cursor);
      return { requests: page.items, nextCursor: page.nextCursor };
    },
    getLeaveBalanceReadonly: async (balanceId: string) => {
      const snap = await db.collection('leaveBalances').doc(balanceId).get();
      if (!snap.exists) return null;
      const data = snap.data();
      return data ? parseFirestoreLeaveBalanceDoc(snap.id, data) : null;
    },
    listHolidaysReadonly: async (tenantId: string, year: number) => {
      const snap = await db
        .collection('holidays')
        .where('tenantId', '==', tenantId)
        .where('date', '>=', `${year}-01-01`)
        .where('date', '<=', `${year}-12-31`)
        .get();
      return snap.docs
        .map((d) => parseFirestoreHolidayDoc(d.id, d.data()))
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    listOnLeaveTodayReadonly: async (tenantId: string, serverDate: string, employeeIds: string[] | null) => {
      const snap = await db
        .collection('leaves')
        .where('tenantId', '==', tenantId)
        .where('status', '==', 'APPROVED')
        .get();
      const allowedSet = employeeIds ? new Set(employeeIds) : null;
      return snap.docs
        .map((d) => parseFirestoreLeaveRequestDoc(d.id, d.data()))
        .filter(
          (r) =>
            r.tenantId === tenantId &&
            (!allowedSet || allowedSet.has(r.employeeId)) &&
            r.fromDate <= serverDate &&
            r.toDate >= serverDate
        );
    },
    generateLeaveId: () => `lv_${randomUUID()}`,
  };
}

export const getLeaveDashboard = onCall<Partial<GetLeaveDashboardInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeGetLeaveDashboard(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while loading the leave dashboard.');
    }
  }
);

export const applyLeave = onCall<Partial<ApplyLeaveInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeApplyLeave(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while submitting the leave request.');
    }
  }
);

export const cancelLeave = onCall<Partial<CancelLeaveInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeCancelLeave(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while cancelling the leave request.');
    }
  }
);

export const reviewLeaveRequest = onCall<Partial<ReviewLeaveInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeReviewLeave(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while reviewing the leave request.');
    }
  }
);

export const listLeaveRequests = onCall<Partial<ListLeaveRequestsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListLeaveRequests(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while listing leave requests.');
    }
  }
);

export const upsertLeaveEntitlement = onCall<Partial<UpsertLeaveEntitlementInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpsertLeaveEntitlement(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while updating leave entitlements.');
    }
  }
);

export const upsertTenantHoliday = onCall<Partial<UpsertTenantHolidayInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpsertTenantHoliday(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while saving the tenant holiday.');
    }
  }
);

export const deleteTenantHoliday = onCall<Partial<DeleteTenantHolidayInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeDeleteTenantHoliday(
        extractCallerAuth(request.auth),
        request.data,
        buildLeaveDeps()
      );
    } catch (err: unknown) {
      mapLeaveError(err, 'An unexpected error occurred while deleting the tenant holiday.');
    }
  }
);

function mapPayrollError(err: unknown, fallbackMessage: string): never {
  if (err instanceof PayrollCoreError || err instanceof ProvisioningError) {
    throw new HttpsError(err.code, err.message);
  }
  throw new HttpsError('internal', fallbackMessage);
}

function parseFirestoreSalaryStructureDoc(
  id: string,
  data: Record<string, unknown>
): SalaryStructureDoc {
  return {
    structureId: typeof data.structureId === 'string' ? data.structureId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    version: typeof data.version === 'number' && data.version >= 1 ? data.version : 1,
    effectiveFrom: typeof data.effectiveFrom === 'string' ? data.effectiveFrom : '',
    effectiveTo: typeof data.effectiveTo === 'string' ? data.effectiveTo : null,
    currency: 'INR',
    basicMonthly: typeof data.basicMonthly === 'number' ? data.basicMonthly : 0,
    allowancesMonthly: typeof data.allowancesMonthly === 'number' ? data.allowancesMonthly : 0,
    otherEarningsMonthly:
      typeof data.otherEarningsMonthly === 'number' ? data.otherEarningsMonthly : 0,
    fixedDeductionsMonthly:
      typeof data.fixedDeductionsMonthly === 'number' ? data.fixedDeductionsMonthly : 0,
    grossMonthly: typeof data.grossMonthly === 'number' ? data.grossMonthly : 0,
    netBaseMonthly: typeof data.netBaseMonthly === 'number' ? data.netBaseMonthly : 0,
    notes: typeof data.notes === 'string' ? data.notes : null,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
  };
}

function parseFirestorePeriodLockDoc(
  id: string,
  data: Record<string, unknown>
): PayrollPeriodLockDoc {
  return {
    lockId: typeof data.lockId === 'string' ? data.lockId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    runId: typeof data.runId === 'string' ? data.runId : '',
    periodCode: typeof data.periodCode === 'string' ? data.periodCode : '',
    periodStart: typeof data.periodStart === 'string' ? data.periodStart : '',
    periodEnd: typeof data.periodEnd === 'string' ? data.periodEnd : '',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
  };
}

function parseFirestorePayrollRunDoc(id: string, data: Record<string, unknown>): PayrollRunDoc {
  return {
    runId: typeof data.runId === 'string' ? data.runId : id,
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    periodCode: typeof data.periodCode === 'string' ? data.periodCode : '',
    periodStart: typeof data.periodStart === 'string' ? data.periodStart : '',
    periodEnd: typeof data.periodEnd === 'string' ? data.periodEnd : '',
    stage: (data.stage as PayrollRunDoc['stage']) ?? 'DRAFT',
    currency: 'INR',
    employeeCount: typeof data.employeeCount === 'number' ? data.employeeCount : 0,
    ineligibleCount: typeof data.ineligibleCount === 'number' ? data.ineligibleCount : 0,
    totalGross: typeof data.totalGross === 'number' ? data.totalGross : 0,
    totalDeductions: typeof data.totalDeductions === 'number' ? data.totalDeductions : 0,
    totalNet: typeof data.totalNet === 'number' ? data.totalNet : 0,
    preparedByUid: typeof data.preparedByUid === 'string' ? data.preparedByUid : '',
    modifiedByUids: Array.isArray(data.modifiedByUids)
      ? data.modifiedByUids.filter((u): u is string => typeof u === 'string')
      : [],
    calculationCount: typeof data.calculationCount === 'number' ? data.calculationCount : 0,
    lastCalculatedAt: typeof data.lastCalculatedAt === 'string' ? data.lastCalculatedAt : null,
    lastCalculatedByUid:
      typeof data.lastCalculatedByUid === 'string' ? data.lastCalculatedByUid : null,
    submittedForReviewAt:
      typeof data.submittedForReviewAt === 'string' ? data.submittedForReviewAt : null,
    submittedForReviewByUid:
      typeof data.submittedForReviewByUid === 'string' ? data.submittedForReviewByUid : null,
    approvedByUid: typeof data.approvedByUid === 'string' ? data.approvedByUid : null,
    approvedAt: typeof data.approvedAt === 'string' ? data.approvedAt : null,
    rejectedByUid: typeof data.rejectedByUid === 'string' ? data.rejectedByUid : null,
    rejectedAt: typeof data.rejectedAt === 'string' ? data.rejectedAt : null,
    reviewComment: typeof data.reviewComment === 'string' ? data.reviewComment : null,
    lockedByUid: typeof data.lockedByUid === 'string' ? data.lockedByUid : null,
    lockedAt: typeof data.lockedAt === 'string' ? data.lockedAt : null,
    exportedByUid: typeof data.exportedByUid === 'string' ? data.exportedByUid : null,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

function parseFirestorePayslipDoc(id: string, data: Record<string, unknown>): PayslipDoc {
  return {
    payslipId: typeof data.payslipId === 'string' ? data.payslipId : id,
    runId: typeof data.runId === 'string' ? data.runId : '',
    tenantId: typeof data.tenantId === 'string' ? data.tenantId : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    periodCode: typeof data.periodCode === 'string' ? data.periodCode : '',
    periodStart: typeof data.periodStart === 'string' ? data.periodStart : '',
    periodEnd: typeof data.periodEnd === 'string' ? data.periodEnd : '',
    stage: (data.stage as PayslipDoc['stage']) ?? 'DRAFT',
    currency: 'INR',
    salaryStructureId: typeof data.salaryStructureId === 'string' ? data.salaryStructureId : '',
    salaryStructureVersion:
      typeof data.salaryStructureVersion === 'number' ? data.salaryStructureVersion : 1,
    basicMonthly: typeof data.basicMonthly === 'number' ? data.basicMonthly : 0,
    allowancesMonthly: typeof data.allowancesMonthly === 'number' ? data.allowancesMonthly : 0,
    otherEarningsMonthly:
      typeof data.otherEarningsMonthly === 'number' ? data.otherEarningsMonthly : 0,
    grossMonthly: typeof data.grossMonthly === 'number' ? data.grossMonthly : 0,
    fixedDeductionsMonthly:
      typeof data.fixedDeductionsMonthly === 'number' ? data.fixedDeductionsMonthly : 0,
    netPay: typeof data.netPay === 'number' ? data.netPay : 0,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

function buildPayrollDeps(): PayrollCoreDependencies {
  const db = getNamedFirestore();
  return {
    getUserProfile: fetchStoredUserProfile,
    getTenantById: fetchStoredTenantRecord,
    getDirectReportEmployeeIds: async (tenantId: string, managerEmployeeId: string) => {
      const q: Query = db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('managerId', '==', managerEmployeeId);
      const docs = await fetchAllMatchingDocs(q, 500);
      const uniqueIds = new Set<string>();
      for (const d of docs) {
        const empId = d.get('employeeId');
        const resolved = typeof empId === 'string' && empId.trim() ? empId.trim() : d.id;
        if (resolved) uniqueIds.add(resolved);
      }
      return Array.from(uniqueIds).sort((a, b) => a.localeCompare(b));
    },
    employeeExistsInTenant: async (tenantId: string, employeeId: string) => {
      const snap = await db
        .collection('employees')
        .where('tenantId', '==', tenantId)
        .where('employeeId', '==', employeeId)
        .limit(1)
        .get();
      return !snap.empty;
    },
    listEligibleTenantEmployees: async (tenantId: string) => {
      const docs = await fetchAllMatchingDocs(
        db.collection('employees').where('tenantId', '==', tenantId)
      );
      return docs.map((d) => ({
        employeeId: String(d.get('employeeId') ?? d.id),
        employmentStatus: String(d.get('employmentStatus') ?? 'ACTIVE'),
      }));
    },
    runTransaction: async (fn) =>
      db.runTransaction(async (tx) =>
        fn({
          getSalaryStructure: async (structureId: string) => {
            const snap = await tx.get(db.collection('compensation').doc(structureId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestoreSalaryStructureDoc(snap.id, data) : null;
          },
          setSalaryStructure: async (doc: SalaryStructureDoc) => {
            tx.set(db.collection('compensation').doc(doc.structureId), { ...doc });
          },
          listEmployeeSalaryStructures: async (tenantId: string, employeeId: string) => {
            const snap = await tx.get(
              db
                .collection('compensation')
                .where('tenantId', '==', tenantId)
                .where('employeeId', '==', employeeId)
            );
            return snap.docs.map((d) => parseFirestoreSalaryStructureDoc(d.id, d.data()));
          },
          listTenantSalaryStructures: async (tenantId: string) => {
            const snap = await tx.get(
              db.collection('compensation').where('tenantId', '==', tenantId)
            );
            return snap.docs.map((d) => parseFirestoreSalaryStructureDoc(d.id, d.data()));
          },
          getPeriodLock: async (lockId: string) => {
            const snap = await tx.get(db.collection('payrollPeriodLocks').doc(lockId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestorePeriodLockDoc(snap.id, data) : null;
          },
          setPeriodLock: async (lock: PayrollPeriodLockDoc) => {
            tx.set(db.collection('payrollPeriodLocks').doc(lock.lockId), { ...lock });
          },
          getPayrollRun: async (runId: string) => {
            const snap = await tx.get(db.collection('payroll').doc(runId));
            if (!snap.exists) return null;
            const data = snap.data();
            return data ? parseFirestorePayrollRunDoc(snap.id, data) : null;
          },
          setPayrollRun: async (run: PayrollRunDoc) => {
            tx.set(db.collection('payroll').doc(run.runId), { ...run });
          },
          listTenantPayrollRuns: async (tenantId: string) => {
            const snap = await tx.get(
              db.collection('payroll').where('tenantId', '==', tenantId)
            );
            return snap.docs.map((d) => parseFirestorePayrollRunDoc(d.id, d.data()));
          },
          listRunPayslips: async (tenantId: string, runId: string) => {
            const snap = await tx.get(
              db
                .collection('payslips')
                .where('tenantId', '==', tenantId)
                .where('runId', '==', runId)
            );
            return snap.docs.map((d) => parseFirestorePayslipDoc(d.id, d.data()));
          },
          setPayslip: async (payslip: PayslipDoc) => {
            tx.set(db.collection('payslips').doc(payslip.payslipId), { ...payslip });
          },
          deletePayslip: async (payslipId: string) => {
            tx.delete(db.collection('payslips').doc(payslipId));
          },
          writeAuditEvent: async (event) => {
            const auditRef = db.collection('auditLogs').doc();
            tx.set(auditRef, {
              ...event,
              createdAt: FieldValue.serverTimestamp(),
            });
          },
        })
      ),
    querySalaryStructures: async ({ tenantId, employeeIds, limit: maxLimit, cursor }) => {
      let q: Query = db.collection('compensation').where('tenantId', '==', tenantId);
      if (employeeIds && employeeIds.length === 1) {
        q = q.where('employeeId', '==', employeeIds[0]);
      }
      const docs = await fetchAllMatchingDocs(q);
      const allowedSet = employeeIds ? new Set(employeeIds) : null;
      const filtered = docs
        .map((d) => parseFirestoreSalaryStructureDoc(d.id, d.data()))
        .filter((s) => s.tenantId === tenantId && (!allowedSet || allowedSet.has(s.employeeId)))
        .sort((a, b) => a.employeeId.localeCompare(b.employeeId));
      const page = paginateSortedByCursor(filtered, (s) => s.structureId, maxLimit, cursor);
      return { structures: page.items, nextCursor: page.nextCursor };
    },
    queryPayrollRuns: async ({ tenantId, stage, limit: maxLimit, cursor }) => {
      const q: Query = db.collection('payroll').where('tenantId', '==', tenantId);
      const docs = await fetchAllMatchingDocs(q);
      const filtered = docs
        .map((d) => parseFirestorePayrollRunDoc(d.id, d.data()))
        .filter((r) => r.tenantId === tenantId && (!stage || r.stage === stage))
        .sort((a, b) => b.periodCode.localeCompare(a.periodCode));
      const page = paginateSortedByCursor(filtered, (r) => r.runId, maxLimit, cursor);
      return { runs: page.items, nextCursor: page.nextCursor };
    },
    queryPayslips: async ({
      tenantId,
      runId,
      employeeId,
      releasedOnly,
      limit: maxLimit,
      cursor,
    }) => {
      let q: Query = db.collection('payslips').where('tenantId', '==', tenantId);
      if (runId) q = q.where('runId', '==', runId);
      if (employeeId) q = q.where('employeeId', '==', employeeId);
      const docs = await fetchAllMatchingDocs(q);
      const filtered = docs
        .map((d) => parseFirestorePayslipDoc(d.id, d.data()))
        .filter((p) => {
          if (p.tenantId !== tenantId) return false;
          if (runId && p.runId !== runId) return false;
          if (employeeId && p.employeeId !== employeeId) return false;
          if (releasedOnly && p.stage !== 'LOCKED' && p.stage !== 'EXPORTED') return false;
          return true;
        })
        .sort((a, b) => b.periodCode.localeCompare(a.periodCode));
      const page = paginateSortedByCursor(filtered, (p) => p.payslipId, maxLimit, cursor);
      return { payslips: page.items, nextCursor: page.nextCursor };
    },
    generateRunId: () => `pr_${randomUUID()}`,
  };
}

export const upsertSalaryStructure = onCall<Partial<UpsertSalaryStructureInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeUpsertSalaryStructure(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while saving the salary structure.');
    }
  }
);

export const listSalaryStructures = onCall<Partial<ListSalaryStructuresInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListSalaryStructures(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while listing salary structures.');
    }
  }
);

export const preparePayrollRun = onCall<Partial<PreparePayrollRunInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executePreparePayrollRun(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while preparing the payroll run.');
    }
  }
);

export const calculatePayrollRun = onCall<Partial<CalculatePayrollRunInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeCalculatePayrollRun(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while calculating the payroll run.');
    }
  }
);

export const submitPayrollForReview = onCall<Partial<SubmitPayrollForReviewInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeSubmitPayrollForReview(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while submitting payroll for review.');
    }
  }
);

export const reviewPayrollRun = onCall<Partial<ReviewPayrollRunInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeReviewPayrollRun(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while reviewing the payroll run.');
    }
  }
);

export const lockPayrollRun = onCall<Partial<LockPayrollRunInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeLockPayrollRun(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while locking the payroll run.');
    }
  }
);

export const exportPayrollRun = onCall<Partial<ExportPayrollRunInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeExportPayrollRun(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while exporting the payroll run.');
    }
  }
);

export const listPayrollRuns = onCall<Partial<ListPayrollRunsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListPayrollRuns(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while listing payroll runs.');
    }
  }
);

export const listPayslips = onCall<Partial<ListPayslipsInput>>(
  { region: 'us-central1' },
  async (request) => {
    try {
      return await executeListPayslips(
        extractCallerAuth(request.auth),
        request.data,
        buildPayrollDeps()
      );
    } catch (err: unknown) {
      mapPayrollError(err, 'An unexpected error occurred while listing payslips.');
    }
  }
);
