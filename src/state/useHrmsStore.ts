import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AttendanceRecord,
  Employee,
  LEGAL_ENTITIES,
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
import type { SessionMode } from '../context/AuthContext';
import {
  addDaysIsoIst,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  nowIstStamp,
  nowIstTime,
  todayDisplayIst,
  todayIsoIst,
} from '../utils/istDate';
import {
  DomainTransitionResult,
  RegularizationInput,
  advancePayrollStageTransition,
  applyLeaveTransition,
  canApproveEmployee,
  canReopenPayrollToDraft,
  clockToggleSelfTransition,
  decideLeaveTransition,
  decideRegularizationTransition,
  deduplicateAttendance,
  getRoleCapabilities,
  getRoleScopedPendingQueue,
  getVisibleNotifications,
  isPayrollImmutable,
  isPayrollInputsEditable,
  markAllNotificationsReadTransition,
  markNotificationReadTransition,
  setEmployeeLopTransition,
  submitRegularizationTransition,
  toggleEmployeeTaxRegimeTransition,
  validateRegularizationInput,
} from './hrmsDomain';

export {
  addDaysIsoIst,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  isPayrollImmutable,
  isPayrollInputsEditable,
  todayDisplayIst,
  todayIsoIst,
  validateRegularizationInput,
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

export interface HrmsStoreAuthContext {
  mode: SessionMode;
  authenticatedPersona: Persona | null;
}

export function useHrmsStore(authContext?: HrmsStoreAuthContext) {
  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [data, setData] = useState<PersistedData>(() => loadPersisted());
  const dataRef = useRef<PersistedData>(data);
  dataRef.current = data;

  const [view, setViewState] = useState<AppView>(initialRoute.view);
  const [activeModule, setActiveModuleState] = useState<WorkspaceModule>(initialRoute.activeModule);
  const [personaId, setPersonaId] = useState<string>(() => loadSessionPersonaId());
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const sessionMode: SessionMode = authContext?.mode ?? 'demo_preview';
  const isLiveAuthenticated =
    sessionMode === 'live' && Boolean(authContext?.authenticatedPersona);
  const isDemoPreview = sessionMode === 'demo_preview';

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
    if (!isDemoPreview) return;
    try {
      localStorage.setItem(SESSION_KEY, personaId);
    } catch {
      // ignore storage quota issues
    }
  }, [isDemoPreview, personaId]);

  const persona: Persona = useMemo(() => {
    if (isLiveAuthenticated && authContext?.authenticatedPersona) {
      return authContext.authenticatedPersona;
    }
    return PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0];
  }, [authContext?.authenticatedPersona, isLiveAuthenticated, personaId]);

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
      // Authenticated Firebase users can never switch roles or tenants via demo persona selection.
      if (isLiveAuthenticated) {
        pushToast(
          'Role switching unavailable',
          'Authenticated accounts use their provisioned Firestore tenant and role.'
        );
        return;
      }
      const next = PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
      if (next.tenantId !== tenantId) {
        setEntityFilter('ALL');
      }
      setPersonaId(next.id);
      setActiveModuleState(targetModule);
      setViewState('workspace');
      syncHash('workspace', targetModule);
      pushToast(`Demo Preview: ${next.name}`, `${next.roleLabel} · ${next.tenantName}`);
    },
    [isLiveAuthenticated, pushToast, syncHash, tenantId]
  );

  const commitData = useCallback((next: PersistedData) => {
    dataRef.current = next;
    setData(next);
  }, []);

  const runTransition = useCallback(
    (fn: (latest: PersistedData) => DomainTransitionResult): DomainTransitionResult => {
      const res = fn(dataRef.current);
      if (res.ok) {
        dataRef.current = res.state;
        setData(res.state);
      }
      if (res.title) {
        pushToast(res.title, res.detail);
      }
      return res;
    },
    [pushToast]
  );

  // Role capabilities (client-side demo RBAC; NOT a replacement for server-side authorization)
  const {
    canManagePeople,
    canApproveLeave,
    canMakePayroll,
    canReviewPayroll,
    isEmployeeSelfService,
  } = useMemo(() => getRoleCapabilities(persona), [persona]);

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

  // Strict privacy-aware notifications scoped by tenant, recipientEmployeeId, and role audience
  const notifications = useMemo(
    () => getVisibleNotifications(data.notifications, persona, allTenantEmployees),
    [allTenantEmployees, data.notifications, persona]
  );

  // Role-scoped pending queue used consistently by Dashboard Action Queue and Sidebar badges
  const pendingQueue = useMemo(
    () => getRoleScopedPendingQueue(data, persona, entityFilter),
    [data, entityFilter, persona]
  );

  const payrollRun: PayrollRunState = useMemo(() => {
    return (
      data.payrollByTenant[tenantId] ?? {
        monthLabel: currentMonthLabelIst(),
        stage: 'DRAFT',
        lastUpdated: `${todayDisplayIst()}, 09:00 IST`,
        lopDaysByEmployee: {},
      }
    );
  }, [data.payrollByTenant, tenantId]);
  const payrollInputsEditable = isPayrollInputsEditable(payrollRun.stage);
  const payrollImmutable = isPayrollImmutable(payrollRun.stage);
  const canReopenPayroll = canReopenPayrollToDraft(payrollRun.stage, canMakePayroll);

  const canViewCompensation = useCallback(
    (employeeId: string) => {
      if (canManagePeople || canMakePayroll || canReviewPayroll) return true;
      return Boolean(persona.employeeId && persona.employeeId === employeeId);
    },
    [canMakePayroll, canManagePeople, canReviewPayroll, persona.employeeId]
  );

  const canApproveForEmployee = useCallback(
    (employeeId: string) => canApproveEmployee(persona, allTenantEmployees, employeeId),
    [allTenantEmployees, persona]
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

      const latest = dataRef.current;
      const tenantEmps = latest.employees.filter((e) => e.tenantId === tenantId);
      const validManagerId =
        input.managerId && tenantEmps.some((e) => e.id === input.managerId)
          ? input.managerId
          : null;

      const today = todayIsoIst();
      const prefix = entity.code.split('-')[0];
      const seq = String(latest.employees.length + 12).padStart(3, '0');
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
        avatarIndex: (latest.employees.length % 4) as 0 | 1 | 2 | 3,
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
        audience: ['ADMIN_HR'],
      };

      commitData({
        ...latest,
        employees: [newEmp, ...latest.employees],
        attendance: deduplicateAttendance([newAtt, ...latest.attendance]),
        notifications: [newNotif, ...latest.notifications],
      });
      pushToast(`${newEmp.name} added to directory`, `${newEmp.code} · ${entity.code}`);
    },
    [canManagePeople, commitData, pushToast, tenantEntities, tenantId]
  );

  const toggleEmployeeTaxRegime = useCallback(
    (employeeId: string) =>
      runTransition((latest) => toggleEmployeeTaxRegimeTransition(latest, persona, employeeId)),
    [persona, runTransition]
  );

  const clockToggleSelf = useCallback(
    () =>
      runTransition((latest) =>
        clockToggleSelfTransition(latest, persona, todayIsoIst(), nowIstTime())
      ),
    [persona, runTransition]
  );

  const submitRegularization = useCallback(
    (input: RegularizationInput) =>
      runTransition((latest) =>
        submitRegularizationTransition(latest, persona, input, todayIsoIst())
      ),
    [persona, runTransition]
  );

  const decideRegularization = useCallback(
    (attendanceId: string, decision: 'APPROVED' | 'REJECTED') =>
      runTransition((latest) =>
        decideRegularizationTransition(latest, persona, attendanceId, decision)
      ),
    [persona, runTransition]
  );

  const applyLeave = useCallback(
    (input: {
      employeeId: string;
      type: LeaveTypeCode;
      fromDate: string;
      toDate: string;
      days: number;
      reason: string;
    }) =>
      runTransition((latest) => applyLeaveTransition(latest, persona, input, todayIsoIst())),
    [persona, runTransition]
  );

  const decideLeave = useCallback(
    (leaveId: string, decision: 'APPROVED' | 'REJECTED') =>
      runTransition((latest) => decideLeaveTransition(latest, persona, leaveId, decision)),
    [persona, runTransition]
  );

  const advancePayrollStage = useCallback(
    (nextStage: PayrollStage) =>
      runTransition((latest) =>
        advancePayrollStageTransition(latest, persona, nextStage, nowIstStamp())
      ),
    [persona, runTransition]
  );

  const setEmployeeLop = useCallback(
    (employeeId: string, lopDays: number) => {
      const res = setEmployeeLopTransition(dataRef.current, persona, employeeId, lopDays);
      if (res.ok) {
        commitData(res.state);
      } else if (res.title) {
        pushToast(res.title, res.detail);
      }
      return res;
    },
    [commitData, persona, pushToast]
  );

  const markNotificationRead = useCallback(
    (id: string) => {
      commitData(markNotificationReadTransition(dataRef.current, persona, id));
    },
    [commitData, persona]
  );

  const markAllNotificationsRead = useCallback(() => {
    commitData(markAllNotificationsReadTransition(dataRef.current, persona));
  }, [commitData, persona]);

  const resetDemoData = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    commitData(createInitialSeedData());
    pushToast(
      'Demo data restored',
      `Seeded Meridian Cloud & Apex FinTech records refreshed for ${currentMonthLabelIst()}.`
    );
  }, [commitData, pushToast]);

  return {
    view,
    setView,
    activeModule,
    setActiveModule,
    openWorkspaceModule,
    sessionMode,
    isLiveAuthenticated,
    isDemoPreview,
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
    dashboardPendingLeaves: pendingQueue.pendingLeaves,
    dashboardPendingRegularizations: pendingQueue.pendingRegularizations,
    payrollRun,
    payrollInputsEditable,
    payrollImmutable,
    canReopenPayroll,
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
