import { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Database,
  KeyRound,
  Lock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useRbac } from '../hooks/useRbac';
import { ALL_PERMISSIONS, RBAC_MODULES, RbacModule } from '../rbac';
import { ROLE_LABELS, UserProfile } from '../services/userProfileService';
import { isDemoOnlyModule, type WorkspaceModule } from '../state/useHrmsStore';
import { AccountSecurityPanel } from './AccountSecurityPanel';
import { HrAccountManagementPanel } from './HrAccountManagementPanel';
import { PageHeader } from './ui';

interface LiveWorkspacePlaceholderProps {
  activeModule: WorkspaceModule;
  userProfile: UserProfile;
}

type LiveTab = 'status' | 'accounts' | 'security';

const MODULE_META: Partial<
  Record<
    WorkspaceModule,
    {
      eyebrow: string;
      title: string;
      collectionStatus: string;
      summary: string;
    }
  >
> = {
  dashboard: {
    eyebrow: 'Workspace Overview · Live Firebase Session',
    title: 'Executive Overview',
    collectionStatus: 'Awaiting Firestore HR data migrations',
    summary:
      'Live executive headcount, attendance, leave, and payroll KPIs will populate automatically once tenant-scoped Firestore collections are migrated.',
  },
  people: {
    eyebrow: 'Core HR · Live Firebase Session',
    title: 'People & Org Directory',
    collectionStatus: 'Firestore /employees collection locked (deny-by-default)',
    summary:
      'Employee directory records, reporting lines, and legal entity assignments are intentionally disabled until the People Firestore migration and rules are completed.',
  },
  attendance: {
    eyebrow: 'Time & Attendance · Live Firebase Session',
    title: 'Attendance & Shifts',
    collectionStatus: 'Firestore /attendance collection locked (deny-by-default)',
    summary:
      'Live IST clock-ins, shift rosters, and regularization approvals will be enabled once the tenant-scoped Attendance Firestore schema is deployed.',
  },
  leave: {
    eyebrow: 'Time & Leave · Live Firebase Session',
    title: 'Leave & Holidays',
    collectionStatus: 'Firestore /leaves collection locked (deny-by-default)',
    summary:
      'Live leave balances, holiday calendars, and approval queues will activate once the Leave Management Firestore migration is completed.',
  },
  payroll: {
    eyebrow: 'Finance & Statutory · Live Firebase Session',
    title: 'India Payroll Pipeline',
    collectionStatus: 'Firestore /payroll & /compensation collections locked (deny-by-default)',
    summary:
      'Live INR payroll cycles, EPF/ESIC/PT/TDS registers, and maker-checker locks will activate only after audited server-backed Payroll Firestore rules are deployed.',
  },
};

const RBAC_MODULE_LABELS: Record<RbacModule, string> = {
  dashboard: 'Dashboard',
  people: 'People',
  attendance: 'Attendance',
  leave: 'Leave',
  payroll: 'Payroll',
  compensation: 'Compensation',
  administration: 'Administration',
};

const MIGRATION_ROADMAP: Array<{
  moduleId: WorkspaceModule;
  name: string;
  scope: string;
  status: string;
}> = [
  {
    moduleId: 'dashboard',
    name: 'Identity, Email/Password Auth, RBAC Policy & HR Account Provisioning',
    scope: 'Firebase Auth + Firestore /users/{uid} + Cloud Functions + Centralized RBAC',
    status: 'Connected',
  },
  {
    moduleId: 'people',
    name: 'People & Org Directory',
    scope: 'Tenant-scoped employees & legal entities',
    status: 'Pending Firestore Migration',
  },
  {
    moduleId: 'attendance',
    name: 'Attendance & Regularization',
    scope: 'Date-scoped IST logs & shift rosters',
    status: 'Pending Firestore Migration',
  },
  {
    moduleId: 'leave',
    name: 'Leave & Holiday Calendars',
    scope: 'Leave balances & approval audit trail',
    status: 'Pending Firestore Migration',
  },
  {
    moduleId: 'payroll',
    name: 'India Payroll Pipeline',
    scope: 'Maker-checker cycles, statutory filings & payslips',
    status: 'Pending Firestore Migration',
  },
];

