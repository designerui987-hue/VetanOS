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
  EmployeeProfileEditInput,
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
  isInReportingSubtree,
  isPayrollImmutable,
  isPayrollInputsEditable,
  markAllNotificationsReadTransition,
  markNotificationReadTransition,
  setEmployeeLopTransition,
  submitRegularizationTransition,
  toggleEmployeeTaxRegimeTransition,
  updateEmployeeTransition,
  validateRegularizationInput,
} from './hrmsDomain';
import { roleHasPermission } from '../rbac';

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
export type LiveWorkspaceModule = 'dashboard' | 'people' | 'attendance' | 'leave' | 'payroll';
export type DemoOnlyWorkspaceModule =
  | 'organization'
  | 'recruitment'
  | 'onboarding'
  | 'performance'
  | 'expenses'
  | 'assets'
  | 'documents'
  | 'reports'
  | 'settings';
export type WorkspaceModule = LiveWorkspaceModule | DemoOnlyWorkspaceModule;

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
}

type PersistedData = SeedDataset;

/** Dedicated localStorage keys strictly reserved for Demo Preview Mode. */
export const DEMO_DATA_STORAGE_KEY = 'vetanos_demo_preview_hrms_v1';
export const DEMO_SESSION_STORAGE_KEY = 'vetanos_demo_preview_session_v1';
export const DEMO_SELF_PROFILE_STORAGE_KEY = 'vetanos_demo_preview_self_profile_v1';

export interface SelfPersonalProfileExtras {
  preferredName?: string | null;
  personalEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  avatarDataUrl?: string | null;
}

function loadDemoSelfProfiles(): Record<string, SelfPersonalProfileExtras> {
  try {
    const raw = localStorage.getItem(DEMO_SELF_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, SelfPersonalProfileExtras>;
      }
    }
  } catch {
    // ignore malformed demo self profile storage
  }
  return {};
}
const LIVE_MODULES: readonly LiveWorkspaceModule[] = [
  'dashboard',
  'people',
  'attendance',
  'leave',
  'payroll',
];
const VALID_MODULES: WorkspaceModule[] = [
  ...LIVE_MODULES,
  'organization',
  'recruitment',
  'onboarding',
  'performance',
  'expenses',
  'assets',
  'documents',
  'reports',
  'settings',
];

export function isDemoOnlyModule(moduleId: WorkspaceModule): moduleId is DemoOnlyWorkspaceModule {
  return !(LIVE_MODULES as readonly string[]).includes(moduleId);
}

export function resolveModuleForMode(
  moduleId: WorkspaceModule,
  mode: SessionMode
): WorkspaceModule {
  if (mode === 'live' && isDemoOnlyModule(moduleId)) {
    return 'dashboard';
  }
  return moduleId;
}

/**
 * Empty non-seeded dataset used whenever VetanOS is in Live Authentication mode
 * (before Phase 2+ Firestore HR data collections are migrated).
 * Guarantees zero simulated employees, attendance, leave, or payroll records
 * ever enter memory or render for real authenticated users.
 */
export function createEmptyLiveDataset(): PersistedData {
  return {
    employees: [],
    attendance: [],
    leaveRequests: [],
    notifications: [],
    payrollByTenant: {},
  };
}

/**
 * Pure state-isolation helpers tested directly by automated regression tests.
 */
export function resolveInitialDatasetForMode(
  mode: SessionMode,
  loadDemoDataset: () => PersistedData = loadDemoPersisted
): PersistedData {
  if (mode === 'demo_preview') {
    return loadDemoDataset();
  }
  return createEmptyLiveDataset();
}

export function shouldPersistDemoStorage(mode: SessionMode): boolean {
  return mode === 'demo_preview';
}

