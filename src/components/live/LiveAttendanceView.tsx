import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  CloudOff,
  FileEdit,
  History,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import {
  ATTENDANCE_TIMEZONE,
  AttendanceCorrectionDoc,
  AttendanceCorrectionStatus,
  AttendanceRecordDoc,
  AttendanceStatus,
  CORRECTABLE_TARGET_STATUSES,
  CorrectableAttendanceStatus,
  EmployeeMetaSummary,
  LiveAttendanceBackendError,
  VALID_ATTENDANCE_STATUSES,
  callAttendanceCheckIn,
  callAttendanceCheckOut,
  callListAttendanceCorrections,
  callListAttendanceRecords,
  callRequestAttendanceCorrection,
  callReviewAttendanceCorrection,
  classifyAttendanceCallableError,
  filterAndSortLiveAttendance,
  formatMinutesAsHours,
  formatUtcIsoToIstTime,
  generateClientIdempotencyKey,
  resolveLiveAttendanceScope,
} from '../../services/attendanceService';
import { callListEmployees } from '../../services/employeeMasterService';
import { ROLE_LABELS, UserProfile } from '../../services/userProfileService';
import { formatIsoDateDisplay, todayDisplayIst, todayIsoIst } from '../../utils/istDate';
import {
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  SegmentedControl,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
} from '../ui';

interface LiveAttendanceViewProps {
  userProfile: UserProfile;
}

type AttendanceTab = 'register' | 'corrections';

function attendanceStatusBadge(status: AttendanceStatus): {
  tone: 'ok' | 'warn' | 'danger' | 'accent' | 'muted';
  label: string;
} {
  switch (status) {
    case 'PRESENT':
      return { tone: 'ok', label: 'Present' };
    case 'LATE':
      return { tone: 'warn', label: 'Late' };
    case 'HALF_DAY':
      return { tone: 'accent', label: 'Half Day' };
    case 'ON_LEAVE':
      return { tone: 'accent', label: 'On Leave' };
    case 'HOLIDAY':
      return { tone: 'muted', label: 'Holiday' };
    case 'WEEK_OFF':
      return { tone: 'muted', label: 'Week Off' };
    case 'PENDING_CORRECTION':
      return { tone: 'warn', label: 'Pending Correction' };
    case 'ABSENT':
    default:
      return { tone: 'danger', label: 'Absent' };
  }
}

function correctionStatusBadge(status: AttendanceCorrectionStatus): {
  tone: 'ok' | 'warn' | 'danger';
  label: string;
} {
  if (status === 'APPROVED') return { tone: 'ok', label: 'Approved' };
  if (status === 'REJECTED') return { tone: 'danger', label: 'Rejected' };
  return { tone: 'warn', label: 'Pending Review' };
}

function checkInStateLabel(state: AttendanceRecordDoc['checkInState']): string {
  if (state === 'CHECKED_IN') return 'Checked In (Active)';
  if (state === 'CHECKED_OUT') return 'Checked Out';
  return 'Not Checked In';
}

