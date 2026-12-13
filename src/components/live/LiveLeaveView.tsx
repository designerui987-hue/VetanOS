import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  Check,
  CloudOff,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import { callListEmployees, type EmployeeDirectoryDto } from '../../services/employeeMasterService';
import {
  HalfDaySession,
  LEAVE_TIMEZONE,
  LEAVE_TYPE_LABELS,
  LeaveBalanceDoc,
  LeaveDayUnit,
  LeaveRequestDoc,
  LeaveScopeKind,
  LeaveStatus,
  LeaveTypeCode,
  LiveLeaveBackendError,
  TenantHolidayDoc,
  VALID_LEAVE_TYPES,
  calculateLeaveDays,
  callApplyLeave,
  callCancelLeave,
  callDeleteTenantHoliday,
  callGetLeaveDashboard,
  callListLeaveRequests,
  callReviewLeaveRequest,
  callUpsertLeaveEntitlement,
  callUpsertTenantHoliday,
  classifyLeaveCallableError,
  filterAndSortLiveLeaveRequests,
  generateLeaveIdempotencyKey,
} from '../../services/leaveService';
import { ROLE_LABELS, UserProfile } from '../../services/userProfileService';
import { formatIsoDateDisplay, todayIsoIst } from '../../utils/istDate';
import {
  Button,
  Card,
  ConfirmDialog,
  EmployeeIdentity,
  EmptyState,
  ModalDialog,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
} from '../ui';

interface LiveLeaveViewProps {
  userProfile: UserProfile;
}

type LeaveTab = 'requests' | 'holidays' | 'admin';

function leaveStatusBadge(status: LeaveStatus): {
  tone: 'ok' | 'warn' | 'danger' | 'muted';
  label: string;
} {
  switch (status) {
    case 'APPROVED':
      return { tone: 'ok', label: 'Approved' };
    case 'PENDING':
      return { tone: 'warn', label: 'Pending' };
    case 'REJECTED':
      return { tone: 'danger', label: 'Rejected' };
    case 'CANCELLED':
    default:
      return { tone: 'muted', label: 'Cancelled' };
  }
}

