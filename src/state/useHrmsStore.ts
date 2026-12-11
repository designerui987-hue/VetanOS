import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApprovalStatus,
  AttendanceRecord,
  Employee,
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_PAYROLL_BY_TENANT,
  LEGAL_ENTITIES,
  LeaveRequest,
  LeaveTypeCode,
  NotificationItem,
  PERSONAS,
  PayrollRunState,
  PayrollStage,
  Persona,
  TaxRegime,
  TenantId,
} from '../data/vetanosSeed';

export type AppView = 'landing' | 'login' | 'workspace';
export type WorkspaceModule = 'dashboard' | 'people' | 'attendance' | 'leave' | 'payroll';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
}

interface PersistedData {
  employees: Employee[];
  attendance: AttendanceRecord[];
  leaveRequests: LeaveRequest[];
  notifications: NotificationItem[];
  payrollByTenant: Record<TenantId, PayrollRunState>;
}

const STORAGE_KEY = 'vetanos_halden_hrms_v1';
const SESSION_KEY = 'vetanos_halden_session_v1';
const VALID_MODULES: WorkspaceModule[] = ['dashboard', 'people', 'attendance', 'leave', 'payroll'];

function parseHashRoute(): { view: AppView; activeModule: WorkspaceModule } {
  if (typeof window === 'undefined') {
    return { view: 'landing', activeModule: 'dashboard' };
  }
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!raw || raw === 'landing') {
    return { view: 'landing', activeModule: 'dashboard' };
  }
  if (raw === 'login') {
    return { view: 'login', activeModule: 'dashboard' };
  }
  if (raw === 'workspace') {
    return { view: 'workspace', activeModule: 'dashboard' };
  }
  if (raw.startsWith('workspace/')) {
    const mod = raw.slice('workspace/'.length) as WorkspaceModule;
    if (VALID_MODULES.includes(mod)) {
      return { view: 'workspace', activeModule: mod };
    }
    return { view: 'workspace', activeModule: 'dashboard' };
  }
  return { view: 'landing', activeModule: 'dashboard' };
}

function buildHashRoute(view: AppView, activeModule: WorkspaceModule): string {
  if (view === 'landing') return '#/';
  if (view === 'login') return '#/login';
  return `#/workspace/${activeModule}`;
}

function loadSessionPersonaId(): string {
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved && PERSONAS.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // fallback to default persona
  }
  return PERSONAS[0].id;
}

function loadPersisted(): PersistedData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      if (parsed.employees && parsed.attendance && parsed.leaveRequests && parsed.payrollByTenant) {
        return {
          employees: parsed.employees,
          attendance: parsed.attendance,
          leaveRequests: parsed.leaveRequests,
          notifications: parsed.notifications ?? INITIAL_NOTIFICATIONS,
          payrollByTenant: parsed.payrollByTenant,
        };
      }
    }
  } catch {
    // fallback to seed
  }
  return {
    employees: INITIAL_EMPLOYEES,
    attendance: INITIAL_ATTENDANCE,
    leaveRequests: INITIAL_LEAVE_REQUESTS,
    notifications: INITIAL_NOTIFICATIONS,
    payrollByTenant: INITIAL_PAYROLL_BY_TENANT,
  };
}

function getIstDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
  };
}

export function todayIsoIst(): string {
  const p = getIstDateParts();
  return `${p.year}-${p.month}-${p.day}`;
}

export function todayDisplayIst(): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

function nowIstTime(): string {
  const p = getIstDateParts();
  return `${p.hour}:${p.minute}`;
}

function nowIstStamp(): string {
  const d = new Date();
  const dateStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  return `${dateStr}, ${nowIstTime()} IST`;
}

