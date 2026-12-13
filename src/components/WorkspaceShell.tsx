import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Briefcase,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Command,
  ExternalLink,
  FileText,
  FlaskConical,
  IndianRupee,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { PERSONAS } from '../data/vetanosSeed';
import { useRbac } from '../hooks/useRbac';
import type { RbacModule } from '../rbac';
import { HrmsStore, WorkspaceModule } from '../state/useHrmsStore';
import {
  MODULE_RBAC_MAP,
  isEmployeeSelfServiceRole,
  isWorkspaceModuleAuthorized,
} from '../rbac/moduleAccess';
import { ConfirmDialog, ModalDialog, PopoverMenu } from './ui';

interface WorkspaceShellProps {
  store: HrmsStore;
  onSignOut: () => void;
  onExitDemo: () => void;
  children: React.ReactNode;
}

const SIDEBAR_PREF_KEY = 'vetanos_sidebar_collapsed_v1';

const NAV_ITEMS: Array<{
  id: WorkspaceModule;
  label: string;
  section: string;
  demoOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Overview', section: 'Workspace', icon: LayoutDashboard },
  { id: 'people', label: 'People & Org', section: 'Core HR', icon: Users },
  { id: 'organization', label: 'Organization', section: 'Core HR', demoOnly: true, icon: Network },
  { id: 'onboarding', label: 'Onboarding', section: 'Core HR', demoOnly: true, icon: ClipboardCheck },
  { id: 'documents', label: 'Documents', section: 'Core HR', demoOnly: true, icon: FileText },
  { id: 'attendance', label: 'Attendance', section: 'Time & Leave', icon: Clock },
  { id: 'leave', label: 'Leave & Holidays', section: 'Time & Leave', icon: CalendarDays },
  { id: 'recruitment', label: 'Recruitment', section: 'Talent & Ops', demoOnly: true, icon: Briefcase },
  { id: 'performance', label: 'Performance', section: 'Talent & Ops', demoOnly: true, icon: TrendingUp },
  { id: 'expenses', label: 'Expenses', section: 'Talent & Ops', demoOnly: true, icon: Receipt },
  { id: 'assets', label: 'Assets', section: 'Talent & Ops', demoOnly: true, icon: Laptop },
  { id: 'payroll', label: 'India Payroll', section: 'Finance & Insights', icon: IndianRupee },
  { id: 'reports', label: 'Reports & Analytics', section: 'Finance & Insights', demoOnly: true, icon: TrendingUp },
  { id: 'settings', label: 'Company Settings', section: 'Administration', demoOnly: true, icon: Settings },
];

const MODULE_TITLES: Record<WorkspaceModule, string> = {
  dashboard: 'Executive Overview',
  people: 'People & Org Chart',
  organization: 'Organization Structure',
  onboarding: 'Employee Onboarding',
  documents: 'Employee Documents',
  attendance: 'Attendance & Shifts',
  leave: 'Leave & Holiday Calendar',
  recruitment: 'Recruitment Pipeline',
  performance: 'Performance & OKRs',
  expenses: 'Expense Claims',
  assets: 'IT & Asset Inventory',
  payroll: 'India Payroll Pipeline',
  reports: 'Reports & Analytics',
  settings: 'Company Settings & Roles',
};

