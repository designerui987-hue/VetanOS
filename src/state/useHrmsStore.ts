import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApprovalStatus,
  AttendanceRecord,
  Employee,
  LEGAL_ENTITIES,
  LeaveRequest,
  LeaveTypeCode,
  NotificationItem,
  PERSONAS,
  PayrollRunState,
  PayrollStage,
  Persona,
  SeedDataset,
  TaxRegime,
  TenantId,
  createInitialSeedData,
} from '../data/vetanosSeed';
import {
  addDaysIsoIst,
  calculateWorkedHours,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  nowIstStamp,
  nowIstTime,
  todayDisplayIst,
  todayIsoIst,
} from '../utils/istDate';

export {
  addDaysIsoIst,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  todayDisplayIst,
  todayIsoIst,
};

export type AppView = 'landing' | 'login' | 'workspace';
export type WorkspaceModule = 'dashboard' | 'people' | 'attendance' | 'leave' | 'payroll';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
}

type PersistedData = SeedDataset;

const STORAGE_KEY = 'vetanos_halden_hrms_v1';
const SESSION_KEY = 'vetanos_halden_session_v1';
const VALID_MODULES: WorkspaceModule[] = ['dashboard', 'people', 'attendance', 'leave', 'payroll'];

function attendanceKey(tenantId: TenantId, employeeId: string, date: string): string {
  return `${tenantId}::${employeeId}::${date}`;
}

/**
 * Deduplicates attendance records by (tenantId, employeeId, date) while preserving
 * all distinct historical dates and keeping the first (most recent) entry per key.
 */
function deduplicateAttendance(records: AttendanceRecord[]): AttendanceRecord[] {
  const seen = new Set<string>();
  const result: AttendanceRecord[] = [];
  for (const rec of records) {
    if (!rec.date || !rec.employeeId || !rec.tenantId) continue;
    const key = attendanceKey(rec.tenantId, rec.employeeId, rec.date);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(rec);
  }
  return result;
}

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
      if (
        Array.isArray(parsed.employees) &&
        Array.isArray(parsed.attendance) &&
        Array.isArray(parsed.leaveRequests) &&
        parsed.payrollByTenant
      ) {
        const fallback = createInitialSeedData();
        return {
          employees: parsed.employees,
          attendance: deduplicateAttendance(parsed.attendance),
          leaveRequests: parsed.leaveRequests,
          notifications: Array.isArray(parsed.notifications)
            ? parsed.notifications
            : fallback.notifications,
          payrollByTenant: {
            ...fallback.payrollByTenant,
            ...parsed.payrollByTenant,
          },
        };
      }
    }
  } catch {
    // fallback to fresh seed
  }
  return createInitialSeedData();
}

/**
 * Checks whether targetEmployeeId reports directly or indirectly to managerEmployeeId
 * within the same tenant's employee list (cycle-safe).
 */
function isInReportingSubtree(
  tenantEmployees: Employee[],
  managerEmployeeId: string | undefined,
  targetEmployeeId: string
): boolean {
  if (!managerEmployeeId || managerEmployeeId === targetEmployeeId) return false;
  const byId = new Map(tenantEmployees.map((e) => [e.id, e]));
  const visited = new Set<string>();
  let cur = byId.get(targetEmployeeId);
  while (cur && cur.managerId && !visited.has(cur.id)) {
    visited.add(cur.id);
    if (cur.managerId === managerEmployeeId) return true;
    cur = byId.get(cur.managerId);
  }
  return false;
}

