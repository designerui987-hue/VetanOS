import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, Plus, X } from 'lucide-react';
import { ApprovalStatus, LeaveTypeCode, PUBLIC_HOLIDAYS } from '../../data/vetanosSeed';
import { DEMO_HOLIDAYS, type DemoHoliday } from '../../demo/demoSeedExpanded';
import { HrmsStore, addDaysIsoIst } from '../../state/useHrmsStore';
import {
  DataTable,
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  SegmentedControl,
  StatusLabel,
  type DataTableColumn,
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

  const tenantStates = useMemo(
    () => new Set(['National', ...store.tenantEntities.map((e) => e.ptState)]),
    [store.tenantEntities]
  );

  const relevantHolidays = useMemo(
    () => PUBLIC_HOLIDAYS.filter((h) => tenantStates.has(h.state)),
    [tenantStates]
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
        <div>
          <div className="text-[12.5px] text-[#7b7f8a] mb-2">
            Available Balances —{' '}
            <strong className="text-[#14161c] font-medium">{activeEmp.name}</strong> ({activeEmp.code})
          </div>
          <KpiStrip
            compact
            items={[
              {
                id: 'pl',
                label: 'Privilege Leave',
                labelRight: <span className="font-medium text-[#2b8bf2]">PL</span>,
                value: (
                  <>
                    {activeEmp.leaveBalance.PL}{' '}
                    <span className="font-sans text-[14px] text-[#7b7f8a]">days</span>
                  </>
                ),
                sub: 'Carry-forward up to 30d',
              },
              {
                id: 'cl',
                label: 'Casual Leave',
                labelRight: <span className="font-medium text-[#2b8bf2]">CL</span>,
                value: (
                  <>
                    {activeEmp.leaveBalance.CL}{' '}
                    <span className="font-sans text-[14px] text-[#7b7f8a]">days</span>
                  </>
                ),
                sub: 'Resets Jan 1 annually',
              },
              {
                id: 'sl',
                label: 'Sick Leave',
                labelRight: <span className="font-medium text-[#2b8bf2]">SL</span>,
                value: (
                  <>
                    {activeEmp.leaveBalance.SL}{' '}
                    <span className="font-sans text-[14px] text-[#7b7f8a]">days</span>
                  </>
                ),
                sub: 'Medical cert > 2 days',
              },
              {
                id: 'co',
                label: 'Compensatory Off',
                labelRight: <span className="font-medium text-[#2b8bf2]">CO</span>,
                value: (
                  <>
                    {activeEmp.leaveBalance.CO}{' '}
                    <span className="font-sans text-[14px] text-[#7b7f8a]">days</span>
                  </>
                ),
                sub: 'Valid 60 days',
              },
            ]}
          />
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
                        <tr key={lv.id} className="hover:bg-[#fafbfc]">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#14161c]">{emp?.name ?? 'Employee'}</div>
                            <div className="text-[12px] text-[#7b7f8a] truncate max-w-[200px]">
                              {lv.reason}
                            </div>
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

        {/* Indian Public Holiday Calendar */}
        <div className="xl:col-span-4 border border-[#e6e7ea] h-fit">
          <div className="px-4 py-3.5 border-b border-[#e6e7ea] flex items-center justify-between">
            <h2 className="text-[15px] font-medium text-[#14161c] m-0 inline-flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#2b8bf2]" />
              <span>2026 Indian Holidays</span>
            </h2>
            <span className="text-[12px] text-[#7b7f8a] tabular-nums">
              {relevantHolidays.length} dates
            </span>
          </div>
          <div className="divide-y divide-[#e6e7ea] max-h-[420px] overflow-y-auto">
            {relevantHolidays.map((h) => (
              <div key={h.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13.5px] font-medium text-[#14161c]">{h.name}</div>
                  <div className="text-[12px] text-[#7b7f8a]">{h.state}</div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-[13px] font-medium text-[#14161c]">{h.date}</div>
                  <div className="text-[11.5px] text-[#7b7f8a]">{h.day}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Holiday Calendar (Demo Preview) */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[#2b8bf2]" />
          <h3 className="text-[15px] font-medium text-[#14161c] m-0">
            2026 Holiday Calendar ({DEMO_HOLIDAYS.length} holidays)
          </h3>
        </div>
        <DataTable<DemoHoliday>
          rows={DEMO_HOLIDAYS}
          getRowKey={(h) => h.id}
          columns={[
            {
              key: 'date',
              header: 'Date',
              render: (h) => <span className="tabular-nums font-medium text-[#14161c]">{h.date}</span>,
            },
            { key: 'name', header: 'Holiday', render: (h) => h.name },
            {
              key: 'type',
              header: 'Type',
              render: (h) => (
                <StatusLabel tone={h.type === 'NATIONAL' ? 'ok' : 'muted'}>{h.type}</StatusLabel>
              ),
            },
            { key: 'loc', header: 'Applicable Locations', render: (h) => h.locations },
          ]}
        />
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