export function canRunDemoMutation(mode: SessionMode): boolean {
  return mode === 'demo_preview';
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

function loadDemoSessionPersonaId(): string {
  try {
    const saved = localStorage.getItem(DEMO_SESSION_STORAGE_KEY);
    if (saved && PERSONAS.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // fallback to default demo persona
  }
  return PERSONAS[0].id;
}

function loadDemoPersisted(): PersistedData {
  try {
    const raw = localStorage.getItem(DEMO_DATA_STORAGE_KEY);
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
  const sessionMode: SessionMode = authContext?.mode ?? 'live';
  const isLiveAuthenticated =
    sessionMode === 'live' && Boolean(authContext?.authenticatedPersona);
  const isDemoPreview = sessionMode === 'demo_preview';

  // STRICT ISOLATION: Live mode NEVER loads demo localStorage or seeded sample records.
  const [data, setData] = useState<PersistedData>(() =>
    resolveInitialDatasetForMode(sessionMode, loadDemoPersisted)
  );
  const dataRef = useRef<PersistedData>(data);
  dataRef.current = data;

  const [view, setViewState] = useState<AppView>(initialRoute.view);
  const [activeModule, setActiveModuleState] = useState<WorkspaceModule>(initialRoute.activeModule);
  const [personaId, setPersonaId] = useState<string>(() =>
    isDemoPreview ? loadDemoSessionPersonaId() : PERSONAS[0].id
  );
  const [selfProfileByEmployeeId, setSelfProfileByEmployeeId] = useState<
    Record<string, SelfPersonalProfileExtras>
  >(() => (isDemoPreview ? loadDemoSelfProfiles() : {}));
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const todayIso = todayIsoIst();

  // Immediately isolate/reset in-memory dataset whenever switching between Demo Preview and Live mode.
  const prevModeRef = useRef<SessionMode>(sessionMode);
  useEffect(() => {
    if (prevModeRef.current === sessionMode) return;
    prevModeRef.current = sessionMode;
    setEntityFilter('ALL');
    if (sessionMode === 'demo_preview') {
      const demoData = loadDemoPersisted();
      dataRef.current = demoData;
      setData(demoData);
      setPersonaId(loadDemoSessionPersonaId());
      setSelfProfileByEmployeeId(loadDemoSelfProfiles());
    } else {
      setSelfProfileByEmployeeId({});
      const emptyLive = createEmptyLiveDataset();
      dataRef.current = emptyLive;
      setData(emptyLive);
    }
  }, [sessionMode]);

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
      const safeModule = resolveModuleForMode(nextModule, sessionMode);
      setActiveModuleState(safeModule);
      if (view === 'workspace') {
        syncHash('workspace', safeModule);
      }
    },
    [sessionMode, syncHash, view]
  );

  const openWorkspaceModule = useCallback(
    (nextModule: WorkspaceModule = 'dashboard') => {
      const safeModule = resolveModuleForMode(nextModule, sessionMode);
      setActiveModuleState(safeModule);
      setViewState('workspace');
      syncHash('workspace', safeModule);
    },
    [sessionMode, syncHash]
  );

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      setViewState(parsed.view);
      setActiveModuleState(resolveModuleForMode(parsed.activeModule, sessionMode));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // STRICT ISOLATION: Only persist Demo Preview dataset to Demo Preview localStorage keys.
  // Live authenticated mode NEVER writes to demo localStorage.
  useEffect(() => {
    if (!shouldPersistDemoStorage(sessionMode)) return;
    try {
      localStorage.setItem(DEMO_DATA_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota issues
    }
  }, [data, sessionMode]);

  useEffect(() => {
    if (!shouldPersistDemoStorage(sessionMode)) return;
    try {
      localStorage.setItem(DEMO_SESSION_STORAGE_KEY, personaId);
    } catch {
      // ignore storage quota issues
    }
  }, [personaId, sessionMode]);

  const persona: Persona = useMemo(() => {
    if (isLiveAuthenticated && authContext?.authenticatedPersona) {
      return authContext.authenticatedPersona;
    }
    return PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0];
  }, [authContext?.authenticatedPersona, isLiveAuthenticated, personaId]);

  const tenantId: TenantId = persona.tenantId;

  // Live mode does not expose seeded demo legal entities as real company entities
  const tenantEntities = useMemo(
    () => (isDemoPreview ? LEGAL_ENTITIES.filter((e) => e.tenantId === tenantId) : []),
    [isDemoPreview, tenantId]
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

  const commitDemoData = useCallback(
    (next: PersistedData) => {
      if (!canRunDemoMutation(sessionMode)) return;
      dataRef.current = next;
      setData(next);
    },
    [sessionMode]
  );

  const runDemoTransition = useCallback(
    (fn: (latest: PersistedData) => DomainTransitionResult): DomainTransitionResult => {
      if (!canRunDemoMutation(sessionMode)) {
        const blocked: DomainTransitionResult = {
          state: dataRef.current,
          ok: false,
          title: 'Live HR data not yet connected',
          detail: 'Local demo mutations are disabled during Live Firebase Authentication.',
        };
        pushToast(blocked.title, blocked.detail);
        return blocked;
      }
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
    [pushToast, sessionMode]
  );

  // Role capabilities derived from centralized RBAC permission matrix
  const {
    canManagePeople,
    canUpdatePeople,
    canApproveLeave,
    canViewAllPayroll,
    canMakePayroll,
    canReviewPayroll,
    canLockPayroll,
    canExportPayroll,
    isEmployeeSelfService,
  } = useMemo(() => getRoleCapabilities(persona), [persona]);

  // Scoped views by active tenant + optional legal entity filter (empty in live mode until migrated)
  const allTenantEmployees = useMemo(
    () => (isDemoPreview ? data.employees.filter((e) => e.tenantId === tenantId) : []),
    [data.employees, isDemoPreview, tenantId]
  );

  const employees = useMemo(
    () =>
      allTenantEmployees.filter((e) => entityFilter === 'ALL' || e.entityId === entityFilter),
    [allTenantEmployees, entityFilter]
  );

  const attendance = useMemo(
    () =>
      isDemoPreview
        ? data.attendance.filter(
            (a) =>
              a.tenantId === tenantId && (entityFilter === 'ALL' || a.entityId === entityFilter)
          )
        : [],
    [data.attendance, entityFilter, isDemoPreview, tenantId]
  );

  // Role-scoped attendance visibility (Employee sees self-only; other roles see tenant/entity scope)
  const visibleAttendance = useMemo(() => {
    if (!isDemoPreview) return [];
    if (isEmployeeSelfService && persona.employeeId) {
      return data.attendance.filter(
        (a) => a.tenantId === tenantId && a.employeeId === persona.employeeId
      );
    }
    return attendance;
  }, [attendance, data.attendance, isDemoPreview, isEmployeeSelfService, persona.employeeId, tenantId]);

  // Date-aware current IST day attendance records
  const todayAttendance = useMemo(
    () => visibleAttendance.filter((a) => a.date === todayIso),
    [visibleAttendance, todayIso]
  );

  // Strictly the logged-in persona's own attendance record for TODAY (IST) only
  const selfTodayAttendance = useMemo(() => {
    if (!isDemoPreview) return undefined;
    const targetEmpId = persona.employeeId ?? allTenantEmployees[0]?.id;
    if (!targetEmpId) return undefined;
    return data.attendance.find(
      (a) => a.tenantId === tenantId && a.employeeId === targetEmpId && a.date === todayIso
    );
  }, [allTenantEmployees, data.attendance, isDemoPreview, persona.employeeId, tenantId, todayIso]);

  const leaveRequests = useMemo(
    () =>
      isDemoPreview
        ? data.leaveRequests.filter(
            (l) =>
              l.tenantId === tenantId && (entityFilter === 'ALL' || l.entityId === entityFilter)
          )
        : [],
    [data.leaveRequests, entityFilter, isDemoPreview, tenantId]
  );

  // Role-scoped leave visibility (Employee sees self-only; other roles see tenant/entity scope)
  const visibleLeaveRequests = useMemo(() => {
    if (!isDemoPreview) return [];
    if (isEmployeeSelfService && persona.employeeId) {
      return data.leaveRequests.filter(
        (l) => l.tenantId === tenantId && l.employeeId === persona.employeeId
      );
    }
    return leaveRequests;
  }, [data.leaveRequests, isDemoPreview, isEmployeeSelfService, leaveRequests, persona.employeeId, tenantId]);

  // Strict privacy-aware notifications scoped by tenant, recipientEmployeeId, and role audience
  const notifications = useMemo(
    () =>
      isDemoPreview
        ? getVisibleNotifications(data.notifications, persona, allTenantEmployees)
        : [],
    [allTenantEmployees, data.notifications, isDemoPreview, persona]
  );

  // Role-scoped pending queue used consistently by Dashboard Action Queue and Sidebar badges
  const pendingQueue = useMemo(
    () =>
      isDemoPreview
        ? getRoleScopedPendingQueue(data, persona, entityFilter)
        : { pendingLeaves: [], pendingRegularizations: [] },
    [data, entityFilter, isDemoPreview, persona]
  );

  const payrollRun: PayrollRunState = useMemo(() => {
    if (isDemoPreview && data.payrollByTenant[tenantId]) {
      return data.payrollByTenant[tenantId];
    }
    return {
      monthLabel: currentMonthLabelIst(),
      stage: 'DRAFT',
      lastUpdated: `${todayDisplayIst()}, 09:00 IST`,
      lopDaysByEmployee: {},
    };
  }, [data.payrollByTenant, isDemoPreview, tenantId]);
  const payrollInputsEditable = isDemoPreview && isPayrollInputsEditable(payrollRun.stage);
  const payrollImmutable = !isDemoPreview || isPayrollImmutable(payrollRun.stage);
  const canReopenPayroll = isDemoPreview && canReopenPayrollToDraft(payrollRun.stage, canMakePayroll);

  const canViewCompensation = useCallback(
    (employeeId: string) => {
      if (roleHasPermission(persona.role, 'compensation.view_all')) return true;
      if (
        roleHasPermission(persona.role, 'compensation.view_team') &&
        isInReportingSubtree(allTenantEmployees, persona.employeeId, employeeId)
      ) {
        return true;
      }
      return (
        roleHasPermission(persona.role, 'compensation.view_own') &&
        Boolean(persona.employeeId && persona.employeeId === employeeId)
      );
    },
    [allTenantEmployees, persona.employeeId, persona.role]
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
      if (!canRunDemoMutation(sessionMode)) {
        pushToast(
          'Live HR data not yet connected',
          'Employee onboarding will be enabled once Firestore People collections are migrated.'
        );
        return;
      }
      if (!canManagePeople) {
        pushToast('Permission required', 'Only HR Admin or Tenant Super Admin can onboard employees.');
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

      commitDemoData({
        ...latest,
        employees: [newEmp, ...latest.employees],
        attendance: deduplicateAttendance([newAtt, ...latest.attendance]),
        notifications: [newNotif, ...latest.notifications],
      });
      pushToast(`${newEmp.name} added to directory`, `${newEmp.code} · ${entity.code}`);
    },
    [canManagePeople, commitDemoData, pushToast, sessionMode, tenantEntities, tenantId]
  );

  const updateEmployee = useCallback(
    (employeeId: string, patch: EmployeeProfileEditInput) =>
      runDemoTransition((latest) => updateEmployeeTransition(latest, persona, employeeId, patch)),
    [persona, runDemoTransition]
  );

  const toggleEmployeeTaxRegime = useCallback(
    (employeeId: string) =>
      runDemoTransition((latest) => toggleEmployeeTaxRegimeTransition(latest, persona, employeeId)),
    [persona, runDemoTransition]
  );

  const clockToggleSelf = useCallback(
    () =>
      runDemoTransition((latest) =>
        clockToggleSelfTransition(latest, persona, todayIsoIst(), nowIstTime())
      ),
    [persona, runDemoTransition]
  );

  const submitRegularization = useCallback(
    (input: RegularizationInput) =>
      runDemoTransition((latest) =>
        submitRegularizationTransition(latest, persona, input, todayIsoIst())
      ),
    [persona, runDemoTransition]
  );

  const decideRegularization = useCallback(
    (attendanceId: string, decision: 'APPROVED' | 'REJECTED') =>
      runDemoTransition((latest) =>
        decideRegularizationTransition(latest, persona, attendanceId, decision)
      ),
    [persona, runDemoTransition]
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
      runDemoTransition((latest) => applyLeaveTransition(latest, persona, input, todayIsoIst())),
    [persona, runDemoTransition]
  );

  const decideLeave = useCallback(
    (leaveId: string, decision: 'APPROVED' | 'REJECTED') =>
      runDemoTransition((latest) => decideLeaveTransition(latest, persona, leaveId, decision)),
    [persona, runDemoTransition]
  );

  const advancePayrollStage = useCallback(
    (nextStage: PayrollStage) =>
      runDemoTransition((latest) =>
        advancePayrollStageTransition(latest, persona, nextStage, nowIstStamp())
      ),
    [persona, runDemoTransition]
  );

  const setEmployeeLop = useCallback(
    (employeeId: string, lopDays: number) => {
      if (!canRunDemoMutation(sessionMode)) {
        const blocked: DomainTransitionResult = {
          state: dataRef.current,
          ok: false,
          title: 'Live HR data not yet connected',
          detail: 'Local payroll edits are disabled during Live Firebase Authentication.',
        };
        pushToast(blocked.title, blocked.detail);
        return blocked;
      }
      const res = setEmployeeLopTransition(dataRef.current, persona, employeeId, lopDays);
      if (res.ok) {
        commitDemoData(res.state);
      } else if (res.title) {
        pushToast(res.title, res.detail);
      }
      return res;
    },
    [commitDemoData, persona, pushToast, sessionMode]
  );

  const markNotificationRead = useCallback(
    (id: string) => {
      if (!canRunDemoMutation(sessionMode)) return;
      commitDemoData(markNotificationReadTransition(dataRef.current, persona, id));
    },
    [commitDemoData, persona, sessionMode]
  );

  const markAllNotificationsRead = useCallback(() => {
    if (!canRunDemoMutation(sessionMode)) return;
    commitDemoData(markAllNotificationsReadTransition(dataRef.current, persona));
  }, [commitDemoData, persona, sessionMode]);

  const resetDemoData = useCallback(() => {
    if (!canRunDemoMutation(sessionMode)) {
      pushToast(
        'Demo reset unavailable',
        'Demo reset is strictly disabled in Live Authenticated mode.'
      );
      return;
    }
    localStorage.removeItem(DEMO_DATA_STORAGE_KEY);
    localStorage.removeItem(DEMO_SELF_PROFILE_STORAGE_KEY);
    setSelfProfileByEmployeeId({});
    commitDemoData(createInitialSeedData());
    pushToast(
      'Demo data restored',
      `Seeded Meridian Cloud & Apex FinTech records refreshed for ${currentMonthLabelIst()}.`
    );
  }, [commitDemoData, pushToast, sessionMode]);

  const selfProfileExtras: SelfPersonalProfileExtras = useMemo(() => {
    if (!isDemoPreview) return {};
    const empKey = persona.employeeId ?? persona.id;
    return selfProfileByEmployeeId[empKey] ?? {};
  }, [isDemoPreview, persona.employeeId, persona.id, selfProfileByEmployeeId]);

  const updateSelfPersonalProfile = useCallback(
    (patch: SelfPersonalProfileExtras) => {
      if (!canRunDemoMutation(sessionMode)) return;
      const empKey = persona.employeeId ?? persona.id;
      setSelfProfileByEmployeeId((prev) => {
        const next: Record<string, SelfPersonalProfileExtras> = {
          ...prev,
          [empKey]: {
            ...(prev[empKey] ?? {}),
            ...patch,
          },
        };
        try {
          localStorage.setItem(DEMO_SELF_PROFILE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore localStorage quota errors in Demo Preview
        }
        return next;
      });
      pushToast('Personal profile updated', 'Your Demo Preview personal details were saved.');
    },
    [persona.employeeId, persona.id, pushToast, sessionMode]
  );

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
    canUpdatePeople,
    canApproveLeave,
    canViewAllPayroll,
    canMakePayroll,
    canReviewPayroll,
    canLockPayroll,
    canExportPayroll,
    isEmployeeSelfService,
    canViewCompensation,
    canApproveForEmployee,
    addEmployee,
    updateEmployee,
    selfProfileExtras,
    updateSelfPersonalProfile,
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
