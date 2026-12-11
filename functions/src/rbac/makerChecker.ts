import { Permission } from './permissions';
import {
  AuthorizationDecision,
  SessionMode,
  TrustedAuthPrincipal,
  authorizeAction,
  validatePrincipalIntegrity,
} from './evaluator';

export type PayrollRunStage = 'DRAFT' | 'CALCULATED' | 'REVIEWED' | 'LOCKED' | 'EXPORTED';

export type PayrollMakerCheckerAction =
  | 'prepare'
  | 'calculate'
  | 'submit_for_review'
  | 'review'
  | 'approve'
  | 'lock'
  | 'export';

export interface PayrollRunSecurityContext {
  runId: string;
  tenantId: string;
  stage: PayrollRunStage;
  /** UID of the maker who prepared/calculated/submitted this payroll run. */
  preparedByUid?: string;
  /** UIDs of any users who modified inputs or calculations on this payroll run. */
  modifiedByUids?: readonly string[];
  /** UID of the checker who reviewed/approved this payroll run. */
  approvedByUid?: string;
  /** Target environment (`live` or `demo_preview`). */
  environment?: SessionMode;
}

export type PayrollMakerCheckerReasonCode =
  | AuthorizationDecision['reasonCode']
  | 'SELF_APPROVAL_PROHIBITED'
  | 'CHECKER_MODIFICATION_PROHIBITED'
  | 'INVALID_STAGE_TRANSITION'
  | 'PAYROLL_IMMUTABLE'
  | 'MISSING_PREPARER_IDENTITY'
  | 'MISSING_APPROVAL_RECORD';

export interface PayrollMakerCheckerDecision {
  allowed: boolean;
  reasonCode: PayrollMakerCheckerReasonCode;
  message: string;
  requiredPermission: Permission;
  nextStage?: PayrollRunStage;
}

const ACTION_PERMISSION_MAP: Readonly<Record<PayrollMakerCheckerAction, Permission>> = {
  prepare: 'payroll.prepare',
  calculate: 'payroll.calculate',
  submit_for_review: 'payroll.submit_for_review',
  review: 'payroll.review',
  approve: 'payroll.approve',
  lock: 'payroll.lock',
  export: 'payroll.export',
};

function hasActorModifiedRun(actorUid: string, run: PayrollRunSecurityContext): boolean {
  if (!Array.isArray(run.modifiedByUids)) return false;
  return run.modifiedByUids.some((uid) => typeof uid === 'string' && uid.trim() === actorUid);
}

/**
 * Trusted payroll maker/checker security evaluator.
 *
 * Enforces mandatory separation-of-duties controls in backend/domain logic:
 * 1. Strict tenant isolation and active verified principal checks (delegated to `authorizeAction`).
 * 2. Explicit action-level permission checks (`payroll.prepare`, `payroll.calculate`,
 *    `payroll.submit_for_review`, `payroll.review`, `payroll.approve`, `payroll.lock`, `payroll.export`).
 * 3. Maker/checker self-approval prohibition: any user who prepared (`preparedByUid`) OR
 *    modified (`modifiedByUids`) a payroll run can NEVER review or approve that same run —
 *    even if they hold `PAYROLL_REVIEWER` or `SUPER_ADMIN`.
 * 4. Reviewer modification prohibition: a reviewer (`PAYROLL_REVIEWER`) cannot prepare,
 *    calculate, or modify payroll inputs/calculations.
 * 5. Stage immutability & transition guards:
 *    - `prepare` / `calculate`: allowed only in `DRAFT` or `CALCULATED` (blocked once `REVIEWED`, `LOCKED`, or `EXPORTED`).
 *    - `submit_for_review`: allowed only from `CALCULATED`.
 *    - `review` / `approve`: allowed only from `CALCULATED` with a known different `preparedByUid` and no prior modification by the actor.
 *    - `lock`: requires `payroll.lock`, `stage === 'REVIEWED'`, and an independent `approvedByUid`.
 *    - `export`: requires `payroll.export` and `stage === 'LOCKED' || stage === 'EXPORTED'`.
 */
