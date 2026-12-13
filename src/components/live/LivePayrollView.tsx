import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Check,
  CloudOff,
  Download,
  FileText,
  IndianRupee,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import { callListEmployees, type EmployeeDirectoryDto } from '../../services/employeeMasterService';
import {
  LivePayrollBackendError,
  PayrollCompensationScope,
  PayrollRunDoc,
  PayrollRunStage,
  PayslipDoc,
  SalaryStructureDoc,
  callCalculatePayrollRun,
  callExportPayrollRun,
  callListPayrollRuns,
  callListPayslips,
  callListSalaryStructures,
  callLockPayrollRun,
  callPreparePayrollRun,
  callReviewPayrollRun,
  callSubmitPayrollForReview,
  callUpsertSalaryStructure,
  classifyPayrollCallableError,
  formatPayrollInr,
} from '../../services/payrollService';
import { ROLE_LABELS, UserProfile } from '../../services/userProfileService';
import { todayIsoIst } from '../../utils/istDate';
import {
  Button,
  Card,
  ConfirmDialog,
  EmployeeIdentity,
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
} from '../ui';

interface LivePayrollViewProps {
  userProfile: UserProfile;
}

type PayrollTab = 'runs' | 'compensation' | 'payslips';

function stageBadge(stage: PayrollRunStage): {
  tone: 'ok' | 'warn' | 'accent' | 'muted';
  label: string;
} {
  switch (stage) {
    case 'EXPORTED':
      return { tone: 'ok', label: 'Exported' };
    case 'LOCKED':
      return { tone: 'ok', label: 'Locked' };
    case 'REVIEWED':
      return { tone: 'accent', label: 'Approved (Reviewed)' };
    case 'CALCULATED':
      return { tone: 'warn', label: 'Calculated' };
    case 'DRAFT':
    default:
      return { tone: 'muted', label: 'Draft' };
  }
}