export function LiveWorkspacePlaceholder({
  activeModule,
  userProfile,
}: LiveWorkspacePlaceholderProps) {
  const rbac = useRbac();
  const canAccessAdmin =
    rbac.canAccessModule('administration') &&
    (rbac.can('administration.provision_users', { tenantId: userProfile.tenantId }) ||
      rbac.can('administration.view_users', { tenantId: userProfile.tenantId }));
  const canAccessActiveModule = isDemoOnlyModule(activeModule)
    ? false
    : rbac.canAccessModule(activeModule);

  const [activeTab, setActiveTab] = useState<LiveTab>(
    activeModule === 'people' && canAccessAdmin ? 'accounts' : 'status'
  );
  const meta = MODULE_META[activeModule] ?? MODULE_META.dashboard!;

  // Ensure users without administration permissions cannot view HR account controls
  const effectiveTab: LiveTab = activeTab === 'accounts' && !canAccessAdmin ? 'status' : activeTab;

  if (!canAccessActiveModule) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={meta.eyebrow} title={meta.title} />
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-6 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-[16px] font-medium text-[#14161c] m-0">
              Access Restricted for Current Role
            </h2>
            <p className="text-[13.5px] text-[#4b5563] m-0 max-w-[68ch] leading-relaxed">
              Your verified role ({ROLE_LABELS[userProfile.role]}) in tenant{' '}
              <code className="text-[#14161c]">{userProfile.tenantId}</code> is not authorized to
              access this module.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={meta.eyebrow} title={meta.title} />

      {/* Primary Live-Mode Status Banner */}
      <div className="border border-[#cce2fc] bg-[#f2f7fe] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#2b8bf2] shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h2 className="text-[18px] font-medium text-[#14161c] m-0">
              Firebase Authentication Connected — Live HR Data Not Yet Connected
            </h2>
            <p className="text-[14px] text-[#4b5563] m-0 max-w-[74ch] leading-relaxed">
              Your company email identity and provisioned Firestore profile are verified. To ensure
              sample records are never mistaken for real company data, local Demo Preview datasets
              are strictly isolated and disabled during live sessions. Employee, attendance, leave,
              and payroll modules will be enabled progressively as their tenant-scoped Firestore
              migrations are completed.
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-[#cce2fc] flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-[#4b5563]">
          <span className="inline-flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#2b8bf2]" />
            <span>{meta.collectionStatus}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#2b8bf2]" />
            <span>No Demo Preview data loaded or written to localStorage</span>
          </span>
        </div>
      </div>

      {/* Workspace Utility Tabs (HR Account Provisioning strictly gated by RBAC administration permissions) */}
      <div className="flex flex-wrap border-b border-[#e6e7ea] gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('status')}
          className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
            effectiveTab === 'status'
              ? 'border-[#2b8bf2] text-[#14161c]'
              : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Identity &amp; Migration Status</span>
        </button>

        {canAccessAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
              effectiveTab === 'accounts'
                ? 'border-[#2b8bf2] text-[#14161c]'
                : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>HR Account Provisioning</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
            effectiveTab === 'security'
              ? 'border-[#2b8bf2] text-[#14161c]'
              : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          <span>Account Security</span>
        </button>
      </div>

      {effectiveTab === 'accounts' && canAccessAdmin && (
        <HrAccountManagementPanel callerProfile={userProfile} />
      )}

      {effectiveTab === 'security' && <AccountSecurityPanel />}

      {effectiveTab === 'status' && (
        <>
          {/* Verified Provisioned Identity Grid */}
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#2b8bf2]" />
                <h3 className="text-[14px] font-medium text-[#14161c] m-0">
                  Verified Firestore Identity Profile
                </h3>
              </div>
              <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#15803d]">
                Status: {userProfile.status}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#e6e7ea]">
              <div className="p-4 border-b border-[#e6e7ea]">
                <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                  Employee Name
                </div>
                <div className="text-[15px] font-medium text-[#14161c] mt-1">
                  {userProfile.displayName}
                </div>
                <div className="text-[12.5px] text-[#7b7f8a] mt-0.5 truncate">
                  {userProfile.email}
                </div>
              </div>

              <div className="p-4 border-b border-[#e6e7ea]">
                <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                  Provisioned Tenant &amp; Employee ID
                </div>
                <div className="text-[15px] font-medium text-[#14161c] mt-1 tabular-nums">
                  {userProfile.tenantId}
                </div>
                <div className="text-[12.5px] text-[#7b7f8a] mt-0.5 tabular-nums">
                  Employee ID: {userProfile.employeeId}
                </div>
              </div>

              <div className="p-4 border-b border-[#e6e7ea]">
                <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                  Assigned Role (Tenant-Scoped)
                </div>
                <div className="text-[15px] font-medium text-[#14161c] mt-1">
                  {ROLE_LABELS[userProfile.role]}
                </div>
                <div className="text-[12.5px] text-[#7b7f8a] mt-0.5">
                  Role Code: <code className="text-[#14161c]">{userProfile.role}</code>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-[#fafbfc] text-[12.5px] text-[#7b7f8a]">
              {meta.summary}
            </div>
          </div>

          {/* Verified Tenant-Scoped RBAC Access Matrix Summary */}
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                <h3 className="text-[14px] font-medium text-[#14161c] m-0">
                  Verified Role-Based Access Scope
                </h3>
              </div>
              <span className="text-[12px] text-[#7b7f8a] tabular-nums">
                {rbac.permissions.length} of {ALL_PERMISSIONS.length} permissions active · Strictly
                bound to <code className="text-[#14161c]">{userProfile.tenantId}</code>
              </span>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              {RBAC_MODULES.map((mod) => {
                const modAllowed = rbac.canAccessModule(mod);
                const grantedInMod = rbac.permissions.filter((p) => p.startsWith(`${mod}.`));
                return (
                  <div
                    key={mod}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#14161c]">
                        {RBAC_MODULE_LABELS[mod]}
                      </div>
                      <div className="text-[12px] text-[#7b7f8a] truncate">
                        {grantedInMod.length > 0
                          ? grantedInMod.join(', ')
                          : 'No permissions granted for this role'}
                      </div>
                    </div>
                    <span
                      className={`text-[12px] font-medium whitespace-nowrap ${
                        modAllowed ? 'text-[#15803d]' : 'text-[#7b7f8a]'
                      }`}
                    >
                      {modAllowed ? `Authorized (${grantedInMod.length})` : 'Restricted'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Module Migration Status Table */}
          <div className="border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-medium text-[#14161c] m-0">
                Live Firestore Backend Readiness
              </h3>
              <span className="text-[12px] text-[#7b7f8a]">Phase 1 Foundation Active</span>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              {MIGRATION_ROADMAP.map((row) => {
                const isConnected = row.status === 'Connected';
                const isSelected = row.moduleId === activeModule;
                return (
                  <div
                    key={row.name}
                    className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isSelected ? 'bg-[#f8fbff]' : 'bg-white'
                    }`}
                  >
                    <div>
                      <div className="text-[14px] font-medium text-[#14161c]">{row.name}</div>
                      <div className="text-[12.5px] text-[#7b7f8a]">{row.scope}</div>
                    </div>
                    <span
                      className={`text-[12px] font-medium whitespace-nowrap ${
                        isConnected ? 'text-[#15803d]' : 'text-[#7b7f8a]'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
