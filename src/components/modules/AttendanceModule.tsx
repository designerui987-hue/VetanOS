import React, { useMemo, useState } from 'react';
import { Check, Clock, FileEdit, X } from 'lucide-react';
import { AttendanceRecord } from '../../data/vetanosSeed';
import { HrmsStore, todayDisplayIst } from '../../state/useHrmsStore';
import {
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  SegmentedControl,
  StatusLabel,
} from '../ui';

interface AttendanceModuleProps {
  store: HrmsStore;
}

function attendanceStatusMeta(status: AttendanceRecord['status']) {
  if (status === 'PRESENT') return { tone: 'ok' as const, label: 'Present' };
  if (status === 'WFH') return { tone: 'accent' as const, label: 'Remote (WFH)' };
  if (status === 'LATE') return { tone: 'warn' as const, label: 'Late' };
  return { tone: 'danger' as const, label: 'Absent' };
}

export function AttendanceModule({ store }: AttendanceModuleProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PRESENT' | 'WFH' | 'LATE' | 'ABSENT'>('ALL');
  const [regOpen, setRegOpen] = useState(false);
  const [regEmpId, setRegEmpId] = useState(
    store.persona.employeeId ?? store.employees[0]?.id ?? ''
  );
  const [reqIn, setReqIn] = useState('09:30');
  const [reqOut, setReqOut] = useState('18:30');
  const [reqReason, setReqReason] = useState('');
  const [regErr, setRegErr] = useState('');

  const todayLabel = useMemo(() => todayDisplayIst(), []);

  const selfEmp = store.allTenantEmployees.find((e) => e.id === store.persona.employeeId);
  const selfAtt = store.attendance.find((a) => a.employeeId === store.persona.employeeId);
  const isClockedIn = Boolean(selfAtt?.checkIn && !selfAtt?.checkOut);

  const present = store.attendance.filter((a) => a.status === 'PRESENT').length;
  const wfh = store.attendance.filter((a) => a.status === 'WFH').length;
  const late = store.attendance.filter((a) => a.status === 'LATE').length;
  const absent = store.attendance.filter((a) => a.status === 'ABSENT').length;

  const filtered = store.attendance.filter((a) =>
    statusFilter === 'ALL' ? true : a.status === statusFilter
  );

  const handleRegSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqReason.trim()) {
      setRegErr('Please provide a brief reason for the check-in correction.');
      return;
    }
    const targetEmpId = store.isEmployeeSelfService
      ? (store.persona.employeeId ?? store.employees[0]?.id)
      : regEmpId || store.employees[0]?.id;

    if (!targetEmpId) return;
    setRegErr('');
    store.submitRegularization({
      employeeId: targetEmpId,
      requestedCheckIn: reqIn,
      requestedCheckOut: reqOut,
      reason: reqReason,
    });
    setRegOpen(false);
    setReqReason('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Time & Shifts · ${todayLabel} (IST)`}
        title="Attendance & Regularization"
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setRegEmpId(store.persona.employeeId ?? store.employees[0]?.id ?? '');
                setRegErr('');
                setRegOpen(true);
              }}
              className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <FileEdit className="w-4 h-4 text-[#2b8bf2]" />
              <span>Request Regularization</span>
            </button>
            <button
              type="button"
              onClick={store.clockToggleSelf}
              className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Clock className="w-4 h-4" />
              <span>
                {isClockedIn
                  ? `Clock Out · Checked in ${selfAtt?.checkIn}`
                  : selfAtt?.checkOut
                    ? `Resume Shift (Out ${selfAtt.checkOut})`
                    : 'Clock In Now'}
              </span>
            </button>
          </>
        }
      />

      {/* Summary Strip */}
      <KpiStrip
        compact
        items={[
          { id: 'present', label: 'In Office (Present)', value: present, valueTone: 'ok' },
          { id: 'wfh', label: 'Work From Home', value: wfh, valueTone: 'accent' },
          { id: 'late', label: 'Late Check-In', value: late, valueTone: 'warn' },
          { id: 'absent', label: 'Absent / On Leave', value: absent, valueTone: 'danger' },
        ]}
      />

      {/* Segmented Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter attendance logs by status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'ALL', label: 'All Logs' },
            { value: 'PRESENT', label: 'Present' },
            { value: 'WFH', label: 'WFH' },
            { value: 'LATE', label: 'Late' },
            { value: 'ABSENT', label: 'Absent' },
          ]}
        />
        <div className="text-[13px] text-[#7b7f8a] tabular-nums">
          Showing {filtered.length} of {store.attendance.length} logs
        </div>
      </div>

      {/* Attendance Records */}
      {filtered.length === 0 ? (
        <EmptyState
          message="No attendance records match this status filter."
          actionLabel="Show All Logs"
          onAction={() => setStatusFilter('ALL')}
        />
      ) : (
        <>
          {/* Mobile Stacked Cards */}
          <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
            {filtered.map((att) => {
              const emp = store.allTenantEmployees.find((e) => e.id === att.employeeId);
              const st = attendanceStatusMeta(att.status);
              return (
                <div key={att.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                        {emp?.name ?? 'Employee'}
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        {emp?.code} · {att.shift}
                      </div>
                    </div>
                    <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#e6e7ea] text-[12.5px] tabular-nums">
                    <div>
                      <div className="text-[11px] text-[#7b7f8a]">Check In</div>
                      <div className="font-medium text-[#14161c]">
                        {att.checkIn ? `${att.checkIn} IST` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#7b7f8a]">Check Out</div>
                      <div className="text-[#14161c]">
                        {att.checkOut ? `${att.checkOut} IST` : att.checkIn ? 'Active' : '—'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-[#7b7f8a]">Hours</div>
                      <div className="font-medium text-[#14161c]">{att.workedHours.toFixed(1)}h</div>
                    </div>
                  </div>

                  {att.regularization && (
                    <div className="pt-2 border-t border-[#e6e7ea] flex items-center justify-between gap-2">
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        Reg: {att.regularization.requestedCheckIn}–{att.regularization.requestedCheckOut}
                      </div>
                      {att.regularization.status === 'PENDING' ? (
                        store.canApproveLeave ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="Approve regularization"
                              onClick={() => store.decideRegularization(att.id, 'APPROVED')}
                              className="h-[30px] px-2.5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              aria-label="Reject regularization"
                              onClick={() => store.decideRegularization(att.id, 'REJECTED')}
                              className="w-[30px] h-[30px] border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] inline-flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <StatusLabel tone="warn">Pending</StatusLabel>
                        )
                      ) : (
                        <StatusLabel tone={att.regularization.status === 'APPROVED' ? 'ok' : 'danger'}>
                          {att.regularization.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                        </StatusLabel>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Attendance Table */}
          <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[780px]">
              <thead>
                <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Assigned Shift</th>
                  <th className="py-3 px-4">Check In</th>
                  <th className="py-3 px-4">Check Out</th>
                  <th className="py-3 px-4 text-right">Hours</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Regularization</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e7ea] text-[14px]">
                {filtered.map((att) => {
                  const emp = store.allTenantEmployees.find((e) => e.id === att.employeeId);
                  const st = attendanceStatusMeta(att.status);
                  return (
                    <tr key={att.id} className="hover:bg-[#fafbfc]">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#14161c]">{emp?.name ?? 'Employee'}</div>
                        <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                          {emp?.code} · {emp?.department}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[13px] text-[#7b7f8a]">{att.shift}</td>
                      <td className="py-3 px-4 tabular-nums font-medium text-[#14161c]">
                        {att.checkIn ? `${att.checkIn} IST` : '—'}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[#7b7f8a]">
                        {att.checkOut ? `${att.checkOut} IST` : att.checkIn ? 'Active' : '—'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#14161c]">
                        {att.workedHours.toFixed(1)}h
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                      </td>
                      <td className="py-3 px-4">
                        {!att.regularization ? (
                          <span className="text-[12.5px] text-[#7b7f8a]">—</span>
                        ) : att.regularization.status === 'PENDING' ? (
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] text-[#d97706] tabular-nums">
                              {att.regularization.requestedCheckIn}–{att.regularization.requestedCheckOut}
                            </span>
                            {store.canApproveLeave && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Approve regularization"
                                  onClick={() => store.decideRegularization(att.id, 'APPROVED')}
                                  className="w-7 h-7 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Reject regularization"
                                  onClick={() => store.decideRegularization(att.id, 'REJECTED')}
                                  className="w-7 h-7 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#7b7f8a] inline-flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        ) : (
                          <StatusLabel
                            tone={att.regularization.status === 'APPROVED' ? 'ok' : 'danger'}
                          >
                            {att.regularization.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                          </StatusLabel>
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

      {/* Regularization Modal */}
      <ModalDialog
        open={regOpen}
        onClose={() => setRegOpen(false)}
        title="Request Regularization"
        subtitle="Submit missed punch or shift timing correction for manager approval."
        maxWidthClass="max-w-[440px]"
      >
        <form onSubmit={handleRegSubmit} className="space-y-3.5" noValidate>
          <div>
            <label htmlFor="reg-emp" className="block text-[12.5px] font-medium mb-1">
              Employee
            </label>
            {store.isEmployeeSelfService && selfEmp ? (
              <div className="h-[40px] px-3 border border-[#e6e7ea] bg-[#fafbfc] flex items-center text-[14px] text-[#14161c]">
                {selfEmp.name} ({selfEmp.code})
              </div>
            ) : (
              <select
                id="reg-emp"
                value={regEmpId}
                onChange={(e) => setRegEmpId(e.target.value)}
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="reg-in" className="block text-[12.5px] font-medium mb-1">
                Check-In (IST)
              </label>
              <input
                id="reg-in"
                type="time"
                value={reqIn}
                onChange={(e) => setReqIn(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="reg-out" className="block text-[12.5px] font-medium mb-1">
                Check-Out (IST)
              </label>
              <input
                id="reg-out"
                type="time"
                value={reqOut}
                onChange={(e) => setReqOut(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="reg-reason" className="block text-[12.5px] font-medium mb-1">
              Reason
            </label>
            <textarea
              id="reg-reason"
              rows={3}
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Biometric card issue at Bengaluru gate / client meeting..."
              className="w-full p-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>
          {regErr && <p className="text-[13px] text-[#dc2626] m-0">{regErr}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setRegOpen(false)}
              className="h-[40px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-[40px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium cursor-pointer transition-colors"
            >
              Submit Request
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
