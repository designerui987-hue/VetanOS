import type { PayrollRunStage } from '../rbac';

/**
 * Canonical VetanOS Live Payroll Foundation data model & deterministic rounding helpers.
 *
 * Pure TypeScript (zero Node.js or firebase-admin imports) so Cloud Functions and the
 * React frontend share identical types, stages, and validation rules.
 *
 * Note: Live Payroll computes gross, configured fixed deductions, and net pay strictly
 * from employer-configured SalaryStructureDoc components. Statutory tax/EPF/ESIC/PT
 * rules are intentionally NOT fabricated here.
 */

export const PAYROLL_CURRENCY = 'INR' as const;

export const VALID_PAYROLL_STAGES: readonly PayrollRunStage[] = [
  'DRAFT',
  'CALCULATED',
  'REVIEWED',
  'LOCKED',
  'EXPORTED',
];

export type PayrollCompensationScope = 'organization' | 'team' | 'self' | 'none';

export interface SalaryStructureDoc {
  structureId: string;
  tenantId: string;
  employeeId: string;
  effectiveFrom: string; // YYYY-MM-DD
  currency: typeof PAYROLL_CURRENCY;
  basicMonthly: number;
  allowancesMonthly: number;
  otherEarningsMonthly: number;
  fixedDeductionsMonthly: number;
  grossMonthly: number;
  netBaseMonthly: number;
  notes: string | null;
  updatedAt: string;
  updatedByUid: string;
}

export interface PayrollRunDoc {
  runId: string;
  tenantId: string;
  periodCode: string; // YYYY-MM
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  stage: PayrollRunStage;
  currency: typeof PAYROLL_CURRENCY;
  employeeCount: number;
  ineligibleCount: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  preparedByUid: string;
  modifiedByUids: string[];
  submittedForReviewAt: string | null;
  submittedForReviewByUid: string | null;
  approvedByUid: string | null;
  approvedAt: string | null;
  rejectedByUid: string | null;
  rejectedAt: string | null;
  reviewComment: string | null;
  lockedByUid: string | null;
  lockedAt: string | null;
  exportedByUid: string | null;
  exportedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PayslipDoc {
  payslipId: string;
  runId: string;
  tenantId: string;
  employeeId: string;
  periodCode: string;
  periodStart: string;
  periodEnd: string;
  stage: PayrollRunStage;
  currency: typeof PAYROLL_CURRENCY;
  basicMonthly: number;
  allowancesMonthly: number;
  otherEarningsMonthly: number;
  grossMonthly: number;
  fixedDeductionsMonthly: number;
  netPay: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSalaryStructureInput {
  employeeId: string;
  effectiveFrom: string;
  basicMonthly: number;
  allowancesMonthly?: number;
  otherEarningsMonthly?: number;
  fixedDeductionsMonthly?: number;
  notes?: string | null;
  tenantId?: string;
}

export interface ListSalaryStructuresInput {
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListSalaryStructuresResult {
  structures: SalaryStructureDoc[];
  nextCursor: string | null;
  scope: PayrollCompensationScope;
}

export interface PreparePayrollRunInput {
  periodCode: string;
  periodStart: string;
  periodEnd: string;
  tenantId?: string;
}

export interface CalculatePayrollRunInput {
  runId: string;
  tenantId?: string;
}

export interface CalculatePayrollRunResult {
  run: PayrollRunDoc;
  payslipsGenerated: number;
  ineligibleEmployeeIds: string[];
}

export interface SubmitPayrollForReviewInput {
  runId: string;
  tenantId?: string;
}

export interface ReviewPayrollRunInput {
  runId: string;
  decision: 'APPROVED' | 'REJECTED';
  reviewComment?: string;
  tenantId?: string;
}

export interface LockPayrollRunInput {
  runId: string;
  tenantId?: string;
}

export interface ExportPayrollRunInput {
  runId: string;
  tenantId?: string;
}

export interface ListPayrollRunsInput {
  stage?: PayrollRunStage | 'ALL';
  pageSize?: number;
  cursor?: string | null;
}

export interface ListPayrollRunsResult {
  runs: PayrollRunDoc[];
  nextCursor: string | null;
}

export interface ListPayslipsInput {
  runId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListPayslipsResult {
  payslips: PayslipDoc[];
  nextCursor: string | null;
  scope: 'organization' | 'self';
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isValidPeriodCode(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const [y, m] = value.split('-').map(Number);
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12;
}

export function isValidPayrollDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function buildSalaryStructureId(tenantId: string, employeeId: string): string {
  return `${tenantId}__${employeeId}`;
}

export function buildPayslipId(runId: string, employeeId: string): string {
  return `${runId}__${employeeId}`;
}

export function doPayrollPeriodsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return !(aEnd < bStart || bEnd < aStart);
}
