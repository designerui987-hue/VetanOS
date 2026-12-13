import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Clock,
  Database,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import { ALL_PERMISSIONS, RBAC_MODULES, RbacModule } from '../../rbac';
import {
  buildLiveDashboardModel,
  loadLiveTenantProfilesForPrincipal,
} from '../../services/peopleDashboardService';
import { ROLE_LABELS, UserProfile } from '../../services/userProfileService';
import { WorkspaceModule } from '../../state/useHrmsStore';
import { todayDisplayIst } from '../../utils/istDate';
import {
  DonutChartCard,
  EmptyState,
  KpiStrip,
  PageHeader,
  SkeletonKpiStrip,
  StatusLabel,
} from '../ui';

interface LiveDashboardViewProps {
  userProfile: UserProfile;
  onNavigate: (module: WorkspaceModule) => void;
}

const RBAC_MODULE_LABELS: Record<RbacModule, string> = {
  dashboard: 'Dashboard',
  people: 'People',
  attendance: 'Attendance',
  leave: 'Leave',
  payroll: 'Payroll',
  compensation: 'Compensation',
  administration: 'Administration',
};

const SCOPE_LABELS = {
  organization: 'Tenant Organization Scope',
  team: 'Reporting Team Scope',
  self: 'Employee Self-Service Scope',
  none: 'Restricted Scope',
} as const;