export function evaluatePayrollMakerChecker(
  principal: TrustedAuthPrincipal | null | undefined,
  action: PayrollMakerCheckerAction,
  run: PayrollRunSecurityContext
): PayrollMakerCheckerDecision {
  const requiredPermission = ACTION_PERMISSION_MAP[action];

  // Step 1a: Principal integrity (authenticated, verified email, ACTIVE status, Demo/Live boundary)
  const integrity = validatePrincipalIntegrity(principal, run.environment);
  if (!integrity.allowed || !principal) {
    return {
      allowed: false,
      reasonCode: integrity.reasonCode,
      message: integrity.message,
      requiredPermission,
    };
  }

  // Step 1b: Strict tenant isolation before any role-specific messages
  const targetTenant = typeof run.tenantId === 'string' ? run.tenantId.trim() : '';
  if (!targetTenant || targetTenant !== principal.tenantId) {
    return {
      allowed: false,
      reasonCode: 'CROSS_TENANT_DENIED',
      message:
        'Cross-tenant access is prohibited. Actions are strictly restricted to your assigned tenant.',
      requiredPermission,
    };
  }

  // Step 1c: Explicit reviewer modification guard for active, verified, same-tenant reviewers
  if (
    principal.role === 'PAYROLL_REVIEWER' &&
    (action === 'prepare' || action === 'calculate' || action === 'submit_for_review')
  ) {
    return {
      allowed: false,
      reasonCode: 'CHECKER_MODIFICATION_PROHIBITED',
      message:
        'Payroll Reviewers (checkers) cannot prepare, calculate, or modify payroll run figures.',
      requiredPermission,
    };
  }

  // Step 1d: Explicit action-level RBAC permission check
  const baseDecision = authorizeAction(principal, requiredPermission, {
    tenantId: run.tenantId,
    environment: run.environment,
  });

  if (!baseDecision.allowed) {
    return {
      allowed: false,
      reasonCode: baseDecision.reasonCode,
      message: baseDecision.message,
      requiredPermission,
    };
  }

  // Step 2: Immutability protection once LOCKED or EXPORTED
  if (
    (run.stage === 'LOCKED' || run.stage === 'EXPORTED') &&
    action !== 'export'
  ) {
    return {
      allowed: false,
      reasonCode: 'PAYROLL_IMMUTABLE',
      message: `Payroll run '${run.runId}' is ${run.stage} and cannot be modified, recalculated, or re-approved.`,
      requiredPermission,
    };
  }

  // Step 3: Action-specific maker/checker and stage transition rules
  switch (action) {
    case 'prepare': {
      if (run.stage !== 'DRAFT' && run.stage !== 'CALCULATED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: `Cannot prepare payroll while run is in stage ${run.stage}.`,
          requiredPermission,
        };
      }
      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message: 'Authorized to prepare payroll run.',
        requiredPermission,
        nextStage: 'DRAFT',
      };
    }

    case 'calculate': {
      if (run.stage !== 'DRAFT' && run.stage !== 'CALCULATED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: `Cannot calculate payroll while run is in stage ${run.stage}.`,
          requiredPermission,
        };
      }
      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message: 'Authorized to calculate payroll run.',
        requiredPermission,
        nextStage: 'CALCULATED',
      };
    }

    case 'submit_for_review': {
      if (run.stage !== 'CALCULATED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: 'Only a CALCULATED payroll run can be submitted for checker review.',
          requiredPermission,
        };
      }
      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message: 'Authorized to submit calculated payroll run for checker review.',
        requiredPermission,
        nextStage: 'CALCULATED',
      };
    }

    case 'review':
    case 'approve': {
      if (run.stage !== 'CALCULATED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: `Payroll run must be in CALCULATED stage before ${action} (current stage: ${run.stage}).`,
          requiredPermission,
        };
      }

      const preparerUid = typeof run.preparedByUid === 'string' ? run.preparedByUid.trim() : '';
      if (!preparerUid) {
        return {
          allowed: false,
          reasonCode: 'MISSING_PREPARER_IDENTITY',
          message:
            'Maker/checker verification requires a recorded preparer UID before review or approval.',
          requiredPermission,
        };
      }

      // Unconditional self-approval prohibition (applies to ALL roles including SUPER_ADMIN)
      if (preparerUid === principal.uid || hasActorModifiedRun(principal.uid, run)) {
        return {
          allowed: false,
          reasonCode: 'SELF_APPROVAL_PROHIBITED',
          message:
            'Maker/checker violation: a user who prepared or modified this payroll run cannot review or approve the same run.',
          requiredPermission,
        };
      }

      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message:
          action === 'approve'
            ? 'Authorized checker approval granted.'
            : 'Authorized checker review access granted.',
        requiredPermission,
        nextStage: action === 'approve' ? 'REVIEWED' : 'CALCULATED',
      };
    }

    case 'lock': {
      if (run.stage !== 'REVIEWED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: `Payroll run must be REVIEWED (checker-approved) before locking (current stage: ${run.stage}).`,
          requiredPermission,
        };
      }

      const approverUid = typeof run.approvedByUid === 'string' ? run.approvedByUid.trim() : '';
      if (!approverUid) {
        return {
          allowed: false,
          reasonCode: 'MISSING_APPROVAL_RECORD',
          message: 'Payroll run cannot be locked without a recorded checker approval UID.',
          requiredPermission,
        };
      }

      if (
        (run.preparedByUid && run.preparedByUid.trim() === approverUid) ||
        hasActorModifiedRun(approverUid, run)
      ) {
        return {
          allowed: false,
          reasonCode: 'SELF_APPROVAL_PROHIBITED',
          message:
            'Payroll run cannot be locked because the recorded approver also prepared or modified the run.',
          requiredPermission,
        };
      }

      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message: 'Authorized to lock approved payroll run.',
        requiredPermission,
        nextStage: 'LOCKED',
      };
    }

    case 'export': {
      if (run.stage !== 'LOCKED' && run.stage !== 'EXPORTED') {
        return {
          allowed: false,
          reasonCode: 'INVALID_STAGE_TRANSITION',
          message: `Payroll export is only permitted once a run is LOCKED (current stage: ${run.stage}).`,
          requiredPermission,
        };
      }
      return {
        allowed: true,
        reasonCode: 'ALLOWED',
        message: 'Authorized to export locked payroll run.',
        requiredPermission,
        nextStage: 'EXPORTED',
      };
    }
  }
}