export function useHrmsStore() {
  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [data, setData] = useState<PersistedData>(() => loadPersisted());
  const [view, setViewState] = useState<AppView>(initialRoute.view);
  const [activeModule, setActiveModuleState] = useState<WorkspaceModule>(initialRoute.activeModule);
  const [personaId, setPersonaId] = useState<string>(() => loadSessionPersonaId());
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const syncHash = useCallback((nextView: AppView, nextModule: WorkspaceModule) => {
    if (typeof window === 'undefined') return;
    const targetHash = buildHashRoute(nextView, nextModule);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const setView = useCallback(
    (nextView: AppView) => {
      setViewState(nextView);
      syncHash(nextView, activeModule);
    },
    [activeModule, syncHash]
  );

  const setActiveModule = useCallback(
    (nextModule: WorkspaceModule) => {
      setActiveModuleState(nextModule);
      if (view === 'workspace') {
        syncHash('workspace', nextModule);
      }
    },
    [syncHash, view]
  );

  const openWorkspaceModule = useCallback(
    (nextModule: WorkspaceModule = 'dashboard') => {
      setActiveModuleState(nextModule);
      setViewState('workspace');
      syncHash('workspace', nextModule);
    },
    [syncHash]
  );

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      setViewState(parsed.view);
      setActiveModuleState(parsed.activeModule);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota issues
    }
  }, [data]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_KEY, personaId);
    } catch {
      // ignore storage quota issues
    }
  }, [personaId]);

  const persona: Persona = useMemo(
    () => PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0],
    [personaId]
  );

  const tenantId: TenantId = persona.tenantId;

  const tenantEntities = useMemo(
    () => LEGAL_ENTITIES.filter((e) => e.tenantId === tenantId),
    [tenantId]
  );

  // Reset entity filter if switching tenants
  useEffect(() => {
    setEntityFilter('ALL');
  }, [tenantId]);

  const pushToast = useCallback((title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const signInAs = useCallback(
    (id: string, targetModule: WorkspaceModule = 'dashboard') => {
      const next = PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
      setPersonaId(next.id);
      setActiveModuleState(targetModule);
      setViewState('workspace');
      syncHash('workspace', targetModule);
      pushToast(`Signed in as ${next.name}`, `${next.roleLabel} · ${next.tenantName}`);
    },
    [pushToast, syncHash]
  );

  // Scoped views by active tenant + optional legal entity filter
  const employees = useMemo(
    () =>
      data.employees.filter(
        (e) => e.tenantId === tenantId && (entityFilter === 'ALL' || e.entityId === entityFilter)
      ),
    [data.employees, tenantId, entityFilter]
  );

  const allTenantEmployees = useMemo(
    () => data.employees.filter((e) => e.tenantId === tenantId),
    [data.employees, tenantId]
  );

  const attendance = useMemo(
    () =>
      data.attendance.filter(
        (a) => a.tenantId === tenantId && (entityFilter === 'ALL' || a.entityId === entityFilter)
      ),
    [data.attendance, tenantId, entityFilter]
  );

  const leaveRequests = useMemo(
    () =>
      data.leaveRequests.filter(
        (l) => l.tenantId === tenantId && (entityFilter === 'ALL' || l.entityId === entityFilter)
      ),
    [data.leaveRequests, tenantId, entityFilter]
  );

  const notifications = useMemo(
    () => data.notifications.filter((n) => n.tenantId === tenantId),
    [data.notifications, tenantId]
  );

  const payrollRun = data.payrollByTenant[tenantId];

  // Role capabilities
  const canManagePeople = ['SUPER_ADMIN', 'TENANT_ADMIN', 'HR_ADMIN'].includes(persona.role);
  const canApproveLeave = ['SUPER_ADMIN', 'TENANT_ADMIN', 'HR_ADMIN', 'MANAGER'].includes(persona.role);
  const canMakePayroll = ['SUPER_ADMIN', 'TENANT_ADMIN', 'PAYROLL_ADMIN'].includes(persona.role);
  const canReviewPayroll = ['SUPER_ADMIN', 'TENANT_ADMIN', 'PAYROLL_REVIEWER'].includes(persona.role);
  const isEmployeeSelfService = persona.role === 'EMPLOYEE';

  const addEmployee = useCallback(
    (input: {
      name: string;
      email: string;
      department: Employee['department'];
      designation: string;
      entityId: string;
      managerId: string | null;
      annualCtc: number;
      taxRegime: TaxRegime;
      shift: Employee['shift'];
    }) => {
      const entity = LEGAL_ENTITIES.find((e) => e.id === input.entityId) ?? tenantEntities[0];
      const prefix = entity.code.split('-')[0];
      const seq = String(data.employees.length + 12).padStart(3, '0');
      const newEmp: Employee = {
        id: `emp-${Date.now()}`,
        tenantId,
        entityId: entity.id,
        code: `${prefix}-${seq}`,
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        department: input.department,
        designation: input.designation.trim(),
        managerId: input.managerId,
        location: `${entity.city}, ${entity.ptState === 'Karnataka' ? 'KA' : entity.ptState === 'Telangana' ? 'TG' : 'MH'}`,
        joinDate: todayIsoIst(),
        annualCtc: input.annualCtc,
        taxRegime: input.taxRegime,
        pan: `AVKPM${Math.floor(1000 + Math.random() * 8999)}R`,
        uan: `1019${Math.floor(10000000 + Math.random() * 89999999)}`,
        bankLast4: String(Math.floor(1000 + Math.random() * 8999)),
        status: 'ACTIVE',
        shift: input.shift,
        leaveBalance: { PL: 12, CL: 6, SL: 6, CO: 0 },
        avatarIndex: (data.employees.length % 4) as 0 | 1 | 2 | 3,
      };

      const newAtt: AttendanceRecord = {
        id: `att-${Date.now()}`,
        tenantId,
        entityId: entity.id,
        employeeId: newEmp.id,
        date: todayIsoIst(),
        checkIn: nowIstTime(),
        checkOut: null,
        workedHours: 0.5,
        shift: newEmp.shift,
        status: 'PRESENT',
      };

      const newNotif: NotificationItem = {
        id: `ntf-${Date.now()}`,
        tenantId,
        title: `New Employee Onboarded: ${newEmp.name}`,
        detail: `${newEmp.designation} added to ${entity.code} (${newEmp.department}).`,
        timestamp: 'Just now',
        read: false,
        module: 'people',
      };

      setData((prev) => ({
        ...prev,
        employees: [newEmp, ...prev.employees],
        attendance: [newAtt, ...prev.attendance],
        notifications: [newNotif, ...prev.notifications],
      }));
      pushToast(`${newEmp.name} added to directory`, `${newEmp.code} · ${entity.code}`);
    },
    [data.employees.length, tenantEntities, tenantId, pushToast]
  );

  const toggleEmployeeTaxRegime = useCallback(
    (employeeId: string) => {
      setData((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === employeeId ? { ...e, taxRegime: e.taxRegime === 'NEW' ? 'OLD' : 'NEW' } : e
        ),
      }));
      pushToast('Tax regime updated', 'Monthly TDS recalculated live.');
    },
    [pushToast]
  );

  const clockToggleSelf = useCallback(() => {
    const targetEmpId = persona.employeeId ?? allTenantEmployees[0]?.id;
    if (!targetEmpId) return;
    const emp = data.employees.find((e) => e.id === targetEmpId);
    if (!emp) return;

    const existing = data.attendance.find((a) => a.employeeId === targetEmpId);
    const current = nowIstTime();

    if (!existing) {
      const created: AttendanceRecord = {
        id: `att-${Date.now()}`,
        tenantId,
        entityId: emp.entityId,
        employeeId: emp.id,
        date: todayIsoIst(),
        checkIn: current,
        checkOut: null,
        workedHours: 0.1,
        shift: emp.shift,
        status: 'PRESENT',
      };
      setData((prev) => ({ ...prev, attendance: [created, ...prev.attendance] }));
      pushToast('Clocked in', `${emp.name} checked in at ${current} IST`);
      return;
    }

    if (!existing.checkIn) {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existing.id ? { ...a, checkIn: current, status: 'PRESENT', workedHours: 0.2 } : a
        ),
      }));
      pushToast('Clocked in', `Recorded at ${current} IST`);
    } else if (!existing.checkOut) {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existing.id
            ? { ...a, checkOut: current, workedHours: Math.max(a.workedHours, 8.2) }
            : a
        ),
      }));
      pushToast('Clocked out', `Shift logged through ${current} IST`);
    } else {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existing.id ? { ...a, checkOut: null } : a
        ),
      }));
      pushToast('Shift resumed', 'Active check-in reopened for today.');
    }
  }, [allTenantEmployees, data.attendance, data.employees, persona.employeeId, pushToast, tenantId]);

  const submitRegularization = useCallback(
    (input: { employeeId: string; requestedCheckIn: string; requestedCheckOut: string; reason: string }) => {
      const emp = data.employees.find((e) => e.id === input.employeeId);
      if (!emp) return;
      setData((prev) => {
        const exists = prev.attendance.some((a) => a.employeeId === input.employeeId);
        const updatedAtt = exists
          ? prev.attendance.map((a) =>
              a.employeeId === input.employeeId
                ? {
                    ...a,
                    regularization: {
                      reason: input.reason.trim(),
                      requestedCheckIn: input.requestedCheckIn,
                      requestedCheckOut: input.requestedCheckOut,
                      status: 'PENDING' as ApprovalStatus,
                    },
                  }
                : a
            )
          : [
              {
                id: `att-${Date.now()}`,
                tenantId,
                entityId: emp.entityId,
                employeeId: emp.id,
                date: todayIsoIst(),
                checkIn: null,
                checkOut: null,
                workedHours: 0,
                shift: emp.shift,
                status: 'ABSENT' as const,
                regularization: {
                  reason: input.reason.trim(),
                  requestedCheckIn: input.requestedCheckIn,
                  requestedCheckOut: input.requestedCheckOut,
                  status: 'PENDING' as ApprovalStatus,
                },
              },
              ...prev.attendance,
            ];

        return {
          ...prev,
          attendance: updatedAtt,
          notifications: [
            {
              id: `ntf-${Date.now()}`,
              tenantId,
              title: 'Attendance Regularization Requested',
              detail: `${emp.name} requested ${input.requestedCheckIn}–${input.requestedCheckOut}.`,
              timestamp: 'Just now',
              read: false,
              module: 'attendance',
            },
            ...prev.notifications,
          ],
        };
      });
      pushToast('Regularization submitted', 'Queued for manager approval.');
    },
    [data.employees, pushToast, tenantId]
  );

  const decideRegularization = useCallback(
    (attendanceId: string, decision: 'APPROVED' | 'REJECTED') => {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) => {
          if (a.id !== attendanceId || !a.regularization) return a;
          return {
            ...a,
            checkIn: decision === 'APPROVED' ? a.regularization.requestedCheckIn : a.checkIn,
            checkOut: decision === 'APPROVED' ? a.regularization.requestedCheckOut : a.checkOut,
            status: decision === 'APPROVED' ? 'PRESENT' : a.status,
            workedHours: decision === 'APPROVED' ? 9.0 : a.workedHours,
            regularization: { ...a.regularization, status: decision },
          };
        }),
      }));
      pushToast(
        decision === 'APPROVED' ? 'Regularization approved' : 'Regularization rejected',
        'Attendance log updated.'
      );
    },
    [pushToast]
  );

  const applyLeave = useCallback(
    (input: {
      employeeId: string;
      type: LeaveTypeCode;
      fromDate: string;
      toDate: string;
      days: number;
      reason: string;
    }) => {
      const emp = data.employees.find((e) => e.id === input.employeeId);
      if (!emp) return;
      const req: LeaveRequest = {
        id: `lv-${Date.now()}`,
        tenantId,
        entityId: emp.entityId,
        employeeId: emp.id,
        type: input.type,
        fromDate: input.fromDate,
        toDate: input.toDate,
        days: input.days,
        reason: input.reason.trim(),
        status: 'PENDING',
        appliedOn: todayIsoIst(),
      };
      setData((prev) => ({
        ...prev,
        leaveRequests: [req, ...prev.leaveRequests],
        notifications: [
          {
            id: `ntf-${Date.now()}`,
            tenantId,
            title: `Leave Application: ${emp.name}`,
            detail: `${input.days}d ${input.type} (${input.fromDate} to ${input.toDate})`,
            timestamp: 'Just now',
            read: false,
            module: 'leave',
          },
          ...prev.notifications,
        ],
      }));
      pushToast('Leave request submitted', `${input.days} day(s) ${input.type} awaiting approval.`);
    },
    [data.employees, pushToast, tenantId]
  );

  const decideLeave = useCallback(
    (leaveId: string, decision: 'APPROVED' | 'REJECTED') => {
      const target = data.leaveRequests.find((l) => l.id === leaveId);
      if (!target || target.status !== 'PENDING') return;

      setData((prev) => ({
        ...prev,
        leaveRequests: prev.leaveRequests.map((l) =>
          l.id === leaveId ? { ...l, status: decision, decidedBy: persona.name } : l
        ),
        employees:
          decision === 'APPROVED'
            ? prev.employees.map((e) =>
                e.id === target.employeeId
                  ? {
                      ...e,
                      leaveBalance: {
                        ...e.leaveBalance,
                        [target.type]: Math.max(0, e.leaveBalance[target.type] - target.days),
                      },
                    }
                  : e
              )
            : prev.employees,
      }));
      pushToast(
        decision === 'APPROVED' ? 'Leave approved' : 'Leave rejected',
        decision === 'APPROVED'
          ? `Deducted ${target.days}d ${target.type} from employee balance.`
          : 'Employee notified of decision.'
      );
    },
    [data.leaveRequests, persona.name, pushToast]
  );

  const advancePayrollStage = useCallback(
    (nextStage: PayrollStage) => {
      const stamp = nowIstStamp();
      setData((prev) => {
        const cur = prev.payrollByTenant[tenantId];
        const updated: PayrollRunState = {
          ...cur,
          stage: nextStage,
          lastUpdated: stamp,
          calculatedBy: nextStage === 'CALCULATED' ? persona.name : cur.calculatedBy,
          reviewedBy: nextStage === 'REVIEWED' ? persona.name : cur.reviewedBy,
          lockedBy: nextStage === 'LOCKED' ? persona.name : cur.lockedBy,
          exportedAt: nextStage === 'EXPORTED' ? stamp : cur.exportedAt,
        };
        return {
          ...prev,
          payrollByTenant: { ...prev.payrollByTenant, [tenantId]: updated },
          notifications: [
            {
              id: `ntf-${Date.now()}`,
              tenantId,
              title: `Payroll Stage: ${nextStage}`,
              detail: `${cur.monthLabel} cycle updated by ${persona.name}.`,
              timestamp: 'Just now',
              read: false,
              module: 'payroll',
            },
            ...prev.notifications,
          ],
        };
      });
      const labels: Record<PayrollStage, string> = {
        DRAFT: 'Payroll reset to Draft',
        CALCULATED: 'Payroll calculated for all active employees',
        REVIEWED: 'Checker review approved',
        LOCKED: 'Payroll cycle locked for disbursement',
        EXPORTED: 'Bank advice CSV exported',
      };
      pushToast(labels[nextStage], `${payrollRun.monthLabel} · ${persona.name}`);
    },
    [payrollRun.monthLabel, persona.name, pushToast, tenantId]
  );

  const setEmployeeLop = useCallback(
    (employeeId: string, lopDays: number) => {
      const clamped = Math.max(0, Math.min(15, lopDays));
      setData((prev) => {
        const cur = prev.payrollByTenant[tenantId];
        return {
          ...prev,
          payrollByTenant: {
            ...prev.payrollByTenant,
            [tenantId]: {
              ...cur,
              lopDaysByEmployee: { ...cur.lopDaysByEmployee, [employeeId]: clamped },
            },
          },
        };
      });
    },
    [tenantId]
  );

  const markNotificationRead = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.tenantId === tenantId ? { ...n, read: true } : n
      ),
    }));
  }, [tenantId]);

  const resetDemoData = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setData({
      employees: INITIAL_EMPLOYEES,
      attendance: INITIAL_ATTENDANCE,
      leaveRequests: INITIAL_LEAVE_REQUESTS,
      notifications: INITIAL_NOTIFICATIONS,
      payrollByTenant: INITIAL_PAYROLL_BY_TENANT,
    });
    pushToast('Demo data restored', 'Seeded Meridian Cloud & Apex FinTech records reset.');
  }, [pushToast]);

  return {
    view,
    setView,
    activeModule,
    setActiveModule,
    openWorkspaceModule,
    persona,
    signInAs,
    tenantId,
    tenantEntities,
    entityFilter,
    setEntityFilter,
    employees,
    allTenantEmployees,
    attendance,
    leaveRequests,
    notifications,
    payrollRun,
    canManagePeople,
    canApproveLeave,
    canMakePayroll,
    canReviewPayroll,
    isEmployeeSelfService,
    addEmployee,
    toggleEmployeeTaxRegime,
    clockToggleSelf,
    submitRegularization,
    decideRegularization,
    applyLeave,
    decideLeave,
    advancePayrollStage,
    setEmployeeLop,
    markNotificationRead,
    markAllNotificationsRead,
    resetDemoData,
    toasts,
    pushToast,
    dismissToast,
  };
}

export type HrmsStore = ReturnType<typeof useHrmsStore>;