export function LivePayrollView({ userProfile }: LivePayrollViewProps) {
  const rbac = useRbac();
  const canViewAllPayroll = rbac.can('payroll.view_all');
  const canPrepare = rbac.can('payroll.prepare');
  const canCalculate = rbac.can('payroll.calculate');
  const canSubmitReview = rbac.can('payroll.submit_for_review');
  const canApprove = rbac.can('payroll.approve');
  const canReview = rbac.can('payroll.review');
  const canLock = rbac.can('payroll.lock');
  const canExport = rbac.can('payroll.export');
  const canManageComp = rbac.can('compensation.manage');
  const canViewComp =
    rbac.can('compensation.view_all') ||
    rbac.can('compensation.view_team') ||
    canManageComp;

  const [tab, setTab] = useState<PayrollTab>(() => (canViewAllPayroll ? 'runs' : 'payslips'));
  const [runs, setRuns] = useState<PayrollRunDoc[]>([]);
  const [structures, setStructures] = useState<SalaryStructureDoc[]>([]);
  const [compScope, setCompScope] = useState<PayrollCompensationScope>('self');
  const [payslips, setPayslips] = useState<PayslipDoc[]>([]);
  const [employees, setEmployees] = useState<EmployeeDirectoryDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LivePayrollBackendError | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Prepare Run modal
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [periodCode, setPeriodCode] = useState(() => todayIsoIst().slice(0, 7));
  const [periodStart, setPeriodStart] = useState(() => `${todayIsoIst().slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(() => todayIsoIst());

  // Salary Structure modal
  const [compOpen, setCompOpen] = useState(false);
  const [compEmpId, setCompEmpId] = useState('');
  const [compEffectiveFrom, setCompEffectiveFrom] = useState(() => todayIsoIst());
  const [compBasic, setCompBasic] = useState('50000');
  const [compAllowances, setCompAllowances] = useState('15000');
  const [compOther, setCompOther] = useState('0');
  const [compDeductions, setCompDeductions] = useState('2500');
  const [compNotes, setCompNotes] = useState('');

  // Run Review / Details Drawer & Lock Confirm
  const [selectedRun, setSelectedRun] = useState<PayrollRunDoc | null>(null);
  const [runPayslips, setRunPayslips] = useState<PayslipDoc[]>([]);
  const [reviewComment, setReviewComment] = useState('');
  const [lockTarget, setLockTarget] = useState<PayrollRunDoc | null>(null);
  const [selectedPayslip, setSelectedPayslip] = useState<PayslipDoc | null>(null);

  const employeeNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of employees) map.set(emp.employeeId, emp.displayName);
    if (userProfile.employeeId && userProfile.displayName) {
      map.set(userProfile.employeeId, userProfile.displayName);
    }
    return map;
  }, [employees, userProfile.displayName, userProfile.employeeId]);

  const loadPayrollData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payslipPromise = callListPayslips({ pageSize: 25 });
      const runsPromise = canViewAllPayroll
        ? callListPayrollRuns({ pageSize: 25 })
        : Promise.resolve({ runs: [], nextCursor: null });
      const compPromise = canViewComp
        ? callListSalaryStructures({ pageSize: 50 })
        : Promise.resolve({ structures: [], nextCursor: null, scope: 'none' as const });

      const [psRes, runsRes, compRes] = await Promise.all([
        payslipPromise,
        runsPromise,
        compPromise,
      ]);

      setPayslips(psRes.payslips);
      setRuns(runsRes.runs);
      setStructures(compRes.structures);
      setCompScope(compRes.scope);

      if (canViewAllPayroll || canViewComp) {
        try {
          const empRes = await callListEmployees({ pageSize: 100 });
          setEmployees(empRes.employees);
          if (!compEmpId && empRes.employees.length > 0) {
            setCompEmpId(empRes.employees[0].employeeId);
          }
        } catch {
          // Non-fatal fallback to employeeId
        }
      }
    } catch (err) {
      setError(classifyPayrollCallableError(err, 'listPayrollRuns'));
    } finally {
      setLoading(false);
    }
  }, [canViewAllPayroll, canViewComp, compEmpId]);

  useEffect(() => {
    void loadPayrollData();
  }, [loadPayrollData]);

  const openRunDrawer = async (run: PayrollRunDoc) => {
    setSelectedRun(run);
    setReviewComment('');
    if (canViewAllPayroll) {
      try {
        const res = await callListPayslips({ runId: run.runId, pageSize: 100 });
        setRunPayslips(res.payslips);
      } catch {
        setRunPayslips([]);
      }
    }
  };

  const handlePrepareRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction(true);
    try {
      const created = await callPreparePayrollRun({ periodCode, periodStart, periodEnd });
      setPrepareOpen(false);
      setBannerMsg({ tone: 'ok', text: `Prepared payroll run for ${created.periodCode} (Draft).` });
      await loadPayrollData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'preparePayrollRun').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCalculateRun = async (run: PayrollRunDoc) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await callCalculatePayrollRun({ runId: run.runId });
      setBannerMsg({
        tone: 'ok',
        text: `Calculated ${res.payslipsGenerated} payslip(s) for ${res.run.periodCode}${
          res.ineligibleEmployeeIds.length > 0
            ? ` (${res.ineligibleEmployeeIds.length} ineligible/missing salary structure)`
            : ''
        }.`,
      });
      await loadPayrollData();
      if (selectedRun?.runId === run.runId) {
        await openRunDrawer(res.run);
      }
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'calculatePayrollRun').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitForReview = async (run: PayrollRunDoc) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const updated = await callSubmitPayrollForReview({ runId: run.runId });
      setBannerMsg({
        tone: 'ok',
        text: `Submitted ${updated.periodCode} for independent Checker review.`,
      });
      await loadPayrollData();
      if (selectedRun?.runId === run.runId) setSelectedRun(updated);
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'submitPayrollForReview').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleReviewDecision = async (
    run: PayrollRunDoc,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const updated = await callReviewPayrollRun({
        runId: run.runId,
        decision,
        reviewComment: reviewComment.trim() || undefined,
      });
      setSelectedRun(updated);
      setBannerMsg({
        tone: 'ok',
        text: `Payroll run ${updated.periodCode} ${decision === 'APPROVED' ? 'approved' : 'returned to Draft'}.`,
      });
      await loadPayrollData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'reviewPayrollRun').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmLock = async () => {
    if (!lockTarget || busyAction) return;
    setBusyAction(true);
    try {
      const updated = await callLockPayrollRun({ runId: lockTarget.runId });
      setLockTarget(null);
      if (selectedRun?.runId === updated.runId) setSelectedRun(updated);
      setBannerMsg({
        tone: 'ok',
        text: `Payroll run ${updated.periodCode} is now LOCKED and payslips are released to employees.`,
      });
      await loadPayrollData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'lockPayrollRun').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportRun = async (run: PayrollRunDoc) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const updated = await callExportPayrollRun({ runId: run.runId });
      if (selectedRun?.runId === updated.runId) setSelectedRun(updated);
      setBannerMsg({ tone: 'ok', text: `Payroll run ${updated.periodCode} marked EXPORTED.` });
      await loadPayrollData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'exportPayrollRun').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveCompensation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compEmpId || busyAction) return;
    setBusyAction(true);
    try {
      await callUpsertSalaryStructure({
        employeeId: compEmpId,
        effectiveFrom: compEffectiveFrom,
        basicMonthly: Number(compBasic) || 0,
        allowancesMonthly: Number(compAllowances) || 0,
        otherEarningsMonthly: Number(compOther) || 0,
        fixedDeductionsMonthly: Number(compDeductions) || 0,
        notes: compNotes.trim() || null,
      });
      setCompOpen(false);
      setBannerMsg({ tone: 'ok', text: `Saved salary structure for ${compEmpId}.` });
      await loadPayrollData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyPayrollCallableError(err, 'upsertSalaryStructure').message,
      });
    } finally {
      setBusyAction(false);
    }
  };

  const isMakerOfRun = (run: PayrollRunDoc) =>
    run.preparedByUid === userProfile.uid || run.modifiedByUids.includes(userProfile.uid);

  const pendingReviewCount = useMemo(
    () => runs.filter((r) => r.stage === 'CALCULATED' && r.submittedForReviewAt).length,
    [runs]
  );
  const lockedOrExportedCount = useMemo(
    () => runs.filter((r) => r.stage === 'LOCKED' || r.stage === 'EXPORTED').length,
    [runs]
  );
  const latestRun = runs[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live Payroll · Server-Authoritative Maker/Checker Pipeline"
        title={canViewAllPayroll ? 'Payroll & Compensation Management' : 'My Payslips'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="md" onClick={() => void loadPayrollData()} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            {canManageComp && (
              <Button variant="secondary" size="md" onClick={() => setCompOpen(true)}>
                <Wallet className="w-4 h-4" />
                <span>Configure Salary</span>
              </Button>
            )}
            {canPrepare && (
              <Button variant="primary" size="md" onClick={() => setPrepareOpen(true)}>
                <Plus className="w-4 h-4" />
                <span>Prepare Payroll Run</span>
              </Button>
            )}
          </div>
        }
      />

      {/* Tenant & Security Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border border-[#e6e7ea] bg-[#fafbfc] text-[12.5px] text-[#7b7f8a]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0" />
          <span>
            Tenant <strong className="text-[#14161c] font-medium">{userProfile.tenantId}</strong> · Role{' '}
            <strong className="text-[#14161c] font-medium">{ROLE_LABELS[userProfile.role]}</strong>
          </span>
        </div>
        <span>
          Uses latest effective salary version covering the period (mid-period pro-rata &amp; statutory tax/PF rules not active)
        </span>
      </div>

      {bannerMsg && (
        <div
          role="status"
          className={`px-4 py-3 border text-[13px] flex items-center justify-between gap-3 ${
            bannerMsg.tone === 'ok'
              ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
              : 'border-[#f5c2c7] bg-[#fff5f5] text-[#dc2626]'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <Card variant="info" padding="md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CloudOff className="w-5 h-5 text-[#7b7f8a] shrink-0 mt-0.5" />
              <div>
                <div className="text-[14.5px] font-medium text-[#14161c]">
                  {error.unavailable ? 'Payroll Backend Unavailable' : 'Unable to Load Payroll'}
                </div>
                <p className="text-[13px] text-[#7b7f8a] m-0 mt-0.5">{error.message}</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void loadPayrollData()}>
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* KPI Strip (Org KPIs only for payroll.view_all) */}
      {loading && !error ? (
        <SkeletonKpiStrip count={4} />
      ) : !error && canViewAllPayroll ? (
        <KpiStrip
          compact
          items={[
            { id: 'runs', label: 'Payroll Runs', value: runs.length, sub: 'Tenant history' },
            {
              id: 'pending',
              label: 'Pending Checker Review',
              value: pendingReviewCount,
              valueTone: pendingReviewCount > 0 ? 'warn' : 'ink',
              sub: 'Independent checker required',
            },
            {
              id: 'locked',
              label: 'Locked / Exported',
              value: lockedOrExportedCount,
              valueTone: 'ok',
              sub: 'Immutable released periods',
            },
            {
              id: 'latest-net',
              label: latestRun ? `Latest Net (${latestRun.periodCode})` : 'Latest Net Payroll',
              value: latestRun ? formatPayrollInr(latestRun.totalNet) : '—',
              sub: latestRun
                ? `${latestRun.employeeCount} eligible · Gross ${formatPayrollInr(latestRun.totalGross)}`
                : 'No runs prepared yet',
            },
          ]}
        />
      ) : null}

      {/* Tabs */}
      <div className="border-b border-[#e6e7ea] pb-3">
        <SegmentedControl
          ariaLabel="Payroll workspace tabs"
          value={tab}
          onChange={setTab}
          options={[
            ...(canViewAllPayroll ? [{ value: 'runs' as const, label: `Payroll Runs (${runs.length})` }] : []),
            ...(canViewComp ? [{ value: 'compensation' as const, label: `Salary Structures (${structures.length})` }] : []),
            { value: 'payslips' as const, label: `My Payslips (${payslips.length})` },
          ]}
        />
      </div>

      {/* TAB: Payroll Runs */}
      {tab === 'runs' && canViewAllPayroll && (
        <div className="space-y-4">
          {runs.length === 0 ? (
            <EmptyState
              icon={<IndianRupee className="w-5 h-5" />}
              message="No live payroll runs prepared yet."
              description="Configure employee salary structures first, then prepare a payroll period."
              actionLabel={canPrepare ? 'Prepare Payroll Run' : undefined}
              onAction={canPrepare ? () => setPrepareOpen(true) : undefined}
            />
          ) : (
            <div className="border border-[#e6e7ea] overflow-x-auto">
              <table className="w-full border-collapse text-left min-w-[760px]">
                <thead>
                  <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4 text-right">Eligible</th>
                    <th className="py-3 px-4 text-right">Gross</th>
                    <th className="py-3 px-4 text-right">Deductions</th>
                    <th className="py-3 px-4 text-right">Net Pay</th>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                  {runs.map((run) => {
                    const badge = stageBadge(run.stage);
                    const selfMaker = isMakerOfRun(run);
                    return (
                      <tr
                        key={run.runId}
                        onClick={() => void openRunDrawer(run)}
                        className="hover:bg-[#fafbfc] cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#14161c] tabular-nums">
                            {run.periodCode}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                            {run.periodStart} → {run.periodEnd}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {run.employeeCount}
                          {run.ineligibleCount > 0 && (
                            <span className="text-[11.5px] text-[#b45309] ml-1">
                              (+{run.ineligibleCount} skipped)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatPayrollInr(run.totalGross)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-[#7b7f8a]">
                          {formatPayrollInr(run.totalDeductions)}
                        </td>
                        <td className="py-3 px-4 text-right font-medium tabular-nums text-[#14161c]">
                          {formatPayrollInr(run.totalNet)}
                        </td>
                        <td className="py-3 px-4">
                          <StatusLabel tone={badge.tone}>{badge.label}</StatusLabel>
                          {run.stage === 'CALCULATED' && run.submittedForReviewAt && (
                            <div className="text-[11px] text-[#2b8bf2] mt-0.5">Submitted for review</div>
                          )}
                        </td>
                        <td
                          className="py-3 px-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-2">
                            {canCalculate && (run.stage === 'DRAFT' || run.stage === 'CALCULATED') && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busyAction}
                                onClick={() => void handleCalculateRun(run)}
                              >
                                <Calculator className="w-3.5 h-3.5" />
                                <span>Calculate</span>
                              </Button>
                            )}
                            {canSubmitReview &&
                              run.stage === 'CALCULATED' &&
                              !run.submittedForReviewAt &&
                              run.employeeCount > 0 && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={busyAction}
                                  onClick={() => void handleSubmitForReview(run)}
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Submit</span>
                                </Button>
                              )}
                            {(canApprove || canReview) && run.stage === 'CALCULATED' && (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={busyAction || selfMaker}
                                title={
                                  selfMaker
                                    ? 'Maker/Checker: you prepared or modified this run and cannot approve it'
                                    : 'Open Checker review'
                                }
                                onClick={() => void openRunDrawer(run)}
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{selfMaker ? 'Maker (Locked)' : 'Review'}</span>
                              </Button>
                            )}
                            {canLock && run.stage === 'REVIEWED' && (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={busyAction}
                                onClick={() => setLockTarget(run)}
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Lock</span>
                              </Button>
                            )}
                            {canExport && run.stage === 'LOCKED' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busyAction}
                                onClick={() => void handleExportRun(run)}
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Export</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB: Salary Structures */}
      {tab === 'compensation' && canViewComp && (
        <div className="space-y-4">
          <SectionHeader
            title="Configured Salary Structures"
            badge={`${compScope.toUpperCase()} scope`}
            subtitle="Employer-configured monthly earnings and fixed deductions"
          />
          {structures.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              message="No salary structures configured yet."
              actionLabel={canManageComp ? 'Configure Salary' : undefined}
              onAction={canManageComp ? () => setCompOpen(true) : undefined}
            />
          ) : (
            <div className="border border-[#e6e7ea] overflow-x-auto">
              <table className="w-full border-collapse text-left min-w-[720px]">
                <thead>
                  <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Version &amp; Effective Window</th>
                    <th className="py-3 px-4 text-right">Basic</th>
                    <th className="py-3 px-4 text-right">Allowances</th>
                    <th className="py-3 px-4 text-right">Gross</th>
                    <th className="py-3 px-4 text-right">Fixed Deductions</th>
                    <th className="py-3 px-4 text-right">Net Base</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                  {structures.map((s) => (
                    <tr key={s.structureId} className="hover:bg-[#fafbfc]">
                      <td className="py-3 px-4">
                        <EmployeeIdentity
                          name={employeeNamesById.get(s.employeeId) ?? s.employeeId}
                          code={s.employeeId}
                          size="sm"
                        />
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[#7b7f8a]">
                        <span className="font-medium text-[#14161c]">v{s.version ?? 1}</span> ·{' '}
                        {s.effectiveFrom} → {s.effectiveTo ?? 'Active'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatPayrollInr(s.basicMonthly)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatPayrollInr(s.allowancesMonthly + s.otherEarningsMonthly)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-medium">
                        {formatPayrollInr(s.grossMonthly)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#7b7f8a]">
                        {formatPayrollInr(s.fixedDeductionsMonthly)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-[#14161c]">
                        {formatPayrollInr(s.netBaseMonthly)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB: My Payslips (Self-service released payslips only) */}
      {tab === 'payslips' && (
        <div className="space-y-4">
          {payslips.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              message="No released payslips available yet."
              description="Payslips become visible here once a payroll run is approved by a Checker and locked."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {payslips.map((ps) => (
                <Card
                  key={ps.payslipId}
                  variant="interactive"
                  padding="md"
                  onClick={() => setSelectedPayslip(ps)}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[15px] font-medium text-[#14161c] tabular-nums">
                      Period {ps.periodCode}
                    </span>
                    <StatusLabel tone="ok">{ps.stage}</StatusLabel>
                  </div>
                  <div className="text-[24px] font-semibold text-[#14161c] tabular-nums">
                    {formatPayrollInr(ps.netPay)}
                  </div>
                  <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                    Gross {formatPayrollInr(ps.grossMonthly)} · Deductions{' '}
                    {formatPayrollInr(ps.fixedDeductionsMonthly)}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prepare Payroll Run Modal */}
      <ModalDialog
        open={prepareOpen}
        onClose={() => setPrepareOpen(false)}
        title="Prepare Payroll Run"
        subtitle="Creates a DRAFT payroll period. Duplicate or overlapping periods are rejected."
      >
        <form onSubmit={(e) => void handlePrepareRun(e)} className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
              Period Code (YYYY-MM)
            </label>
            <input
              type="text"
              value={periodCode}
              onChange={(e) => setPeriodCode(e.target.value)}
              pattern="\d{4}-\d{2}"
              className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px] tabular-nums"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                Period Start
              </label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                required
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                Period End
              </label>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="md" onClick={() => setPrepareOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={busyAction}>
              Create Draft Run
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Configure Salary Modal */}
      <ModalDialog
        open={compOpen}
        onClose={() => setCompOpen(false)}
        title="Configure Employee Salary Structure"
        subtitle="Authorized for Payroll Admin / Super Admin / Tenant Owner only."
      >
        <form onSubmit={(e) => void handleSaveCompensation(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">Employee</label>
              {employees.length > 0 ? (
                <select
                  value={compEmpId}
                  onChange={(e) => setCompEmpId(e.target.value)}
                  className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13.5px]"
                  required
                >
                  {employees.map((emp) => (
                    <option key={emp.employeeId} value={emp.employeeId}>
                      {emp.displayName} ({emp.employeeId})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={compEmpId}
                  onChange={(e) => setCompEmpId(e.target.value)}
                  placeholder="EMP-1001"
                  className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  required
                />
              )}
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Effective From</label>
              <input
                type="date"
                value={compEffectiveFrom}
                onChange={(e) => setCompEffectiveFrom(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-[#7b7f8a] mb-1">Basic Monthly (INR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={compBasic}
                onChange={(e) => setCompBasic(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#7b7f8a] mb-1">Allowances (INR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={compAllowances}
                onChange={(e) => setCompAllowances(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#7b7f8a] mb-1">Other Earnings (INR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={compOther}
                onChange={(e) => setCompOther(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#7b7f8a] mb-1">Fixed Deductions (INR)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={compDeductions}
                onChange={(e) => setCompDeductions(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] text-[#7b7f8a] mb-1">Notes (optional)</label>
            <input
              type="text"
              value={compNotes}
              onChange={(e) => setCompNotes(e.target.value)}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="md" onClick={() => setCompOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={busyAction}>
              Save Salary Structure
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Run Review & Payslips Drawer */}
      <SlideOverDrawer
        open={selectedRun !== null}
        onClose={() => setSelectedRun(null)}
        title={selectedRun ? `Payroll Run ${selectedRun.periodCode}` : 'Payroll Run'}
        subtitle={
          selectedRun ? `${selectedRun.periodStart} to ${selectedRun.periodEnd} · ${selectedRun.stage}` : ''
        }
      >
        {selectedRun && (
          <div className="space-y-5 text-[13.5px]">
            <div className="grid grid-cols-3 gap-3 p-3 bg-[#fafbfc] border border-[#e6e7ea] tabular-nums">
              <div>
                <div className="text-[11px] text-[#7b7f8a]">Gross</div>
                <div className="font-semibold text-[#14161c]">{formatPayrollInr(selectedRun.totalGross)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#7b7f8a]">Deductions</div>
                <div className="font-semibold text-[#7b7f8a]">{formatPayrollInr(selectedRun.totalDeductions)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#7b7f8a]">Net Pay</div>
                <div className="font-semibold text-[#14161c]">{formatPayrollInr(selectedRun.totalNet)}</div>
              </div>
            </div>

            {selectedRun.reviewComment && (
              <div className="p-3 border border-[#e6e7ea] text-[12.5px]">
                <div className="text-[#7b7f8a] font-medium mb-1">Checker Comment</div>
                <div className="text-[#14161c]">{selectedRun.reviewComment}</div>
              </div>
            )}

            {runPayslips.length > 0 && (
              <div className="space-y-2">
                <div className="text-[12px] font-medium text-[#7b7f8a]">
                  Calculated Employee Payslips ({runPayslips.length})
                </div>
                <div className="border border-[#e6e7ea] divide-y divide-[#e6e7ea] max-h-[260px] overflow-y-auto">
                  {runPayslips.map((ps) => (
                    <div key={ps.payslipId} className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <span className="font-medium text-[#14161c] truncate">
                        {employeeNamesById.get(ps.employeeId) ?? ps.employeeId}
                      </span>
                      <span className="tabular-nums font-medium text-[#14161c]">
                        {formatPayrollInr(ps.netPay)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(canApprove || canReview) && selectedRun.stage === 'CALCULATED' && (
              <div className="border-t border-[#e6e7ea] pt-4 space-y-3">
                {isMakerOfRun(selectedRun) ? (
                  <div className="p-3 border border-[#f3d19e] bg-[#fff9eb] text-[12.5px] text-[#92400e]">
                    Maker/Checker control: You prepared or modified this run, so you cannot approve or reject it.
                  </div>
                ) : (
                  <>
                    <label className="block text-[12.5px] font-medium text-[#14161c]">
                      Checker Review Comment (optional)
                    </label>
                    <textarea
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      className="w-full p-2.5 border border-[#e6e7ea] text-[13px]"
                    />
                    <div className="flex items-center gap-2">
                      {canApprove && (
                        <Button
                          variant="primary"
                          size="md"
                          loading={busyAction}
                          onClick={() => void handleReviewDecision(selectedRun, 'APPROVED')}
                        >
                          <Check className="w-4 h-4" />
                          <span>Approve Run</span>
                        </Button>
                      )}
                      {canReview && (
                        <Button
                          variant="danger"
                          size="md"
                          loading={busyAction}
                          onClick={() => void handleReviewDecision(selectedRun, 'REJECTED')}
                        >
                          <X className="w-4 h-4" />
                          <span>Reject to Draft</span>
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      {/* Self-Service Payslip Detail Drawer */}
      <SlideOverDrawer
        open={selectedPayslip !== null}
        onClose={() => setSelectedPayslip(null)}
        title={selectedPayslip ? `Payslip · ${selectedPayslip.periodCode}` : 'Payslip'}
        subtitle={
          selectedPayslip
            ? `${selectedPayslip.periodStart} to ${selectedPayslip.periodEnd} · ${selectedPayslip.employeeId}`
            : ''
        }
      >
        {selectedPayslip && (
          <div className="space-y-4 text-[13.5px] tabular-nums">
            <div className="flex justify-between py-2 border-b border-[#e6e7ea]">
              <span className="text-[#7b7f8a]">Basic Pay</span>
              <span className="font-medium">{formatPayrollInr(selectedPayslip.basicMonthly)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#e6e7ea]">
              <span className="text-[#7b7f8a]">Allowances</span>
              <span className="font-medium">{formatPayrollInr(selectedPayslip.allowancesMonthly)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#e6e7ea]">
              <span className="text-[#7b7f8a]">Other Earnings</span>
              <span className="font-medium">{formatPayrollInr(selectedPayslip.otherEarningsMonthly)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#e6e7ea]">
              <span className="text-[#14161c] font-medium">Gross Pay</span>
              <span className="font-semibold">{formatPayrollInr(selectedPayslip.grossMonthly)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#e6e7ea]">
              <span className="text-[#7b7f8a]">Fixed Deductions</span>
              <span className="text-[#dc2626]">
                -{formatPayrollInr(selectedPayslip.fixedDeductionsMonthly)}
              </span>
            </div>
            <div className="flex justify-between py-3 bg-[#fafbfc] px-3 border border-[#e6e7ea]">
              <span className="text-[#14161c] font-semibold">Net Pay</span>
              <span className="text-[16px] font-semibold text-[#14161c]">
                {formatPayrollInr(selectedPayslip.netPay)}
              </span>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      {/* Lock Confirmation */}
      <ConfirmDialog
        open={lockTarget !== null}
        onClose={() => setLockTarget(null)}
        onConfirm={() => void handleConfirmLock()}
        title="Lock Approved Payroll Run?"
        message={
          lockTarget
            ? `Locking ${lockTarget.periodCode} makes payroll figures immutable and releases payslips to employees.`
            : ''
        }
        confirmLabel={busyAction ? 'Locking...' : 'Lock Payroll Run'}
        tone="primary"
      />
    </div>
  );
}