export function LiveAttendanceView({ userProfile }: LiveAttendanceViewProps) {
  const rbac = useRbac();
  const scope = useMemo(() => resolveLiveAttendanceScope(rbac.principal), [rbac.principal]);

  const canCheckIn = rbac.can('attendance.check_in', {
    tenantId: userProfile.tenantId,
    targetUid: userProfile.uid,
    targetEmployeeId: userProfile.employeeId,
  });
  const canCheckOut = rbac.can('attendance.check_out', {
    tenantId: userProfile.tenantId,
    targetUid: userProfile.uid,
    targetEmployeeId: userProfile.employeeId,
  });
  const canRequestCorrection = rbac.can('attendance.request_regularization', {
    tenantId: userProfile.tenantId,
    targetUid: userProfile.uid,
    targetEmployeeId: userProfile.employeeId,
  });
  const canReviewCorrections = rbac.can('attendance.review_regularization', {
    tenantId: userProfile.tenantId,
  });

  const [activeTab, setActiveTab] = useState<AttendanceTab>('register');
  const [records, setRecords] = useState<AttendanceRecordDoc[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [serverWorkDate, setServerWorkDate] = useState<string>(todayIsoIst());
  const [teamHierarchyReady, setTeamHierarchyReady] = useState<boolean>(true);
  const [corrections, setCorrections] = useState<AttendanceCorrectionDoc[]>([]);
  const [correctionsNextCursor, setCorrectionsNextCursor] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadingMoreCorrections, setLoadingMoreCorrections] = useState<boolean>(false);
  const [backendError, setBackendError] = useState<LiveAttendanceBackendError | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'ok' | 'danger';
    message: string;
  } | null>(null);
  const [punchBusy, setPunchBusy] = useState<'in' | 'out' | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | 'ALL'>('ALL');
  const [employeeFilter, setEmployeeFilter] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [employeeMetaMap, setEmployeeMetaMap] = useState<ReadonlyMap<string, EmployeeMetaSummary>>(
    () => new Map()
  );
  const [correctionFilter, setCorrectionFilter] = useState<AttendanceCorrectionStatus | 'ALL'>(
    'ALL'
  );

  // Request correction modal state
  const [corrOpen, setCorrOpen] = useState(false);
  const [corrWorkDate, setCorrWorkDate] = useState<string>(todayIsoIst());
  const [corrInTime, setCorrInTime] = useState<string>('09:30');
  const [corrOutTime, setCorrOutTime] = useState<string>('18:30');
  const [corrStatus, setCorrStatus] = useState<CorrectableAttendanceStatus>('PRESENT');
  const [corrReason, setCorrReason] = useState<string>('');
  const [corrErr, setCorrErr] = useState<string>('');
  const [corrBusy, setCorrBusy] = useState<boolean>(false);

  // Review correction modal state
  const [reviewTarget, setReviewTarget] = useState<AttendanceCorrectionDoc | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [reviewReason, setReviewReason] = useState<string>('');
  const [reviewErr, setReviewErr] = useState<string>('');
  const [reviewBusy, setReviewBusy] = useState<boolean>(false);

  // Detail drawer for audit traceability
  const [selectedCorrection, setSelectedCorrection] = useState<AttendanceCorrectionDoc | null>(
    null
  );

  // Preserve per-attempt idempotency keys for safe retries
  const pendingCheckInKeyRef = useRef<string | null>(null);
  const pendingCheckOutKeyRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    if (scope === 'none' || !rbac.principal) {
      setRecords([]);
      setNextCursor(null);
      setCorrections([]);
      setCorrectionsNextCursor(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setBackendError(null);
    try {
      const [attRes, corrRes] = await Promise.all([
        callListAttendanceRecords({
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          status: statusFilter,
          employeeId: scope !== 'self' && employeeFilter.trim() ? employeeFilter.trim() : undefined,
          pageSize: 30,
        }),
        callListAttendanceCorrections({
          status: correctionFilter,
          employeeId: scope !== 'self' && employeeFilter.trim() ? employeeFilter.trim() : undefined,
          pageSize: 30,
        }),
      ]);
      setRecords(attRes.records);
      setNextCursor(attRes.nextCursor);
      setServerWorkDate(attRes.serverWorkDate);
      setTeamHierarchyReady(attRes.teamHierarchyReady);
      setCorrections(corrRes.corrections);
      setCorrectionsNextCursor(corrRes.nextCursor);
      setBackendError(null);
    } catch (err) {
      setRecords([]);
      setNextCursor(null);
      setCorrections([]);
      setCorrectionsNextCursor(null);
      setBackendError(classifyAttendanceCallableError(err, 'listAttendanceRecords'));
    } finally {
      setLoading(false);
    }
  }, [scope, rbac.principal, fromDate, toDate, statusFilter, employeeFilter, correctionFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (scope === 'self' || scope === 'none') {
      setEmployeeMetaMap(new Map());
      return;
    }
    let cancelled = false;
    void callListEmployees({ pageSize: 100 })
      .then((res) => {
        if (cancelled) return;
        const nextMap = new Map<string, EmployeeMetaSummary>();
        for (const emp of res.employees) {
          nextMap.set(emp.employeeId, {
            displayName: emp.displayName,
            department: emp.department,
          });
        }
        setEmployeeMetaMap(nextMap);
      })
      .catch(() => {
        // Best-effort enrichment only; attendance register remains authoritative by employeeId
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  const availableDepartments = useMemo(
    () =>
      Array.from(
        new Set(Array.from(employeeMetaMap.values()).map((m) => m.department).filter(Boolean))
      ).sort(),
    [employeeMetaMap]
  );

  const displayedRecords = useMemo(
    () =>
      filterAndSortLiveAttendance(records, employeeMetaMap, {
        department: departmentFilter,
      }),
    [records, employeeMetaMap, departmentFilter]
  );

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore || backendError?.unavailable) return;
    setLoadingMore(true);
    try {
      const res = await callListAttendanceRecords({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        status: statusFilter,
        employeeId: scope !== 'self' && employeeFilter.trim() ? employeeFilter.trim() : undefined,
        pageSize: 30,
        cursor: nextCursor,
      });
      setRecords((prev) => {
        const seen = new Set(prev.map((r) => r.attendanceId));
        return [...prev, ...res.records.filter((r) => !seen.has(r.attendanceId))];
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'listAttendanceRecords');
      setActionBanner({ tone: 'danger', message: classified.message });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleLoadMoreCorrections = async () => {
    if (!correctionsNextCursor || loadingMoreCorrections || backendError?.unavailable) return;
    setLoadingMoreCorrections(true);
    try {
      const res = await callListAttendanceCorrections({
        status: correctionFilter,
        employeeId: scope !== 'self' && employeeFilter.trim() ? employeeFilter.trim() : undefined,
        pageSize: 30,
        cursor: correctionsNextCursor,
      });
      setCorrections((prev) => {
        const seen = new Set(prev.map((c) => c.correctionId));
        return [...prev, ...res.corrections.filter((c) => !seen.has(c.correctionId))];
      });
      setCorrectionsNextCursor(res.nextCursor);
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'listAttendanceCorrections');
      setActionBanner({ tone: 'danger', message: classified.message });
    } finally {
      setLoadingMoreCorrections(false);
    }
  };

  const ownTodayRecord = useMemo(
    () =>
      records.find(
        (r) =>
          r.employeeId === userProfile.employeeId &&
          r.tenantId === userProfile.tenantId &&
          r.workDate === serverWorkDate
      ) ?? null,
    [records, userProfile.employeeId, userProfile.tenantId, serverWorkDate]
  );

  const handleCheckIn = async () => {
    if (!canCheckIn || punchBusy || backendError?.unavailable) return;
    setPunchBusy('in');
    setActionBanner(null);
    const key =
      pendingCheckInKeyRef.current ?? generateClientIdempotencyKey('ci', serverWorkDate);
    pendingCheckInKeyRef.current = key;
    try {
      const res = await callAttendanceCheckIn({
        expectedWorkDate: serverWorkDate,
        idempotencyKey: key,
      });
      pendingCheckInKeyRef.current = null;
      setActionBanner({
        tone: 'ok',
        message: res.idempotentReplay
          ? `Check-in for ${formatIsoDateDisplay(res.record.workDate)} was already recorded at ${formatUtcIsoToIstTime(res.record.checkInAt) ?? '—'} IST.`
          : `Checked in for ${formatIsoDateDisplay(res.record.workDate)} at ${formatUtcIsoToIstTime(res.record.checkInAt) ?? '—'} IST (${res.record.attendanceStatus}).`,
      });
      await loadData();
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'attendanceCheckIn');
      if (classified.unavailable) {
        setBackendError(classified);
      } else {
        // Clear key on deterministic rejection (e.g., already-exists); retain on transient error
        if (classified.code !== 'functions/internal') {
          pendingCheckInKeyRef.current = null;
        }
        setActionBanner({ tone: 'danger', message: classified.message });
      }
    } finally {
      setPunchBusy(null);
    }
  };

  const handleCheckOut = async () => {
    if (!canCheckOut || punchBusy || backendError?.unavailable) return;
    setPunchBusy('out');
    setActionBanner(null);
    const key =
      pendingCheckOutKeyRef.current ?? generateClientIdempotencyKey('co', serverWorkDate);
    pendingCheckOutKeyRef.current = key;
    try {
      const res = await callAttendanceCheckOut({
        workDate: serverWorkDate,
        idempotencyKey: key,
      });
      pendingCheckOutKeyRef.current = null;
      setActionBanner({
        tone: 'ok',
        message: res.idempotentReplay
          ? `Check-out for ${formatIsoDateDisplay(res.record.workDate)} was already recorded at ${formatUtcIsoToIstTime(res.record.checkOutAt) ?? '—'} IST.`
          : `Checked out at ${formatUtcIsoToIstTime(res.record.checkOutAt) ?? '—'} IST · Total worked ${formatMinutesAsHours(res.record.workedMinutes)}.`,
      });
      await loadData();
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'attendanceCheckOut');
      if (classified.unavailable) {
        setBackendError(classified);
      } else {
        if (classified.code !== 'functions/internal') {
          pendingCheckOutKeyRef.current = null;
        }
        setActionBanner({ tone: 'danger', message: classified.message });
      }
    } finally {
      setPunchBusy(null);
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRequestCorrection || corrBusy || backendError?.unavailable) return;
    setCorrErr('');

    if (!corrWorkDate) {
      setCorrErr('Select a valid IST business date.');
      return;
    }
    if (corrWorkDate > serverWorkDate) {
      setCorrErr('Corrections cannot be requested for a future IST date.');
      return;
    }
    if (corrReason.trim().length < 5) {
      setCorrErr('Please provide a clear reason (at least 5 characters).');
      return;
    }

    setCorrBusy(true);
    try {
      await callRequestAttendanceCorrection({
        workDate: corrWorkDate,
        requestedCheckInTimeIst: corrInTime,
        requestedCheckOutTimeIst: corrOutTime,
        requestedStatus: corrStatus,
        reason: corrReason.trim(),
      });
      setCorrOpen(false);
      setCorrReason('');
      setActionBanner({
        tone: 'ok',
        message: `Attendance correction request submitted for ${formatIsoDateDisplay(corrWorkDate)}. Original punch values remain preserved until reviewed.`,
      });
      setActiveTab('corrections');
      await loadData();
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'requestAttendanceCorrection');
      setCorrErr(classified.message);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || reviewBusy || backendError?.unavailable) return;
    setReviewErr('');

    if (reviewDecision === 'REJECTED' && reviewReason.trim().length < 3) {
      setReviewErr('Provide a rejection reason (at least 3 characters).');
      return;
    }

    setReviewBusy(true);
    try {
      await callReviewAttendanceCorrection({
        correctionId: reviewTarget.correctionId,
        decision: reviewDecision,
        reviewReason: reviewReason.trim(),
      });
      setReviewTarget(null);
      setReviewReason('');
      setActionBanner({
        tone: 'ok',
        message:
          reviewDecision === 'APPROVED'
            ? `Correction approved and applied with immutable before/after audit history.`
            : `Correction rejected. Original attendance record values remain unchanged.`,
      });
      await loadData();
    } catch (err) {
      const classified = classifyAttendanceCallableError(err, 'reviewAttendanceCorrection');
      setReviewErr(classified.message);
    } finally {
      setReviewBusy(false);
    }
  };

  if (scope === 'none') {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Time & Attendance · Live Firebase Session"
          title="Attendance Access Restricted"
        />
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-6 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-[16px] font-medium text-[#14161c] m-0">
              Permission Required — Attendance Module
            </h2>
            <p className="text-[13.5px] text-[#4b5563] m-0">
              Your active account ({ROLE_LABELS[userProfile.role]}) in tenant{' '}
              <code>{userProfile.tenantId}</code> is not authorized to access Attendance.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const pendingCorrectionsCount = corrections.filter((c) => c.status === 'PENDING').length;
  const presentCount = records.filter((r) => r.attendanceStatus === 'PRESENT').length;
  const lateCount = records.filter((r) => r.attendanceStatus === 'LATE').length;
  const halfOrAbsentCount = records.filter(
    (r) => r.attendanceStatus === 'HALF_DAY' || r.attendanceStatus === 'ABSENT'
  ).length;

  const isUnavailable = Boolean(backendError?.unavailable);
  const canSubmitCheckInNow =
    !isUnavailable &&
    canCheckIn &&
    !punchBusy &&
    (!ownTodayRecord || ownTodayRecord.checkInState === 'NOT_CHECKED_IN');
  const canSubmitCheckOutNow =
    !isUnavailable &&
    canCheckOut &&
    !punchBusy &&
    ownTodayRecord?.checkInState === 'CHECKED_IN';

  const scopeTitle =
    scope === 'organization'
      ? 'Tenant Attendance Register'
      : scope === 'team'
        ? 'Team Attendance Register'
        : 'My Attendance & History';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Live Attendance Foundation · ${todayDisplayIst()} (${ATTENDANCE_TIMEZONE})`}
        title={scopeTitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="h-[40px] px-3.5 border border-[#e6e7ea] hover:border-[#14161c] text-[13.5px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            {canRequestCorrection && (
              <button
                type="button"
                disabled={isUnavailable}
                onClick={() => {
                  setCorrWorkDate(serverWorkDate);
                  setCorrErr('');
                  setCorrOpen(true);
                }}
                className="h-[40px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[13.5px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <FileEdit className="w-4 h-4 text-[#2b8bf2]" />
                <span>Request Correction</span>
              </button>
            )}
          </div>
        }
      />

      {/* Action feedback banner */}
      {actionBanner && (
        <div
          role={actionBanner.tone === 'danger' ? 'alert' : 'status'}
          className={`border px-4 py-3 flex items-center justify-between gap-3 text-[13.5px] ${
            actionBanner.tone === 'ok'
              ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
              : 'border-[#f5c2c7] bg-[#fff5f5] text-[#b91c1c]'
          }`}
        >
          <span>{actionBanner.message}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setActionBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Honest Live Backend Pending / Unavailable Readiness State */}
      {isUnavailable && backendError && (
        <div
          role="alert"
          className="border border-[#f5d08a] bg-[#fffbeb] p-6 space-y-3"
        >
          <div className="flex items-start gap-3">
            <CloudOff className="w-5 h-5 text-[#b45309] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                Live Attendance Backend Pending Deployment
              </h2>
              <p className="text-[13.5px] text-[#4b5563] m-0 max-w-[74ch] leading-relaxed">
                {backendError.message} Direct client writes to <code>/attendance</code> and{' '}
                <code>/attendanceCorrections</code> remain strictly denied by Firestore rules.
                Check-in, check-out, and correction actions are disabled until the Attendance Cloud
                Functions are deployed.
              </p>
            </div>
          </div>
          <div className="pt-2 border-t border-[#f5d08a]/60 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-[#6b7280]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#b45309]" />
              <span>Zero Demo Preview records loaded</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#b45309]" />
              <span>Tenant: {userProfile.tenantId} · Employee ID: {userProfile.employeeId}</span>
            </span>
          </div>
        </div>
      )}

      {/* Non-unavailable backend error (e.g., permission-denied or transient error) */}
      {backendError && !backendError.unavailable && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-5 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
            <div>
              <div className="text-[14.5px] font-medium text-[#14161c]">
                Unable to load Live Attendance data
              </div>
              <div className="text-[13px] text-[#4b5563] mt-0.5">{backendError.message}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-[34px] px-3 border border-[#e6e7ea] bg-white hover:border-[#14161c] text-[13px] font-medium text-[#14161c] cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Manager team hierarchy transparency banner */}
      {scope === 'team' && !loading && !isUnavailable && !teamHierarchyReady && (
        <div className="border border-[#cce2fc] bg-[#f2f7fe] px-4 py-3 text-[13px] text-[#374151] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
          <span>
            <strong>Team Reporting Scope Active:</strong> No server-verified reporting-team records
            are populated in <code>/employees</code> for tenant <code>{userProfile.tenantId}</code>{' '}
            yet. Showing strictly your own attendance records (managers are never granted
            tenant-wide access without verified reporting links).
          </span>
        </div>
      )}

      {/* Today's Self-Service Punch Card (All Authenticated Active Roles) */}
      <div className="border border-[#e6e7ea] bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
              My Today&apos;s Session · {formatIsoDateDisplay(serverWorkDate)} (IST) · Employee{' '}
              <code>{userProfile.employeeId}</code>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-[18px] font-medium text-[#14161c]">
                {isUnavailable
                  ? 'Backend Unavailable'
                  : ownTodayRecord
                    ? checkInStateLabel(ownTodayRecord.checkInState)
                    : 'Not Checked In Yet'}
              </div>
              {!isUnavailable && ownTodayRecord && (
                <StatusLabel tone={attendanceStatusBadge(ownTodayRecord.attendanceStatus).tone}>
                  {attendanceStatusBadge(ownTodayRecord.attendanceStatus).label}
                </StatusLabel>
              )}
              {!isUnavailable && ownTodayRecord?.latestCorrectionStatus && (
                <StatusLabel
                  tone={correctionStatusBadge(ownTodayRecord.latestCorrectionStatus).tone}
                >
                  Correction: {correctionStatusBadge(ownTodayRecord.latestCorrectionStatus).label}
                </StatusLabel>
              )}
            </div>
            <div className="text-[13px] text-[#7b7f8a] tabular-nums">
              {isUnavailable
                ? 'Awaiting deployment of attendanceCheckIn / attendanceCheckOut Cloud Functions.'
                : ownTodayRecord
                  ? `Check-In: ${formatUtcIsoToIstTime(ownTodayRecord.checkInAt) ?? '—'} IST · Check-Out: ${formatUtcIsoToIstTime(ownTodayRecord.checkOutAt) ?? 'Open'} · Worked: ${formatMinutesAsHours(ownTodayRecord.workedMinutes)}`
                  : 'Server timestamps in IST (Asia/Kolkata) are recorded atomically when you check in.'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <motion.button
              type="button"
              whileTap={canSubmitCheckInNow ? { scale: 0.985 } : undefined}
              disabled={!canSubmitCheckInNow}
              onClick={() => void handleCheckIn()}
              className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {punchBusy === 'in' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>Check In</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={canSubmitCheckOutNow ? { scale: 0.985 } : undefined}
              disabled={!canSubmitCheckOutNow}
              onClick={() => void handleCheckOut()}
              className="h-[42px] px-5 border border-[#14161c] bg-[#14161c] hover:bg-[#272b35] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
            >
              {punchBusy === 'out' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4" />
              )}
              <span>Check Out</span>
            </motion.button>
          </div>
        </div>
      </div>

      {/* Real Scoped KPI Strip (Only populated from actual server records — never fabricated) */}
      {!isUnavailable && (
        <KpiStrip
          compact
          items={[
            {
              id: 'loaded',
              label: 'Loaded Records',
              value: loading ? '—' : records.length,
              sub: `Scope: ${scope.toUpperCase()}`,
            },
            {
              id: 'present',
              label: 'Present',
              value: loading ? '—' : presentCount,
              valueTone: 'ok',
            },
            {
              id: 'late',
              label: 'Late',
              value: loading ? '—' : lateCount,
              valueTone: 'warn',
            },
            {
              id: 'pending-corr',
              label: canReviewCorrections ? 'Pending Corrections' : 'Half Day / Absent',
              value: loading ? '—' : canReviewCorrections ? pendingCorrectionsCount : halfOrAbsentCount,
              valueTone: canReviewCorrections && pendingCorrectionsCount > 0 ? 'warn' : 'ink',
            },
          ]}
        />
      )}

      {/* Navigation Tabs: Register vs Correction Queue & Audit History */}
      <div className="flex flex-wrap border-b border-[#e6e7ea] gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
            activeTab === 'register'
              ? 'border-[#2b8bf2] text-[#14161c]'
              : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Attendance Register</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('corrections')}
          className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
            activeTab === 'corrections'
              ? 'border-[#2b8bf2] text-[#14161c]'
              : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
          }`}
        >
          <History className="w-4 h-4" />
          <span>
            {canReviewCorrections ? 'Correction Review Queue' : 'My Correction Requests'}
            {pendingCorrectionsCount > 0 ? ` (${pendingCorrectionsCount})` : ''}
          </span>
        </button>
      </div>

      {/* TAB 1: SCOPED ATTENDANCE REGISTER */}
      {activeTab === 'register' && (
        <motion.div
          key="register-tab"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          className="space-y-4"
        >
          {/* Server-Side Filter Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center border border-[#e6e7ea] h-[38px] px-2.5 bg-white gap-2 text-[13px]">
              <Calendar className="w-3.5 h-3.5 text-[#2b8bf2] shrink-0" />
              <label htmlFor="att-from" className="text-[#7b7f8a] text-[12px]">
                From
              </label>
              <input
                id="att-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="text-[13px] text-[#14161c] bg-transparent focus:outline-none tabular-nums"
              />
            </div>

            <div className="inline-flex items-center border border-[#e6e7ea] h-[38px] px-2.5 bg-white gap-2 text-[13px]">
              <label htmlFor="att-to" className="text-[#7b7f8a] text-[12px]">
                To
              </label>
              <input
                id="att-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="text-[13px] text-[#14161c] bg-transparent focus:outline-none tabular-nums"
              />
            </div>

            <select
              aria-label="Filter by attendance status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as AttendanceStatus | 'ALL')}
              className="h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Statuses</option>
              {VALID_ATTENDANCE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {attendanceStatusBadge(st).label}
                </option>
              ))}
            </select>

            {scope !== 'self' && (
              <input
                type="text"
                aria-label="Filter by Employee ID"
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                placeholder="Filter by Employee ID..."
                className="h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none w-[200px]"
              />
            )}

            {scope !== 'self' && availableDepartments.length > 0 && (
              <select
                aria-label="Filter by department"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Departments</option>
                {availableDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}

            {(fromDate || toDate || statusFilter !== 'ALL' || employeeFilter || departmentFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setStatusFilter('ALL');
                  setEmployeeFilter('');
                  setDepartmentFilter('ALL');
                }}
                className="h-[38px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] text-[#4b5563] cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>

          {loading ? (
            <SkeletonKpiStrip count={4} />
          ) : displayedRecords.length === 0 ? (
            <EmptyState
              message={
                isUnavailable
                  ? 'Live Attendance backend functions are not deployed yet. No records are displayed.'
                  : 'No Live attendance records found for the active filters.'
              }
            />
          ) : (
            <>
              {/* Mobile Stacked Cards */}
              <div className="md:hidden border border-[#e6e7ea] bg-white divide-y divide-[#e6e7ea]">
                {displayedRecords.map((rec) => {
                  const badge = attendanceStatusBadge(rec.attendanceStatus);
                  const empMeta = employeeMetaMap.get(rec.employeeId);
                  return (
                    <div key={rec.attendanceId} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-medium text-[#14161c] tabular-nums">
                            {formatIsoDateDisplay(rec.workDate)}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                            {empMeta ? `${empMeta.displayName} (${rec.employeeId}) · ${empMeta.department}` : `Employee: ${rec.employeeId}`} · {checkInStateLabel(rec.checkInState)}
                          </div>
                        </div>
                        <StatusLabel tone={badge.tone}>{badge.label}</StatusLabel>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#e6e7ea] text-[12.5px] tabular-nums">
                        <div>
                          <div className="text-[11px] text-[#7b7f8a]">Check-In</div>
                          <div className="font-medium text-[#14161c]">
                            {formatUtcIsoToIstTime(rec.checkInAt)
                              ? `${formatUtcIsoToIstTime(rec.checkInAt)} IST`
                              : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#7b7f8a]">Check-Out</div>
                          <div className="text-[#14161c]">
                            {formatUtcIsoToIstTime(rec.checkOutAt)
                              ? `${formatUtcIsoToIstTime(rec.checkOutAt)} IST`
                              : rec.checkInState === 'CHECKED_IN'
                                ? 'Open'
                                : '—'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-[#7b7f8a]">Worked</div>
                          <div className="font-medium text-[#14161c]">
                            {formatMinutesAsHours(rec.workedMinutes)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Register Table */}
              <div className="hidden md:block border border-[#e6e7ea] bg-white overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[820px]">
                  <thead>
                    <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                      <th className="py-3 px-4">Work Date (IST)</th>
                      <th className="py-3 px-4">Employee ID</th>
                      <th className="py-3 px-4">Check-In (IST)</th>
                      <th className="py-3 px-4">Check-Out (IST)</th>
                      <th className="py-3 px-4 text-right">Worked</th>
                      <th className="py-3 px-4">Punch State</th>
                      <th className="py-3 px-4">Attendance Status</th>
                      <th className="py-3 px-4">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                    {displayedRecords.map((rec) => {
                      const badge = attendanceStatusBadge(rec.attendanceStatus);
                      const empMeta = employeeMetaMap.get(rec.employeeId);
                      return (
                        <tr key={rec.attendanceId} className="hover:bg-[#fafbfc]">
                          <td className="py-3 px-4 font-medium text-[#14161c] tabular-nums whitespace-nowrap">
                            {formatIsoDateDisplay(rec.workDate)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-[#14161c]">
                            {empMeta ? (
                              <div>
                                <div className="font-medium text-[#14161c]">{empMeta.displayName}</div>
                                <div className="text-[11.5px] text-[#7b7f8a]">
                                  <code>{rec.employeeId}</code> · {empMeta.department}
                                </div>
                              </div>
                            ) : (
                              <code>{rec.employeeId}</code>
                            )}
                          </td>
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                            {formatUtcIsoToIstTime(rec.checkInAt)
                              ? `${formatUtcIsoToIstTime(rec.checkInAt)} IST`
                              : '—'}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-[#7b7f8a] whitespace-nowrap">
                            {formatUtcIsoToIstTime(rec.checkOutAt)
                              ? `${formatUtcIsoToIstTime(rec.checkOutAt)} IST`
                              : rec.checkInState === 'CHECKED_IN'
                                ? 'Open'
                                : '—'}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-medium">
                            {formatMinutesAsHours(rec.workedMinutes)}
                          </td>
                          <td className="py-3 px-4 text-[12.5px] text-[#4b5563]">
                            {checkInStateLabel(rec.checkInState)}
                          </td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={badge.tone}>{badge.label}</StatusLabel>
                          </td>
                          <td className="py-3 px-4 text-[12px] text-[#7b7f8a]">
                            {rec.source.replace(/_/g, ' ')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {nextCursor && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadMore()}
                    disabled={loadingMore}
                    className="h-[38px] px-4 border border-[#e6e7ea] hover:border-[#14161c] bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Load More Records</span>
                  </button>
                </div>
              )}
            </>
          )}
        </motion.div>
      )}

      {/* TAB 2: CORRECTION REVIEW QUEUE & AUDIT HISTORY */}
      {activeTab === 'corrections' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              ariaLabel="Filter correction requests by status"
              value={correctionFilter}
              onChange={setCorrectionFilter}
              options={[
                { value: 'ALL', label: 'All Requests' },
                { value: 'PENDING', label: 'Pending' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
              ]}
            />
            <span className="text-[12.5px] text-[#7b7f8a]">
              Self-approval is strictly blocked on server and UI (including Tenant Super Admin).
            </span>
          </div>

          {loading ? (
            <div className="border border-[#e6e7ea] bg-white p-10 flex items-center justify-center gap-3 text-[13.5px] text-[#7b7f8a]">
              <Loader2 className="w-4 h-4 animate-spin text-[#2b8bf2]" />
              <span>Loading attendance corrections...</span>
            </div>
          ) : corrections.length === 0 ? (
            <EmptyState message="No attendance correction requests match the active filters." />
          ) : (
            <>
              <div className="border border-[#e6e7ea] bg-white divide-y divide-[#e6e7ea]">
                {corrections.map((corr) => {
                  const badge = correctionStatusBadge(corr.status);
                  const isOwnRequest =
                    corr.requesterUid === userProfile.uid ||
                    corr.employeeId === userProfile.employeeId;
                  const canDecideThis =
                    canReviewCorrections && corr.status === 'PENDING' && !isOwnRequest && !isUnavailable;

                  return (
                    <div
                      key={corr.correctionId}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-[14.5px] font-medium text-[#14161c] tabular-nums">
                            {formatIsoDateDisplay(corr.workDate)} · Employee{' '}
                            <code>{corr.employeeId}</code>
                          </span>
                          <StatusLabel tone={badge.tone}>{badge.label}</StatusLabel>
                        </div>
                        <div className="text-[13px] text-[#4b5563] tabular-nums">
                          Requested: {formatUtcIsoToIstTime(corr.requestedCheckInAt) ?? '—'}–
                          {formatUtcIsoToIstTime(corr.requestedCheckOutAt) ?? '—'} IST (
                          {corr.requestedStatus}) · Original:{' '}
                          {formatUtcIsoToIstTime(corr.originalSnapshot.checkInAt) ?? '—'}–
                          {formatUtcIsoToIstTime(corr.originalSnapshot.checkOutAt) ?? '—'} (
                          {corr.originalSnapshot.attendanceStatus})
                        </div>
                        <div className="text-[12.5px] text-[#7b7f8a]">{corr.reason}</div>
                        {corr.reviewedByUid && (
                          <div className="text-[12px] text-[#7b7f8a]">
                            Decided by <code>{corr.reviewedByUid}</code> ({corr.reviewedByRole}) ·{' '}
                            {corr.reviewReason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedCorrection(corr)}
                          className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] font-medium text-[#14161c] cursor-pointer"
                        >
                          Audit Trail
                        </button>

                        {corr.status === 'PENDING' && canReviewCorrections && isOwnRequest && (
                          <span className="text-[12px] text-[#7b7f8a] px-2">
                            Self-approval prohibited
                          </span>
                        )}

                        {canDecideThis && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(corr);
                                setReviewDecision('APPROVED');
                                setReviewReason('');
                                setReviewErr('');
                              }}
                              className="h-[34px] px-3 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(corr);
                                setReviewDecision('REJECTED');
                                setReviewReason('');
                                setReviewErr('');
                              }}
                              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#dc2626] hover:text-[#dc2626] text-[#4b5563] text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {correctionsNextCursor && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadMoreCorrections()}
                    disabled={loadingMoreCorrections}
                    className="h-[38px] px-4 border border-[#e6e7ea] hover:border-[#14161c] bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer"
                  >
                    {loadingMoreCorrections && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Load More Corrections</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Request Correction Modal */}
      <ModalDialog
        open={corrOpen}
        onClose={() => setCorrOpen(false)}
        title="Request Attendance Correction"
        subtitle="Submits a self-service correction request. Original timestamps remain preserved in an immutable audit snapshot."
        maxWidthClass="max-w-[460px]"
      >
        <form onSubmit={(e) => void handleCorrectionSubmit(e)} className="space-y-3.5" noValidate>
          <div className="p-3 bg-[#fafbfc] border border-[#e6e7ea] text-[12.5px] text-[#4b5563]">
            Employee ID: <code>{userProfile.employeeId}</code> · Tenant:{' '}
            <code>{userProfile.tenantId}</code> (derived strictly from verified profile)
          </div>

          <div>
            <label htmlFor="live-corr-date" className="block text-[12.5px] font-medium mb-1">
              Business Work Date (IST)
            </label>
            <input
              id="live-corr-date"
              type="date"
              max={serverWorkDate}
              value={corrWorkDate}
              onChange={(e) => setCorrWorkDate(e.target.value)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="live-corr-in" className="block text-[12.5px] font-medium mb-1">
                Requested Check-In (IST)
              </label>
              <input
                id="live-corr-in"
                type="time"
                value={corrInTime}
                onChange={(e) => setCorrInTime(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="live-corr-out" className="block text-[12.5px] font-medium mb-1">
                Requested Check-Out (IST)
              </label>
              <input
                id="live-corr-out"
                type="time"
                value={corrOutTime}
                onChange={(e) => setCorrOutTime(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="live-corr-status" className="block text-[12.5px] font-medium mb-1">
              Requested Attendance Status
            </label>
            <select
              id="live-corr-status"
              value={corrStatus}
              onChange={(e) => setCorrStatus(e.target.value as CorrectableAttendanceStatus)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] bg-white text-[14px] focus:border-[#2b8bf2] focus:outline-none"
            >
              {CORRECTABLE_TARGET_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {attendanceStatusBadge(st).label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="live-corr-reason" className="block text-[12.5px] font-medium mb-1">
              Reason (5–500 characters)
            </label>
            <textarea
              id="live-corr-reason"
              rows={3}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Explain missed check-in/out or timing correction..."
              className="w-full p-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>

          {corrErr && <p className="text-[13px] text-[#dc2626] m-0">{corrErr}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCorrOpen(false)}
              className="h-[40px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={corrBusy}
              className="h-[40px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {corrBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Submit Correction</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Review Decision Modal */}
      <ModalDialog
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={
          reviewDecision === 'APPROVED'
            ? 'Approve Attendance Correction'
            : 'Reject Attendance Correction'
        }
        subtitle={
          reviewTarget
            ? `Employee ${reviewTarget.employeeId} · ${formatIsoDateDisplay(reviewTarget.workDate)}`
            : undefined
        }
        maxWidthClass="max-w-[460px]"
      >
        {reviewTarget && (
          <form onSubmit={(e) => void handleReviewSubmit(e)} className="space-y-3.5" noValidate>
            <div className="p-3 border border-[#e6e7ea] bg-[#fafbfc] text-[12.5px] space-y-1 tabular-nums">
              <div>
                <strong>Original:</strong>{' '}
                {formatUtcIsoToIstTime(reviewTarget.originalSnapshot.checkInAt) ?? '—'}–
                {formatUtcIsoToIstTime(reviewTarget.originalSnapshot.checkOutAt) ?? '—'} IST (
                {reviewTarget.originalSnapshot.attendanceStatus})
              </div>
              <div>
                <strong>Requested:</strong>{' '}
                {formatUtcIsoToIstTime(reviewTarget.requestedCheckInAt) ?? '—'}–
                {formatUtcIsoToIstTime(reviewTarget.requestedCheckOutAt) ?? '—'} IST (
                {reviewTarget.requestedStatus})
              </div>
              <div>
                <strong>Requester Reason:</strong> {reviewTarget.reason}
              </div>
            </div>

            <div>
              <label htmlFor="live-review-reason" className="block text-[12.5px] font-medium mb-1">
                {reviewDecision === 'REJECTED'
                  ? 'Rejection Reason (required, 3–500 characters)'
                  : 'Review Note (optional)'}
              </label>
              <textarea
                id="live-review-reason"
                rows={3}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder={
                  reviewDecision === 'REJECTED'
                    ? 'State why the original attendance timestamps are retained...'
                    : 'Optional reviewer confirmation note...'
                }
                className="w-full p-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>

            {reviewErr && <p className="text-[13px] text-[#dc2626] m-0">{reviewErr}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="h-[40px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reviewBusy}
                className={`h-[40px] px-5 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                  reviewDecision === 'APPROVED'
                    ? 'bg-[#2b8bf2] hover:bg-[#1f78dc]'
                    : 'bg-[#dc2626] hover:bg-[#b91c1c]'
                }`}
              >
                {reviewBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {reviewDecision === 'APPROVED' ? 'Confirm Approval' : 'Confirm Rejection'}
                </span>
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Correction Before/After Audit Drawer */}
      <SlideOverDrawer
        open={Boolean(selectedCorrection)}
        onClose={() => setSelectedCorrection(null)}
        title="Attendance Correction Audit Trail"
        subtitle={
          selectedCorrection
            ? `${formatIsoDateDisplay(selectedCorrection.workDate)} · Correction ${selectedCorrection.correctionId}`
            : undefined
        }
      >
        {selectedCorrection && (
          <div className="space-y-5 text-[13.5px]">
            <div className="flex items-center justify-between border-b border-[#e6e7ea] pb-3">
              <span className="text-[#7b7f8a]">Correction Status</span>
              <StatusLabel tone={correctionStatusBadge(selectedCorrection.status).tone}>
                {correctionStatusBadge(selectedCorrection.status).label}
              </StatusLabel>
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#7b7f8a]">
                Before (Immutable Original Snapshot)
              </div>
              <div className="p-3.5 border border-[#e6e7ea] bg-[#fafbfc] space-y-1 tabular-nums">
                <div>Status: {selectedCorrection.originalSnapshot.attendanceStatus}</div>
                <div>
                  Check-In:{' '}
                  {formatUtcIsoToIstTime(selectedCorrection.originalSnapshot.checkInAt) ?? '—'} IST
                </div>
                <div>
                  Check-Out:{' '}
                  {formatUtcIsoToIstTime(selectedCorrection.originalSnapshot.checkOutAt) ?? '—'} IST
                </div>
                <div>
                  Worked: {formatMinutesAsHours(selectedCorrection.originalSnapshot.workedMinutes)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#7b7f8a]">
                Requested Correction
              </div>
              <div className="p-3.5 border border-[#e6e7ea] space-y-1 tabular-nums">
                <div>Target Status: {selectedCorrection.requestedStatus}</div>
                <div>
                  Check-In: {formatUtcIsoToIstTime(selectedCorrection.requestedCheckInAt) ?? '—'} IST
                </div>
                <div>
                  Check-Out: {formatUtcIsoToIstTime(selectedCorrection.requestedCheckOutAt) ?? '—'}{' '}
                  IST
                </div>
                <div className="pt-1 text-[#4b5563]">Reason: {selectedCorrection.reason}</div>
              </div>
            </div>

            {selectedCorrection.appliedSnapshot && (
              <div className="space-y-2">
                <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#15803d]">
                  After (Applied Approved Snapshot)
                </div>
                <div className="p-3.5 border border-[#bbf7d0] bg-[#f0fdf4] space-y-1 tabular-nums">
                  <div>Status: {selectedCorrection.appliedSnapshot.attendanceStatus}</div>
                  <div>
                    Check-In:{' '}
                    {formatUtcIsoToIstTime(selectedCorrection.appliedSnapshot.checkInAt) ?? '—'} IST
                  </div>
                  <div>
                    Check-Out:{' '}
                    {formatUtcIsoToIstTime(selectedCorrection.appliedSnapshot.checkOutAt) ?? '—'}{' '}
                    IST
                  </div>
                  <div>
                    Worked:{' '}
                    {formatMinutesAsHours(selectedCorrection.appliedSnapshot.workedMinutes)}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t border-[#e6e7ea] pt-3 text-[12.5px] text-[#4b5563]">
              <div>
                Requester UID: <code>{selectedCorrection.requesterUid}</code>
              </div>
              <div>
                Reviewer UID: <code>{selectedCorrection.reviewedByUid ?? 'Pending'}</code>
                {selectedCorrection.reviewedByRole ? ` (${selectedCorrection.reviewedByRole})` : ''}
              </div>
              {selectedCorrection.reviewReason && (
                <div>Reviewer Note: {selectedCorrection.reviewReason}</div>
              )}
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