export function LiveLeaveView({ userProfile }: LiveLeaveViewProps) {
  const rbac = useRbac();
  const canApply = rbac.can('leave.apply');
  const canCancelOwn = rbac.can('leave.cancel_own');
  const canApprove = rbac.can('leave.approve');
  const canReject = rbac.can('leave.reject');
  const canManagePolicy = rbac.can('leave.manage_policy');
  const canViewTeamOrAll = rbac.can('leave.view_team') || rbac.can('leave.view_all');

  const [tab, setTab] = useState<LeaveTab>('requests');
  const [serverDate, setServerDate] = useState<string>(() => todayIsoIst());
  const [leaveYear, setLeaveYear] = useState<number>(() => Number(todayIsoIst().slice(0, 4)));
  const [scope, setScope] = useState<LeaveScopeKind>('self');
  const [balance, setBalance] = useState<LeaveBalanceDoc | null>(null);
  const [balanceConfigured, setBalanceConfigured] = useState<boolean>(false);
  const [holidays, setHolidays] = useState<TenantHolidayDoc[]>([]);
  const [onLeaveToday, setOnLeaveToday] = useState<LeaveRequestDoc[]>([]);
  const [requests, setRequests] = useState<LeaveRequestDoc[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [teamHierarchyUnavailable, setTeamHierarchyUnavailable] = useState(false);

  const [employees, setEmployees] = useState<EmployeeDirectoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<LiveLeaveBackendError | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<LeaveStatus | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<LeaveTypeCode | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Apply modal
  const [applyOpen, setApplyOpen] = useState(false);
  const [applyType, setApplyType] = useState<LeaveTypeCode>('PL');
  const [applyDayUnit, setApplyDayUnit] = useState<LeaveDayUnit>('FULL_DAY');
  const [applySession, setApplySession] = useState<HalfDaySession>('FIRST_HALF');
  const [applyFromDate, setApplyFromDate] = useState(() => todayIsoIst());
  const [applyToDate, setApplyToDate] = useState(() => todayIsoIst());
  const [applyReason, setApplyReason] = useState('');
  const [applyError, setApplyError] = useState('');
  const [submittingApply, setSubmittingApply] = useState(false);
  const applyIdempotencyRef = useRef<string>(generateLeaveIdempotencyKey());

  // Details / Review Drawer & Cancel Confirm
  const [selectedRequest, setSelectedRequest] = useState<LeaveRequestDoc | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<LeaveRequestDoc | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // HR Entitlement & Holiday forms
  const [entEmployeeId, setEntEmployeeId] = useState('');
  const [entPl, setEntPl] = useState('12');
  const [entCl, setEntCl] = useState('6');
  const [entSl, setEntSl] = useState('6');
  const [entCo, setEntCo] = useState('0');
  const [entSaving, setEntSaving] = useState(false);

  const [holDate, setHolDate] = useState(() => todayIsoIst());
  const [holName, setHolName] = useState('');
  const [holState, setHolState] = useState('National');
  const [holOptional, setHolOptional] = useState(false);
  const [holSaving, setHolSaving] = useState(false);
  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState<TenantHolidayDoc | null>(null);

  const employeeNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of employees) {
      map.set(emp.employeeId, emp.displayName);
    }
    if (userProfile.employeeId && userProfile.displayName) {
      map.set(userProfile.employeeId, userProfile.displayName);
    }
    return map;
  }, [employees, userProfile.displayName, userProfile.employeeId]);

  const loadLeaveData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, listRes] = await Promise.all([
        callGetLeaveDashboard({ leaveYear }),
        callListLeaveRequests({
          status: statusFilter,
          fromDate: fromDateFilter || undefined,
          toDate: toDateFilter || undefined,
          pageSize: 25,
        }),
      ]);
      setServerDate(dash.serverDate);
      setScope(dash.scope);
      setBalance(dash.balance);
      setBalanceConfigured(dash.balanceConfigured);
      setHolidays(dash.holidays);
      setOnLeaveToday(dash.onLeaveToday);

      setRequests(listRes.requests);
      setNextCursor(listRes.nextCursor);
      setTeamHierarchyUnavailable(Boolean(listRes.teamHierarchyUnavailable));

      if (canViewTeamOrAll) {
        try {
          const empRes = await callListEmployees({ pageSize: 100 });
          setEmployees(empRes.employees);
          if (!entEmployeeId && empRes.employees.length > 0) {
            setEntEmployeeId(empRes.employees[0].employeeId);
          }
        } catch {
          // Non-fatal: employee names fall back to employeeId
        }
      }
    } catch (err) {
      setError(classifyLeaveCallableError(err, 'getLeaveDashboard'));
    } finally {
      setLoading(false);
    }
  }, [canViewTeamOrAll, entEmployeeId, fromDateFilter, leaveYear, statusFilter, toDateFilter]);

  useEffect(() => {
    void loadLeaveData();
  }, [loadLeaveData]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await callListLeaveRequests({
        status: statusFilter,
        fromDate: fromDateFilter || undefined,
        toDate: toDateFilter || undefined,
        pageSize: 25,
        cursor: nextCursor,
      });
      setRequests((prev) => {
        const seen = new Set(prev.map((r) => r.leaveId));
        return [...prev, ...res.requests.filter((r) => !seen.has(r.leaveId))];
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'listLeaveRequests').message,
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const filteredRequests = useMemo(
    () =>
      filterAndSortLiveLeaveRequests(
        requests,
        { search: searchQuery, status: statusFilter, leaveType: typeFilter },
        employeeNamesById
      ),
    [employeeNamesById, requests, searchQuery, statusFilter, typeFilter]
  );

  const nonOptionalHolidaySet = useMemo(
    () => new Set(holidays.filter((h) => !h.optional).map((h) => h.date)),
    [holidays]
  );

  const estimatedDays = useMemo(() => {
    const end = applyDayUnit === 'HALF_DAY' ? applyFromDate : applyToDate;
    return calculateLeaveDays(applyFromDate, end, applyDayUnit, nonOptionalHolidaySet);
  }, [applyDayUnit, applyFromDate, applyToDate, nonOptionalHolidaySet]);

  const openApplyModal = () => {
    applyIdempotencyRef.current = generateLeaveIdempotencyKey();
    setApplyType('PL');
    setApplyDayUnit('FULL_DAY');
    setApplySession('FIRST_HALF');
    setApplyFromDate(serverDate);
    setApplyToDate(serverDate);
    setApplyReason('');
    setApplyError('');
    setApplyOpen(true);
  };

  const handleSubmitApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingApply) return;
    const effectiveToDate = applyDayUnit === 'HALF_DAY' ? applyFromDate : applyToDate;
    if (effectiveToDate < applyFromDate) {
      setApplyError('End date must be on or after start date.');
      return;
    }
    if (applyReason.trim().length < 3) {
      setApplyError('Please provide a brief reason (at least 3 characters).');
      return;
    }
    setSubmittingApply(true);
    setApplyError('');
    try {
      const res = await callApplyLeave({
        leaveType: applyType,
        fromDate: applyFromDate,
        toDate: effectiveToDate,
        dayUnit: applyDayUnit,
        halfDaySession: applyDayUnit === 'HALF_DAY' ? applySession : null,
        reason: applyReason.trim(),
        idempotencyKey: applyIdempotencyRef.current,
      });
      setApplyOpen(false);
      setBannerMsg({
        tone: 'ok',
        text: `Leave request submitted for ${res.request.days} day(s) (${LEAVE_TYPE_LABELS[res.request.leaveType]}).`,
      });
      await loadLeaveData();
    } catch (err) {
      setApplyError(classifyLeaveCallableError(err, 'applyLeave').message);
    } finally {
      setSubmittingApply(false);
    }
  };

  const handleReviewDecision = async (
    req: LeaveRequestDoc,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    if (reviewSubmitting) return;
    setReviewSubmitting(true);
    try {
      await callReviewLeaveRequest({
        leaveId: req.leaveId,
        decision,
        reviewComment: reviewComment.trim() || undefined,
      });
      setSelectedRequest(null);
      setReviewComment('');
      setBannerMsg({
        tone: 'ok',
        text: `Leave request ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`,
      });
      await loadLeaveData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'reviewLeaveRequest').message,
      });
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancelSubmitting) return;
    setCancelSubmitting(true);
    try {
      await callCancelLeave({
        leaveId: cancelTarget.leaveId,
        cancellationReason: cancelReason.trim() || undefined,
      });
      setCancelTarget(null);
      setCancelReason('');
      setSelectedRequest(null);
      setBannerMsg({ tone: 'ok', text: 'Leave request cancelled and balance restored.' });
      await loadLeaveData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'cancelLeave').message,
      });
    } finally {
      setCancelSubmitting(false);
    }
  };

  const handleSaveEntitlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entEmployeeId || entSaving) return;
    setEntSaving(true);
    try {
      await callUpsertLeaveEntitlement({
        employeeId: entEmployeeId,
        leaveYear,
        allocated: {
          PL: Number(entPl) || 0,
          CL: Number(entCl) || 0,
          SL: Number(entSl) || 0,
          CO: Number(entCo) || 0,
        },
      });
      setBannerMsg({
        tone: 'ok',
        text: `Updated ${leaveYear} leave entitlements for ${entEmployeeId}.`,
      });
      await loadLeaveData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'upsertLeaveEntitlement').message,
      });
    } finally {
      setEntSaving(false);
    }
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (holSaving) return;
    setHolSaving(true);
    try {
      await callUpsertTenantHoliday({
        date: holDate,
        name: holName.trim(),
        state: holState.trim() || 'National',
        optional: holOptional,
      });
      setHolName('');
      setBannerMsg({ tone: 'ok', text: `Saved tenant holiday on ${holDate}.` });
      await loadLeaveData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'upsertTenantHoliday').message,
      });
    } finally {
      setHolSaving(false);
    }
  };

  const handleDeleteHoliday = async () => {
    if (!deleteHolidayTarget) return;
    try {
      await callDeleteTenantHoliday({ date: deleteHolidayTarget.date });
      setDeleteHolidayTarget(null);
      setBannerMsg({ tone: 'ok', text: 'Holiday removed.' });
      await loadLeaveData();
    } catch (err) {
      setBannerMsg({
        tone: 'danger',
        text: classifyLeaveCallableError(err, 'deleteTenantHoliday').message,
      });
    }
  };

  const canSelfCancel = (req: LeaveRequestDoc) =>
    canCancelOwn &&
    req.employeeId === userProfile.employeeId &&
    (req.status === 'PENDING' || (req.status === 'APPROVED' && req.fromDate >= serverDate));

  const canDecideRequest = (req: LeaveRequestDoc) =>
    req.status === 'PENDING' &&
    req.employeeId !== userProfile.employeeId &&
    (canApprove || canReject);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'PENDING').length,
    [requests]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Live Leave Management · ${LEAVE_TIMEZONE} (${formatIsoDateDisplay(serverDate)})`}
        title={scope === 'self' ? 'My Leave & Holidays' : 'Leave Management & Approvals'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Leave year"
              value={leaveYear}
              onChange={(e) => setLeaveYear(Number(e.target.value))}
              className="h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px] text-[#14161c] focus:outline-none focus:border-[#2b8bf2]"
            >
              {[leaveYear - 1, leaveYear, leaveYear + 1].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="md" onClick={() => void loadLeaveData()} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            {canApply && (
              <Button variant="primary" size="md" onClick={openApplyModal}>
                <Plus className="w-4 h-4" />
                <span>Apply Leave</span>
              </Button>
            )}
          </div>
        }
      />

      {/* Tenant & RBAC Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border border-[#e6e7ea] bg-[#fafbfc] text-[12.5px] text-[#7b7f8a]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0" />
          <span>
            Tenant <strong className="text-[#14161c] font-medium">{userProfile.tenantId}</strong> · Role{' '}
            <strong className="text-[#14161c] font-medium">{ROLE_LABELS[userProfile.role]}</strong> ·
            Scope:{' '}
            <strong className="text-[#14161c] font-medium capitalize">{scope}</strong>
          </span>
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span>Pending visible: {pendingCount}</span>
          <span>On leave today: {onLeaveToday.length}</span>
        </div>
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

      {teamHierarchyUnavailable && (
        <div className="px-4 py-3 border border-[#f3d19e] bg-[#fff9eb] text-[13px] text-[#92400e]">
          Reporting hierarchy in <code className="font-mono">/employees</code> is not populated yet;
          team scope currently shows your own leave records.
        </div>
      )}

      {/* Backend Unavailable / Error State */}
      {error && (
        <Card variant="info" padding="md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {error.unavailable ? (
                <CloudOff className="w-5 h-5 text-[#7b7f8a] shrink-0 mt-0.5" />
              ) : (
                <Lock className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <div className="text-[14.5px] font-medium text-[#14161c]">
                  {error.unavailable ? 'Leave Backend Unavailable' : 'Unable to Load Leave Data'}
                </div>
                <p className="text-[13px] text-[#7b7f8a] m-0">{error.message}</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void loadLeaveData()}>
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Leave Balances Section */}
      {loading && !balance && !error ? (
        <SkeletonKpiStrip count={4} />
      ) : !error && balanceConfigured && balance ? (
        <div className="space-y-3">
          <SectionHeader
            title={`Authoritative ${leaveYear} Leave Balances`}
            badge={balance.employeeId}
            subtitle={employeeNamesById.get(balance.employeeId) ?? balance.employeeId}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {VALID_LEAVE_TYPES.map((code) => {
              const b = balance.entitlements[code];
              const pct =
                b.allocated > 0
                  ? Math.min(100, Math.round((b.available / b.allocated) * 100))
                  : 0;
              return (
                <Card key={code} padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#14161c]">
                      {LEAVE_TYPE_LABELS[code]}
                    </span>
                    <span className="text-[11px] font-semibold text-[#2b8bf2] bg-[#eef5fd] border border-[#cce2fc] px-2 py-0.5">
                      {code}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[28px] leading-none font-semibold text-[#14161c] tabular-nums tracking-tight">
                      {b.available}
                    </span>
                    <span className="text-[13px] text-[#7b7f8a]">days available</span>
                  </div>
                  <div className="space-y-1.5">
                    {b.allocated > 0 && (
                      <div className="h-1.5 w-full bg-[#f1f3f5] overflow-hidden">
                        <div
                          className="h-full bg-[#2b8bf2] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                    <div className="text-[11.5px] text-[#7b7f8a] tabular-nums">
                      Allocated {b.allocated}d · Used {b.used}d · Pending {b.pending}d
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : !error ? (
        <Card variant="info" padding="md">
          <div className="text-[13.5px] text-[#14161c] font-medium">
            No {leaveYear} leave entitlement configured
          </div>
          <p className="text-[12.5px] text-[#7b7f8a] mt-1 mb-0">
            VetanOS never fabricates leave balances. Your HR/Tenant Administrator must configure
            your {leaveYear} entitlements before leave can be applied.
          </p>
        </Card>
      ) : null}

      {/* Module Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e7ea] pb-3">
        <SegmentedControl
          ariaLabel="Leave workspace sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'requests', label: 'Requests & Approvals' },
            { value: 'holidays', label: `Holiday Calendar (${holidays.length})` },
            ...(canManagePolicy
              ? [{ value: 'admin' as const, label: 'Policy & Entitlements' }]
              : []),
          ]}
        />
        {onLeaveToday.length > 0 && (
          <div className="inline-flex items-center gap-1.5 text-[12.5px] text-[#7b7f8a]">
            <Users className="w-4 h-4 text-[#2b8bf2]" />
            <span>
              <strong className="text-[#14161c] font-medium">{onLeaveToday.length}</strong> on leave
              today
            </span>
          </div>
        )}
      </div>

      {/* TAB 1: Requests & Approvals */}
      {tab === 'requests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              ariaLabel="Filter by leave status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'PENDING', label: 'Pending' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'CANCELLED', label: 'Cancelled' },
              ]}
            />
            <select
              aria-label="Filter by leave type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as LeaveTypeCode | 'ALL')}
              className="h-[36px] px-3 border border-[#e6e7ea] bg-white text-[13px] text-[#14161c]"
            >
              <option value="ALL">All Types</option>
              {VALID_LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {LEAVE_TYPE_LABELS[t]} ({t})
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[200px] max-w-[280px]">
              <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employee or reason..."
                className="w-full h-[36px] pl-9 pr-3 border border-[#e6e7ea] text-[13px] text-[#14161c] focus:outline-none focus:border-[#2b8bf2]"
              />
            </div>
            <input
              type="date"
              aria-label="Filter from date"
              value={fromDateFilter}
              onChange={(e) => setFromDateFilter(e.target.value)}
              className="h-[36px] px-2.5 border border-[#e6e7ea] text-[12.5px] text-[#14161c]"
            />
            <input
              type="date"
              aria-label="Filter to date"
              value={toDateFilter}
              onChange={(e) => setToDateFilter(e.target.value)}
              className="h-[36px] px-2.5 border border-[#e6e7ea] text-[12.5px] text-[#14161c]"
            />
          </div>

          {filteredRequests.length === 0 ? (
            <EmptyState
              message="No live leave requests match your current filters."
              actionLabel={canApply ? 'Apply Leave' : undefined}
              onAction={canApply ? openApplyModal : undefined}
            />
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
                {filteredRequests.map((req) => {
                  const st = leaveStatusBadge(req.status);
                  const empName = employeeNamesById.get(req.employeeId) ?? req.employeeId;
                  return (
                    <div
                      key={req.leaveId}
                      onClick={() => {
                        setReviewComment('');
                        setSelectedRequest(req);
                      }}
                      className="p-4 space-y-2 hover:bg-[#fafbfc] cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                            {empName}
                          </div>
                          <div className="text-[12.5px] text-[#7b7f8a]">
                            {LEAVE_TYPE_LABELS[req.leaveType]} ·{' '}
                            <span className="font-medium text-[#14161c] tabular-nums">
                              {req.days}d
                            </span>
                            {req.dayUnit === 'HALF_DAY' && req.halfDaySession
                              ? ` (${req.halfDaySession === 'FIRST_HALF' ? '1st Half' : '2nd Half'})`
                              : ''}
                          </div>
                        </div>
                        <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                        {req.fromDate} → {req.toDate}
                      </div>
                      <div className="text-[12.5px] text-[#7b7f8a] line-clamp-2">{req.reason}</div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[700px]">
                  <thead>
                    <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Type &amp; Dates</th>
                      <th className="py-3 px-4 text-right">Days</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                    {filteredRequests.map((req) => {
                      const st = leaveStatusBadge(req.status);
                      const empName = employeeNamesById.get(req.employeeId) ?? req.employeeId;
                      return (
                        <tr
                          key={req.leaveId}
                          onClick={() => {
                            setReviewComment('');
                            setSelectedRequest(req);
                          }}
                          className="hover:bg-[#fafbfc] cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <EmployeeIdentity
                              name={empName}
                              code={req.employeeId}
                              subtitle={req.reason}
                              size="sm"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-[#14161c] font-medium">
                              {LEAVE_TYPE_LABELS[req.leaveType]}
                            </div>
                            <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                              {req.fromDate} → {req.toDate}
                              {req.dayUnit === 'HALF_DAY' && req.halfDaySession
                                ? ` · ${req.halfDaySession === 'FIRST_HALF' ? 'First Half' : 'Second Half'}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-medium tabular-nums">
                            {req.days}d
                          </td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                          </td>
                          <td
                            className="py-3 px-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2">
                              {canDecideRequest(req) && (
                                <>
                                  {canApprove && (
                                    <Button
                                      variant="primary"
                                      size="sm"
                                      onClick={() => void handleReviewDecision(req, 'APPROVED')}
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Approve</span>
                                    </Button>
                                  )}
                                  {canReject && (
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      onClick={() => void handleReviewDecision(req, 'REJECTED')}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                      <span>Reject</span>
                                    </Button>
                                  )}
                                </>
                              )}
                              {canSelfCancel(req) && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => setCancelTarget(req)}
                                >
                                  Cancel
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

              {nextCursor && (
                <div className="flex justify-center pt-2">
                  <Button variant="secondary" size="md" loading={loadingMore} onClick={() => void handleLoadMore()}>
                    Load More Requests
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: Tenant Holiday Calendar */}
      {tab === 'holidays' && (
        <div className="space-y-4">
          {holidays.length === 0 ? (
            <EmptyState
              message={`No tenant holidays configured for ${leaveYear}. Live mode only displays holidays saved in Firestore.`}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {holidays.map((hol) => (
                <Card key={hol.holidayId} padding="md">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-[12px] text-[#2b8bf2] font-medium tabular-nums">
                        <CalendarDays className="w-3.5 h-3.5" />
                        <span>{formatIsoDateDisplay(hol.date)}</span>
                      </div>
                      <div className="text-[15px] font-medium text-[#14161c]">{hol.name}</div>
                      <div className="text-[12px] text-[#7b7f8a]">
                        {hol.state} · {hol.optional ? 'Optional / Restricted' : 'Mandatory Holiday'}
                      </div>
                    </div>
                    {canManagePolicy && (
                      <button
                        type="button"
                        onClick={() => setDeleteHolidayTarget(hol)}
                        className="text-[#7b7f8a] hover:text-[#dc2626] p-1 cursor-pointer"
                        aria-label={`Delete holiday ${hol.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HR Policy & Entitlements (leave.manage_policy only) */}
      {tab === 'admin' && canManagePolicy && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card padding="md">
            <form onSubmit={(e) => void handleSaveEntitlement(e)} className="space-y-4">
              <div className="flex items-center gap-2 text-[15px] font-medium text-[#14161c]">
                <Settings2 className="w-4 h-4 text-[#2b8bf2]" />
                <span>Configure Employee Entitlement ({leaveYear})</span>
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                  Employee
                </label>
                {employees.length > 0 ? (
                  <select
                    value={entEmployeeId}
                    onChange={(e) => setEntEmployeeId(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13.5px] text-[#14161c]"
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
                    value={entEmployeeId}
                    onChange={(e) => setEntEmployeeId(e.target.value)}
                    placeholder="EMP-1001"
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                    required
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">PL Days</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="365"
                    value={entPl}
                    onChange={(e) => setEntPl(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">CL Days</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="365"
                    value={entCl}
                    onChange={(e) => setEntCl(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">SL Days</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="365"
                    value={entSl}
                    onChange={(e) => setEntSl(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">CO Days</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="365"
                    value={entCo}
                    onChange={(e) => setEntCo(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  />
                </div>
              </div>
              <Button type="submit" variant="primary" size="md" loading={entSaving}>
                Save Entitlement
              </Button>
            </form>
          </Card>

          <Card padding="md">
            <form onSubmit={(e) => void handleSaveHoliday(e)} className="space-y-4">
              <div className="flex items-center gap-2 text-[15px] font-medium text-[#14161c]">
                <Calendar className="w-4 h-4 text-[#2b8bf2]" />
                <span>Add / Update Tenant Holiday</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">Date</label>
                  <input
                    type="date"
                    value={holDate}
                    onChange={(e) => setHolDate(e.target.value)}
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#7b7f8a] mb-1">State / Region</label>
                  <input
                    type="text"
                    value={holState}
                    onChange={(e) => setHolState(e.target.value)}
                    placeholder="National"
                    className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[12px] text-[#7b7f8a] mb-1">Holiday Name</label>
                <input
                  type="text"
                  value={holName}
                  onChange={(e) => setHolName(e.target.value)}
                  placeholder="e.g. Republic Day"
                  className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  required
                />
              </div>
              <label className="inline-flex items-center gap-2 text-[13px] text-[#14161c] cursor-pointer">
                <input
                  type="checkbox"
                  checked={holOptional}
                  onChange={(e) => setHolOptional(e.target.checked)}
                />
                <span>Optional / Restricted Holiday (does not auto-deduct from range)</span>
              </label>
              <div>
                <Button type="submit" variant="primary" size="md" loading={holSaving}>
                  Save Holiday
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Apply Leave Modal */}
      <ModalDialog
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title="Apply for Leave"
        subtitle={`Authoritative IST business dates (${LEAVE_TIMEZONE}) · Backend validates balances & overlaps`}
      >
        <form onSubmit={(e) => void handleSubmitApply(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                Leave Type
              </label>
              <select
                value={applyType}
                onChange={(e) => setApplyType(e.target.value as LeaveTypeCode)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13.5px]"
              >
                {VALID_LEAVE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {LEAVE_TYPE_LABELS[t]} ({t})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                Duration Type
              </label>
              <select
                value={applyDayUnit}
                onChange={(e) => setApplyDayUnit(e.target.value as LeaveDayUnit)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13.5px]"
              >
                <option value="FULL_DAY">Full Day(s)</option>
                <option value="HALF_DAY">Half Day (0.5d)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                {applyDayUnit === 'HALF_DAY' ? 'Date' : 'From Date'}
              </label>
              <input
                type="date"
                value={applyFromDate}
                onChange={(e) => {
                  setApplyFromDate(e.target.value);
                  if (applyToDate < e.target.value) setApplyToDate(e.target.value);
                }}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                required
              />
            </div>
            {applyDayUnit === 'FULL_DAY' ? (
              <div>
                <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                  To Date
                </label>
                <input
                  type="date"
                  value={applyToDate}
                  min={applyFromDate}
                  onChange={(e) => setApplyToDate(e.target.value)}
                  className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13.5px]"
                  required
                />
              </div>
            ) : (
              <div>
                <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                  Half-Day Session
                </label>
                <select
                  value={applySession}
                  onChange={(e) => setApplySession(e.target.value as HalfDaySession)}
                  className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13.5px]"
                >
                  <option value="FIRST_HALF">First Half (Morning)</option>
                  <option value="SECOND_HALF">Second Half (Afternoon)</option>
                </select>
              </div>
            )}
          </div>

          <div className="px-3 py-2 bg-[#fafbfc] border border-[#e6e7ea] text-[12.5px] text-[#7b7f8a] flex items-center justify-between">
            <span>Calculated leave days (excluding mandatory tenant holidays):</span>
            <strong className="text-[#14161c] tabular-nums">{estimatedDays}d</strong>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-[#14161c] mb-1">Reason</label>
            <textarea
              rows={3}
              value={applyReason}
              onChange={(e) => setApplyReason(e.target.value)}
              placeholder="Briefly describe the reason for leave..."
              className="w-full p-3 border border-[#e6e7ea] text-[13.5px] focus:outline-none focus:border-[#2b8bf2]"
              required
            />
          </div>

          {applyError && (
            <div role="alert" className="text-[12.5px] text-[#dc2626]">
              {applyError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="md" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={submittingApply}>
              Submit Request
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Request Details & Review Drawer */}
      <SlideOverDrawer
        open={selectedRequest !== null}
        onClose={() => setSelectedRequest(null)}
        title={
          selectedRequest
            ? `${LEAVE_TYPE_LABELS[selectedRequest.leaveType]} (${selectedRequest.days}d)`
            : 'Leave Request'
        }
        subtitle={
          selectedRequest
            ? `${employeeNamesById.get(selectedRequest.employeeId) ?? selectedRequest.employeeId} · ${selectedRequest.fromDate} to ${selectedRequest.toDate}`
            : ''
        }
      >
        {selectedRequest && (
          <div className="space-y-5 text-[13.5px]">
            <div className="flex items-center justify-between">
              <span className="text-[#7b7f8a]">Status</span>
              <StatusLabel tone={leaveStatusBadge(selectedRequest.status).tone}>
                {leaveStatusBadge(selectedRequest.status).label}
              </StatusLabel>
            </div>
            <div className="border-t border-[#e6e7ea] pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#7b7f8a]">
                <FileText className="w-3.5 h-3.5" />
                <span>Reason</span>
              </div>
              <p className="text-[#14161c] m-0 leading-relaxed">{selectedRequest.reason}</p>
            </div>

            {selectedRequest.reviewComment && (
              <div className="border-t border-[#e6e7ea] pt-4 space-y-1">
                <div className="text-[12px] font-medium text-[#7b7f8a]">Reviewer Comment</div>
                <p className="text-[#14161c] m-0">{selectedRequest.reviewComment}</p>
              </div>
            )}

            {selectedRequest.cancellationReason && (
              <div className="border-t border-[#e6e7ea] pt-4 space-y-1">
                <div className="text-[12px] font-medium text-[#7b7f8a]">Cancellation Reason</div>
                <p className="text-[#14161c] m-0">{selectedRequest.cancellationReason}</p>
              </div>
            )}

            {canDecideRequest(selectedRequest) && (
              <div className="border-t border-[#e6e7ea] pt-4 space-y-3">
                <label className="block text-[12.5px] font-medium text-[#14161c]">
                  Reviewer Comment (optional)
                </label>
                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Add an optional note for the employee..."
                  className="w-full p-2.5 border border-[#e6e7ea] text-[13px]"
                />
                <div className="flex items-center gap-2">
                  {canApprove && (
                    <Button
                      variant="primary"
                      size="md"
                      loading={reviewSubmitting}
                      onClick={() => void handleReviewDecision(selectedRequest, 'APPROVED')}
                    >
                      Approve
                    </Button>
                  )}
                  {canReject && (
                    <Button
                      variant="danger"
                      size="md"
                      loading={reviewSubmitting}
                      onClick={() => void handleReviewDecision(selectedRequest, 'REJECTED')}
                    >
                      Reject
                    </Button>
                  )}
                </div>
              </div>
            )}

            {canSelfCancel(selectedRequest) && (
              <div className="border-t border-[#e6e7ea] pt-4">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setCancelTarget(selectedRequest)}
                >
                  Cancel My Request
                </Button>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      {/* Cancel Leave Confirmation */}
      <ConfirmDialog
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void handleConfirmCancel()}
        title="Cancel Leave Request?"
        message="This will cancel your leave request and restore the reserved/used days back to your balance."
        confirmLabel={cancelSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
        tone="danger"
      />

      {/* Delete Holiday Confirmation */}
      <ConfirmDialog
        open={deleteHolidayTarget !== null}
        onClose={() => setDeleteHolidayTarget(null)}
        onConfirm={() => void handleDeleteHoliday()}
        title="Delete Tenant Holiday?"
        message={
          deleteHolidayTarget
            ? `Remove "${deleteHolidayTarget.name}" (${deleteHolidayTarget.date}) from the tenant holiday calendar?`
            : ''
        }
        confirmLabel="Delete Holiday"
        tone="danger"
      />
    </div>
  );
}
