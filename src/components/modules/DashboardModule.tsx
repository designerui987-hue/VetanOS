import { useMemo } from 'react';
import { ArrowRight, Check, Clock, X } from 'lucide-react';
import {
  HALDEN_ASSETS,
  LEGAL_ENTITIES,
  calculateIndianPayroll,
  formatINR,
  formatINRCompact,
} from '../../data/vetanosSeed';
import {
  HrmsStore,
  formatIsoDateDisplay,
  todayDisplayIst,
} from '../../state/useHrmsStore';
import { EmptyState, KpiStrip, PageHeader, StatusLabel } from '../ui';

interface DashboardModuleProps {
  store: HrmsStore;
}

const AVATAR_POS = ['0% 0%', '100% 0%', '0% 100%', '100% 100%'];

export function DashboardModule({ store }: DashboardModuleProps) {
  const todayLabel = useMemo(() => todayDisplayIst(), []);

  // Date-aware attendance KPI strictly for today (IST) and active scope
  const checkedInTodaySet = useMemo(() => {
    const ids = new Set<string>();
    for (const a of store.todayAttendance) {
      if (a.status === 'PRESENT' || a.status === 'WFH' || a.status === 'LATE') {
        ids.add(a.employeeId);
      }
    }
    return ids;
  }, [store.todayAttendance]);

  const presentCount = checkedInTodaySet.size;
  const attendanceDenominator = store.isEmployeeSelfService ? 1 : store.employees.length;
  const attendancePct =
    attendanceDenominator > 0
      ? Math.min(100, Math.round((presentCount / attendanceDenominator) * 100))
      : 0;

  const pendingLeaves = store.visibleLeaveRequests.filter((l) => l.status === 'PENDING');
  const pendingRegs = store.visibleAttendance.filter(
    (a) => a.regularization?.status === 'PENDING'
  );
  const totalPending = pendingLeaves.length + pendingRegs.length;

  // Scope payroll KPI to self for Employee role so company-wide payroll is not exposed
  const payrollScopeEmployees = useMemo(() => {
    if (store.isEmployeeSelfService && store.persona.employeeId) {
      return store.allTenantEmployees.filter((e) => e.id === store.persona.employeeId);
    }
    return store.employees;
  }, [store.allTenantEmployees, store.employees, store.isEmployeeSelfService, store.persona.employeeId]);

  const payrollSummaries = payrollScopeEmployees.map((emp) => {
    const ent = LEGAL_ENTITIES.find((e) => e.id === emp.entityId);
    const lop = store.payrollRun.lopDaysByEmployee[emp.id] ?? 0;
    return calculateIndianPayroll(emp, ent, lop);
  });

  const totalNetPayout = payrollSummaries.reduce((acc, p) => acc + p.netPay, 0);
  const totalStatutory = payrollSummaries.reduce(
    (acc, p) =>
      acc + p.epfEmployee + p.epfEmployer + p.esicEmployee + p.professionalTax + p.tdsMonthly,
    0
  );

  const departments = [
    'Platform Engineering',
    'Product & Design',
    'People & Culture',
    'Finance & Payroll',
  ] as const;

  const deptCounts = departments.map((dept) => ({
    name: dept,
    short: dept.split(' ')[0],
    count: store.employees.filter((e) => e.department === dept).length,
  }));
  const maxDept = Math.max(1, ...deptCounts.map((d) => d.count));

  // Strictly today's IST attendance record for the active persona
  const selfAtt = store.selfTodayAttendance;
  const isClockedIn = Boolean(selfAtt?.checkIn && !selfAtt?.checkOut);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${store.persona.roleLabel} · ${todayLabel} · ${store.payrollRun.monthLabel} Cycle (IST)`}
        title={`Good day, ${store.persona.name.split(' ')[0]}`}
        actions={
          <>
            <button
              type="button"
              onClick={store.clockToggleSelf}
              className="h-[42px] px-5 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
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
            <button
              type="button"
              onClick={() => store.setActiveModule('payroll')}
              className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>{store.isEmployeeSelfService ? 'My Payslip' : 'Open Payroll Cycle'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </>
        }
      />

      {/* 4-Column Flat Hairline KPI Strip */}
      <KpiStrip
        items={[
          {
            id: 'headcount',
            label: 'Active Headcount',
            value: store.employees.length,
            sub: `${store.employees.filter((e) => e.status === 'PROBATION').length} on probation · ${
              store.employees.filter((e) => e.status === 'ON_LEAVE').length
            } on leave`,
            onClick: () => store.setActiveModule('people'),
          },
          {
            id: 'attendance',
            label: `Attendance (${formatIsoDateDisplay(store.todayIso)})`,
            value: `${attendancePct}%`,
            sub: store.isEmployeeSelfService
              ? selfAtt?.checkIn
                ? `Checked in at ${selfAtt.checkIn} IST`
                : 'Not checked in today'
              : `${presentCount} of ${store.employees.length} checked in today`,
            subTone: presentCount > 0 ? 'ok' : 'warn',
            onClick: () => store.setActiveModule('attendance'),
          },
          {
            id: 'pending',
            label: store.isEmployeeSelfService ? 'My Pending Requests' : 'Pending Approvals',
            value: totalPending,
            sub: `${pendingLeaves.length} leave · ${pendingRegs.length} attendance`,
            subTone: 'warn',
            onClick: () => store.setActiveModule('leave'),
          },
          {
            id: 'payroll',
            label: store.isEmployeeSelfService
              ? `${store.payrollRun.monthLabel} Est. Net`
              : `${store.payrollRun.monthLabel} Net Payout`,
            value: store.isEmployeeSelfService
              ? formatINR(totalNetPayout)
              : formatINRCompact(totalNetPayout),
            sub: store.isEmployeeSelfService
              ? `Cycle: ${store.payrollRun.stage} · Self-service payslip`
              : `Stage: ${store.payrollRun.stage} · ${formatINRCompact(totalStatutory)} statutory`,
            subTone: 'accent',
            onClick: () => store.setActiveModule('payroll'),
          },
        ]}
      />

      {/* Main 2-Column Split: Approval Queue + Department Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        {/* Left: Actionable Approvals & Payroll Readiness */}
        <div className="xl:col-span-7 space-y-6">
          <div className="border border-[#e6e7ea]">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] flex items-center justify-between">
              <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                {store.isEmployeeSelfService
                  ? 'My Pending Leave & Regularizations'
                  : 'Action Queue — Leave & Attendance'}
              </h2>
              <button
                type="button"
                onClick={() => store.setActiveModule('leave')}
                className="text-[13px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
              >
                View all
              </button>
            </div>

            {totalPending === 0 ? (
              <EmptyState
                bordered={false}
                message="All leave and attendance regularization requests are cleared."
                actionLabel="Open Leave Ledger"
                onAction={() => store.setActiveModule('leave')}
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
                          {store.persona.role === 'MANAGER' ? 'Outside Team' : 'Awaiting Manager'}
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
                          {store.persona.role === 'MANAGER' ? 'Outside Team' : 'Pending Review'}
                        </StatusLabel>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Statutory Payroll Pipeline Status Bar */}
          <div className="border border-[#e6e7ea] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                  {store.payrollRun.monthLabel} India Payroll Pipeline
                </h2>
                <div className="text-[12.5px] text-[#7b7f8a] tabular-nums">
                  Last updated {store.payrollRun.lastUpdated}
                  {!store.isEmployeeSelfService && ` · Exact Net: ${formatINR(totalNetPayout)}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => store.setActiveModule('payroll')}
                className="text-[13px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{store.isEmployeeSelfService ? 'View my payslip' : 'Manage cycle'}</span>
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
        </div>

        {/* Right: Department Headcount & Entity Statutory Metadata */}
        <div className="xl:col-span-5 space-y-6">
          <div className="border border-[#e6e7ea] p-5">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                  Department Headcount
                </h2>
                <div className="text-[12.5px] text-[#7b7f8a]">
                  Scoped to active entity filter
                </div>
              </div>
              <span className="text-[12.5px] font-medium text-[#2b8bf2] tabular-nums">
                {store.employees.length} Total
              </span>
            </div>

            <div className="h-[172px] grid grid-cols-4 gap-4 items-end pt-4 border-b border-[#e6e7ea] pb-3">
              {deptCounts.map((d) => {
                const pct = Math.max(12, Math.round((d.count / maxDept) * 100));
                const isLead = d.count === maxDept && d.count > 0;
                return (
                  <div key={d.name} className="h-full flex flex-col justify-end items-center gap-2">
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
              {deptCounts.map((d) => (
                <span key={d.name} className="text-[12px] text-[#7b7f8a] truncate">
                  {d.short}
                </span>
              ))}
            </div>
          </div>

          {/* Registered Indian Legal Entities */}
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
        </div>
      </div>
    </div>
  );
}
