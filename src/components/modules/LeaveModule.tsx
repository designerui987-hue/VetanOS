import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, Plus, X } from 'lucide-react';
import { ApprovalStatus, LeaveTypeCode } from '../../data/vetanosSeed';
import { DEMO_HOLIDAYS } from '../../demo/demoSeedExpanded';
import { HrmsStore, addDaysIsoIst } from '../../state/useHrmsStore';
import {
  Button,
  Card,
  EmployeeIdentity,
  EmptyState,
  ModalDialog,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  StatusLabel,
} from '../ui';

interface LeaveModuleProps {
  store: HrmsStore;
}

const LEAVE_LABELS: Record<LeaveTypeCode, string> = {
  PL: 'Privilege Leave',
  CL: 'Casual Leave',
  SL: 'Sick Leave',
  CO: 'Comp-Off',
};

function leaveStatusMeta(status: ApprovalStatus) {
  if (status === 'APPROVED') return { tone: 'ok' as const, label: 'Approved' };
  if (status === 'PENDING') return { tone: 'warn' as const, label: 'Pending' };
  return { tone: 'danger' as const, label: 'Rejected' };
}

export function LeaveModule({ store }: LeaveModuleProps) {
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [holidayTypeFilter, setHolidayTypeFilter] = useState<'ALL' | 'NATIONAL' | 'RESTRICTED'>('ALL');
  const [applyOpen, setApplyOpen] = useState(false);

  const activeEmp =
    store.allTenantEmployees.find(
      (e) => e.id === (store.persona.employeeId ?? store.employees[0]?.id)
    ) ?? store.employees[0];

  const [empId, setEmpId] = useState(activeEmp?.id ?? '');
  const [leaveType, setLeaveType] = useState<LeaveTypeCode>('PL');
  const [fromDate, setFromDate] = useState(() => store.todayIso);
  const [toDate, setToDate] = useState(() => addDaysIsoIst(store.todayIso, 1));
  const [reason, setReason] = useState('');
  const [formErr, setFormErr] = useState('');

  useEffect(() => {
    setEmpId(activeEmp?.id ?? '');
  }, [activeEmp?.id, store.tenantId]);

  const filteredRequests = useMemo(
    () =>
      store.visibleLeaveRequests.filter((r) => (filter === 'ALL' ? true : r.status === filter)),
    [store.visibleLeaveRequests, filter]
  );

  const filteredHolidays = useMemo(
    () =>
      DEMO_HOLIDAYS.filter((h) =>
        holidayTypeFilter === 'ALL' ? true : h.type === holidayTypeFilter
      ),
    [holidayTypeFilter]
  );

  const calcDays = (start: string, end: string) => {
    const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
    const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(end);
    if (!m1 || !m2) return 0;
    const s = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
    const e = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
    if (e < s) return 0;
    return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveEmpId = store.isEmployeeSelfService ? (activeEmp?.id ?? empId) : empId;
    const targetEmp = store.allTenantEmployees.find((x) => x.id === effectiveEmpId) ?? activeEmp;
    if (!targetEmp) return;
    const days = calcDays(fromDate, toDate);
    if (days <= 0) {
      setFormErr('End date must be on or after start date.');
      return;
    }
    if (days > targetEmp.leaveBalance[leaveType]) {
      setFormErr(
        `Insufficient ${LEAVE_LABELS[leaveType]} balance (${targetEmp.leaveBalance[leaveType]}d available).`
      );
      return;
    }
    if (!reason.trim()) {
      setFormErr('Please enter a brief reason for your leave.');
      return;
    }
    setFormErr('');
    store.applyLeave({
      employeeId: targetEmp.id,
      type: leaveType,
      fromDate,
      toDate,
      days,
      reason,
    });
    setApplyOpen(false);
    setReason('');
  };

  const selectedBalanceEmp = store.isEmployeeSelfService
    ? activeEmp
    : store.allTenantEmployees.find((e) => e.id === empId) ?? activeEmp;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Time & Leave · Statutory & Company Leave Ledger"
        title={
          store.isEmployeeSelfService ? 'My Leave & Holidays' : 'Leave Management & Holidays'
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setEmpId(activeEmp?.id ?? '');
              setFromDate(store.todayIso);
              setToDate(addDaysIsoIst(store.todayIso, 1));
              setFormErr('');
              setApplyOpen(true);
            }}
            className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Apply Leave</span>
          </button>
        }
      />

      {/* Active Employee Leave Balances */}
      {activeEmp && (
        <div className="space-y-3">
          <SectionHeader
            title={`Available Leave Balances — ${activeEmp.name}`}
            badge={activeEmp.code}
            subtitle="Demo Preview balances · Click Apply Leave to submit a simulated request"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {(
              [
                { code: 'PL', cap: 30, note: 'Carry-forward up to 30d' },
                { code: 'CL', cap: 12, note: 'Resets Jan 1 annually' },
                { code: 'SL', cap: 12, note: 'Medical cert > 2 days' },
                { code: 'CO', cap: 10, note: 'Valid 60 days from credit' },
              ] as const
            ).map(({ code, cap, note }) => {
              const avail = activeEmp.leaveBalance[code];
              const pct = Math.min(100, Math.round((avail / cap) * 100));
              return (
                <Card key={code} padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#14161c]">
                      {LEAVE_LABELS[code]}
                    </span>
                    <span className="text-[11px] font-semibold text-[#2b8bf2] bg-[#eef5fd] border border-[#cce2fc] px-2 py-0.5">
                      {code}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[28px] leading-none font-semibold text-[#14161c] tabular-nums tracking-tight">
                      {avail}
                    </span>
                    <span className="text-[13px] text-[#7b7f8a]">days available</span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-1.5 w-full bg-[#f1f3f5] overflow-hidden">
                      <div
                        className="h-full bg-[#2b8bf2] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[11.5px] text-[#7b7f8a]">{note}</div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split: Requests Table + Indian Holiday Calendar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-7">
        {/* Leave Requests */}
        <div className="xl:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              ariaLabel="Filter leave requests by status"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'PENDING', label: 'Pending' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
              ]}
            />
            <span className="text-[13px] text-[#7b7f8a] tabular-nums">
              {filteredRequests.length} request{filteredRequests.length === 1 ? '' : 's'}
            </span>
          </div>

          {filteredRequests.length === 0 ? (
            <EmptyState
              message="No leave requests in this status."
              actionLabel="Show All Requests"
              onAction={() => setFilter('ALL')}
            />
          ) : (
            <>
              {/* Mobile Stacked Cards */}
              <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
                {filteredRequests.map((lv) => {
                  const emp = store.allTenantEmployees.find((e) => e.id === lv.employeeId);
                  const st = leaveStatusMeta(lv.status);
                  const canDecide = store.canApproveForEmployee(lv.employeeId);
                  return (
                    <div key={lv.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                            {emp?.name ?? 'Employee'}
                          </div>
                          <div className="text-[12.5px] text-[#14161c]">
                            {LEAVE_LABELS[lv.type]} ·{' '}
                            <span className="font-medium tabular-nums">{lv.days}d</span>
                          </div>
                        </div>
                        <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        {lv.fromDate} → {lv.toDate}
                      </div>
                      <div className="text-[12.5px] text-[#7b7f8a]">{lv.reason}</div>
                      {lv.decidedBy && (
                        <div className="text-[11.5px] text-[#7b7f8a]">Decided by {lv.decidedBy}</div>
                      )}
                      {lv.status === 'PENDING' && canDecide && (
                        <div className="pt-2 border-t border-[#e6e7ea] flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => store.decideLeave(lv.id, 'APPROVED')}
                            className="h-[32px] px-3 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => store.decideLeave(lv.id, 'REJECTED')}
                            className="h-[32px] px-3 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] text-[12.5px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Leave Table */}
              <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[640px]">
                  <thead>
                    <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Type &amp; Dates</th>
                      <th className="py-3 px-4 text-right">Days</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6e7ea] text-[14px]">
                    {filteredRequests.map((lv) => {
                      const emp = store.allTenantEmployees.find((e) => e.id === lv.employeeId);
                      const st = leaveStatusMeta(lv.status);
                      const canDecide = store.canApproveForEmployee(lv.employeeId);
                      return (
                        <tr key={lv.id} className="hover:bg-[#fafbfc] transition-colors">
                          <td className="py-3 px-4">
                            <EmployeeIdentity
                              name={emp?.name ?? 'Employee'}
                              code={emp?.code}
                              subtitle={lv.reason}
                              size="sm"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-[#14161c] font-medium">{LEAVE_LABELS[lv.type]}</div>
                            <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                              {lv.fromDate} → {lv.toDate}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-medium tabular-nums">
                            {lv.days}d
                          </td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                            {lv.decidedBy && (
                              <div className="text-[11.5px] font-normal text-[#7b7f8a] mt-0.5">
                                by {lv.decidedBy}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {lv.status === 'PENDING' && canDecide ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => store.decideLeave(lv.id, 'APPROVED')}
                                  className="h-[30px] px-2.5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label="Reject leave request"
                                  onClick={() => store.decideLeave(lv.id, 'REJECTED')}
                                  className="h-[30px] px-2 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] text-[12px] inline-flex items-center cursor-pointer transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[12px] text-[#7b7f8a]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Unified 2026 Holiday Calendar (no duplicate lists) */}
        <Card padding="none" className="xl:col-span-4 h-fit">
          <div className="px-4 py-3.5 border-b border-[#e6e7ea] space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#14161c] m-0 inline-flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#2b8bf2]" />
                <span>2026 Holiday Calendar</span>
              </h2>
              <span className="text-[12px] text-[#7b7f8a] tabular-nums">
                {filteredHolidays.length} holidays
              </span>
            </div>
            <SegmentedControl
              ariaLabel="Filter holidays by type"
              value={holidayTypeFilter}
              onChange={setHolidayTypeFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'NATIONAL', label: 'National' },
                { value: 'RESTRICTED', label: 'Restricted' },
              ]}
            />
          </div>
          <div className="divide-y divide-[#e6e7ea] max-h-[460px] overflow-y-auto">
            {filteredHolidays.map((h) => (
              <div key={h.id} className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-[#fafbfc] transition-colors">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[13.5px] font-medium text-[#14161c] truncate">{h.name}</div>
                  <div className="text-[11.5px] text-[#7b7f8a] truncate">{h.locations}</div>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <div className="text-[12.5px] font-medium text-[#14161c] tabular-nums">{h.date}</div>
                  <StatusLabel tone={h.type === 'NATIONAL' ? 'ok' : 'muted'}>{h.type}</StatusLabel>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Apply Leave Modal */}
      <ModalDialog
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title="Apply Leave"
        subtitle="Balances are validated live and deducted automatically upon manager approval."
        maxWidthClass="max-w-[440px]"
      >
        <form onSubmit={handleApply} className="space-y-3.5" noValidate>
          <div>
            <label htmlFor="lv-emp" className="block text-[12.5px] font-medium mb-1">
              Employee
            </label>
            {store.isEmployeeSelfService && activeEmp ? (
              <div className="h-[40px] px-3 border border-[#e6e7ea] bg-[#fafbfc] flex items-center text-[14px] text-[#14161c]">
                {activeEmp.name} ({activeEmp.code})
              </div>
            ) : (
              <select
                id="lv-emp"
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                {store.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.code})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label htmlFor="lv-type" className="block text-[12.5px] font-medium mb-1">
              Leave Type
            </label>
            <select
              id="lv-type"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveTypeCode)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
            >
              {(['PL', 'CL', 'SL', 'CO'] as const).map((code) => (
                <option key={code} value={code}>
                  {LEAVE_LABELS[code]} ({selectedBalanceEmp?.leaveBalance[code] ?? 0}d available)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="lv-from" className="block text-[12.5px] font-medium mb-1">
                From
              </label>
              <input
                id="lv-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="lv-to" className="block text-[12.5px] font-medium mb-1">
                To
              </label>
              <input
                id="lv-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
          </div>
          <div className="text-[12.5px] text-[#7b7f8a] tabular-nums">
            Duration: <strong className="text-[#14161c]">{calcDays(fromDate, toDate)} day(s)</strong>
          </div>
          <div>
            <label htmlFor="lv-reason" className="block text-[12.5px] font-medium mb-1">
              Reason
            </label>
            <textarea
              id="lv-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Personal travel / medical rest..."
              className="w-full p-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>
          {formErr && <p className="text-[13px] text-[#dc2626] m-0">{formErr}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setApplyOpen(false)}
              className="h-[40px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-[40px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium cursor-pointer transition-colors"
            >
              Submit Application
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
