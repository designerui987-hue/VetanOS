import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Clock, FileEdit, Info, Search, X } from 'lucide-react';
import { AttendanceRecord } from '../../data/vetanosSeed';
import { useRbac } from '../../hooks/useRbac';
import {
  resolveDemoAttendanceScope,
  scopeDemoAttendanceForPrincipal,
} from '../../services/attendanceService';
import {
  HrmsStore,
  formatIsoDateDisplay,
  formatIsoDateLong,
  validateRegularizationInput,
} from '../../state/useHrmsStore';
import {
  EmployeeIdentity,
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  SectionHeader,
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
  const rbac = useRbac(store.persona);
  const demoScope = useMemo(() => resolveDemoAttendanceScope(rbac.principal), [rbac.principal]);
  const canCheckInOut = rbac.can('attendance.check_in') && rbac.can('attendance.check_out');
  const canRequestReg = rbac.can('attendance.request_regularization');
  const canReviewReg = rbac.can('attendance.review_regularization');

  const [selectedDate, setSelectedDate] = useState<string>(store.todayIso);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PRESENT' | 'WFH' | 'LATE' | 'ABSENT'>(
    'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [regOpen, setRegOpen] = useState(false);
  const [regEmpId, setRegEmpId] = useState(
    store.persona.employeeId ?? store.employees[0]?.id ?? ''
  );
  const [regDate, setRegDate] = useState<string>(store.todayIso);
  const [reqIn, setReqIn] = useState('09:30');
  const [reqOut, setReqOut] = useState('18:30');
  const [reqReason, setReqReason] = useState('');
  const [regErr, setRegErr] = useState('');

  // Keep selected employee valid if tenant/persona changes
  useEffect(() => {
    setRegEmpId(store.persona.employeeId ?? store.employees[0]?.id ?? '');
  }, [store.persona.id, store.persona.employeeId, store.tenantId, store.employees]);

  const selfEmp = store.allTenantEmployees.find((e) => e.id === store.persona.employeeId);
  // Strictly today's IST attendance record for self clock-in/clock-out
  const selfAtt = store.selfTodayAttendance;
  const isClockedIn = Boolean(selfAtt?.checkIn && !selfAtt?.checkOut);

  // Enforce centralized TASK 04.1 RBAC scoping (organization / team / self) on Demo Preview logs
  const scopedAttendance = useMemo(
    () =>
      scopeDemoAttendanceForPrincipal(
        rbac.principal,
        store.visibleAttendance,
        store.allTenantEmployees
      ),
    [rbac.principal, store.visibleAttendance, store.allTenantEmployees]
  );

  // Distinct available dates sorted descending (always includes today)
  const availableDates = useMemo(() => {
    const set = new Set<string>([store.todayIso]);
    for (const rec of scopedAttendance) {
      if (rec.date) set.add(rec.date);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [store.todayIso, scopedAttendance]);

  // Date-scoped attendance logs
  const dateScopedLogs = useMemo(
    () =>
      selectedDate === 'ALL'
        ? [...scopedAttendance].sort((a, b) => b.date.localeCompare(a.date))
        : scopedAttendance.filter((a) => a.date === selectedDate),
    [selectedDate, scopedAttendance]
  );

  // Date-aware KPI counts computed from the active date scope
  const present = dateScopedLogs.filter((a) => a.status === 'PRESENT').length;
  const wfh = dateScopedLogs.filter((a) => a.status === 'WFH').length;
  const late = dateScopedLogs.filter((a) => a.status === 'LATE').length;
  const absent = dateScopedLogs.filter((a) => a.status === 'ABSENT').length;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateScopedLogs.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      const emp = store.allTenantEmployees.find((e) => e.id === a.employeeId);
      return (
        (emp?.name ?? '').toLowerCase().includes(q) ||
        (emp?.code ?? '').toLowerCase().includes(q) ||
        (emp?.department ?? '').toLowerCase().includes(q)
      );
    });
  }, [dateScopedLogs, searchQuery, statusFilter, store.allTenantEmployees]);

  const attendanceRate =
    dateScopedLogs.length > 0
      ? Math.round(((present + wfh + late) / dateScopedLogs.length) * 100)
      : 0;

  const headerDateLabel =
    selectedDate === 'ALL'
      ? `All Recorded Dates (${availableDates.length} days · IST)`
      : `${formatIsoDateLong(selectedDate)} (IST)${selectedDate === store.todayIso ? ' · Today' : ' · Historical'}`;

  const canDecideRegularization = (employeeId: string) =>
    canReviewReg &&
    employeeId !== store.persona.employeeId &&
    store.canApproveForEmployee(employeeId);

  const handleRegSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmpId =
      demoScope === 'self' || store.isEmployeeSelfService
        ? (store.persona.employeeId ?? '')
        : regEmpId;

    const payload = {
      employeeId: targetEmpId,
      date: regDate,
      requestedCheckIn: reqIn,
      requestedCheckOut: reqOut,
      reason: reqReason,
    };

    const validation = validateRegularizationInput({
      employees: store.allTenantEmployees,
      attendance: scopedAttendance,
      persona: store.persona,
      input: payload,
      todayIso: store.todayIso,
    });

    if (!validation.valid) {
      setRegErr(validation.error ?? 'Please check the regularization details.');
      return;
    }

    const res = store.submitRegularization(payload);
    if (!res.ok) {
      setRegErr(res.detail ?? res.title);
      return;
    }

    setRegErr('');
    setRegOpen(false);
    setReqReason('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · Time & Shifts · ${headerDateLabel}`}
        title={
          demoScope === 'self'
            ? 'My Attendance & Regularization'
            : demoScope === 'team'
              ? 'Team Attendance & Regularization'
              : 'Attendance & Regularization'
        }
        actions={
          <>
            {canRequestReg && (
              <button
                type="button"
                onClick={() => {
                  setRegEmpId(store.persona.employeeId ?? store.employees[0]?.id ?? '');
                  setRegDate(selectedDate === 'ALL' ? store.todayIso : selectedDate);
                  setRegErr('');
                  setRegOpen(true);
                }}
                className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
              >
                <FileEdit className="w-4 h-4 text-[#2b8bf2]" />
                <span>Request Regularization</span>
              </button>
            )}
            {canCheckInOut && (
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
            )}
          </>
        }
      />

      {/* Explicit Demo Preview Simulation Notice */}
      <div className="border border-[#e6e7ea] bg-[#fafbfc] px-4 py-2.5 flex items-center gap-2.5 text-[12.5px] text-[#4b5563]">
        <Info className="w-4 h-4 text-[#2b8bf2] shrink-0" />
        <span>
          <strong>Offline Demo Preview ({demoScope.toUpperCase()} scope):</strong> Actions simulate
          check-in/out and regularization locally for tenant <code>{store.tenantId}</code> and never
          write to Live Firebase.
        </span>
      </div>

      {/* Date-Aware Summary Strip */}
      <KpiStrip
        compact
        items={[
          {
            id: 'present',
            label: 'In Office (Present)',
            value: present,
            valueTone: 'ok',
            sub: `${attendanceRate}% attendance rate`,
          },
          { id: 'wfh', label: 'Work From Home', value: wfh, valueTone: 'accent', sub: 'Remote shift' },
          { id: 'late', label: 'Late Check-In', value: late, valueTone: 'warn', sub: 'After 09:45 IST' },
          { id: 'absent', label: 'Absent / On Leave', value: absent, valueTone: 'danger', sub: 'Unmarked or leave' },
        ]}
      />

      {/* Toolbar: Date Selector + Segmented Status Filter + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee or dept..."
              aria-label="Search attendance records"
              className="w-full h-[42px] pl-8.5 pr-3 border border-[#e6e7ea] text-[13px] text-[#14161c] focus:outline-none focus:border-[#2b8bf2]"
            />
          </div>
          <div className="inline-flex items-center border border-[#e6e7ea] h-[42px] px-2.5 bg-white gap-2">
            <Calendar className="w-3.5 h-3.5 text-[#2b8bf2] shrink-0" />
            <select
              aria-label="Filter attendance by date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-[13px] font-medium text-[#14161c] bg-transparent pr-1 focus:outline-none cursor-pointer tabular-nums"
            >
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {formatIsoDateDisplay(d)}
                  {d === store.todayIso ? ' (Today IST)' : ' (Historical)'}
                </option>
              ))}
              <option value="ALL">All Recorded Dates ({availableDates.length})</option>
            </select>
          </div>

          {selectedDate !== store.todayIso && (
            <button
              type="button"
              onClick={() => setSelectedDate(store.todayIso)}
              className="h-[42px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] text-[13px] font-medium text-[#14161c] cursor-pointer transition-colors"
            >
              Jump to Today
            </button>
          )}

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
        </div>

        <div className="text-[13px] text-[#7b7f8a] tabular-nums">
          Showing {filtered.length} of {dateScopedLogs.length} log
          {dateScopedLogs.length === 1 ? '' : 's'}
        </div>
      </div>

      {/* Attendance Records */}
      {filtered.length === 0 ? (
        <EmptyState
          message={
            selectedDate === store.todayIso
              ? 'No attendance records match this status filter for today.'
              : 'No attendance records found for the selected date and status.'
          }
          actionLabel={statusFilter !== 'ALL' ? 'Show All Statuses' : 'Jump to Today'}
          onAction={() => {
            if (statusFilter !== 'ALL') setStatusFilter('ALL');
            else setSelectedDate(store.todayIso);
          }}
        />
      ) : (
        <>
          {/* Mobile Stacked Cards */}
          <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
            {filtered.map((att) => {
              const emp = store.allTenantEmployees.find((e) => e.id === att.employeeId);
              const st = attendanceStatusMeta(att.status);
              const canDecide = canDecideRegularization(att.employeeId);
              return (
                <div key={att.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                        {emp?.name ?? 'Employee'}
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        {formatIsoDateDisplay(att.date)} · {emp?.code} · {att.shift}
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
                        Reg: {att.regularization.requestedCheckIn}–
                        {att.regularization.requestedCheckOut}
                      </div>
                      {att.regularization.status === 'PENDING' ? (
                        canDecide ? (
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
                        <StatusLabel
                          tone={att.regularization.status === 'APPROVED' ? 'ok' : 'danger'}
                        >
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
            <table className="w-full border-collapse text-left min-w-[820px]">
              <thead>
                <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Date (IST)</th>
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
                  const canDecide = canDecideRegularization(att.employeeId);
                  return (
                    <tr key={att.id} className="hover:bg-[#fafbfc] transition-colors">
                      <td className="py-3 px-4">
                        <EmployeeIdentity
                          name={emp?.name ?? 'Employee'}
                          code={emp?.code}
                          subtitle={emp?.department}
                          size="sm"
                        />
                      </td>
                      <td className="py-3 px-4 text-[13px] text-[#14161c] tabular-nums whitespace-nowrap">
                        {formatIsoDateDisplay(att.date)}
                      </td>
                      <td className="py-3 px-4 text-[13px] text-[#7b7f8a]">{att.shift}</td>
                      <td className="py-3 px-4 tabular-nums font-medium text-[#14161c] whitespace-nowrap">
                        {att.checkIn ? `${att.checkIn} IST` : '—'}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[#7b7f8a] whitespace-nowrap">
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
                            <span className="text-[12px] text-[#d97706] tabular-nums whitespace-nowrap">
                              {att.regularization.requestedCheckIn}–
                              {att.regularization.requestedCheckOut}
                            </span>
                            {canDecide && (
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
        subtitle="Submit missed punch or shift timing correction for a specific IST date."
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
          <div>
            <label htmlFor="reg-date" className="block text-[12.5px] font-medium mb-1">
              Attendance Date (IST)
            </label>
            <input
              id="reg-date"
              type="date"
              max={store.todayIso}
              value={regDate}
              onChange={(e) => setRegDate(e.target.value)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
            />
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