export function LiveDashboardView({ userProfile, onNavigate }: LiveDashboardViewProps) {
  const rbac = useRbac();
  const todayLabel = useMemo(() => todayDisplayIst(), []);

  const [tenantProfiles, setTenantProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const canListTenantUsers = rbac.can('administration.view_users', {
    tenantId: userProfile.tenantId,
  });

  const loadTenantSummary = useCallback(async () => {
    if (!rbac.principal || !canListTenantUsers) {
      setTenantProfiles([]);
      setLoadError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    const result = await loadLiveTenantProfilesForPrincipal(rbac.principal);
    if (result.status === 'error') {
      setTenantProfiles([]);
      setLoadError(
        result.error ||
          'Unable to load tenant accounts from Firestore. Confirm Firestore rules are published.'
      );
    } else {
      setTenantProfiles(result.profiles);
      setLoadError(null);
    }
    setLoading(false);
  }, [canListTenantUsers, rbac.principal]);

  useEffect(() => {
    void loadTenantSummary();
  }, [loadTenantSummary]);

  const model = useMemo(
    () => buildLiveDashboardModel(rbac.principal, tenantProfiles),
    [rbac.principal, tenantProfiles]
  );

  if (!model.authorized) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Workspace Overview · Live Firebase Session"
          title="Dashboard Access Restricted"
        />
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-6 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-[16px] font-medium text-[#14161c] m-0">
              Access Denied — Dashboard Permission Required
            </h2>
            <p className="text-[13.5px] text-[#4b5563] m-0 leading-relaxed">
              Your current session does not hold an active, verified profile authorized for{' '}
              <code>dashboard.view</code> in tenant <code>{userProfile.tenantId}</code>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const summary = model.tenantAccountSummary;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${ROLE_LABELS[userProfile.role]} · ${SCOPE_LABELS[model.scope]} · ${todayLabel} (IST)`}
        title={`Good day, ${userProfile.displayName.split(' ')[0]}`}
        actions={
          <>
            {model.canViewTenantAccounts && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadTenantSummary()}
                className="h-[42px] px-4 rounded-lg border border-[#e6e7ea] bg-white hover:border-[#14161c] disabled:opacity-50 text-[13.5px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('people')}
              className="h-[42px] px-5 rounded-lg bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>
                {model.canViewTenantAccounts ? 'Open People Directory' : 'My Employee Profile'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </>
        }
      />

      {/* Error State (Live Firestore read error — never falls back to demo seed data) */}
      {loadError && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
            <div>
              <div className="text-[14.5px] font-medium text-[#14161c]">
                Unable to load live tenant workforce summary
              </div>
              <p className="text-[13px] text-[#4b5563] m-0 mt-0.5">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadTenantSummary()}
            className="h-[36px] px-4 bg-[#14161c] hover:bg-[#2c303a] text-white text-[13px] font-medium cursor-pointer shrink-0 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Role-Aware Workforce Summary KPIs */}
      {model.canViewTenantAccounts ? (
        loading ? (
          <div className="border border-[#e6e7ea] bg-[#fafbfc] p-8 flex items-center justify-center gap-3 text-[14px] text-[#7b7f8a]">
            <Loader2 className="w-4 h-4 text-[#2b8bf2] animate-spin" />
            <span>Loading authorized tenant account summary for {userProfile.tenantId}...</span>
          </div>
        ) : summary ? (
          <KpiStrip
            items={[
              {
                id: 'provisioned-accounts',
                label: 'Provisioned Accounts',
                icon: <Users className="w-4 h-4" />,
                iconTone: 'accent',
                value: summary.totalAccounts,
                sub: `Tenant: ${summary.tenantId} (/users)`,
                onClick: () => onNavigate('people'),
              },
              {
                id: 'active-access',
                label: 'Active Access Accounts',
                icon: <ShieldCheck className="w-4 h-4" />,
                iconTone: summary.activeAccounts > 0 ? 'ok' : 'neutral',
                value: summary.activeAccounts,
                sub:
                  summary.totalAccounts > 0
                    ? `${Math.round((summary.activeAccounts / summary.totalAccounts) * 100)}% of provisioned users`
                    : 'No active accounts yet',
                subTone: summary.activeAccounts > 0 ? 'ok' : 'muted',
                onClick: () => onNavigate('people'),
              },
              {
                id: 'restricted-access',
                label: 'Inactive / Suspended',
                icon: <Lock className="w-4 h-4" />,
                iconTone:
                  summary.inactiveAccounts + summary.suspendedAccounts > 0 ? 'warn' : 'neutral',
                value: summary.inactiveAccounts + summary.suspendedAccounts,
                sub: `${summary.inactiveAccounts} inactive · ${summary.suspendedAccounts} suspended`,
                subTone:
                  summary.inactiveAccounts + summary.suspendedAccounts > 0 ? 'warn' : 'muted',
                onClick: () => onNavigate('people'),
              },
              {
                id: 'hr-collections',
                label: 'Live HR Modules',
                icon: <Database className="w-4 h-4" />,
                iconTone: 'accent',
                value: 'Active',
                sub: '/employees, /attendance, /leaves, /payroll live',
                subTone: 'accent',
              },
            ]}
          />
        ) : null
      ) : (
        <KpiStrip
          items={[
            {
              id: 'self-employee-id',
              label: 'My Employee ID',
              value: userProfile.employeeId,
              sub: `Tenant: ${userProfile.tenantId}`,
              onClick: () => onNavigate('people'),
            },
            {
              id: 'self-role',
              label: 'Verified Role',
              value: ROLE_LABELS[userProfile.role],
              sub: SCOPE_LABELS[model.scope],
            },
            {
              id: 'self-access-status',
              label: 'Account Access Status',
              value: userProfile.status,
              sub: 'Synchronized with Firebase Auth',
              subTone: userProfile.status === 'ACTIVE' ? 'ok' : 'warn',
            },
            {
              id: 'self-permissions',
              label: 'Active Permissions',
              value: `${rbac.permissions.length}/${ALL_PERMISSIONS.length}`,
              sub: 'Tenant-scoped RBAC policy',
              subTone: 'accent',
            },
          ]}
        />
      )}

      {/* Main 2-Column Responsive Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        {/* Left Column: Role-Appropriate Operational Overview */}
        <div className="xl:col-span-7 space-y-6">
          {model.canViewTenantAccounts ? (
            <div className="border border-[#e6e7ea] bg-white">
              <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                    Tenant Role Distribution (Live `/users`)
                  </h2>
                  <p className="text-[12px] text-[#7b7f8a] m-0 mt-0.5">
                    Real provisioned accounts strictly scoped to <code>{userProfile.tenantId}</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('people')}
                  className="text-[13px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
                >
                  Open Directory
                </button>
              </div>

              {loading ? (
                <div className="p-4">
                  <SkeletonKpiStrip count={2} />
                </div>
              ) : !summary || summary.roleBreakdown.length === 0 ? (
                <EmptyState
                  bordered={false}
                  message="No provisioned user profiles returned for this tenant yet."
                  actionLabel={model.canProvisionAccounts ? 'Provision Employee Account' : undefined}
                  onAction={model.canProvisionAccounts ? () => onNavigate('people') : undefined}
                />
              ) : (
                <div className="divide-y divide-[#e6e7ea]">
                  {summary.roleBreakdown.map((item) => {
                    const pct =
                      summary.totalAccounts > 0
                        ? Math.round((item.count / summary.totalAccounts) * 100)
                        : 0;
                    return (
                      <div
                        key={item.role}
                        className="px-5 py-3 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium text-[#14161c]">
                            {ROLE_LABELS[item.role]}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a]">{item.role}</div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="w-24 h-2 bg-[#f1f3f6] overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-[#2b8bf2]"
                              style={{ width: `${Math.max(8, pct)}%` }}
                            />
                          </div>
                          <span className="text-[13.5px] font-medium text-[#14161c] tabular-nums w-12 text-right">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="border border-[#e6e7ea] bg-white">
              <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                  <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                    {model.scope === 'team'
                      ? 'Team Dashboard Scope (Backend Pending)'
                      : 'Employee Self-Service Workspace'}
                  </h2>
                </div>
                <StatusLabel tone="accent">{SCOPE_LABELS[model.scope]}</StatusLabel>
              </div>
              <div className="p-5 space-y-3 text-[13.5px] text-[#4b5563] leading-relaxed">
                <p className="m-0">
                  {model.scope === 'team'
                    ? 'Your role is authorized for reporting-team visibility and approvals, not tenant-wide administration. Team headcount, attendance, and leave queues will populate automatically once the tenant-scoped /employees, /attendance, and /leaves backend collections are approved and enabled.'
                    : 'Your account is strictly scoped to your own verified profile and self-service records. Company-wide workforce metrics and other employees’ data are restricted by VetanOS RBAC policy.'}
                </p>
                <div className="pt-2 border-t border-[#e6e7ea] flex flex-wrap gap-4 text-[12px] text-[#7b7f8a]">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#2b8bf2]" />
                    <span>Zero Demo Preview records loaded in Live mode</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[#2b8bf2]" />
                    <span>No unauthorized Firestore queries executed</span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Live Business Modules Readiness (No Fabricated Business Metrics) */}
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                Live Module Data Readiness
              </h2>
              <span className="text-[12px] text-[#7b7f8a]">Strict Deny-by-Default</span>
            </div>
            <div className="divide-y divide-[#e6e7ea] text-[13.5px]">
              <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#14161c]">
                    Identity, RBAC &amp; Account Directory (`/users`)
                  </div>
                  <div className="text-[12px] text-[#7b7f8a]">
                    Firebase Auth + Firestore `/users/{'{uid}'}` + Trusted Provisioning &amp; Status
                    Sync
                  </div>
                </div>
                <StatusLabel tone="ok">Connected</StatusLabel>
              </div>
              <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#14161c]">
                    Extended HR Employee Records (`/employees`)
                  </div>
                  <div className="text-[12px] text-[#7b7f8a]">
                    Departments, designations, reporting lines, and employment status await approved
                    backend schema
                  </div>
                </div>
                <StatusLabel tone="muted">Locked / Pending</StatusLabel>
              </div>
              <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#14161c]">
                    Attendance &amp; Corrections (`/attendance`, `/attendanceCorrections`)
                  </div>
                  <div className="text-[12px] text-[#7b7f8a]">
                    Server-mediated Cloud Functions foundation built; direct client writes denied
                  </div>
                </div>
                <StatusLabel tone="accent">Functions Ready (Pending Deploy)</StatusLabel>
              </div>
              <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#14161c]">Leave &amp; India Payroll</div>
                  <div className="text-[12px] text-[#7b7f8a]">
                    `/leaves`, `/payroll`, `/compensation`, `/auditLogs` remain deny-by-default
                  </div>
                </div>
                <StatusLabel tone="muted">Deferred</StatusLabel>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Role-Appropriate Quick Actions & Verified Permission Scope */}
        <div className="xl:col-span-5 space-y-6">
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc]">
              <h2 className="text-[15px] font-medium text-[#14161c] m-0">Quick Actions</h2>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="w-full px-5 py-3.5 text-left hover:bg-[#f5f8fd] flex items-center justify-between gap-3 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[#14161c]">
                      Open Attendance &amp; Check-In
                    </div>
                    <div className="text-[12px] text-[#7b7f8a] truncate">
                      Server-timestamped IST attendance register and corrections
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#7b7f8a] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('people')}
                className="w-full px-5 py-3.5 text-left hover:bg-[#f5f8fd] flex items-center justify-between gap-3 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Users className="w-4 h-4 text-[#2b8bf2] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[#14161c]">
                      {model.canViewTenantAccounts
                        ? 'Browse Tenant People & Accounts'
                        : 'View & Edit My Profile Name'}
                    </div>
                    <div className="text-[12px] text-[#7b7f8a] truncate">
                      {model.canViewTenantAccounts
                        ? 'Search accounts, inspect profiles, manage access status'
                        : 'Review verified tenant identity and update display name'}
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#7b7f8a] shrink-0" />
              </button>

              {model.canProvisionAccounts && (
                <button
                  type="button"
                  onClick={() => onNavigate('people')}
                  className="w-full px-5 py-3.5 text-left hover:bg-[#f5f8fd] flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserPlus className="w-4 h-4 text-[#2b8bf2] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#14161c]">
                        Provision Employee Login Account
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] truncate">
                        Create tenant-locked account via trusted Cloud Function
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#7b7f8a] shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('people')}
                className="w-full px-5 py-3.5 text-left hover:bg-[#f5f8fd] flex items-center justify-between gap-3 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <KeyRound className="w-4 h-4 text-[#2b8bf2] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[#14161c]">
                      Account Security &amp; Password
                    </div>
                    <div className="text-[12px] text-[#7b7f8a] truncate">
                      Manage password reset and verified Firebase credentials
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#7b7f8a] shrink-0" />
              </button>
            </div>
          </div>

          {/* Verified Role-Based Access Scope */}
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#2b8bf2]" />
                <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                  Authorized Module Scope
                </h2>
              </div>
              <span className="text-[12px] text-[#7b7f8a] tabular-nums">
                {userProfile.tenantId}
              </span>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              {RBAC_MODULES.map((mod) => {
                const allowed = rbac.canAccessModule(mod);
                const count = rbac.permissions.filter((p) => p.startsWith(`${mod}.`)).length;
                return (
                  <div
                    key={mod}
                    className="px-5 py-2.5 flex items-center justify-between gap-2 text-[13px]"
                  >
                    <span className="font-medium text-[#14161c]">{RBAC_MODULE_LABELS[mod]}</span>
                    <span className={allowed ? 'text-[#15803d] font-medium' : 'text-[#7b7f8a]'}>
                      {allowed ? `Authorized (${count})` : 'Restricted'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Live Quick Actions & Verified Account Status Breakdown (No Synthetic Data) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
          <h2 className="text-[15px] font-medium text-[#14161c] m-0">
            Authorized Quick Actions
          </h2>
          <div className="flex flex-wrap gap-2">
            {rbac.canAccessModule('people') && (
              <button
                type="button"
                onClick={() => onNavigate('people')}
                className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[13px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-[#2b8bf2]" />
                <span>People &amp; Directory</span>
              </button>
            )}
            {rbac.canAccessModule('attendance') && (
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[13px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-[#2b8bf2]" />
                <span>Live Attendance</span>
              </button>
            )}
          </div>
          <p className="text-[12.5px] text-[#7b7f8a] m-0">
            Leave and Payroll analytics remain intentionally locked until tenant-scoped Firestore
            schemas are approved; zero synthetic metrics are shown in Live mode.
          </p>
        </div>

        {model.canViewTenantAccounts && summary && summary.totalAccounts > 0 && (
          <DonutChartCard
            title="Live Account Status Distribution"
            subtitle={`Verified Firestore /users records (${userProfile.tenantId})`}
            slices={[
              { label: 'Active', value: summary.activeAccounts, color: '#16a34a' },
              { label: 'Inactive', value: summary.inactiveAccounts, color: '#d97706' },
              { label: 'Suspended', value: summary.suspendedAccounts, color: '#dc2626' },
            ]}
          />
        )}
      </div>
    </div>
  );
}
