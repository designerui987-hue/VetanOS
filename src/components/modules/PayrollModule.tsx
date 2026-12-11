import { useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileText,
  Info,
  Lock,
  Printer,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  LEGAL_ENTITIES,
  PERSONAS,
  PayrollStage,
  calculateIndianPayroll,
  formatINR,
  formatINRCompact,
} from '../../data/vetanosSeed';
import { HrmsStore, currentFiscalYearLabelIst } from '../../state/useHrmsStore';
import { KpiStrip, ModalDialog, PageHeader } from '../ui';

interface PayrollModuleProps {
  store: HrmsStore;
}

const STAGE_ORDER: PayrollStage[] = ['DRAFT', 'CALCULATED', 'REVIEWED', 'LOCKED', 'EXPORTED'];

export function PayrollModule({ store }: PayrollModuleProps) {
  const [payslipEmpId, setPayslipEmpId] = useState<string | null>(null);
  const fiscalYearLabel = useMemo(() => currentFiscalYearLabelIst(), []);

  // Strictly scope payroll register by centralized RBAC `payroll.view_all` permission:
  // Roles with only `payroll.view_own` (EMPLOYEE, MANAGER, HR_ADMIN, TENANT_ADMIN) see ONLY their own payslip.
  const isSelfPayrollOnly = !store.canViewAllPayroll;
  const scopedEmployees = useMemo(() => {
    if (isSelfPayrollOnly) {
      return store.persona.employeeId
        ? store.allTenantEmployees.filter((e) => e.id === store.persona.employeeId)
        : [];
    }
    return store.employees;
  }, [isSelfPayrollOnly, store.allTenantEmployees, store.employees, store.persona.employeeId]);

  const rows = useMemo(
    () =>
      scopedEmployees.map((emp) => {
        const entity = LEGAL_ENTITIES.find((e) => e.id === emp.entityId);
        const lop = store.payrollRun.lopDaysByEmployee[emp.id] ?? 0;
        const breakdown = calculateIndianPayroll(emp, entity, lop);
        return { emp, entity, breakdown };
      }),
    [scopedEmployees, store.payrollRun.lopDaysByEmployee]
  );

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          gross: acc.gross + r.breakdown.grossMonthly,
          epf: acc.epf + r.breakdown.epfEmployee + r.breakdown.epfEmployer,
          esic: acc.esic + r.breakdown.esicEmployee,
          pt: acc.pt + r.breakdown.professionalTax,
          tds: acc.tds + r.breakdown.tdsMonthly,
          net: acc.net + r.breakdown.netPay,
        }),
        { gross: 0, epf: 0, esic: 0, pt: 0, tds: 0, net: 0 }
      ),
    [rows]
  );

  const curStageIdx = STAGE_ORDER.indexOf(store.payrollRun.stage);
  const isInputsReadOnly = !store.payrollInputsEditable;
  const isImmutable = store.payrollImmutable;
  const canEditPayrollInputs = store.canMakePayroll && store.payrollInputsEditable;
  const canExportBankCsv = store.canExportPayroll;
  const isSelfMakerViolation =
    store.payrollRun.calculatedBy === store.persona.name ||
    Boolean(store.payrollRun.modifiedBy?.includes(store.persona.name));
  const canApproveCurrentRun = store.canReviewPayroll && !isSelfMakerViolation;

  // Identify matching persona in active tenant or explain read-only/immutable payroll stages
  const roleGuidance = useMemo(() => {
    if (isSelfPayrollOnly) {
      return {
        message: isInputsReadOnly
          ? `Self-Service Payroll View: Showing your individual monthly payslip estimate (${store.persona.roleLabel}). Tax regime switches are read-only while payroll is in ${store.payrollRun.stage} stage.`
          : `Self-Service Payroll View: Showing your individual monthly payslip estimate. Company-wide payroll registers and run controls are restricted to roles with payroll.view_all authorization (Payroll Admin, Payroll Reviewer, Tenant Super Admin).`,
        switchTarget: undefined,
      };
    }
    const stage = store.payrollRun.stage;
    if (stage === 'DRAFT' && !store.canMakePayroll) {
      const target =
        PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'PAYROLL_ADMIN') ??
        PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'SUPER_ADMIN');
      return {
        message: `Stage 01 (Calculate Cycle) requires Payroll Admin or Super Admin permissions. Currently viewing as ${store.persona.roleLabel}.`,
        switchTarget: target,
      };
    }
    if (stage === 'CALCULATED' && !canApproveCurrentRun) {
      const target =
        PERSONAS.find(
          (p) =>
            p.tenantId === store.tenantId &&
            p.role === 'PAYROLL_REVIEWER' &&
            p.name !== store.persona.name
        ) ??
        PERSONAS.find(
          (p) =>
            p.tenantId === store.tenantId &&
            p.role === 'SUPER_ADMIN' &&
            p.name !== store.persona.name
        );
      return {
        message: isSelfMakerViolation
          ? 'Maker-checker control active: You calculated or modified this payroll cycle and cannot approve the same run. An independent Payroll Reviewer must approve Stage 02.'
          : 'Maker-checker control active: Stage 02 (Checker Review) must be verified by an independent Payroll Reviewer or Super Admin.',
        switchTarget: target,
      };
    }
    if (stage === 'REVIEWED') {
      if (!store.canLockPayroll) {
        const target =
          PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'PAYROLL_ADMIN') ??
          PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'SUPER_ADMIN');
        return {
          message:
            'Checker review approved — LOP days and tax regimes are read-only. Stage 03 (Lock Payroll Cycle) or reopening to Draft requires Payroll Admin permissions.',
          switchTarget: target,
        };
      }
      return {
        message:
          'Checker review approved — LOP days and employee tax regimes are read-only to protect reviewed figures. Use "Reopen Draft" if inputs must be revised before locking.',
        switchTarget: undefined,
      };
    }
    if (stage === 'LOCKED' || stage === 'EXPORTED') {
      if (!canExportBankCsv) {
        const target =
          PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'PAYROLL_ADMIN') ??
          PERSONAS.find((p) => p.tenantId === store.tenantId && p.role === 'SUPER_ADMIN');
        return {
          message: `Payroll cycle is ${stage.toLowerCase()} and immutable. Stage 04 (Bank Advice CSV Export) is restricted to roles with payroll.export authorization (Payroll Admin or Super Admin).`,
          switchTarget: target,
        };
      }
      return {
        message: `Payroll cycle is ${stage.toLowerCase()} and immutable — LOP days, tax regimes, and cycle status can no longer be edited or reopened.`,
        switchTarget: undefined,
      };
    }
    return null;
  }, [
    canApproveCurrentRun,
    canExportBankCsv,
    isInputsReadOnly,
    isSelfMakerViolation,
    isSelfPayrollOnly,
    store.canLockPayroll,
    store.canMakePayroll,
    store.payrollRun.stage,
    store.persona.name,
    store.persona.roleLabel,
    store.tenantId,
  ]);

  const handleExportCsv = () => {
    if (!canExportBankCsv) return;
    const header = [
      'EmployeeCode',
      'EmployeeName',
      'LegalEntity',
      'PTState',
      'BankAccountLast4',
      'TaxRegime',
      'LOPDays',
      'GrossINR',
      'EPFEmployeeINR',
      'ESICINR',
      'PTINR',
      'TDSINR',
      'NetPayINR',
    ];
    const lines = rows.map(({ emp, entity, breakdown }) =>
      [
        emp.code,
        `"${emp.name}"`,
        entity?.code ?? '',
        entity?.ptState ?? '',
        `XXXX${emp.bankLast4}`,
        emp.taxRegime,
        breakdown.lopDays,
        breakdown.grossMonthly,
        breakdown.epfEmployee,
        breakdown.esicEmployee,
        breakdown.professionalTax,
        breakdown.tdsMonthly,
        breakdown.netPay,
      ].join(',')
    );
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VetanOS_${store.tenantId}_${store.payrollRun.monthLabel.replace(/\s+/g, '_')}_BankAdvice.csv`;
    a.click();
    URL.revokeObjectURL(url);
    store.advancePayrollStage('EXPORTED');
  };

  const selectedPayslip = useMemo(
    () => rows.find((r) => r.emp.id === payslipEmpId) ?? null,
    [rows, payslipEmpId]
  );

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader
          eyebrow={`India Statutory Engine · ${store.payrollRun.monthLabel} · ${fiscalYearLabel}`}
          title={isSelfPayrollOnly ? 'My Payslip & Tax Summary' : 'India Payroll Pipeline'}
          actions={
            !isSelfPayrollOnly ? (
              <>
                {store.canReopenPayroll && (
                  <button
                    type="button"
                    onClick={() => store.advancePayrollStage('DRAFT')}
                    className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[13.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reopen Draft</span>
                  </button>
                )}

                {store.payrollRun.stage === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={!store.canMakePayroll}
                    onClick={() => store.advancePayrollStage('CALCULATED')}
                    className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <span>01. Calculate Cycle</span>
                  </button>
                )}

                {store.payrollRun.stage === 'CALCULATED' && (
                  <button
                    type="button"
                    disabled={!canApproveCurrentRun}
                    onClick={() => store.advancePayrollStage('REVIEWED')}
                    className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {canApproveCurrentRun
                        ? '02. Approve Checker Review'
                        : 'Awaiting Independent Reviewer'}
                    </span>
                  </button>
                )}

                {store.payrollRun.stage === 'REVIEWED' && (
                  <button
                    type="button"
                    disabled={!store.canLockPayroll}
                    onClick={() => store.advancePayrollStage('LOCKED')}
                    className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Lock className="w-4 h-4" />
                    <span>03. Lock Payroll Cycle</span>
                  </button>
                )}

                {(store.payrollRun.stage === 'LOCKED' || store.payrollRun.stage === 'EXPORTED') && (
                  <button
                    type="button"
                    disabled={!canExportBankCsv}
                    onClick={handleExportCsv}
                    className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>04. Export Bank Advice CSV</span>
                  </button>
                )}
              </>
            ) : undefined
          }
        />

        {/* Inline Maker-Checker / Self-Service Guidance Banner */}
        {roleGuidance && (
          <div className="px-4 py-3 border border-[#cce2fc] bg-[#f2f7fe] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-[13px] text-[#14161c]">
              <Info className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
              <span>{roleGuidance.message}</span>
            </div>
            {store.isDemoPreview && roleGuidance.switchTarget && (
              <button
                type="button"
                onClick={() => store.signInAs(roleGuidance.switchTarget!.id, 'payroll')}
                className="h-[34px] px-3.5 bg-white border border-[#2b8bf2] text-[#2b8bf2] hover:bg-[#2b8bf2] hover:text-white text-[12.5px] font-medium whitespace-nowrap cursor-pointer shrink-0 transition-colors"
              >
                Demo: Switch to {roleGuidance.switchTarget.roleLabel}
              </button>
            )}
          </div>
        )}

        {/* 4-Stage Guided Stepper */}
        {!isSelfPayrollOnly && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-l border-[#e6e7ea]">
            {[
              {
                idx: 1,
                num: '01',
                title: 'Calculate',
                meta: store.payrollRun.calculatedBy
                  ? `By ${store.payrollRun.calculatedBy}`
                  : 'Compute Gross, EPF, PT & TDS',
              },
              {
                idx: 2,
                num: '02',
                title: 'Checker Review',
                meta: store.payrollRun.reviewedBy
                  ? `Verified by ${store.payrollRun.reviewedBy}`
                  : 'Maker-checker variance audit',
              },
              {
                idx: 3,
                num: '03',
                title: 'Lock Cycle',
                meta: store.payrollRun.lockedBy
                  ? `Locked by ${store.payrollRun.lockedBy}`
                  : 'Freeze payslips & LOP edits',
              },
              {
                idx: 4,
                num: '04',
                title: 'Bank Export',
                meta: store.payrollRun.exportedAt
                  ? `Exported ${store.payrollRun.exportedAt}`
                  : 'NEFT / IMPS CSV disbursement',
              },
            ].map((step) => {
              const completed = curStageIdx >= step.idx;
              const isCurrent = curStageIdx === step.idx || (curStageIdx === 0 && step.idx === 1);
              return (
                <div
                  key={step.num}
                  className={`p-4 border-r border-b border-[#e6e7ea] relative ${
                    isCurrent ? 'bg-[#f2f7fe]' : 'bg-white'
                  }`}
                >
                  {isCurrent && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-0 right-0 h-[2px] bg-[#2b8bf2]"
                    />
                  )}
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11.5px] font-medium text-[#7b7f8a] tabular-nums">
                      Stage {step.num}
                    </span>
                    {completed ? (
                      <span className="text-[11.5px] font-medium text-[#16a34a] inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Done
                      </span>
                    ) : (
                      <span className="text-[11.5px] text-[#7b7f8a]">Pending</span>
                    )}
                  </div>
                  <div className="text-[15px] font-medium text-[#14161c]">{step.title}</div>
                  <div className="text-[12px] text-[#7b7f8a] mt-0.5 truncate">{step.meta}</div>
                </div>
              );
            })}
          </div>
        )}

        {/* Statutory Totals Strip */}
        <KpiStrip
          columns={5}
          compact
          items={[
            {
              id: 'gross',
              label: isSelfPayrollOnly ? 'Monthly Gross' : 'Total Monthly Gross',
              value: formatINR(totals.gross),
              sub: isSelfPayrollOnly
                ? store.payrollRun.monthLabel
                : `${rows.length} employees`,
            },
            {
              id: 'epf',
              label: 'EPF (EE + ER)',
              value: formatINR(totals.epf),
              sub: '12% demo ceiling',
            },
            {
              id: 'pt-esic',
              label: 'State PT + ESIC',
              value: formatINR(totals.pt + totals.esic),
              sub: `PT ${formatINR(totals.pt)} · ESIC ${formatINR(totals.esic)}`,
            },
            {
              id: 'tds',
              label: 'Monthly TDS Estimate',
              value: formatINR(totals.tds),
              sub: 'Incl. 4% Health & Ed Cess',
            },
            {
              id: 'net',
              label: isSelfPayrollOnly ? 'Estimated Net Pay' : 'Net Bank Payout',
              value: isSelfPayrollOnly
                ? formatINR(totals.net)
                : formatINRCompact(totals.net),
              valueTone: 'accent',
              sub: formatINR(totals.net),
            },
          ]}
        />

        {/* Mobile Stacked Statutory Payroll Cards */}
        <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
          {rows.map(({ emp, entity, breakdown }) => {
            const canToggleRegime =
              !isInputsReadOnly && (store.canMakePayroll || emp.id === store.persona.employeeId);
            return (
              <div key={emp.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                      {emp.name}
                    </div>
                    <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                      {emp.code} · {entity?.code} ({entity?.ptState})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPayslipEmpId(emp.id)}
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Payslip</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e6e7ea]">
                  <button
                    type="button"
                    disabled={!canToggleRegime}
                    onClick={() => store.toggleEmployeeTaxRegime(emp.id)}
                    className="px-2.5 py-1 border border-[#e6e7ea] hover:border-[#2b8bf2] disabled:opacity-50 disabled:cursor-not-allowed text-[12px] font-medium text-[#14161c] cursor-pointer whitespace-nowrap"
                  >
                    {emp.taxRegime === 'NEW' ? 'New Regime' : 'Old Regime'}
                  </button>
                  <div className="flex items-center gap-2 text-[12px] text-[#7b7f8a]">
                    <label htmlFor={`mob-lop-${emp.id}`}>LOP Days</label>
                    <input
                      id={`mob-lop-${emp.id}`}
                      type="number"
                      disabled={!canEditPayrollInputs}
                      min={0}
                      max={15}
                      value={breakdown.lopDays}
                      onChange={(e) => store.setEmployeeLop(emp.id, Number(e.target.value) || 0)}
                      className="w-14 h-[30px] px-2 border border-[#e6e7ea] text-center tabular-nums text-[13px] text-[#14161c] disabled:bg-[#f5f6f8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#e6e7ea] text-[12px] tabular-nums">
                  <div>
                    <div className="text-[#7b7f8a]">Gross</div>
                    <div className="text-[#14161c] font-medium">
                      {formatINR(breakdown.grossMonthly)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#7b7f8a]">Deductions</div>
                    <div className="text-[#7b7f8a]">−{formatINR(breakdown.totalDeductions)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#7b7f8a]">Net Pay</div>
                    <div className="text-[#2b8bf2] font-semibold">{formatINR(breakdown.netPay)}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Employee Statutory Register */}
        <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[920px]">
            <thead>
              <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-3">Tax Regime</th>
                <th className="py-3 px-3 text-center">LOP Days</th>
                <th className="py-3 px-3 text-right">Gross</th>
                <th className="py-3 px-3 text-right">EPF / ESIC</th>
                <th className="py-3 px-3 text-right">State PT</th>
                <th className="py-3 px-3 text-right">TDS</th>
                <th className="py-3 px-4 text-right">Net Pay</th>
                <th className="py-3 px-4 text-right">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
              {rows.map(({ emp, entity, breakdown }) => {
                const canToggleRegime =
                  !isInputsReadOnly &&
                  (store.canMakePayroll || emp.id === store.persona.employeeId);
                const regimeDisabledReason = isImmutable
                  ? `Payroll cycle is ${store.payrollRun.stage.toLowerCase()} and immutable`
                  : isInputsReadOnly
                    ? 'Payroll is reviewed — reopen Draft to edit tax regimes'
                    : 'Tax regime edits require Payroll Admin permission';
                const lopDisabledReason = isImmutable
                  ? `Payroll cycle is ${store.payrollRun.stage.toLowerCase()} and immutable`
                  : isInputsReadOnly
                    ? 'Payroll is reviewed — reopen Draft to edit LOP days'
                    : 'LOP edits require Payroll Admin permission';
                return (
                  <tr key={emp.id} className="hover:bg-[#fafbfc]">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#14161c]">{emp.name}</div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        {emp.code} · {entity?.code} ({entity?.ptState})
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        disabled={!canToggleRegime}
                        onClick={() => store.toggleEmployeeTaxRegime(emp.id)}
                        className="px-2.5 py-1 border border-[#e6e7ea] hover:border-[#2b8bf2] disabled:opacity-50 disabled:cursor-not-allowed text-[12px] font-medium text-[#14161c] cursor-pointer transition-colors whitespace-nowrap"
                        title={
                          canToggleRegime
                            ? 'Click to toggle New vs Old Tax Regime'
                            : regimeDisabledReason
                        }
                      >
                        {emp.taxRegime === 'NEW' ? 'New Regime' : 'Old Regime'}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <input
                        type="number"
                        aria-label={`LOP days for ${emp.name}`}
                        disabled={!canEditPayrollInputs}
                        title={canEditPayrollInputs ? 'Adjust LOP days (0–15)' : lopDisabledReason}
                        min={0}
                        max={15}
                        value={breakdown.lopDays}
                        onChange={(e) => store.setEmployeeLop(emp.id, Number(e.target.value) || 0)}
                        className="w-14 h-[30px] px-2 border border-[#e6e7ea] text-center tabular-nums text-[13px] disabled:bg-[#f5f6f8] disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#14161c]">
                      {formatINR(breakdown.grossMonthly)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#7b7f8a]">
                      {formatINR(breakdown.epfEmployee + breakdown.esicEmployee)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#7b7f8a]">
                      {formatINR(breakdown.professionalTax)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#7b7f8a]">
                      {formatINR(breakdown.tdsMonthly)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-[#14161c]">
                      {formatINR(breakdown.netPay)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPayslipEmpId(emp.id)}
                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Calm Payroll Demo Disclaimer */}
        <p className="text-[12px] text-[#7b7f8a] m-0">
          Demo calculation preview only: EPF, ESIC, Professional Tax, and TDS figures are illustrative estimates and do not constitute a legally verified statutory payroll engine.
        </p>
      </div>

      {/* ================= ITEMIZED INDIAN PAYSLIP MODAL (PRINT ISOLATED) ================= */}
      <ModalDialog
        open={Boolean(selectedPayslip)}
        onClose={() => setPayslipEmpId(null)}
        maxWidthClass="max-w-[660px]"
        printIsolate
        title={selectedPayslip?.entity?.name ?? 'Payslip'}
        subtitle={
          selectedPayslip
            ? `Payslip · ${store.payrollRun.monthLabel} · CIN: ${selectedPayslip.entity?.cin} · PF: ${selectedPayslip.entity?.pfCode} · TAN: ${selectedPayslip.entity?.tan}`
            : undefined
        }
        headerActions={
          <button
            type="button"
            onClick={() => window.print()}
            className="h-8 px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        }
      >
        {selectedPayslip && (
          <div>
            {/* Employee Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-[#e6e7ea] text-[13px]">
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">Employee</div>
                <div className="font-medium text-[#14161c]">{selectedPayslip.emp.name}</div>
              </div>
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">Employee Code</div>
                <div className="font-medium tabular-nums">{selectedPayslip.emp.code}</div>
              </div>
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">Designation</div>
                <div className="font-medium">{selectedPayslip.emp.designation}</div>
              </div>
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">PAN</div>
                <div className="font-medium tabular-nums">{selectedPayslip.emp.pan}</div>
              </div>
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">EPF UAN</div>
                <div className="font-medium tabular-nums">{selectedPayslip.emp.uan}</div>
              </div>
              <div>
                <div className="text-[#7b7f8a] text-[11.5px]">Bank Account / Regime</div>
                <div className="font-medium tabular-nums">
                  XXXX{selectedPayslip.emp.bankLast4} · {selectedPayslip.emp.taxRegime}
                </div>
              </div>
            </div>

            {/* Earnings vs Deductions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-[#e6e7ea] divide-y sm:divide-y-0 sm:divide-x divide-[#e6e7ea]">
              <div className="py-4 sm:pr-5 space-y-2.5 text-[13.5px]">
                <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#7b7f8a] mb-2">
                  Earnings
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">Basic Salary</span>
                  <span className="tabular-nums">{formatINR(selectedPayslip.breakdown.basic)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">House Rent Allowance (HRA)</span>
                  <span className="tabular-nums">{formatINR(selectedPayslip.breakdown.hra)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">Special Allowance</span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.specialAllowance)}
                  </span>
                </div>
                {selectedPayslip.breakdown.lopDays > 0 && (
                  <div className="flex justify-between text-[#dc2626]">
                    <span>LOP Deduction ({selectedPayslip.breakdown.lopDays}d)</span>
                    <span className="tabular-nums">
                      −{formatINR(selectedPayslip.breakdown.lopDeduction)}
                    </span>
                  </div>
                )}
                <div className="pt-2.5 border-t border-[#e6e7ea] flex justify-between font-medium">
                  <span>Total Gross Earnings</span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.grossMonthly)}
                  </span>
                </div>
              </div>

              <div className="py-4 sm:pl-5 space-y-2.5 text-[13.5px]">
                <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#7b7f8a] mb-2">
                  Statutory Deductions
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">Employee PF (12%)</span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.epfEmployee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">ESIC (0.75%)</span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.esicEmployee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">
                    Professional Tax ({selectedPayslip.entity?.ptState})
                  </span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.professionalTax)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7b7f8a]">
                    Income Tax TDS ({selectedPayslip.emp.taxRegime})
                  </span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.tdsMonthly)}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-[#e6e7ea] flex justify-between font-medium">
                  <span>Total Deductions</span>
                  <span className="tabular-nums">
                    {formatINR(selectedPayslip.breakdown.totalDeductions)}
                  </span>
                </div>
              </div>
            </div>

            {/* Net Payout Banner */}
            <div className="pt-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12px] text-[#7b7f8a]">Net Payable Amount</div>
                <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                  Employer EPF Contribution: {formatINR(selectedPayslip.breakdown.epfEmployer)} (outside net)
                </div>
              </div>
              <div className="font-serif-editorial text-[34px] leading-none text-[#2b8bf2] tabular-nums">
                {formatINR(selectedPayslip.breakdown.netPay)}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[#e6e7ea] text-[11.5px] text-[#7b7f8a]">
              Illustrative demo payslip generated by VetanOS preview — not a legally verified statutory filing document.
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
