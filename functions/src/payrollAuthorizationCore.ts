import {
  CallerAuthContext,
  ProvisioningError,
  StoredUserProfileRecord,
  normalizeEmail,
} from './provisioningCore';
import {
  AuditEventRecord,
  AuditEventType,
  PayrollMakerCheckerAction,
  PayrollMakerCheckerDecision,
  PayrollRunSecurityContext,
  TrustedAuthPrincipal,
  createSafeAuditEvent,
  evaluatePayrollMakerChecker,
  isSupportedRole,
  isValidAccountStatus,
} from './rbac';

/**
 * Trusted server-side payroll maker/checker authorization core (reusable security foundation).
 *
 * Deployment / Exposure Status (TASK 04.1):
 * - Tested authorization core: YES (`executeAuthorizePayrollTransition`, covered by unit/integration tests).
 * - Exposed Firebase callable (`functions/src/index.ts`): NO — intentionally NOT exported as an
 *   `onCall` endpoint yet because the live payroll Firestore schema and persistence layer do not
 *   exist yet, and `/payroll` remains strictly locked (`allow read, write: if false`).
 * - Deployed Firebase callable: NO.
 *
 * This module verifies Firebase Auth UID + email + `emailVerified` against server-loaded
 * `/users/{uid}`, ignores client-supplied claims, enforces tenant isolation and maker/checker
 * separation of duties, and emits sanitized audit events via an optional callback.
 */

export interface PayrollTransitionAuthorizationInput {
  runId: string;
  action: PayrollMakerCheckerAction;
}

export interface PayrollTransitionAuthorizationDependencies {
  /** Authoritative server-side Firestore `/users/{uid}` lookup (never client claims). */
  getUserProfile: (uid: string) => Promise<StoredUserProfileRecord | null>;
  /** Authoritative server-side payroll run metadata lookup (never client-supplied stage/preparer). */
  getPayrollRun: (runId: string) => Promise<PayrollRunSecurityContext | null>;
  /** Optional sanitized audit-event sink (records both SUCCESS and DENIED decisions). */
  onAuditEvent?: (event: AuditEventRecord) => void | Promise<void>;
}

