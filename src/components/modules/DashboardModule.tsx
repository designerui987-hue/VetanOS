import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  ScrollText,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  HALDEN_ASSETS,
  formatINR,
  formatINRCompact,
} from '../../data/vetanosSeed';
import {
  DEMO_AUDIT_ENTRIES,
  DEMO_HOLIDAYS,
  DEMO_ONBOARDING_TASKS,
  DEMO_REQUISITIONS,
} from '../../demo/demoSeedExpanded';
import { useRbac } from '../../hooks/useRbac';
import { buildDemoDashboardMetrics } from '../../services/peopleDashboardService';
import {
  HrmsStore,
  formatIsoDateDisplay,
  todayDisplayIst,
} from '../../state/useHrmsStore';
import {
  BarChartCard,
  DonutChartCard,
  EmptyState,
  KpiStrip,
  PageHeader,
  StatusLabel,
  TrendLineChartCard,
} from '../ui';

interface DashboardModuleProps {
  store: HrmsStore;
}

const AVATAR_POS = ['0% 0%', '100% 0%', '0% 100%', '100% 100%'];

export function DashboardModule({ store }: DashboardModuleProps) {
  const rbac = useRbac(store.isDemoPreview ? store.persona : null);
  const todayLabel = useMemo(() => todayDisplayIst(), []);

  const metrics = useMemo(
    () =>
      buildDemoDashboardMetrics({
        principal: rbac.principal,
        dataset: {
          employees: store.allTenantEmployees,
          attendance: store.attendance,
          leaveRequests: store.leaveRequests,
          notifications: store.notifications,
          payrollByTenant: { [store.tenantId]: store.payrollRun },
        },
        entityFilter: store.entityFilter,
        todayIso: store.todayIso,
      }),
    [
      rbac.principal,
      store.allTenantEmployees,
      store.attendance,
      store.entityFilter,
      store.leaveRequests,
      store.notifications,
      store.payrollRun,
      store.tenantId,
      store.todayIso,
    ]
  );

  const pendingLeaves = store.dashboardPendingLeaves;
  const pendingRegs = store.dashboardPendingRegularizations;
  const totalPending = pendingLeaves.length + pendingRegs.length;

  const canClockSelf = rbac.can('attendance.check_in');
  const canOpenPayroll = rbac.canAccessModule('payroll');
  const canOpenPeople = rbac.canAccessModule('people');
  const canOpenLeave = rbac.canAccessModule('leave');
  const canOpenAttendance = rbac.canAccessModule('attendance');

  const selfEmp = useMemo(
    () =>
      store.persona.employeeId
        ? store.allTenantEmployees.find((e) => e.id === store.persona.employeeId) ?? null
        : null,
    [store.allTenantEmployees, store.persona.employeeId]
  );

  // Strictly today's IST attendance record for the active persona
  const selfAtt = store.selfTodayAttendance;
  const isClockedIn = Boolean(selfAtt?.checkIn && !selfAtt?.checkOut);

  if (metrics.scope === 'none') {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Workspace Overview" title="Dashboard Restricted" />
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-6 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div>
            <div className="text-[15px] font-medium text-[#14161c]">
              Access Restricted — Dashboard Permission Required
            </div>
            <p className="text-[13.5px] text-[#4b5563] m-0 mt-1">
              Your active role does not have permission to view dashboard summaries.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const isSelfScope = metrics.scope === 'self';
  const isTeamScope = metrics.scope === 'team';
  const maxDept = Math.max(1, ...metrics.departmentCounts.map((d) => d.count));

  const attendanceTrendPoints = useMemo(() => {
    if (isSelfScope) return [];
    const scopedIds = new Set(store.allTenantEmployees.map((e) => e.id));
    const byDate = new Map<string, Set<string>>();
    for (const rec of store.attendance) {
      if (!scopedIds.has(rec.employeeId)) continue;
      if (rec.status === 'ABSENT') continue;
      const set = byDate.get(rec.date) ?? new Set<string>();
      set.add(rec.employeeId);
      byDate.set(rec.date, set);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, set]) => ({
        label: date.slice(5),
        value: set.size,
      }));
  }, [isSelfScope, store.allTenantEmployees, store.attendance]);

  const workforceStatusSlices = useMemo(() => {
    if (isSelfScope) return [];
    const activeOnly = Math.max(
      0,
      metrics.scopedEmployeeCount - metrics.probationCount - metrics.onLeaveCount
    );
    return [
      { label: 'Active', value: activeOnly, color: '#2b8bf2' },
      { label: 'Probation', value: metrics.probationCount, color: '#d97706' },
      { label: 'On Leave', value: metrics.onLeaveCount, color: '#16a34a' },
    ];
  }, [
    isSelfScope,
    metrics.onLeaveCount,
    metrics.probationCount,
    metrics.scopedEmployeeCount,
  ]);

  const scopeLabel =
    metrics.scope === 'organization'
      ? 'Tenant Organization Scope'
      : metrics.scope === 'team'
        ? 'Reporting Team Scope'
        : 'Employee Self-Service';

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${store.persona.roleLabel} · ${scopeLabel} · ${todayLabel} (IST)`}
        title={`Good day, ${store.persona.name.split(' ')[0]}`}
        actions={
          <>
            {canClockSelf && (
              <button
                type="button"
                onClick={store.clockToggleSelf}
                className="h-[42px] px-5 rounded-lg border border-[#e6e7ea] bg-white hover:border-[#14161c] text-[14px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Clock className="w-4 h-4 text-[#2b8bf2]" />
                <span>
                  {isClockedIn
                    ? `Clock Out (In ${selfAtt?.checkIn})`
                    : selfAtt?.checkOut
                      ? `Resume Shift (Out ${selfAtt.checkOut})`
                      : 'Clock In Now'}
                </span>
              </button>
            )}
            {canOpenPayroll && (
              <button
                type="button"
                onClick={() => store.setActiveModule('payroll')}
                className="h-[42px] px-5 rounded-lg bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
              >
                <span>{metrics.canViewOrgPayroll ? 'Open Payroll Cycle' : 'My Payslip'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </>
        }
      />

      {/* 4-Column Icon KPI Cards — strictly scoped by TASK 04.1 RBAC */}
      <KpiStrip
        items={[
          isSelfScope
            ? {
                id: 'self-profile',
                label: 'Employment Status',
                icon: <ShieldCheck className="w-4 h-4" />,
                iconTone: 'ok',
                value: selfEmp?.status ?? 'ACTIVE',
                sub: selfEmp
                  ? `${selfEmp.code} · ${selfEmp.department}`
                  : `Employee ID: ${store.persona.employeeId ?? 'Unassigned'}`,
                subTone: 'ok',
                onClick: canOpenPeople ? () => store.setActiveModule('people') : undefined,
              }
            : {
                id: 'headcount',
                label: isTeamScope ? 'My Team Headcount' : 'Active Headcount',
                icon: <Users className="w-4 h-4" />,
                iconTone: 'accent',
                value: metrics.scopedEmployeeCount,
                sub: `${metrics.probationCount} on probation · ${metrics.onLeaveCount} on leave`,
                onClick: canOpenPeople ? () => store.setActiveModule('people') : undefined,
              },
          {
            id: 'attendance',
            label: isSelfScope
              ? `My Attendance (${formatIsoDateDisplay(store.todayIso)})`
              : isTeamScope
                ? `Team Attendance (${formatIsoDateDisplay(store.todayIso)})`
                : `Attendance (${formatIsoDateDisplay(store.todayIso)})`,
            icon: <Clock className="w-4 h-4" />,
            iconTone: metrics.presentTodayCount > 0 ? 'ok' : 'warn',
            value: `${metrics.attendancePct}%`,
            sub: isSelfScope
              ? selfAtt?.checkIn
                ? `Checked in at ${selfAtt.checkIn} IST`
                : 'Not checked in today'
              : `${metrics.presentTodayCount} of ${metrics.attendanceDenominator} checked in today`,
            subTone: metrics.presentTodayCount > 0 ? 'ok' : 'warn',
            onClick: canOpenAttendance ? () => store.setActiveModule('attendance') : undefined,
          },
          {
            id: 'pending',
            label: !store.canApproveLeave
              ? 'My Pending Requests'
              : isTeamScope
                ? 'Team Pending Approvals'
                : 'Pending Approvals',
            icon: <CalendarDays className="w-4 h-4" />,
            iconTone: totalPending > 0 ? 'warn' : 'neutral',
            value: totalPending,
            sub: `${pendingLeaves.length} leave · ${pendingRegs.length} attendance`,
            subTone: totalPending > 0 ? 'warn' : 'muted',
            onClick: canOpenLeave ? () => store.setActiveModule('leave') : undefined,
          },
          {
            id: 'payroll',
            label: metrics.canViewOrgPayroll
              ? `${store.payrollRun.monthLabel} Net Payout`
              : `${store.payrollRun.monthLabel} My Est. Net`,
            icon: <TrendingUp className="w-4 h-4" />,
            iconTone: 'accent',
            value: metrics.canViewOrgPayroll
              ? formatINRCompact(metrics.totalNetPayout)
              : formatINR(metrics.totalNetPayout),
            sub: metrics.canViewOrgPayroll
              ? `Stage: ${store.payrollRun.stage} · ${formatINRCompact(metrics.totalStatutory)} statutory`
              : `Cycle: ${store.payrollRun.stage} · Personal payslip only`,
            subTone: 'accent',
            onClick: canOpenPayroll ? () => store.setActiveModule('payroll') : undefined,
          },
        ]}
      />

      {/* Analytics Visualizations (HR/Manager only — never exposed to EMPLOYEE) */}
      {!isSelfScope && metrics.canViewDepartmentChart && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <TrendLineChartCard
            title={isTeamScope ? 'Team Attendance Trend' : 'Organization Attendance Trend'}
            subtitle="Demo Preview · Daily present headcount across recent dates"
            points={attendanceTrendPoints}
            unitSuffix=" present"
          />
          <DonutChartCard
            title={isTeamScope ? 'Team Workforce Status' : 'Workforce Status Distribution'}
            subtitle="Demo Preview · Active, probation, and on-leave breakdown"
            slices={workforceStatusSlices}
            centerLabel="Headcount"
          />
        </div>
      )}

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        {/* Left: Actionable Approvals & Payroll Readiness */}
        <div className={metrics.canViewDepartmentChart ? 'xl:col-span-7 space-y-6' : 'xl:col-span-12 space-y-6'}>
          <div className="rounded-xl border border-[#e6e7ea] bg-white shadow-[var(--shadow-card)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] flex items-center justify-between">
              <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                {!store.canApproveLeave
                  ? 'My Pending Leave & Regularizations'
                  : isTeamScope
                    ? 'Team Action Queue — Leave & Attendance'
                    : 'Action Queue — Leave & Attendance'}
              </h2>
              {canOpenLeave && (
                <button
                  type="button"
                  onClick={() => store.setActiveModule('leave')}
                  className="text-[13px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
                >
                  View all
                </button>
              )}
            </div>

            {totalPending === 0 ? (
              <EmptyState
                bordered={false}
                message="All leave and attendance regularization requests in your scope are cleared."
                actionLabel={canOpenLeave ? 'Open Leave Ledger' : undefined}
                onAction={canOpenLeave ? () => store.setActiveModule('leave') : undefined}
              />
            ) : (
              <div className="divide-y divide-[#e6e7ea]">
                {pendingLeaves.map((lv) => {
                  const emp = store.allTenantEmployees.find((e) => e.id === lv.employeeId);
                  const canDecide = store.canApproveForEmployee(lv.employeeId);
                  return (
                    <div
                      key={lv.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#fafbfc]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-8 h-8 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
                          style={{
                            backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                            backgroundSize: '200% 200%',
                            backgroundPosition: AVATAR_POS[emp?.avatarIndex ?? 0],
                          }}
                        />
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium text-[#14161c] truncate">
                            {emp?.name ?? 'Employee'} ·{' '}
                            <span className="text-[#2b8bf2] font-normal">
                              {lv.days}d {lv.type}
                            </span>
                          </div>
                          <div className="text-[12.5px] text-[#7b7f8a] truncate tabular-nums">
                            {lv.fromDate} → {lv.toDate} · {lv.reason}
                          </div>
                        </div>
                      </div>

                      {canDecide ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => store.decideLeave(lv.id, 'APPROVED')}
                            className="h-[32px] px-3 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => store.decideLeave(lv.id, 'REJECTED')}
                            className="h-[32px] px-2.5 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] text-[12.5px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <StatusLabel tone="warn" className="shrink-0">
                          {isTeamScope ? 'Self / Outside Scope' : 'Awaiting Manager'}
                        </StatusLabel>
                      )}
                    </div>
                  );
                })}

                {pendingRegs.map((att) => {
                  const emp = store.allTenantEmployees.find((e) => e.id === att.employeeId);
                  const canDecide = store.canApproveForEmployee(att.employeeId);
                  return (
                    <div
                      key={att.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#fafbfc]"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-[#14161c] truncate">
                          {emp?.name ?? 'Employee'} ·{' '}
                          <span className="text-[#d97706] font-normal">
                            Regularization ({formatIsoDateDisplay(att.date)})
                          </span>
                        </div>
                        <div className="text-[12.5px] text-[#7b7f8a] truncate tabular-nums">
                          Requested {att.regularization?.requestedCheckIn}–
                          {att.regularization?.requestedCheckOut} · {att.regularization?.reason}
                        </div>
                      </div>
                      {canDecide ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => store.decideRegularization(att.id, 'APPROVED')}
                            className="h-[32px] px-3 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => store.decideRegularization(att.id, 'REJECTED')}
                            className="h-[32px] px-2.5 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] text-[12.5px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <StatusLabel tone="warn" className="shrink-0">
                          {isTeamScope ? 'Self / Outside Scope' : 'Pending Review'}
                        </StatusLabel>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Statutory Payroll Pipeline Status Bar (Org payroll figures only for payroll.view_all) */}
          {canOpenPayroll && (
            <div className="border border-[#e6e7ea] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                    {metrics.canViewOrgPayroll
                      ? `${store.payrollRun.monthLabel} India Payroll Pipeline`
                      : `${store.payrollRun.monthLabel} Payslip Cycle Status`}
                  </h2>
                  <div className="text-[12.5px] text-[#7b7f8a] tabular-nums">
                    Last updated {store.payrollRun.lastUpdated}
                    {metrics.canViewOrgPayroll && ` · Exact Net: ${formatINR(metrics.totalNetPayout)}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => store.setActiveModule('payroll')}
                  className="text-[13px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{metrics.canViewOrgPayroll ? 'Manage cycle' : 'View my payslip'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-l border-[#e6e7ea]">
                {[
                  { key: 'CALCULATED', step: '01', label: 'Calculate' },
                  { key: 'REVIEWED', step: '02', label: 'Checker Review' },
                  { key: 'LOCKED', step: '03', label: 'Lock Cycle' },
                  { key: 'EXPORTED', step: '04', label: 'Bank Export' },
                ].map((st, idx) => {
                  const order = ['DRAFT', 'CALCULATED', 'REVIEWED', 'LOCKED', 'EXPORTED'];
                  const curIdx = order.indexOf(store.payrollRun.stage);
                  const done = curIdx >= idx + 1;
                  const active = curIdx === idx + 1;
                  return (
                    <div
                      key={st.key}
                      className={`p-3 border-r border-b border-[#e6e7ea] ${
                        active ? 'bg-[#f2f7fe]' : 'bg-white'
                      }`}
                    >
                      <div className="text-[11px] text-[#7b7f8a] tabular-nums">{st.step}</div>
                      <div
                        className={`text-[13.5px] font-medium ${
                          done ? 'text-[#14161c]' : 'text-[#7b7f8a]'
                        }`}
                      >
                        {st.label}
                      </div>
                      <div
                        className={`text-[11.5px] mt-0.5 ${
                          done ? 'text-[#2b8bf2]' : 'text-[#7b7f8a]'
                        }`}
                      >
                        {done ? 'Completed' : 'Pending'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Self-Service Personal Access Summary (replaces org-only charts for Employee role) */}
          {isSelfScope && selfEmp && (
            <div className="border border-[#e6e7ea] p-5 bg-[#fafbfc] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#2b8bf2] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[14.5px] font-medium text-[#14161c]">
                    Self-Service Scope Active — {selfEmp.name} ({selfEmp.code})
                  </div>
                  <p className="text-[13px] text-[#7b7f8a] m-0 mt-0.5">
                    Company-wide headcount, department breakdowns, and other employees&apos;
                    payroll records are hidden in Employee Self-Service mode.
                  </p>
                </div>
              </div>
              {canOpenPeople && (
                <button
                  type="button"
                  onClick={() => store.setActiveModule('people')}
                  className="h-[36px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[13px] font-medium text-[#14161c] cursor-pointer shrink-0 transition-colors"
                >
                  Open My Profile
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Department Headcount & Legal Entities — strictly gated by RBAC scope */}
        {metrics.canViewDepartmentChart && (
          <div className="xl:col-span-5 space-y-6">
            <div className="border border-[#e6e7ea] p-5">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                    {isTeamScope ? 'Team Department Distribution' : 'Department Headcount'}
                  </h2>
                  <div className="text-[12.5px] text-[#7b7f8a]">
                    {isTeamScope
                      ? 'Scoped strictly to your reporting team'
                      : 'Scoped to active tenant & entity filter'}
                  </div>
                </div>
                <span className="text-[12.5px] font-medium text-[#2b8bf2] tabular-nums">
                  {metrics.scopedEmployeeCount} Total
                </span>
              </div>

              <div className="h-[172px] grid grid-cols-4 gap-4 items-end pt-4 border-b border-[#e6e7ea] pb-3">
                {metrics.departmentCounts.map((d) => {
                  const pct = Math.max(12, Math.round((d.count / maxDept) * 100));
                  const isLead = d.count === maxDept && d.count > 0;
                  return (
                    <div
                      key={d.name}
                      className="h-full flex flex-col justify-end items-center gap-2"
                    >
                      <span className="text-[12px] font-medium text-[#14161c] tabular-nums">
                        {d.count}
                      </span>
                      <div
                        className={`w-full max-w-[54px] transition-all duration-700 halden-ease flex flex-col items-center pt-2 gap-1 ${
                          isLead ? 'bg-[#2b8bf2]' : 'bg-[#e7e9ee]'
                        }`}
                        style={{ height: `${pct}%` }}
                      >
                        {isLead && (
                          <>
                            <span className="w-[5px] h-[5px] rounded-full bg-white" />
                            <span className="w-[10px] h-[1.5px] bg-white" />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-4 pt-2.5 text-center">
                {metrics.departmentCounts.map((d) => (
                  <span key={d.name} className="text-[12px] text-[#7b7f8a] truncate">
                    {d.short}
                  </span>
                ))}
              </div>
            </div>

            {/* Registered Indian Legal Entities — organization scope only */}
            {metrics.canViewLegalEntities && (
              <div className="border border-[#e6e7ea]">
                <div className="px-5 py-3.5 border-b border-[#e6e7ea] flex items-center justify-between">
                  <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                    Registered Legal Entities
                  </h2>
                  <span className="text-[12px] text-[#7b7f8a]">Statutory Metadata</span>
                </div>
                <div className="divide-y divide-[#e6e7ea]">
                  {store.tenantEntities.map((ent) => (
                    <div key={ent.id} className="px-5 py-3.5">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[14px] font-medium text-[#14161c]">{ent.name}</span>
                        <span className="text-[12px] font-medium text-[#2b8bf2] shrink-0">
                          {ent.code}
                        </span>
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        PT State: {ent.ptState} · PF: {ent.pfCode} · TAN: {ent.tan}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Actions (RBAC-Gated Demo Shortcuts) */}
      <div className="border border-[#e6e7ea] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-[12.5px] font-medium text-[#7b7f8a] uppercase tracking-[0.08em]">
          Quick Actions (Demo Preview)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canOpenPeople && (
            <button
              type="button"
              onClick={() => store.setActiveModule('people')}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[#2b8bf2]" />
              <span>People Directory</span>
            </button>
          )}
          {canOpenAttendance && (
            <button
              type="button"
              onClick={() => store.setActiveModule('attendance')}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#2b8bf2]" />
              <span>View Attendance</span>
            </button>
          )}
          {canOpenLeave && (
            <button
              type="button"
              onClick={() => store.setActiveModule('leave')}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5 text-[#2b8bf2]" />
              <span>Review Leave &amp; Holidays</span>
            </button>
          )}
          {metrics.scope === 'organization' && (
            <button
              type="button"
              onClick={() => store.setActiveModule('reports')}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#2b8bf2]" />
              <span>Reports ({DEMO_REQUISITIONS.length} Open Roles)</span>
            </button>
          )}
        </div>
      </div>

      {/* Analytics + Activity Feed + Upcoming Events (Demo Preview) */}
      {!isSelfScope && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <DonutChartCard
            title="Leave Request Distribution (Demo)"
            subtitle="Tenant-scoped synthetic leave status breakdown"
            slices={[
              {
                label: 'Approved',
                value: store.leaveRequests.filter((l) => l.status === 'APPROVED').length,
                color: '#16a34a',
              },
              {
                label: 'Pending',
                value: store.leaveRequests.filter((l) => l.status === 'PENDING').length,
                color: '#d97706',
              },
              {
                label: 'Rejected',
                value: store.leaveRequests.filter((l) => l.status === 'REJECTED').length,
                color: '#dc2626',
              },
            ]}
          />
          <BarChartCard
            title="Department Headcount (Demo)"
            subtitle="Synthetic active workforce distribution"
            data={metrics.departmentCounts.map((d) => ({ label: d.name, value: d.count }))}
            unitSuffix=" staff"
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-[#e6e7ea] bg-white">
          <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-[#2b8bf2]" />
              <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                Recent Activity Feed
              </h2>
            </div>
            <StatusLabel tone="muted">Simulated Demo</StatusLabel>
          </div>
          <div className="divide-y divide-[#e6e7ea]">
            {DEMO_AUDIT_ENTRIES.map((evt) => (
              <div key={evt.id} className="px-5 py-3 flex items-center justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="font-medium text-[#14161c] truncate">
                    {evt.actor} · {evt.action}
                  </div>
                  <div className="text-[12px] text-[#7b7f8a] truncate">
                    {evt.target} · {evt.timestamp}
                  </div>
                </div>
                <StatusLabel tone={evt.outcome === 'SUCCESS' ? 'ok' : 'warn'}>
                  {evt.outcome}
                </StatusLabel>
              </div>
            ))}
          </div>
        </div>

        <div className="border border-[#e6e7ea] bg-white">
          <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#2b8bf2]" />
              <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                Upcoming Holidays &amp; New Joiners
              </h2>
            </div>
            <StatusLabel tone="muted">Demo Calendar</StatusLabel>
          </div>
          <div className="divide-y divide-[#e6e7ea] text-[13px]">
            {DEMO_HOLIDAYS.slice(0, 3).map((h) => (
              <div key={h.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#14161c]">{h.name}</div>
                  <div className="text-[12px] text-[#7b7f8a]">{h.locations}</div>
                </div>
                <span className="tabular-nums text-[12.5px] font-medium text-[#2b8bf2]">{h.date}</span>
              </div>
            ))}
            {DEMO_ONBOARDING_TASKS.slice(0, 2).map((t) => (
              <div key={t.id} className="px-5 py-3 flex items-center justify-between gap-3 bg-[#fafbfc]">
                <div>
                  <div className="font-medium text-[#14161c]">Joining: {t.employeeName}</div>
                  <div className="text-[12px] text-[#7b7f8a]">{t.department}</div>
                </div>
                <span className="tabular-nums text-[12.5px] text-[#4b5563]">{t.joiningDate}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
