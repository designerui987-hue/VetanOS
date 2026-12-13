import {
  AuditEventRecord,
  RoleCode,
  TrustedAuthPrincipal,
  authorizeAction,
  createSafeAuditEvent,
  evaluatePayrollMakerChecker,
  isSupportedRole,
} from '../rbac';
import { TenantRecord, isTenantOperationalStatus } from '../tenant/types';
import {
  CalculatePayrollRunInput,
  CalculatePayrollRunResult,
  ExportPayrollRunInput,
  ListPayrollRunsInput,
  ListPayrollRunsResult,
  ListPayslipsInput,
  ListPayslipsResult,
  ListSalaryStructuresInput,
  ListSalaryStructuresResult,
  LockPayrollRunInput,
  PAYROLL_CURRENCY,
  PayrollCompensationScope,
  PayrollPeriodLockDoc,
  PayrollRunDoc,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
  VALID_PAYROLL_STAGES,
  buildPayslipId,
  buildPeriodLockId,
  buildVersionedSalaryStructureId,
  doPayrollPeriodsOverlap,
  enumerateYearMonths,
  isValidPayrollDate,
  isValidPeriodCode,
  roundCurrency,
  selectEffectiveSalaryStructure,
  subtractOneDay,
} from './types';

export interface PayrollCallerAuth {
  uid: string;
  email?: string | null;
  emailVerified?: boolean;
}

export interface StoredPayrollUserProfile {
  uid: string;
  email?: string;
  tenantId: string;
  employeeId?: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

export interface EligiblePayrollEmployee {
  employeeId: string;
  employmentStatus: string;
}

export class PayrollCoreError extends Error {
  public readonly code:
    | 'unauthenticated'
    | 'permission-denied'
    | 'invalid-argument'
    | 'failed-precondition'
    | 'not-found'
    | 'already-exists';