export function WorkspaceShell({
  store,
  onSignOut,
  onExitDemo,
  children,
}: WorkspaceShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState(0);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const rbac = useRbac(store.isDemoPreview ? store.persona : null);
  const isEmployeePortal = isEmployeeSelfServiceRole(rbac.principal?.role ?? store.persona.role);
  const visibleNavItems = useMemo(() => {
    const employeeOverrides: Partial<Record<WorkspaceModule, { label: string; section: string }>> = {
      dashboard: { label: 'My Home', section: 'My Workspace' },
      attendance: { label: 'My Attendance', section: 'My Work' },
      leave: { label: 'My Leave & Holidays', section: 'My Work' },
      people: { label: 'My Profile', section: 'My Information' },
      documents: { label: 'My Documents', section: 'My Information' },
      payroll: { label: 'My Payslips', section: 'My Compensation' },
    };
    return NAV_ITEMS.filter((item) =>
      isWorkspaceModuleAuthorized(
        item.id,
        store.isDemoPreview,
        rbac.canAccessModule,
        rbac.principal?.role ?? store.persona.role
      )
    ).map((item) =>
      isEmployeePortal && employeeOverrides[item.id]
        ? { ...item, ...employeeOverrides[item.id] }
        : item
    );
  }, [isEmployeePortal, rbac, store.isDemoPreview, store.persona.role]);
  const canSearchEmployees =
    !isEmployeePortal &&
    (rbac.can('people.view_directory') ||
      rbac.can('people.view_team') ||
      rbac.can('people.view_all'));
  const canClockInOut = rbac.can('attendance.check_in');
  const activeModuleAuthorized = isWorkspaceModuleAuthorized(
    store.activeModule,
    store.isDemoPreview,
    rbac.canAccessModule,
    rbac.principal?.role ?? store.persona.role
  );

  const unreadCount = store.notifications.filter((n) => !n.read).length;

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
        setCmdQuery('');
        setCmdSelectedIdx(0);
      } else if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const commandResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const moduleEntries = visibleNavItems.map((item) => ({
      id: `mod-${item.id}`,
      group: 'Modules',
      title: item.label,
      subtitle: MODULE_TITLES[item.id],
      action: () => {
        store.setActiveModule(item.id);
        setCmdOpen(false);
      },
    }));

    const empEntries = canSearchEmployees
      ? store.employees.slice(0, 8).map((emp) => ({
          id: `emp-${emp.id}`,
          group: 'Employees',
          title: emp.name,
          subtitle: `${emp.code} · ${emp.designation} · ${emp.department}`,
          action: () => {
            store.setActiveModule('people');
            setCmdOpen(false);
            store.pushToast(`Located ${emp.name}`, `${emp.designation} (${emp.location})`);
          },
        }))
      : [];

    const quickEntries = [
      ...(store.isDemoPreview && canClockInOut
        ? [
            {
              id: 'act-clock',
              group: 'Quick Actions',
              title: 'Toggle Today Clock-In / Clock-Out',
              subtitle: 'Record live IST attendance timestamp (Demo Preview)',
              action: () => {
                store.clockToggleSelf();
                setCmdOpen(false);
              },
            },
          ]
        : []),
      {
        id: 'act-landing',
        group: 'Quick Actions',
        title: 'View VetanOS Landing Page',
        subtitle: 'Return to interactive sky-tear landing experience',
        action: () => {
          store.setView('landing');
          setCmdOpen(false);
        },
      },
      ...(store.isDemoPreview
        ? [
            {
              id: 'act-reset',
              group: 'Quick Actions',
              title: 'Reset Seeded Demo Data',
              subtitle: 'Restore Meridian Cloud & Apex FinTech records',
              action: () => {
                setCmdOpen(false);
                setResetConfirmOpen(true);
              },
            },
          ]
        : [
            {
              id: 'act-signout',
              group: 'Account',
              title: 'Sign Out of VetanOS',
              subtitle: 'End your authenticated Firebase session',
              action: () => {
                setCmdOpen(false);
                onSignOut();
              },
            },
          ]),
    ];

    const all = [...moduleEntries, ...quickEntries, ...empEntries];
    if (!q) return all;
    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [canClockInOut, canSearchEmployees, cmdQuery, onSignOut, store, visibleNavItems]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdOpen]);

  const activeEntityLabel =
    store.entityFilter === 'ALL'
      ? `All Entities (${store.tenantEntities.length})`
      : store.tenantEntities.find((e) => e.id === store.entityFilter)?.code ?? 'Entity';

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="h-full flex flex-col justify-between bg-white">
      <div>
        {/* Brand lockup — editorial white box + sharp controls */}
        <div
          className={`h-[60px] border-b border-[#e6e7ea] flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => store.setView('landing')}
            title="VetanOS — Return to Landing Page"
            className="inline-flex items-center gap-2.5 text-[#14161c] cursor-pointer whitespace-nowrap"
          >
            <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M3 17C3 9.268 9.268 3 17 3" stroke="#14161c" strokeWidth="2.6" strokeLinecap="square" />
              <path d="M8.5 17C8.5 12.305 12.305 8.5 17 8.5" stroke="#14161c" strokeWidth="2.1" strokeLinecap="square" />
            </svg>
            {!collapsed && (
              <span className="text-[20px] font-medium tracking-[-0.03em] leading-none">VetanOS</span>
            )}
          </button>

          {!collapsed && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => store.setView('landing')}
                title="View Landing Page"
                aria-label="View Landing Page"
                className="w-8 h-8 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] flex items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="hidden lg:flex w-8 h-8 border border-[#e6e7ea] hover:border-[#14161c] hover:text-[#14161c] items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Tenant Banner */}
        {!collapsed ? (
          <div className="px-4 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc]">
            <div className="text-[11px] uppercase tracking-[0.1em] text-[#7b7f8a] mb-0.5">
              {store.isLiveAuthenticated ? 'Provisioned Tenant' : 'Demo Preview Tenant'}
            </div>
            <div className="text-[14px] font-medium text-[#14161c] truncate">
              {store.persona.tenantName}
            </div>
            <div className="text-[12px] text-[#7b7f8a] tabular-nums truncate">
              {store.isLiveAuthenticated
                ? `Tenant ID: ${store.tenantId}`
                : `${store.allTenantEmployees.length} sample employees · INR (₹)`}
            </div>
          </div>
        ) : (
          <div className="py-2.5 border-b border-[#e6e7ea] flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="w-9 h-9 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] flex items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Links (grouped by section & filtered by centralized RBAC module access) */}
        <nav aria-label="HRMS modules" className="py-2 space-y-2">
          {visibleNavItems.map((item, idx) => {
            const Icon = item.icon;
            const active = store.activeModule === item.id;
            const prevSection = idx > 0 ? visibleNavItems[idx - 1].section : null;
            const showSectionHeader = !collapsed && item.section !== prevSection;
            const pendingBadge =
              item.id === 'leave'
                ? store.dashboardPendingLeaves.length
                : item.id === 'attendance'
                  ? store.dashboardPendingRegularizations.length
                  : 0;

            return (
              <React.Fragment key={item.id}>
                {showSectionHeader && (
                  <div className="px-4 pt-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7b7f8a]">
                    {item.section}
                  </div>
                )}
                <button
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    store.setActiveModule(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`relative w-full h-[40px] ${
                    collapsed ? 'px-0 justify-center' : 'px-4 justify-between'
                  } flex items-center text-[14px] whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#f2f7fe] text-[#14161c] font-medium'
                      : 'text-[#7b7f8a] hover:bg-[#f7f8fa] hover:text-[#14161c]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-0 bottom-0 w-[3px] bg-[#2b8bf2]"
                    />
                  )}
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#2b8bf2]' : 'text-[#7b7f8a]'}`} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && (
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {item.demoOnly && (
                        <span className="px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.06em] bg-[#f1f3f6] text-[#7b7f8a]">
                          Demo
                        </span>
                      )}
                      {pendingBadge > 0 && (
                        <span className="text-[12px] font-medium text-[#2b8bf2] tabular-nums">
                          {pendingBadge}
                        </span>
                      )}
                    </span>
                  )}
                  {collapsed && pendingBadge > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 right-3 w-[6px] h-[6px] bg-[#2b8bf2]"
                    />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Bottom Identity + Utility Footer */}
      {!collapsed ? (
        <div className="border-t border-[#e6e7ea] bg-[#fafbfc]/60 p-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5 px-1 min-w-0">
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-full border border-[#cce2fc] bg-[#eef5fd] text-[#1f78dc] text-[11.5px] font-medium flex items-center justify-center shrink-0 select-none"
            >
              {store.persona.name
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || 'VT'}
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[#14161c] truncate">
                {store.persona.name}
              </div>
              <div className="text-[12px] text-[#7b7f8a] truncate">{store.persona.roleLabel}</div>
              {store.isLiveAuthenticated && (
                <div className="text-[11px] text-[#2b8bf2] truncate mt-0.5">
                  {store.persona.email}
                </div>
              )}
            </div>
          </div>

          {store.isDemoPreview ? (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={store.resetDemoData}
                className="h-[34px] px-2 border border-[#e6e7ea] hover:border-[#14161c] text-[12px] font-medium text-[#14161c] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={onExitDemo}
                className="h-[34px] px-2 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] text-[12px] font-medium text-[#14161c] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Exit Demo</span>
              </button>
            </div>
          ) : (
            <div className="pt-1">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] font-medium text-[#14161c] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="border-t border-[#e6e7ea] py-3 flex flex-col items-center gap-2">
          {store.isDemoPreview && (
            <button
              type="button"
              onClick={store.resetDemoData}
              title="Reset Demo Data"
              aria-label="Reset Demo Data"
              className="w-9 h-9 border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] flex items-center justify-center cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={store.isDemoPreview ? onExitDemo : onSignOut}
            title={
              store.isDemoPreview
                ? `Exit Demo Preview (${store.persona.name})`
                : `Sign Out (${store.persona.email})`
            }
            aria-label={store.isDemoPreview ? 'Exit Demo Preview' : 'Sign Out'}
            className="w-9 h-9 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] text-[#14161c] flex items-center justify-center cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#bdbdbd] p-[6px] workspace-shell-frame">
      <div className="max-w-[1480px] mx-auto bg-white min-h-[calc(100vh-12px)] flex border border-[#e6e7ea] workspace-shell-frame">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 border-r border-[#e6e7ea] transition-[width] duration-200 halden-ease no-print ${
            sidebarCollapsed ? 'w-[64px]' : 'w-[248px]'
          }`}
        >
          {renderSidebarContent(sidebarCollapsed)}
        </aside>

        {/* Mobile Sidebar Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Workspace navigation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-50 lg:hidden bg-[#14161c]/45 flex no-print"
              onClick={(e) => {
                if (e.target === e.currentTarget) setMobileNavOpen(false);
              }}
            >
              <motion.div
                initial={{ x: -264 }}
                animate={{ x: 0 }}
                exit={{ x: -264 }}
                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                className="w-[264px] h-full bg-white border-r border-[#e6e7ea] shadow-xl"
              >
                {renderSidebarContent(false)}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Bar */}
          <header className="h-[60px] px-4 md:px-6 border-b border-[#e6e7ea] flex items-center justify-between gap-4 bg-white sticky top-0 z-20 no-print">
            {/* Left: Mobile toggle + Breadcrumb */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden w-9 h-9 bg-[#2b8bf2] text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-[13.5px] min-w-0">
                <span className="hidden sm:inline text-[#7b7f8a] whitespace-nowrap">
                  {store.persona.tenantName}
                </span>
                <span className="hidden sm:inline text-[#e6e7ea]">/</span>
                <span className="font-medium text-[#14161c] truncate">
                  {MODULE_TITLES[store.activeModule]}
                </span>
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Command Palette Trigger */}
              <button
                type="button"
                onClick={() => {
                  setCmdOpen(true);
                  setCmdQuery('');
                }}
                className="hidden md:inline-flex items-center gap-2 h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[13px] text-[#7b7f8a] hover:text-[#14161c] cursor-pointer whitespace-nowrap transition-colors"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Quick jump</span>
                <span className="ml-2 text-[11px] font-medium text-[#14161c] inline-flex items-center gap-0.5">
                  <Command className="w-3 h-3" />K
                </span>
              </button>

              {/* Legal Entity Selector (Demo Preview non-Employee roles only) */}
              {store.isDemoPreview && !isEmployeePortal && (
                <div className="relative flex items-center border border-[#e6e7ea] h-[36px] px-2.5 bg-white">
                  <Building2 className="w-3.5 h-3.5 text-[#2b8bf2] mr-1.5 shrink-0" />
                  <select
                    aria-label="Filter by legal entity"
                    value={store.entityFilter}
                    onChange={(e) => store.setEntityFilter(e.target.value)}
                    className="text-[13px] font-medium text-[#14161c] bg-transparent pr-1 focus:outline-none cursor-pointer"
                  >
                    <option value="ALL">All Entities ({store.tenantEntities.length})</option>
                    {store.tenantEntities.map((ent) => (
                      <option key={ent.id} value={ent.id}>
                        {ent.code} · {ent.ptState}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Notifications Popover */}
              <PopoverMenu
                open={notifOpen}
                onClose={() => setNotifOpen(false)}
                panelClassName="w-[320px] sm:w-[360px]"
                trigger={
                  <button
                    type="button"
                    aria-label="Notifications"
                    aria-expanded={notifOpen}
                    aria-haspopup="true"
                    onClick={() => {
                      setNotifOpen((o) => !o);
                      setRoleMenuOpen(false);
                    }}
                    className="relative w-[36px] h-[36px] border border-[#e6e7ea] hover:border-[#14161c] flex items-center justify-center text-[#14161c] cursor-pointer transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 bg-[#2b8bf2] text-white text-[10px] font-medium flex items-center justify-center tabular-nums">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                }
              >
                <div className="px-4 py-3 border-b border-[#e6e7ea] flex items-center justify-between">
                  <span className="text-[13.5px] font-medium text-[#14161c]">
                    Notifications ({unreadCount} unread)
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={store.markAllNotificationsRead}
                      className="text-[12px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-[320px] overflow-y-auto divide-y divide-[#e6e7ea]">
                  {store.notifications.length === 0 ? (
                    <div className="p-5 text-[13.5px] text-[#7b7f8a]">
                      No notifications for this tenant.
                    </div>
                  ) : (
                    store.notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          store.markNotificationRead(n.id);
                          store.setActiveModule(n.module);
                          setNotifOpen(false);
                        }}
                        className={`w-full text-left p-3.5 hover:bg-[#f7f8fa] transition-colors cursor-pointer ${
                          n.read ? 'opacity-70' : 'bg-[#f8fbff]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="text-[13.5px] font-medium text-[#14161c]">{n.title}</span>
                          <span className="text-[11.5px] text-[#7b7f8a] whitespace-nowrap">
                            {n.timestamp}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[#7b7f8a] m-0 leading-snug">{n.detail}</p>
                      </button>
                    ))
                  )}
                </div>
              </PopoverMenu>

              {/* Role Display: Demo Preview allows persona switching; Live Auth enforces fixed provisioned role */}
              {store.isDemoPreview ? (
                <PopoverMenu
                  open={roleMenuOpen}
                  onClose={() => setRoleMenuOpen(false)}
                  panelClassName="w-[290px]"
                  trigger={
                    <button
                      type="button"
                      aria-expanded={roleMenuOpen}
                      aria-haspopup="menu"
                      onClick={() => {
                        setRoleMenuOpen((o) => !o);
                        setNotifOpen(false);
                      }}
                      className="h-[36px] px-3 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <span className="hidden sm:inline">Demo: {store.persona.roleLabel}</span>
                      <span className="sm:hidden">Demo Role</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  }
                >
                  <div className="px-3.5 py-2.5 border-b border-[#e6e7ea] text-[12px] text-[#7b7f8a]">
                    Demo Preview Persona Switch ({activeEntityLabel})
                  </div>
                  <div className="divide-y divide-[#e6e7ea] max-h-[340px] overflow-y-auto">
                    {PERSONAS.map((p) => {
                      const isCur = p.id === store.persona.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            store.signInAs(p.id, store.activeModule);
                            setRoleMenuOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 hover:bg-[#f5f8fd] transition-colors cursor-pointer ${
                            isCur ? 'bg-[#f2f7fe]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[13.5px] font-medium text-[#14161c]">
                              {p.roleLabel}
                            </span>
                            {isCur && (
                              <span className="text-[11px] font-medium text-[#2b8bf2]">Active</span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a]">
                            {p.name} · {p.tenantName}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </PopoverMenu>
              ) : (
                <div className="flex items-center gap-2">
                  <div
                    title={`Authenticated role: ${store.persona.role} · Tenant: ${store.tenantId}`}
                    className="h-[36px] px-3 border border-[#cce2fc] bg-[#f2f7fe] text-[#14161c] text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#2b8bf2] shrink-0" />
                    <span className="hidden sm:inline">{store.persona.roleLabel}</span>
                    <span className="sm:hidden">{store.persona.role}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </header>

          {/* Explicit Demo Preview Isolation Banner */}
          {store.isDemoPreview && (
            <div className="px-4 md:px-6 py-2.5 border-b border-[#f3d19e] bg-[#fff9eb] flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#14161c] no-print">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-3.5 h-3.5 text-[#b45309] shrink-0" />
                <span>
                  <strong className="font-medium">Demo Preview Mode</strong> — Offline local sample
                  data in browser storage. Not connected to live Firestore records or a real
                  employee account.
                </span>
              </div>
              <button
                type="button"
                onClick={onExitDemo}
                className="text-[12px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Exit Demo &amp; Sign In
              </button>
            </div>
          )}

          {/* Active Module Content (RBAC module-access guard) */}
          <main className="flex-1 p-5 md:p-8 bg-white workspace-main-content">
            {activeModuleAuthorized ? (
              <motion.div
                key={store.activeModule}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {children}
              </motion.div>
            ) : (
              <div
                role="alert"
                className="max-w-[640px] border border-[#f5c2c7] bg-[#fff5f5] p-6 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                      Access Denied — Module Not Authorized
                    </h2>
                    <p className="text-[13.5px] text-[#4b5563] m-0 leading-relaxed">
                      Your assigned role ({store.persona.roleLabel}) does not have permission to
                      access {MODULE_TITLES[store.activeModule]} in this session.
                    </p>
                  </div>
                </div>
                {visibleNavItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => store.setActiveModule(visibleNavItems[0].id)}
                    className="h-[36px] px-4 bg-[#14161c] hover:bg-[#2c303a] text-white text-[13px] font-medium cursor-pointer transition-colors"
                  >
                    Return to {visibleNavItems[0].label}
                  </button>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={() => store.resetDemoData()}
        title="Reset Seeded Demo Data?"
        message="This will restore all synthetic Demo Preview employees, attendance logs, and leave requests back to their initial baseline. Live Firebase data is never affected."
        confirmLabel="Reset Demo Data"
        tone="danger"
      />

      {/* ================= ⌘K COMMAND PALETTE ================= */}
      <ModalDialog
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        ariaLabel="Quick jump command palette"
        maxWidthClass="max-w-[540px]"
        alignTop
        hideHeader
      >
        <div className="flex items-center gap-3 px-4 h-[52px] border-b border-[#e6e7ea]">
          <Search className="w-4 h-4 text-[#7b7f8a] shrink-0" />
          <input
            type="text"
            autoFocus
            value={cmdQuery}
            onChange={(e) => setCmdQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCmdSelectedIdx((prev) =>
                  commandResults.length > 0 ? (prev + 1) % commandResults.length : 0
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCmdSelectedIdx((prev) =>
                  commandResults.length > 0
                    ? (prev - 1 + commandResults.length) % commandResults.length
                    : 0
                );
              } else if (e.key === 'Enter' && commandResults[cmdSelectedIdx]) {
                e.preventDefault();
                commandResults[cmdSelectedIdx].action();
              }
            }}
            placeholder="Jump to module, employee, or payroll action..."
            className="flex-1 text-[14.5px] text-[#14161c] placeholder:text-[#7b7f8a] focus:outline-none"
          />
          <button
            type="button"
            aria-label="Close command palette"
            onClick={() => setCmdOpen(false)}
            className="text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-[#e6e7ea]">
          {commandResults.length === 0 ? (
            <div className="p-6 text-center text-[14px] text-[#7b7f8a]">
              No matching modules or employees found.
            </div>
          ) : (
            commandResults.map((res, idx) => (
              <button
                key={res.id}
                type="button"
                onMouseEnter={() => setCmdSelectedIdx(idx)}
                onClick={res.action}
                className={`w-full px-4 py-3 text-left flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                  idx === cmdSelectedIdx ? 'bg-[#f2f7fe]' : 'hover:bg-[#f5f8fd]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#14161c] truncate">{res.title}</div>
                  <div className="text-[12.5px] text-[#7b7f8a] truncate">{res.subtitle}</div>
                </div>
                <span className="text-[11.5px] text-[#7b7f8a] shrink-0">{res.group}</span>
              </button>
            ))
          )}
        </div>
      </ModalDialog>

      {/* ================= TOASTS ================= */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-[360px] no-print">
        <AnimatePresence>
          {store.toasts.map((t) => (
            <motion.div
              key={t.id}
              role="status"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              className="bg-[#14161c] text-white px-4 py-3 border border-[#2c303a] shadow-[0_14px_34px_rgba(20,22,28,0.28)] flex items-start justify-between gap-3"
            >
              <div>
                <div className="text-[13.5px] font-medium leading-snug">{t.title}</div>
                {t.detail && <div className="text-[12px] text-white/70 mt-0.5">{t.detail}</div>}
              </div>
              <button
                type="button"
                onClick={() => store.dismissToast(t.id)}
                className="text-white/60 hover:text-white cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