export function useHrmsStore() {
  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [data, setData] = useState<PersistedData>(() => loadPersisted());
  const [view, setViewState] = useState<AppView>(initialRoute.view);
  const [activeModule, setActiveModuleState] = useState<WorkspaceModule>(initialRoute.activeModule);
  const [personaId, setPersonaId] = useState<string>(() => loadSessionPersonaId());
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const todayIso = todayIsoIst();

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

  // Reset entity filter if switching tenants or if selected entity doesn't belong to tenant
  useEffect(() => {
    if (entityFilter !== 'ALL' && !tenantEntities.some((e) => e.id === entityFilter)) {
      setEntityFilter('ALL');
    }
  }, [entityFilter, tenantEntities]);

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
      if (next.tenantId !== tenantId) {
        setEntityFilter('ALL');
      }
      setPersonaId(next.id);
      setActiveModuleState(targetModule);
      setViewState('workspace');
      syncHash('workspace', targetModule);
      pushToast(`Signed in as ${next.name}`, `${next.roleLabel} · ${next.tenantName}`);
    },
    [pushToast, syncHash, tenantId]
  );

  // Role capabilities (client-side demo RBAC; NOT a replacement for server-side authorization)
  const canManagePeople = ['SUPER_ADMIN', 'TENANT_ADMIN', 'HR_ADMIN'].includes(persona.role);
  const canApproveLeave = ['SUPER_ADMIN', 'TENANT_ADMIN', 'HR_ADMIN', 'MANAGER'].includes(
    persona.role
  );
  const canMakePayroll = ['SUPER_ADMIN', 'TENANT_ADMIN', 'PAYROLL_ADMIN'].includes(persona.role);
  const canReviewPayroll = ['SUPER_ADMIN', 'TENANT_ADMIN', 'PAYROLL_REVIEWER'].includes(
    persona.role
  );
  const isEmployeeSelfService = persona.role === 'EMPLOYEE';

  // Scoped views by active tenant + optional legal entity filter
  const allTenantEmployees = useMemo(
    () => data.employees.filter((e) => e.tenantId === tenantId),
    [data.employees, tenantId]
  );

  const employees = useMemo(
    () =>
      allTenantEmployees.filter((e) => entityFilter === 'ALL' || e.entityId === entityFilter),
    [allTenantEmployees, entityFilter]
  );

  const attendance = useMemo(
    () =>
      data.attendance.filter(
        (a) => a.tenantId === tenantId && (entityFilter === 'ALL' || a.entityId === entityFilter)
      ),
    [data.attendance, tenantId, entityFilter]
  );

  // Role-scoped attendance visibility (Employee sees self-only; other roles see tenant/entity scope)
  const visibleAttendance = useMemo(() => {
    if (isEmployeeSelfService && persona.employeeId) {
      return data.attendance.filter(
        (a) => a.tenantId === tenantId && a.employeeId === persona.employeeId
      );
    }
    return attendance;
  }, [attendance, data.attendance, isEmployeeSelfService, persona.employeeId, tenantId]);

  // Date-aware current IST day attendance records
  const todayAttendance = useMemo(
    () => visibleAttendance.filter((a) => a.date === todayIso),
    [visibleAttendance, todayIso]
  );

  // Strictly the logged-in persona's own attendance record for TODAY (IST) only
  const selfTodayAttendance = useMemo(() => {
    const targetEmpId = persona.employeeId ?? allTenantEmployees[0]?.id;
    if (!targetEmpId) return undefined;
    return data.attendance.find(
      (a) => a.tenantId === tenantId && a.employeeId === targetEmpId && a.date === todayIso
    );
  }, [allTenantEmployees, data.attendance, persona.employeeId, tenantId, todayIso]);

  const leaveRequests = useMemo(
    () =>
      data.leaveRequests.filter(
        (l) => l.tenantId === tenantId && (entityFilter === 'ALL' || l.entityId === entityFilter)
      ),
    [data.leaveRequests, tenantId, entityFilter]
  );

  // Role-scoped leave visibility (Employee sees self-only; other roles see tenant/entity scope)
  const visibleLeaveRequests = useMemo(() => {
    if (isEmployeeSelfService && persona.employeeId) {
      return data.leaveRequests.filter(
        (l) => l.tenantId === tenantId && l.employeeId === persona.employeeId
      );
    }
    return leaveRequests;
  }, [data.leaveRequests, isEmployeeSelfService, leaveRequests, persona.employeeId, tenantId]);

  const notifications = useMemo(
    () =>
      data.notifications.filter((n) => {
        if (n.tenantId !== tenantId) return false;
        if (isEmployeeSelfService && n.module === 'payroll') return false;
        return true;
      }),
    [data.notifications, isEmployeeSelfService, tenantId]
  );

  const payrollRun = data.payrollByTenant[tenantId];

  const canViewCompensation = useCallback(
    (employeeId: string) => {
      if (canManagePeople || canMakePayroll || canReviewPayroll) return true;
      return Boolean(persona.employeeId && persona.employeeId === employeeId);
    },
    [canMakePayroll, canManagePeople, canReviewPayroll, persona.employeeId]
  );

  const canApproveForEmployee = useCallback(
    (employeeId: string) => {
      const target = allTenantEmployees.find((e) => e.id === employeeId);
      if (!target) return false;
      if (['SUPER_ADMIN', 'TENANT_ADMIN', 'HR_ADMIN'].includes(persona.role)) {
        return true;
      }
      if (persona.role === 'MANAGER') {
        return isInReportingSubtree(allTenantEmployees, persona.employeeId, employeeId);
      }
      return false;
    },
    [allTenantEmployees, persona.employeeId, persona.role]
  );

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
      if (!canManagePeople) {
        pushToast('Permission required', 'Only HR Admin or Super Admin can onboard employees.');
        return;
      }

      const entity =
        tenantEntities.find((e) => e.id === input.entityId) ?? tenantEntities[0];
      if (!entity) return;

      const validManagerId =
        input.managerId && allTenantEmployees.some((e) => e.id === input.managerId)
          ? input.managerId
          : null;

      const today = todayIsoIst();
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
        managerId: validManagerId,
        location: `${entity.city}, ${
          entity.ptState === 'Karnataka' ? 'KA' : entity.ptState === 'Telangana' ? 'TG' : 'MH'
        }`,
        joinDate: today,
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
        id: `att-${newEmp.id}-${today}`,
        tenantId,
        entityId: entity.id,
        employeeId: newEmp.id,
        date: today,
        checkIn: nowIstTime(),
        checkOut: null,
        workedHours: 0.1,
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
        attendance: deduplicateAttendance([newAtt, ...prev.attendance]),
        notifications: [newNotif, ...prev.notifications],
      }));
      pushToast(`${newEmp.name} added to directory`, `${newEmp.code} · ${entity.code}`);
    },
    [allTenantEmployees, canManagePeople, data.employees.length, pushToast, tenantEntities, tenantId]
  );

  const toggleEmployeeTaxRegime = useCallback(
    (employeeId: string) => {
      const target = data.employees.find((e) => e.id === employeeId && e.tenantId === tenantId);
      if (!target) return;

      const isSelf = persona.employeeId === employeeId;
      if (!canMakePayroll && !canManagePeople && !isSelf) {
        pushToast('Permission required', 'Only Payroll Admin, HR Admin, or the employee can switch tax regime.');
        return;
      }

      if (payrollRun.stage === 'LOCKED' || payrollRun.stage === 'EXPORTED') {
        pushToast('Payroll cycle locked', 'Reopen draft before changing employee tax regimes.');
        return;
      }

      setData((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === employeeId && e.tenantId === tenantId
            ? { ...e, taxRegime: e.taxRegime === 'NEW' ? 'OLD' : 'NEW' }
            : e
        ),
      }));
      pushToast('Tax regime updated', 'Monthly TDS recalculated live.');
    },
    [canMakePayroll, canManagePeople, data.employees, payrollRun.stage, persona.employeeId, pushToast, tenantId]
  );

  const clockToggleSelf = useCallback(() => {
    const targetEmpId = persona.employeeId ?? allTenantEmployees[0]?.id;
    if (!targetEmpId) return;
    const emp = data.employees.find((e) => e.id === targetEmpId && e.tenantId === tenantId);
    if (!emp) return;

    const today = todayIsoIst();
    const current = nowIstTime();
    const existingToday = data.attendance.find(
      (a) => a.tenantId === tenantId && a.employeeId === targetEmpId && a.date === today
    );

    if (!existingToday) {
      const created: AttendanceRecord = {
        id: `att-${emp.id}-${today}`,
        tenantId,
        entityId: emp.entityId,
        employeeId: emp.id,
        date: today,
        checkIn: current,
        checkOut: null,
        workedHours: 0.1,
        shift: emp.shift,
        status: 'PRESENT',
      };
      setData((prev) => ({
        ...prev,
        attendance: deduplicateAttendance([created, ...prev.attendance]),
      }));
      pushToast('Clocked in', `${emp.name} checked in at ${current} IST (${formatIsoDateDisplay(today)})`);
      return;
    }

    if (!existingToday.checkIn) {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existingToday.id && a.date === today
            ? { ...a, checkIn: current, status: 'PRESENT', workedHours: 0.1 }
            : a
        ),
      }));
      pushToast('Clocked in', `Recorded at ${current} IST (${formatIsoDateDisplay(today)})`);
    } else if (!existingToday.checkOut) {
      const computedHours = calculateWorkedHours(existingToday.checkIn, current);
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existingToday.id && a.date === today
            ? { ...a, checkOut: current, workedHours: computedHours }
            : a
        ),
      }));
      pushToast(
        'Clocked out',
        `Shift logged through ${current} IST (${computedHours.toFixed(1)}h on ${formatIsoDateDisplay(today)})`
      );
    } else {
      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          a.id === existingToday.id && a.date === today ? { ...a, checkOut: null } : a
        ),
      }));
      pushToast('Shift resumed', `Active check-in reopened for ${formatIsoDateDisplay(today)}.`);
    }
  }, [allTenantEmployees, data.attendance, data.employees, persona.employeeId, pushToast, tenantId]);

  const submitRegularization = useCallback(
    (input: {
      employeeId: string;
      date?: string;
      requestedCheckIn: string;
      requestedCheckOut: string;
      reason: string;
    }) => {
      const targetEmpId =
        isEmployeeSelfService && persona.employeeId ? persona.employeeId : input.employeeId;
      const emp = data.employees.find((e) => e.id === targetEmpId && e.tenantId === tenantId);
      if (!emp) return;

      const targetDate = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
        ? input.date
        : todayIsoIst();

      setData((prev) => {
        const matchIdx = prev.attendance.findIndex(
          (a) =>
            a.tenantId === tenantId && a.employeeId === emp.id && a.date === targetDate
        );

        const nextAttendance =
          matchIdx >= 0
            ? prev.attendance.map((a, idx) =>
                idx === matchIdx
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
            : deduplicateAttendance([
                {
                  id: `att-${emp.id}-${targetDate}`,
                  tenantId,
                  entityId: emp.entityId,
                  employeeId: emp.id,
                  date: targetDate,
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
              ]);

        return {
          ...prev,
          attendance: nextAttendance,
          notifications: [
            {
              id: `ntf-${Date.now()}`,
              tenantId,
              title: 'Attendance Regularization Requested',
              detail: `${emp.name} requested ${input.requestedCheckIn}–${input.requestedCheckOut} for ${formatIsoDateDisplay(targetDate)}.`,
              timestamp: 'Just now',
              read: false,
              module: 'attendance',
            },
            ...prev.notifications,
          ],
        };
      });
      pushToast(
        'Regularization submitted',
        `${formatIsoDateDisplay(targetDate)} · Queued for manager approval.`
      );
    },
    [data.employees, isEmployeeSelfService, persona.employeeId, pushToast, tenantId]
  );

  const decideRegularization = useCallback(
    (attendanceId: string, decision: 'APPROVED' | 'REJECTED') => {
      const target = data.attendance.find((a) => a.id === attendanceId && a.tenantId === tenantId);
      if (!target || !target.regularization || target.regularization.status !== 'PENDING') return;

      if (!canApproveForEmployee(target.employeeId)) {
        pushToast(
          'Approval restricted',
          'You can only decide regularization requests within your approval scope.'
        );
        return;
      }

      const approvedHours = calculateWorkedHours(
        target.regularization.requestedCheckIn,
        target.regularization.requestedCheckOut
      );

      setData((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) => {
          if (a.id !== attendanceId || a.tenantId !== tenantId || !a.regularization) return a;
          return {
            ...a,
            checkIn: decision === 'APPROVED' ? a.regularization.requestedCheckIn : a.checkIn,
            checkOut: decision === 'APPROVED' ? a.regularization.requestedCheckOut : a.checkOut,
            status: decision === 'APPROVED' ? 'PRESENT' : a.status,
            workedHours: decision === 'APPROVED' ? Math.max(0.5, approvedHours) : a.workedHours,
            regularization: { ...a.regularization, status: decision },
          };
        }),
      }));
      pushToast(
        decision === 'APPROVED' ? 'Regularization approved' : 'Regularization rejected',
        `Attendance log for ${formatIsoDateDisplay(target.date)} updated.`
      );
    },
    [canApproveForEmployee, data.attendance, pushToast, tenantId]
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
      const targetEmpId =
        isEmployeeSelfService && persona.employeeId ? persona.employeeId : input.employeeId;
      const emp = data.employees.find((e) => e.id === targetEmpId && e.tenantId === tenantId);
      if (!emp) return;

      if (input.days <= 0 || input.days > emp.leaveBalance[input.type]) {
        pushToast('Leave balance error', 'Requested days exceed available leave balance.');
        return;
      }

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
            detail: `${input.days}d ${input.type} (${formatIsoDateDisplay(input.fromDate)} – ${formatIsoDateDisplay(input.toDate)})`,
            timestamp: 'Just now',
            read: false,
            module: 'leave',
          },
          ...prev.notifications,
        ],
      }));
      pushToast('Leave request submitted', `${input.days} day(s) ${input.type} awaiting approval.`);
    },
    [data.employees, isEmployeeSelfService, persona.employeeId, pushToast, tenantId]
  );

  const decideLeave = useCallback(
    (leaveId: string, decision: 'APPROVED' | 'REJECTED') => {
      const target = data.leaveRequests.find((l) => l.id === leaveId && l.tenantId === tenantId);
      if (!target || target.status !== 'PENDING') return;

      if (!canApproveForEmployee(target.employeeId)) {
        pushToast(
          'Approval restricted',
          'You can only decide leave requests within your approval scope.'
        );
        return;
      }

      setData((prev) => ({
        ...prev,
        leaveRequests: prev.leaveRequests.map((l) =>
          l.id === leaveId && l.tenantId === tenantId
            ? { ...l, status: decision, decidedBy: persona.name }
            : l
        ),
        employees:
          decision === 'APPROVED'
            ? prev.employees.map((e) =>
                e.id === target.employeeId && e.tenantId === tenantId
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
    [canApproveForEmployee, data.leaveRequests, persona.name, pushToast, tenantId]
  );

  const advancePayrollStage = useCallback(
    (nextStage: PayrollStage) => {
      const curStage = payrollRun.stage;
      const allowed =
        (nextStage === 'DRAFT' && canMakePayroll) ||
        (nextStage === 'CALCULATED' && curStage === 'DRAFT' && canMakePayroll) ||
        (nextStage === 'REVIEWED' && curStage === 'CALCULATED' && canReviewPayroll) ||
        (nextStage === 'LOCKED' && curStage === 'REVIEWED' && canMakePayroll) ||
        (nextStage === 'EXPORTED' &&
          (curStage === 'LOCKED' || curStage === 'EXPORTED') &&
          (canMakePayroll || canReviewPayroll));

      if (!allowed) {
        pushToast(
          'Role permission required',
          `Current role (${persona.roleLabel}) cannot advance payroll to ${nextStage}.`
        );
        return;
      }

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
    [
      canMakePayroll,
      canReviewPayroll,
      payrollRun.monthLabel,
      payrollRun.stage,
      persona.name,
      persona.roleLabel,
      pushToast,
      tenantId,
    ]
  );

  const setEmployeeLop = useCallback(
    (employeeId: string, lopDays: number) => {
      if (!canMakePayroll) return;
      if (payrollRun.stage === 'LOCKED' || payrollRun.stage === 'EXPORTED') return;
      if (!allTenantEmployees.some((e) => e.id === employeeId)) return;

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
    [allTenantEmployees, canMakePayroll, payrollRun.stage, tenantId]
  );

  const markNotificationRead = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          n.id === id && n.tenantId === tenantId ? { ...n, read: true } : n
        ),
      }));
    },
    [tenantId]
  );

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
    setData(createInitialSeedData());
    pushToast(
      'Demo data restored',
      `Seeded Meridian Cloud & Apex FinTech records refreshed for ${currentMonthLabelIst()}.`
    );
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
    todayIso,
    employees,
    allTenantEmployees,
    attendance,
    visibleAttendance,
    todayAttendance,
    selfTodayAttendance,
    leaveRequests,
    visibleLeaveRequests,
    notifications,
    payrollRun,
    canManagePeople,
    canApproveLeave,
    canMakePayroll,
    canReviewPayroll,
    isEmployeeSelfService,
    canViewCompensation,
    canApproveForEmployee,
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