export interface PayrollTransitionAuthorizationResult {
  decision: PayrollMakerCheckerDecision;
  actor: {
    uid: string;
    tenantId: string;
    employeeId: string;
    role: StoredUserProfileRecord['role'];
  };
  runId: string;
  action: PayrollMakerCheckerAction;
  auditEvent?: AuditEventRecord;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_PAYROLL_ACTIONS: readonly PayrollMakerCheckerAction[] = [
  'prepare',
  'calculate',
  'submit_for_review',
  'review',
  'approve',
  'lock',
  'export',
];

const AUDIT_EVENT_BY_ACTION: Partial<Record<PayrollMakerCheckerAction, AuditEventType>> = {
  review: 'payroll.reviewed',
  approve: 'payroll.approved',
  lock: 'payroll.locked',
  export: 'payroll.exported',
};

function isValidPayrollAction(value: unknown): value is PayrollMakerCheckerAction {
  return (
    typeof value === 'string' &&
    (VALID_PAYROLL_ACTIONS as readonly string[]).includes(value)
  );
}

/**
 * Verifies the caller's Firebase Authentication token strictly against their stored
 * server-side Firestore `/users/{uid}` profile, ignoring any client-supplied role,
 * tenantId, employeeId, status, or permission fields, then enforces payroll
 * maker/checker separation of duties and records a sanitized audit event.
 */
export async function executeAuthorizePayrollTransition(
  callerAuth: CallerAuthContext | null | undefined,
  rawInput: Partial<PayrollTransitionAuthorizationInput> | null | undefined,
  deps: PayrollTransitionAuthorizationDependencies
): Promise<PayrollTransitionAuthorizationResult> {
  const callerUid = typeof callerAuth?.uid === 'string' ? callerAuth.uid.trim() : '';
  if (!callerAuth || !callerUid || callerUid.length > 128 || !VALID_ID_PATTERN.test(callerUid)) {
    throw new ProvisioningError(
      'unauthenticated',
      'Authentication is required to perform payroll actions.'
    );
  }

  if (!callerAuth.emailVerified) {
    throw new ProvisioningError(
      'permission-denied',
      'Your company email address must be verified before performing payroll actions.'
    );
  }

  const tokenEmail =
    typeof callerAuth.email === 'string' ? normalizeEmail(callerAuth.email) : '';
  if (
    !tokenEmail ||
    tokenEmail.length < 3 ||
    tokenEmail.length > 254 ||
    !BASIC_EMAIL_PATTERN.test(tokenEmail)
  ) {
    throw new ProvisioningError(
      'failed-precondition',
      'Your authenticated token is missing a valid company email address.'
    );
  }

  const callerProfile = await deps.getUserProfile(callerUid);
  if (!callerProfile) {
    throw new ProvisioningError(
      'permission-denied',
      'No provisioned user profile was found for your account.'
    );
  }

  if (typeof callerProfile.uid !== 'string' || callerProfile.uid.trim() !== callerUid) {
    throw new ProvisioningError(
      'permission-denied',
      'Authenticated UID does not match the stored user profile.'
    );
  }

  const profileEmail =
    typeof callerProfile.email === 'string' ? normalizeEmail(callerProfile.email) : '';
  if (!profileEmail || profileEmail !== tokenEmail) {
    throw new ProvisioningError(
      'permission-denied',
      'Authenticated email does not match the stored user profile email.'
    );
  }

  const callerTenantId =
    typeof callerProfile.tenantId === 'string' ? callerProfile.tenantId.trim() : '';
  if (!callerTenantId || callerTenantId.length > 64 || !VALID_ID_PATTERN.test(callerTenantId)) {
    throw new ProvisioningError(
      'failed-precondition',
      'User profile has an invalid tenant configuration.'
    );
  }

  if (!isSupportedRole(callerProfile.role) || !isValidAccountStatus(callerProfile.status)) {
    throw new ProvisioningError(
      'permission-denied',
      'User profile has an invalid role or account status.'
    );
  }

  if (callerProfile.status !== 'ACTIVE') {
    throw new ProvisioningError(
      'permission-denied',
      'Only ACTIVE user accounts may perform payroll actions.'
    );
  }

  if (!rawInput || typeof rawInput !== 'object') {
    throw new ProvisioningError('invalid-argument', 'Payroll action payload is required.');
  }

  const runId = typeof rawInput.runId === 'string' ? rawInput.runId.trim() : '';
  if (!runId || runId.length > 128 || !VALID_ID_PATTERN.test(runId)) {
    throw new ProvisioningError('invalid-argument', 'A valid payroll runId is required.');
  }

  const action = rawInput.action;
  if (!isValidPayrollAction(action)) {
    throw new ProvisioningError('invalid-argument', 'A valid payroll action is required.');
  }

  // Always load authoritative payroll run metadata from the server (never trust client stage/preparer/tenant)
  const serverRun = await deps.getPayrollRun(runId);
  if (!serverRun || serverRun.runId !== runId) {
    throw new ProvisioningError('not-found', 'The requested payroll run could not be found.');
  }

  const principal: TrustedAuthPrincipal = {
    uid: callerUid,
    email: profileEmail,
    emailVerified: callerAuth.emailVerified,
    tenantId: callerTenantId,
    employeeId: callerProfile.employeeId,
    role: callerProfile.role,
    status: callerProfile.status,
    sessionMode: 'live',
  };

  const decision = evaluatePayrollMakerChecker(principal, action, {
    ...serverRun,
    environment: 'live',
  });

  const auditEventType = AUDIT_EVENT_BY_ACTION[action];
  let auditEvent: AuditEventRecord | undefined;

  if (auditEventType) {
    auditEvent = createSafeAuditEvent({
      eventType: auditEventType,
      outcome: decision.allowed ? 'SUCCESS' : 'DENIED',
      actor: {
        uid: principal.uid,
        role: principal.role,
        tenantId: principal.tenantId,
        employeeId: principal.employeeId,
      },
      target: {
        resourceType: 'payroll_run',
        resourceId: serverRun.runId,
        tenantId: serverRun.tenantId,
      },
      metadata: {
        action,
        currentStage: serverRun.stage,
        nextStage: decision.nextStage ?? null,
        reasonCode: decision.reasonCode,
      },
    });

    if (deps.onAuditEvent) {
      try {
        await deps.onAuditEvent(auditEvent);
      } catch {
        // Audit sink error must not bypass authorization denial
      }
    }
  }

  if (!decision.allowed) {
    throw new ProvisioningError('permission-denied', decision.message);
  }

  return {
    decision,
    actor: {
      uid: principal.uid,
      tenantId: principal.tenantId,
      employeeId: callerProfile.employeeId,
      role: principal.role,
    },
    runId: serverRun.runId,
    action,
    auditEvent,
  };
}
