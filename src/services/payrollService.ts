import { httpsCallable } from 'firebase/functions';
import type { PayrollRunStage } from '../../functions/src/rbac';
import type {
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
  PayrollCompensationScope,
  PayrollRunDoc,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
} from '../../functions/src/payroll/types';
import {
  PAYROLL_CURRENCY,
  VALID_PAYROLL_STAGES,
  isValidPayrollDate,
  isValidPeriodCode,
  roundCurrency,
} from '../../functions/src/payroll/types';
import { getFirebaseFunctions } from '../lib/firebase';

export {
  PAYROLL_CURRENCY,
  VALID_PAYROLL_STAGES,
  isValidPayrollDate,
  isValidPeriodCode,
  roundCurrency,
};

export type {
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
  PayrollCompensationScope,
  PayrollRunDoc,
  PayrollRunStage,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
};

export interface LivePayrollBackendError {
  unavailable: boolean;
  code: string;
  message: string;
}

export function classifyPayrollCallableError(
  error: unknown,
  functionName: string
): LivePayrollBackendError {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : '';

  if (
    code === 'functions/not-found' ||
    code === 'functions/unavailable' ||
    code === 'functions/deadline-exceeded' ||
    rawMessage.toLowerCase().includes('cors') ||
    rawMessage.toLowerCase().includes('failed to fetch')
  ) {
    return {
      unavailable: true,
      code: code || 'functions/unavailable',
      message: `Live payroll service (${functionName}) is not reachable right now. Ensure Cloud Functions are deployed and try again.`,
    };
  }

  return {
    unavailable: false,
    code: code || 'unknown',
    message: rawMessage || `Payroll operation (${functionName}) failed.`,
  };
}

export function formatPayrollInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export async function callUpsertSalaryStructure(
  input: UpsertSalaryStructureInput
): Promise<SalaryStructureDoc> {
  const fn = httpsCallable<UpsertSalaryStructureInput, SalaryStructureDoc>(
    getFirebaseFunctions(),
    'upsertSalaryStructure'
  );
  const res = await fn(input);
  return res.data;
}

export async function callListSalaryStructures(
  input: ListSalaryStructuresInput = {}
): Promise<ListSalaryStructuresResult> {
  const fn = httpsCallable<ListSalaryStructuresInput, ListSalaryStructuresResult>(
    getFirebaseFunctions(),
    'listSalaryStructures'
  );
  const res = await fn(input);
  return res.data;
}

export async function callPreparePayrollRun(
  input: PreparePayrollRunInput
): Promise<PayrollRunDoc> {
  const fn = httpsCallable<PreparePayrollRunInput, PayrollRunDoc>(
    getFirebaseFunctions(),
    'preparePayrollRun'
  );
  const res = await fn(input);
  return res.data;
}

export async function callCalculatePayrollRun(
  input: CalculatePayrollRunInput
): Promise<CalculatePayrollRunResult> {
  const fn = httpsCallable<CalculatePayrollRunInput, CalculatePayrollRunResult>(
    getFirebaseFunctions(),
    'calculatePayrollRun'
  );
  const res = await fn(input);
  return res.data;
}

export async function callSubmitPayrollForReview(
  input: SubmitPayrollForReviewInput
): Promise<PayrollRunDoc> {
  const fn = httpsCallable<SubmitPayrollForReviewInput, PayrollRunDoc>(
    getFirebaseFunctions(),
    'submitPayrollForReview'
  );
  const res = await fn(input);
  return res.data;
}

export async function callReviewPayrollRun(
  input: ReviewPayrollRunInput
): Promise<PayrollRunDoc> {
  const fn = httpsCallable<ReviewPayrollRunInput, PayrollRunDoc>(
    getFirebaseFunctions(),
    'reviewPayrollRun'
  );
  const res = await fn(input);
  return res.data;
}

export async function callLockPayrollRun(input: LockPayrollRunInput): Promise<PayrollRunDoc> {
  const fn = httpsCallable<LockPayrollRunInput, PayrollRunDoc>(
    getFirebaseFunctions(),
    'lockPayrollRun'
  );
  const res = await fn(input);
  return res.data;
}

export async function callExportPayrollRun(input: ExportPayrollRunInput): Promise<PayrollRunDoc> {
  const fn = httpsCallable<ExportPayrollRunInput, PayrollRunDoc>(
    getFirebaseFunctions(),
    'exportPayrollRun'
  );
  const res = await fn(input);
  return res.data;
}

export async function callListPayrollRuns(
  input: ListPayrollRunsInput = {}
): Promise<ListPayrollRunsResult> {
  const fn = httpsCallable<ListPayrollRunsInput, ListPayrollRunsResult>(
    getFirebaseFunctions(),
    'listPayrollRuns'
  );
  const res = await fn(input);
  return res.data;
}

export async function callListPayslips(
  input: ListPayslipsInput = {}
): Promise<ListPayslipsResult> {
  const fn = httpsCallable<ListPayslipsInput, ListPayslipsResult>(
    getFirebaseFunctions(),
    'listPayslips'
  );
  const res = await fn(input);
  return res.data;
}