  constructor(code: PayrollCoreError['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'PayrollCoreError';
  }
}

export interface PayrollTransactionContext {
  getSalaryStructure: (structureId: string) => Promise<SalaryStructureDoc | null>;
  setSalaryStructure: (doc: SalaryStructureDoc) => Promise<void>;
  listEmployeeSalaryStructures: (
    tenantId: string,
    employeeId: string
  ) => Promise<SalaryStructureDoc[]>;
  listTenantSalaryStructures: (tenantId: string) => Promise<SalaryStructureDoc[]>;
  getPeriodLock: (lockId: string) => Promise<PayrollPeriodLockDoc | null>;
  setPeriodLock: (lock: PayrollPeriodLockDoc) => Promise<void>;
  getPayrollRun: (runId: string) => Promise<PayrollRunDoc | null>;
  setPayrollRun: (run: PayrollRunDoc) => Promise<void>;
  listTenantPayrollRuns: (tenantId: string) => Promise<PayrollRunDoc[]>;
  listRunPayslips: (tenantId: string, runId: string) => Promise<PayslipDoc[]>;
  setPayslip: (payslip: PayslipDoc) => Promise<void>;
  deletePayslip: (payslipId: string) => Promise<void>;
  writeAuditEvent: (event: AuditEventRecord) => Promise<void>;
}

export interface PayrollCoreDependencies {
  getUserProfile: (uid: string) => Promise<StoredPayrollUserProfile | null>;
  getTenantById: (tenantId: string) => Promise<TenantRecord | null>;
  getDirectReportEmployeeIds: (tenantId: string, managerEmployeeId: string) => Promise<string[]>;
  employeeExistsInTenant: (tenantId: string, employeeId: string) => Promise<boolean>;
  listEligibleTenantEmployees: (tenantId: string) => Promise<EligiblePayrollEmployee[]>;
  runTransaction: <T>(fn: (tx: PayrollTransactionContext) => Promise<T>) => Promise<T>;
  querySalaryStructures: (params: {
    tenantId: string;
    employeeIds: string[] | null;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ structures: SalaryStructureDoc[]; nextCursor: string | null }>;
  queryPayrollRuns: (params: {
    tenantId: string;
    stage?: PayrollRunDoc['stage'];
    limit: number;
    cursor?: string | null;
  }) => Promise<{ runs: PayrollRunDoc[]; nextCursor: string | null }>;
  queryPayslips: (params: {
    tenantId: string;
    runId?: string;
    employeeId?: string;
    releasedOnly?: boolean;
    limit: number;
    cursor?: string | null;
  }) => Promise<{ payslips: PayslipDoc[]; nextCursor: string | null }>;
  generateRunId?: () => string;
  now?: () => Date;
}

interface VerifiedPayrollActor {
  uid: string;
  email: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  principal: TrustedAuthPrincipal;
}

function defaultGenerateRunId(): string {
  return `pr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeOptionalText(raw: unknown, fieldName: string, maxLen: number): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new PayrollCoreError('invalid-argument', `${fieldName} must be a string.`);
  }
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  if (clean.length > maxLen) {
    throw new PayrollCoreError('invalid-argument', `${fieldName} cannot exceed ${maxLen} characters.`);
  }
  return clean;
}

const PRIVILEGED_CLIENT_KEYS = new Set([
  'uid',
  'role',
  'status',
  'preparedByUid',
  'modifiedByUids',
  'approvedByUid',
  'rejectedByUid',
  'lockedByUid',
  'exportedByUid',
  'submittedForReviewByUid',
  'stage',
]);

function assertNoPrivilegedClientKeys(input: unknown): void {
  if (!input || typeof input !== 'object') return;
  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (PRIVILEGED_CLIENT_KEYS.has(key)) {
      throw new PayrollCoreError(
        'invalid-argument',
        `Privileged server-controlled field '${key}' cannot be supplied by clients.`
      );
    }
  }
}

function validateCursor(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(raw.trim())) {
    throw new PayrollCoreError('invalid-argument', 'Invalid pagination cursor format.');
  }
  return raw.trim();
}

function validateMoney(raw: unknown, fieldName: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100_000_000) {
    throw new PayrollCoreError(
      'invalid-argument',
      `${fieldName} must be a non-negative finite number.`
    );
  }
  return roundCurrency(raw);
}

async function resolveVerifiedPayrollActor(
  auth: PayrollCallerAuth | null,
  deps: PayrollCoreDependencies,
  clientTenantId?: string
): Promise<VerifiedPayrollActor> {
  if (!auth || !auth.uid) {
    throw new PayrollCoreError('unauthenticated', 'Authentication is required for payroll operations.');
  }
  if (auth.emailVerified !== true) {
    throw new PayrollCoreError(
      'permission-denied',
      'Your company email address must be verified before performing payroll actions.'
    );
  }

  const profile = await deps.getUserProfile(auth.uid);
  if (!profile) {
    throw new PayrollCoreError(
      'permission-denied',
      'No active VetanOS user profile is linked to this account.'
    );
  }
  if (profile.status !== 'ACTIVE') {
    throw new PayrollCoreError(
      'permission-denied',
      `Your account is currently ${profile.status.toLowerCase()}.`
    );
  }
  if (!isSupportedRole(profile.role)) {
    throw new PayrollCoreError('permission-denied', 'Assigned user role is invalid.');
  }

  const tenantId = typeof profile.tenantId === 'string' ? profile.tenantId.trim() : '';
  if (!tenantId) {
    throw new PayrollCoreError('permission-denied', 'User profile is missing a verified tenantId.');
  }
  if (clientTenantId !== undefined && clientTenantId.trim() !== tenantId) {
    throw new PayrollCoreError(
      'permission-denied',
      'Cross-tenant access denied: tenantId does not match your authenticated tenant.'
    );
  }

  const tenant = await deps.getTenantById(tenantId);
  if (!tenant || !isTenantOperationalStatus(tenant.status)) {
    throw new PayrollCoreError(
      'failed-precondition',
      'Tenant workspace is not active for payroll operations.'
    );
  }

  const employeeId = typeof profile.employeeId === 'string' ? profile.employeeId.trim() : '';
  if (!employeeId) {
    throw new PayrollCoreError(
      'failed-precondition',
      'Your user profile is not linked to an employeeId.'
    );
  }

  const authEmail = typeof auth.email === 'string' ? auth.email.trim().toLowerCase() : '';
  const profileEmail =
    typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  if (profileEmail && authEmail && profileEmail !== authEmail) {
    throw new PayrollCoreError(
      'permission-denied',
      'Authenticated email does not match stored user profile email.'
    );
  }
  const email = profileEmail || authEmail || `${auth.uid}@vetanos.local`;

  const principal: TrustedAuthPrincipal = {
    uid: auth.uid,
    email,
    emailVerified: true,
    tenantId,
    employeeId,
    role: profile.role,
    status: 'ACTIVE',
    sessionMode: 'live',
  };

  return {
    uid: auth.uid,
    email,
    tenantId,
    employeeId,
    role: profile.role,
    principal,
  };
}

export async function executeUpsertSalaryStructure(
  auth: PayrollCallerAuth | null,
  input: Partial<UpsertSalaryStructureInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<SalaryStructureDoc> {
  assertNoPrivilegedClientKeys(input);
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const authz = authorizeAction(actor.principal, 'compensation.manage', {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new PayrollCoreError('permission-denied', authz.message);
  }

  const employeeId =
    typeof input?.employeeId === 'string' ? input.employeeId.trim() : '';
  if (!employeeId || employeeId.length > 64) {
    throw new PayrollCoreError('invalid-argument', 'A valid employeeId is required.');
  }
  if (!isValidPayrollDate(input?.effectiveFrom)) {
    throw new PayrollCoreError('invalid-argument', 'effectiveFrom must be a valid YYYY-MM-DD date.');
  }
  const effectiveFrom = input.effectiveFrom;

  const exists = await deps.employeeExistsInTenant(actor.tenantId, employeeId);
  if (!exists) {
    throw new PayrollCoreError('not-found', `Employee ${employeeId} was not found in your tenant.`);
  }

  const basicMonthly = validateMoney(input?.basicMonthly, 'basicMonthly');
  const allowancesMonthly = validateMoney(input?.allowancesMonthly ?? 0, 'allowancesMonthly');
  const otherEarningsMonthly = validateMoney(
    input?.otherEarningsMonthly ?? 0,
    'otherEarningsMonthly'
  );
  const fixedDeductionsMonthly = validateMoney(
    input?.fixedDeductionsMonthly ?? 0,
    'fixedDeductionsMonthly'
  );
  const grossMonthly = roundCurrency(basicMonthly + allowancesMonthly + otherEarningsMonthly);
  const netBaseMonthly = roundCurrency(Math.max(0, grossMonthly - fixedDeductionsMonthly));
  const notes = sanitizeOptionalText(input?.notes, 'notes', 250);

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const structureId = buildVersionedSalaryStructureId(actor.tenantId, employeeId, effectiveFrom);

  return deps.runTransaction(async (tx) => {
    const existingVersions = await tx.listEmployeeSalaryStructures(actor.tenantId, employeeId);
    const exactSameDate = existingVersions.find(
      (v) => v.structureId === structureId || v.effectiveFrom === effectiveFrom
    );
    if (exactSameDate) {
      throw new PayrollCoreError(
        'already-exists',
        `A salary version already exists effective ${effectiveFrom}. Historical salary versions cannot be overwritten.`
      );
    }

    const sortedDesc = [...existingVersions].sort((a, b) =>
      b.effectiveFrom.localeCompare(a.effectiveFrom)
    );
    const latest = sortedDesc[0];
    if (latest && effectiveFrom <= latest.effectiveFrom) {
      throw new PayrollCoreError(
        'failed-precondition',
        `New salary version effectiveFrom (${effectiveFrom}) must be strictly after the latest existing version (${latest.effectiveFrom}).`
      );
    }

    if (latest && !latest.effectiveTo) {
      await tx.setSalaryStructure({
        ...latest,
        effectiveTo: subtractOneDay(effectiveFrom),
        updatedAt: nowIso,
        updatedByUid: actor.uid,
      });
    }

    const nextVersion =
      existingVersions.reduce((max, v) => Math.max(max, v.version ?? 1), 0) + 1;

    const doc: SalaryStructureDoc = {
      structureId,
      tenantId: actor.tenantId,
      employeeId,
      version: nextVersion,
      effectiveFrom,
      effectiveTo: null,
      currency: PAYROLL_CURRENCY,
      basicMonthly,
      allowancesMonthly,
      otherEarningsMonthly,
      fixedDeductionsMonthly,
      grossMonthly,
      netBaseMonthly,
      notes,
      updatedAt: nowIso,
      updatedByUid: actor.uid,
    };

    await tx.setSalaryStructure(doc);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'compensation.updated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'compensation_structure',
          resourceId: structureId,
          tenantId: actor.tenantId,
          employeeId,
        },
        metadata: {
          action: existingVersions.length > 0 ? 'REVISED' : 'CREATED',
          version: nextVersion,
          effectiveFrom: doc.effectiveFrom,
          currency: PAYROLL_CURRENCY,
        },
      })
    );

    return doc;
  });
}

export async function executeListSalaryStructures(
  auth: PayrollCallerAuth | null,
  input: Partial<ListSalaryStructuresInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<ListSalaryStructuresResult> {
  const actor = await resolveVerifiedPayrollActor(auth, deps);

  let scope: PayrollCompensationScope = 'none';
  let employeeIds: string[] | null = [];

  if (authorizeAction(actor.principal, 'compensation.view_all', { tenantId: actor.tenantId }).allowed) {
    scope = 'organization';
    employeeIds = null;
  } else if (
    authorizeAction(actor.principal, 'compensation.view_team', { tenantId: actor.tenantId }).allowed
  ) {
    scope = 'team';
    const reports = await deps.getDirectReportEmployeeIds(actor.tenantId, actor.employeeId);
    employeeIds = Array.from(new Set([actor.employeeId, ...reports]));
  } else if (
    authorizeAction(actor.principal, 'compensation.view_own', {
      tenantId: actor.tenantId,
      targetEmployeeId: actor.employeeId,
    }).allowed
  ) {
    scope = 'self';
    employeeIds = [actor.employeeId];
  } else {
    throw new PayrollCoreError('permission-denied', 'You do not have permission to view compensation.');
  }

  if (typeof input?.employeeId === 'string' && input.employeeId.trim()) {
    const requested = input.employeeId.trim();
    if (employeeIds && !employeeIds.includes(requested)) {
      throw new PayrollCoreError(
        'permission-denied',
        'Requested employee compensation is outside your authorized scope.'
      );
    }
    employeeIds = [requested];
  }

  const rawLimit = typeof input?.pageSize === 'number' ? Math.floor(input.pageSize) : 25;
  const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 25));

  const page = await deps.querySalaryStructures({
    tenantId: actor.tenantId,
    employeeIds,
    limit,
    cursor: validateCursor(input?.cursor),
  });

  return {
    structures: page.structures,
    nextCursor: page.nextCursor,
    scope,
  };
}

export async function executePreparePayrollRun(
  auth: PayrollCallerAuth | null,
  input: Partial<PreparePayrollRunInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<PayrollRunDoc> {
  assertNoPrivilegedClientKeys(input);
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  if (!isValidPeriodCode(input?.periodCode)) {
    throw new PayrollCoreError('invalid-argument', 'periodCode must be in YYYY-MM format.');
  }
  if (!isValidPayrollDate(input?.periodStart) || !isValidPayrollDate(input?.periodEnd)) {
    throw new PayrollCoreError(
      'invalid-argument',
      'periodStart and periodEnd must be valid YYYY-MM-DD dates.'
    );
  }
  if (input.periodEnd < input.periodStart) {
    throw new PayrollCoreError('invalid-argument', 'periodEnd must be on or after periodStart.');
  }

  const spannedMonths = enumerateYearMonths(input.periodStart, input.periodEnd);
  if (spannedMonths.length === 0 || spannedMonths.length > 3) {
    throw new PayrollCoreError(
      'invalid-argument',
      'Payroll period cannot exceed 3 calendar months.'
    );
  }

  const runId = (deps.generateRunId ?? defaultGenerateRunId)();
  const makerCheck = evaluatePayrollMakerChecker(actor.principal, 'prepare', {
    runId,
    tenantId: actor.tenantId,
    stage: 'DRAFT',
    environment: 'live',
  });
  if (!makerCheck.allowed) {
    throw new PayrollCoreError('permission-denied', makerCheck.message);
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const lockKeys = Array.from(new Set([input.periodCode, ...spannedMonths]));

  return deps.runTransaction(async (tx) => {
    for (const key of lockKeys) {
      const lockId = buildPeriodLockId(actor.tenantId, key);
      const existingLock = await tx.getPeriodLock(lockId);
      if (
        existingLock &&
        (key === input.periodCode ||
          doPayrollPeriodsOverlap(
            existingLock.periodStart,
            existingLock.periodEnd,
            input.periodStart!,
            input.periodEnd!
          ))
      ) {
        throw new PayrollCoreError(
          'already-exists',
          `Concurrent or overlapping payroll period conflict with ${existingLock.periodCode} (${existingLock.periodStart} to ${existingLock.periodEnd}).`
        );
      }
    }

    const existingRuns = await tx.listTenantPayrollRuns(actor.tenantId);
    const duplicateOrOverlap = existingRuns.find(
      (r) =>
        r.periodCode === input.periodCode ||
        doPayrollPeriodsOverlap(r.periodStart, r.periodEnd, input.periodStart!, input.periodEnd!)
    );
    if (duplicateOrOverlap) {
      throw new PayrollCoreError(
        'already-exists',
        `A payroll run already exists for overlapping period ${duplicateOrOverlap.periodCode} (${duplicateOrOverlap.periodStart} to ${duplicateOrOverlap.periodEnd}).`
      );
    }

    for (const key of lockKeys) {
      const lockId = buildPeriodLockId(actor.tenantId, key);
      await tx.setPeriodLock({
        lockId,
        tenantId: actor.tenantId,
        runId,
        periodCode: input.periodCode!,
        periodStart: input.periodStart!,
        periodEnd: input.periodEnd!,
        createdAt: nowIso,
      });
    }

    const run: PayrollRunDoc = {
      runId,
      tenantId: actor.tenantId,
      periodCode: input.periodCode!,
      periodStart: input.periodStart!,
      periodEnd: input.periodEnd!,
      stage: 'DRAFT',
      currency: PAYROLL_CURRENCY,
      employeeCount: 0,
      ineligibleCount: 0,
      totalGross: 0,
      totalDeductions: 0,
      totalNet: 0,
      preparedByUid: actor.uid,
      modifiedByUids: [actor.uid],
      calculationCount: 0,
      lastCalculatedAt: null,
      lastCalculatedByUid: null,
      submittedForReviewAt: null,
      submittedForReviewByUid: null,
      approvedByUid: null,
      approvedAt: null,
      rejectedByUid: null,
      rejectedAt: null,
      reviewComment: null,
      lockedByUid: null,
      lockedAt: null,
      exportedByUid: null,
      exportedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await tx.setPayrollRun(run);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'payroll.prepared',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: run.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: run.periodCode,
          periodStart: run.periodStart,
          periodEnd: run.periodEnd,
        },
      })
    );

    return run;
  });
}

export async function executeCalculatePayrollRun(
  auth: PayrollCallerAuth | null,
  input: Partial<CalculatePayrollRunInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<CalculatePayrollRunResult> {
  assertNoPrivilegedClientKeys(input);
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
  if (!runId) {
    throw new PayrollCoreError('invalid-argument', 'runId is required.');
  }

  const eligibleEmployees = await deps.listEligibleTenantEmployees(actor.tenantId);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const serverRun = await tx.getPayrollRun(runId);
    if (!serverRun || serverRun.tenantId !== actor.tenantId) {
      throw new PayrollCoreError('not-found', 'Payroll run not found in your tenant.');
    }

    const decision = evaluatePayrollMakerChecker(actor.principal, 'calculate', {
      runId: serverRun.runId,
      tenantId: serverRun.tenantId,
      stage: serverRun.stage,
      preparedByUid: serverRun.preparedByUid,
      modifiedByUids: serverRun.modifiedByUids,
      approvedByUid: serverRun.approvedByUid ?? undefined,
      environment: 'live',
    });
    if (!decision.allowed) {
      throw new PayrollCoreError('permission-denied', decision.message);
    }

    const structures = await tx.listTenantSalaryStructures(actor.tenantId);
    const existingPayslips = await tx.listRunPayslips(actor.tenantId, serverRun.runId);
    const activePayslipIds = new Set<string>();

    let totalGross = 0;
    let totalDeductions = 0;
    let totalNet = 0;
    let payslipsGenerated = 0;
    const ineligibleEmployeeIds: string[] = [];

    for (const emp of eligibleEmployees) {
      if (emp.employmentStatus === 'EXITED') {
        ineligibleEmployeeIds.push(emp.employeeId);
        continue;
      }
      const structure = selectEffectiveSalaryStructure(
        structures,
        emp.employeeId,
        serverRun.periodStart,
        serverRun.periodEnd
      );
      if (!structure) {
        ineligibleEmployeeIds.push(emp.employeeId);
        continue;
      }

      const grossMonthly = roundCurrency(
        structure.basicMonthly + structure.allowancesMonthly + structure.otherEarningsMonthly
      );
      const fixedDeductionsMonthly = roundCurrency(structure.fixedDeductionsMonthly);
      const netPay = roundCurrency(Math.max(0, grossMonthly - fixedDeductionsMonthly));

      totalGross = roundCurrency(totalGross + grossMonthly);
      totalDeductions = roundCurrency(totalDeductions + fixedDeductionsMonthly);
      totalNet = roundCurrency(totalNet + netPay);
      payslipsGenerated += 1;

      const payslipId = buildPayslipId(serverRun.runId, emp.employeeId);
      activePayslipIds.add(payslipId);

      const payslip: PayslipDoc = {
        payslipId,
        runId: serverRun.runId,
        tenantId: actor.tenantId,
        employeeId: emp.employeeId,
        periodCode: serverRun.periodCode,
        periodStart: serverRun.periodStart,
        periodEnd: serverRun.periodEnd,
        stage: 'CALCULATED',
        currency: PAYROLL_CURRENCY,
        salaryStructureId: structure.structureId,
        salaryStructureVersion: structure.version ?? 1,
        basicMonthly: structure.basicMonthly,
        allowancesMonthly: structure.allowancesMonthly,
        otherEarningsMonthly: structure.otherEarningsMonthly,
        grossMonthly,
        fixedDeductionsMonthly,
        netPay,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await tx.setPayslip(payslip);
    }

    // Remove any stale payslips from prior calculations for employees who are no longer eligible
    for (const stale of existingPayslips) {
      if (!activePayslipIds.has(stale.payslipId)) {
        await tx.deletePayslip(stale.payslipId);
      }
    }

    const nextModified = Array.from(new Set([...serverRun.modifiedByUids, actor.uid]));
    const updatedRun: PayrollRunDoc = {
      ...serverRun,
      stage: 'CALCULATED',
      employeeCount: payslipsGenerated,
      ineligibleCount: ineligibleEmployeeIds.length,
      totalGross,
      totalDeductions,
      totalNet,
      modifiedByUids: nextModified,
      calculationCount: (serverRun.calculationCount ?? 0) + 1,
      lastCalculatedAt: nowIso,
      lastCalculatedByUid: actor.uid,
      submittedForReviewAt: null,
      submittedForReviewByUid: null,
      updatedAt: nowIso,
    };

    await tx.setPayrollRun(updatedRun);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'payroll.calculated',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: updatedRun.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: updatedRun.periodCode,
          calculationCount: updatedRun.calculationCount,
          payslipsGenerated,
          ineligibleCount: ineligibleEmployeeIds.length,
        },
      })
    );

    return {
      run: updatedRun,
      payslipsGenerated,
      ineligibleEmployeeIds,
    };
  });
}

export async function executeSubmitPayrollForReview(
  auth: PayrollCallerAuth | null,
  input: Partial<SubmitPayrollForReviewInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<PayrollRunDoc> {
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
  if (!runId) {
    throw new PayrollCoreError('invalid-argument', 'runId is required.');
  }
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const serverRun = await tx.getPayrollRun(runId);
    if (!serverRun || serverRun.tenantId !== actor.tenantId) {
      throw new PayrollCoreError('not-found', 'Payroll run not found in your tenant.');
    }
    const decision = evaluatePayrollMakerChecker(actor.principal, 'submit_for_review', {
      runId: serverRun.runId,
      tenantId: serverRun.tenantId,
      stage: serverRun.stage,
      preparedByUid: serverRun.preparedByUid,
      modifiedByUids: serverRun.modifiedByUids,
      approvedByUid: serverRun.approvedByUid ?? undefined,
      environment: 'live',
    });
    if (!decision.allowed) {
      throw new PayrollCoreError('permission-denied', decision.message);
    }
    if (serverRun.employeeCount <= 0) {
      throw new PayrollCoreError(
        'failed-precondition',
        'Cannot submit a payroll run with 0 eligible calculated employees.'
      );
    }

    const updated: PayrollRunDoc = {
      ...serverRun,
      submittedForReviewAt: nowIso,
      submittedForReviewByUid: actor.uid,
      updatedAt: nowIso,
    };
    await tx.setPayrollRun(updated);
    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'payroll.submitted',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: updated.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: updated.periodCode,
          employeeCount: updated.employeeCount,
        },
      })
    );
    return updated;
  });
}

export async function executeReviewPayrollRun(
  auth: PayrollCallerAuth | null,
  input: Partial<ReviewPayrollRunInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<PayrollRunDoc> {
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
  if (!runId) {
    throw new PayrollCoreError('invalid-argument', 'runId is required.');
  }
  const decisionChoice = input?.decision;
  if (decisionChoice !== 'APPROVED' && decisionChoice !== 'REJECTED') {
    throw new PayrollCoreError('invalid-argument', 'decision must be APPROVED or REJECTED.');
  }
  const reviewComment = sanitizeOptionalText(input?.reviewComment, 'reviewComment', 400);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const serverRun = await tx.getPayrollRun(runId);
    if (!serverRun || serverRun.tenantId !== actor.tenantId) {
      throw new PayrollCoreError('not-found', 'Payroll run not found in your tenant.');
    }

    const action = decisionChoice === 'APPROVED' ? 'approve' : 'review';
    const mcDecision = evaluatePayrollMakerChecker(actor.principal, action, {
      runId: serverRun.runId,
      tenantId: serverRun.tenantId,
      stage: serverRun.stage,
      preparedByUid: serverRun.preparedByUid,
      modifiedByUids: serverRun.modifiedByUids,
      approvedByUid: serverRun.approvedByUid ?? undefined,
      environment: 'live',
    });

    if (!mcDecision.allowed) {
      await tx.writeAuditEvent(
        createSafeAuditEvent({
          eventType: decisionChoice === 'APPROVED' ? 'payroll.approved' : 'payroll.rejected',
          outcome: 'DENIED',
          occurredAtIso: nowIso,
          actor: {
            uid: actor.uid,
            role: actor.role,
            tenantId: actor.tenantId,
            employeeId: actor.employeeId,
          },
          target: {
            resourceType: 'payroll_run',
            resourceId: serverRun.runId,
            tenantId: actor.tenantId,
          },
          metadata: {
            reasonCode: mcDecision.reasonCode,
          },
        })
      );
      throw new PayrollCoreError('permission-denied', mcDecision.message);
    }

    const updated: PayrollRunDoc =
      decisionChoice === 'APPROVED'
        ? {
            ...serverRun,
            stage: 'REVIEWED',
            approvedByUid: actor.uid,
            approvedAt: nowIso,
            rejectedByUid: null,
            rejectedAt: null,
            reviewComment,
            updatedAt: nowIso,
          }
        : {
            ...serverRun,
            stage: 'DRAFT',
            submittedForReviewAt: null,
            submittedForReviewByUid: null,
            approvedByUid: null,
            approvedAt: null,
            rejectedByUid: actor.uid,
            rejectedAt: nowIso,
            reviewComment,
            updatedAt: nowIso,
          };

    await tx.setPayrollRun(updated);
    const payslips = await tx.listRunPayslips(actor.tenantId, serverRun.runId);
    for (const ps of payslips) {
      await tx.setPayslip({ ...ps, stage: updated.stage, updatedAt: nowIso });
    }

    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: decisionChoice === 'APPROVED' ? 'payroll.approved' : 'payroll.rejected',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: updated.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: updated.periodCode,
          nextStage: updated.stage,
        },
      })
    );

    return updated;
  });
}

export async function executeLockPayrollRun(
  auth: PayrollCallerAuth | null,
  input: Partial<LockPayrollRunInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<PayrollRunDoc> {
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
  if (!runId) {
    throw new PayrollCoreError('invalid-argument', 'runId is required.');
  }
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const serverRun = await tx.getPayrollRun(runId);
    if (!serverRun || serverRun.tenantId !== actor.tenantId) {
      throw new PayrollCoreError('not-found', 'Payroll run not found in your tenant.');
    }

    const decision = evaluatePayrollMakerChecker(actor.principal, 'lock', {
      runId: serverRun.runId,
      tenantId: serverRun.tenantId,
      stage: serverRun.stage,
      preparedByUid: serverRun.preparedByUid,
      modifiedByUids: serverRun.modifiedByUids,
      approvedByUid: serverRun.approvedByUid ?? undefined,
      environment: 'live',
    });
    if (!decision.allowed) {
      throw new PayrollCoreError('permission-denied', decision.message);
    }

    const updated: PayrollRunDoc = {
      ...serverRun,
      stage: 'LOCKED',
      lockedByUid: actor.uid,
      lockedAt: nowIso,
      updatedAt: nowIso,
    };
    await tx.setPayrollRun(updated);

    const payslips = await tx.listRunPayslips(actor.tenantId, serverRun.runId);
    for (const ps of payslips) {
      await tx.setPayslip({ ...ps, stage: 'LOCKED', updatedAt: nowIso });
    }

    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'payroll.locked',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: updated.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: updated.periodCode,
        },
      })
    );

    return updated;
  });
}

export async function executeExportPayrollRun(
  auth: PayrollCallerAuth | null,
  input: Partial<ExportPayrollRunInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<PayrollRunDoc> {
  const actor = await resolveVerifiedPayrollActor(auth, deps, input?.tenantId);
  const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
  if (!runId) {
    throw new PayrollCoreError('invalid-argument', 'runId is required.');
  }
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return deps.runTransaction(async (tx) => {
    const serverRun = await tx.getPayrollRun(runId);
    if (!serverRun || serverRun.tenantId !== actor.tenantId) {
      throw new PayrollCoreError('not-found', 'Payroll run not found in your tenant.');
    }

    const decision = evaluatePayrollMakerChecker(actor.principal, 'export', {
      runId: serverRun.runId,
      tenantId: serverRun.tenantId,
      stage: serverRun.stage,
      preparedByUid: serverRun.preparedByUid,
      modifiedByUids: serverRun.modifiedByUids,
      approvedByUid: serverRun.approvedByUid ?? undefined,
      environment: 'live',
    });
    if (!decision.allowed) {
      throw new PayrollCoreError('permission-denied', decision.message);
    }

    const updated: PayrollRunDoc = {
      ...serverRun,
      stage: 'EXPORTED',
      exportedByUid: actor.uid,
      exportedAt: nowIso,
      updatedAt: nowIso,
    };
    await tx.setPayrollRun(updated);

    const payslips = await tx.listRunPayslips(actor.tenantId, serverRun.runId);
    for (const ps of payslips) {
      await tx.setPayslip({ ...ps, stage: 'EXPORTED', updatedAt: nowIso });
    }

    await tx.writeAuditEvent(
      createSafeAuditEvent({
        eventType: 'payroll.exported',
        outcome: 'SUCCESS',
        occurredAtIso: nowIso,
        actor: {
          uid: actor.uid,
          role: actor.role,
          tenantId: actor.tenantId,
          employeeId: actor.employeeId,
        },
        target: {
          resourceType: 'payroll_run',
          resourceId: updated.runId,
          tenantId: actor.tenantId,
        },
        metadata: {
          periodCode: updated.periodCode,
        },
      })
    );

    return updated;
  });
}

export async function executeListPayrollRuns(
  auth: PayrollCallerAuth | null,
  input: Partial<ListPayrollRunsInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<ListPayrollRunsResult> {
  const actor = await resolveVerifiedPayrollActor(auth, deps);
  const authz = authorizeAction(actor.principal, 'payroll.view_all', {
    tenantId: actor.tenantId,
  });
  if (!authz.allowed) {
    throw new PayrollCoreError('permission-denied', authz.message);
  }

  let stageFilter: PayrollRunDoc['stage'] | undefined;
  if (input?.stage && input.stage !== 'ALL') {
    if (!(VALID_PAYROLL_STAGES as readonly string[]).includes(input.stage)) {
      throw new PayrollCoreError('invalid-argument', 'Invalid payroll stage filter.');
    }
    stageFilter = input.stage;
  }

  const rawLimit = typeof input?.pageSize === 'number' ? Math.floor(input.pageSize) : 25;
  const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 25));

  return deps.queryPayrollRuns({
    tenantId: actor.tenantId,
    stage: stageFilter,
    limit,
    cursor: validateCursor(input?.cursor),
  });
}

export async function executeListPayslips(
  auth: PayrollCallerAuth | null,
  input: Partial<ListPayslipsInput> | undefined,
  deps: PayrollCoreDependencies
): Promise<ListPayslipsResult> {
  const actor = await resolveVerifiedPayrollActor(auth, deps);
  const canViewAll = authorizeAction(actor.principal, 'payroll.view_all', {
    tenantId: actor.tenantId,
  }).allowed;
  const canViewOwn = authorizeAction(actor.principal, 'payroll.view_own', {
    tenantId: actor.tenantId,
    targetEmployeeId: actor.employeeId,
  }).allowed;

  if (!canViewAll && !canViewOwn) {
    throw new PayrollCoreError('permission-denied', 'You do not have permission to view payslips.');
  }

  const rawLimit = typeof input?.pageSize === 'number' ? Math.floor(input.pageSize) : 25;
  const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 25));
  const runId = typeof input?.runId === 'string' && input.runId.trim() ? input.runId.trim() : undefined;

  const cursor = validateCursor(input?.cursor);
  if (canViewAll && runId) {
    const page = await deps.queryPayslips({
      tenantId: actor.tenantId,
      runId,
      limit,
      cursor,
    });
    return {
      payslips: page.payslips,
      nextCursor: page.nextCursor,
      scope: 'organization',
    };
  }

  const page = await deps.queryPayslips({
    tenantId: actor.tenantId,
    employeeId: actor.employeeId,
    releasedOnly: true,
    limit,
    cursor,
  });
  return {
    payslips: page.payslips,
    nextCursor: page.nextCursor,
    scope: 'self',
  };
}
