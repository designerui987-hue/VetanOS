import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { RoleCode } from '../../data/vetanosSeed';
import { useRbac } from '../../hooks/useRbac';
import { SUPPORTED_ROLES } from '../../rbac';
import {
  formatProvisioningError,
  updateEmployeeAccountStatusViaCloudFunction,
} from '../../services/accountProvisioningService';
import {
  filterLiveUserProfiles,
  loadLiveTenantProfilesForPrincipal,
  resolveLivePeopleScope,
  validateLiveProfileEditRequest,
} from '../../services/peopleDashboardService';
import { getAssignableRoles } from '../../services/provisioningPolicy';
import {
  ROLE_LABELS,
  UserAccountStatus,
  UserProfile,
  UserProfilePageCursor,
  updateOwnDisplayName,
  updateTenantUserProfile,
} from '../../services/userProfileService';
import { WorkspaceModule } from '../../state/useHrmsStore';
import { AccountSecurityPanel } from '../AccountSecurityPanel';
import { HrAccountManagementPanel } from '../HrAccountManagementPanel';
import { EmptyState, PageHeader, SlideOverDrawer, StatusLabel } from '../ui';
import { LiveAuditLogsView } from './LiveAuditLogsView';
import { InvitationManagementPanel } from './InvitationManagementPanel';

interface LivePeopleViewProps {
  userProfile: UserProfile;
  onNavigate?: (module: WorkspaceModule) => void;
}

type LivePeopleTab = 'directory' | 'provision' | 'invitations' | 'auditLogs' | 'security';

function accessStatusMeta(status: UserAccountStatus) {
  if (status === 'ACTIVE') return { tone: 'ok' as const, label: 'ACTIVE' };
  if (status === 'SUSPENDED') return { tone: 'danger' as const, label: 'SUSPENDED' };
  return { tone: 'warn' as const, label: 'INACTIVE' };
}

export function LivePeopleView({ userProfile }: LivePeopleViewProps) {
  const { revalidateSession, refreshProfile } = useAuth();
  const rbac = useRbac();

  const liveScope = useMemo(() => resolveLivePeopleScope(rbac.principal), [rbac.principal]);
  const assignableRoles = useMemo(() => getAssignableRoles(userProfile.role), [userProfile.role]);

  const canProvisionAccounts =
    rbac.can('administration.provision_users', { tenantId: userProfile.tenantId }) &&
    rbac.can('administration.assign_roles', { tenantId: userProfile.tenantId }) &&
    assignableRoles.length > 0;
  const canViewAuditLogs = rbac.can('administration.view_audit_logs', {
    tenantId: userProfile.tenantId,
  });

  const [activeTab, setActiveTab] = useState<LivePeopleTab>('directory');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [nextCursor, setNextCursor] = useState<UserProfilePageCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(liveScope === 'tenant_accounts');
  const [loadError, setLoadError] = useState<string | null>(null);

  // Search & supported UserProfile filters
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleCode | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<UserAccountStatus | 'ALL'>('ALL');

  // Selected profile drawer + edit state
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editRole, setEditRole] = useState<RoleCode>('EMPLOYEE');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Self display-name edit state (for self_only roles)
  const [selfNameInput, setSelfNameInput] = useState(userProfile.displayName);
  const [selfEditBusy, setSelfEditBusy] = useState(false);
  const [selfEditError, setSelfEditError] = useState<string | null>(null);
  const [selfEditSuccess, setSelfEditSuccess] = useState<string | null>(null);

  // Cloud Function status-sync state
  const [statusBusyUid, setStatusBusyUid] = useState<string | null>(null);
  const statusBusyRef = useRef<string | null>(null);

  useEffect(() => {
    setSelfNameInput(userProfile.displayName);
  }, [userProfile.displayName]);

  const loadDirectory = useCallback(async () => {
    if (!rbac.principal || liveScope !== 'tenant_accounts') {
      setProfiles([]);
      setNextCursor(null);
      setHasMore(false);
      setLoadError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    const result = await loadLiveTenantProfilesForPrincipal(rbac.principal, undefined, {
      pageSize: 30,
    });
    if (result.status === 'error') {
      setProfiles([]);
      setNextCursor(null);
      setHasMore(false);
      setLoadError(
        result.error ||
          'Unable to load tenant user accounts from Firestore. Confirm Firestore rules are published.'
      );
    } else {
      setProfiles(result.profiles);
      setNextCursor(result.nextCursor ?? null);
      setHasMore(Boolean(result.hasMore));
      setLoadError(null);
    }
    setLoading(false);
  }, [liveScope, rbac.principal]);

  const handleLoadMore = async () => {
    if (!rbac.principal || !nextCursor || loadingMore || liveScope !== 'tenant_accounts') return;
    setLoadingMore(true);
    const result = await loadLiveTenantProfilesForPrincipal(rbac.principal, undefined, {
      pageSize: 30,
      cursor: nextCursor,
    });
    if (result.status === 'error') {
      setLoadError(result.error || 'Unable to load additional tenant user accounts.');
    } else {
      setProfiles((prev) => {
        const seen = new Set(prev.map((p) => p.uid));
        return [...prev, ...result.profiles.filter((p) => !seen.has(p.uid))];
      });
      setNextCursor(result.nextCursor ?? null);
      setHasMore(Boolean(result.hasMore));
    }
    setLoadingMore(false);
  };

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const filteredProfiles = useMemo(
    () =>
      filterLiveUserProfiles(rbac.principal, profiles, {
        query,
        role: roleFilter,
        status: statusFilter,
      }),
    [profiles, query, rbac.principal, roleFilter, statusFilter]
  );

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.uid === selectedUid && p.tenantId === userProfile.tenantId) ?? null,
    [profiles, selectedUid, userProfile.tenantId]
  );

  const effectiveTab: LivePeopleTab =
    activeTab === 'provision' && !canProvisionAccounts ? 'directory' : activeTab;

  const openProfileDrawer = (target: UserProfile) => {
    setSelectedUid(target.uid);
    setEditing(false);
    setEditName(target.displayName);
    setEditEmployeeId(target.employeeId);
    setEditRole(target.role);
    setEditError(null);
  };

  const canEditSelectedProfile = useMemo(() => {
    if (!selectedProfile || !rbac.principal) return false;
    const validation = validateLiveProfileEditRequest(rbac.principal, selectedProfile, {
      displayName: selectedProfile.displayName,
      employeeId: selectedProfile.employeeId,
      role: selectedProfile.role,
    });
    return validation.allowed;
  }, [rbac.principal, selectedProfile]);

  const canChangeSelectedAccessStatus = useMemo(() => {
    if (!selectedProfile) return false;
    return rbac.can('administration.update_user_status', {
      tenantId: selectedProfile.tenantId,
      targetUid: selectedProfile.uid,
      targetRole: selectedProfile.role,
      disallowSelf: true,
    });
  }, [rbac, selectedProfile]);

  const handleSaveSelectedEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile || !rbac.principal || editBusy) return;

    setEditError(null);
    setActionBanner(null);

    const isSelf = selectedProfile.uid === userProfile.uid;
    const validation = validateLiveProfileEditRequest(rbac.principal, selectedProfile, {
      displayName: editName,
      employeeId: isSelf ? selectedProfile.employeeId : editEmployeeId,
      role: isSelf ? selectedProfile.role : editRole,
    });

    if (!validation.allowed) {
      setEditError(validation.message);
      return;
    }

    setEditBusy(true);
    try {
      const sessionValid = await revalidateSession();
      if (!sessionValid) {
        setEditError('Your session could not be verified as ACTIVE. Please sign in again.');
        return;
      }

      if (isSelf) {
        await updateOwnDisplayName(userProfile.uid, editName);
        await refreshProfile();
        setActionBanner('Your display name was updated.');
      } else {
        await updateTenantUserProfile(userProfile, selectedProfile, {
          displayName: editName,
          employeeId: editEmployeeId,
          role: editRole,
        });
        setActionBanner(
          `Updated profile fields for ${editName.trim()} (${editEmployeeId.trim()}). Account access status remains unchanged.`
        );
      }
      setEditing(false);
      await loadDirectory();
    } catch (err) {
      setEditError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to save profile changes. Check permissions and try again.'
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleSaveSelfName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rbac.principal || selfEditBusy) return;

    setSelfEditError(null);
    setSelfEditSuccess(null);

    const validation = validateLiveProfileEditRequest(rbac.principal, userProfile, {
      displayName: selfNameInput,
    });
    if (!validation.allowed) {
      setSelfEditError(validation.message);
      return;
    }

    setSelfEditBusy(true);
    try {
      const sessionValid = await revalidateSession();
      if (!sessionValid) {
        setSelfEditError('Your session could not be verified as ACTIVE. Please sign in again.');
        return;
      }
      await updateOwnDisplayName(userProfile.uid, selfNameInput);
      await refreshProfile();
      setSelfEditSuccess('Display name updated in your verified Firestore profile.');
    } catch (err) {
      setSelfEditError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to update your display name. Please try again.'
      );
    } finally {
      setSelfEditBusy(false);
    }
  };

  const handleAccessStatusSync = async (target: UserProfile, nextStatus: UserAccountStatus) => {
    if (statusBusyRef.current) return;
    statusBusyRef.current = target.uid;
    setStatusBusyUid(target.uid);
    setEditError(null);
    setActionBanner(null);

    try {
      const sessionValid = await revalidateSession();
      if (!sessionValid) {
        setEditError('Your administrator session could not be verified as ACTIVE.');
        return;
      }
      const res = await updateEmployeeAccountStatusViaCloudFunction({
        targetUid: target.uid,
        nextStatus,
      });
      const authNote = res.authDisabled
        ? 'Firebase Authentication sign-in disabled.'
        : 'Firebase Authentication sign-in enabled.';
      setActionBanner(
        `Account access status for ${res.displayName} updated to ${res.status}. ${authNote}`
      );
      await loadDirectory();
    } catch (err) {
      setEditError(formatProvisioningError(err, 'updateEmployeeAccountStatus'));
    } finally {
      statusBusyRef.current = null;
      setStatusBusyUid(null);
    }
  };

  if (liveScope === 'none') {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Core HR · Live Firebase Session" title="People Access Restricted" />
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-6 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div>
            <div className="text-[15px] font-medium text-[#14161c]">
              Access Denied — People Permission Required
            </div>
            <p className="text-[13.5px] text-[#4b5563] m-0 mt-1">
              Your account is not authorized to view employee or profile records in tenant{' '}
              <code>{userProfile.tenantId}</code>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          liveScope === 'tenant_accounts'
            ? `People Foundation · Tenant ${userProfile.tenantId} · Live /users Directory`
            : `People Foundation · Self-Service Profile · Tenant ${userProfile.tenantId}`
        }
        title={liveScope === 'tenant_accounts' ? 'People & Provisioned Accounts' : 'My Employee Profile'}
        actions={
          <>
            {liveScope === 'tenant_accounts' && effectiveTab === 'directory' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadDirectory()}
                className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[13.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            {canProvisionAccounts && (
              <button
                type="button"
                onClick={() => setActiveTab('provision')}
                className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Provision Account</span>
              </button>
            )}
          </>
        }
      />

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap border-b border-[#e6e7ea] gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
            effectiveTab === 'directory'
              ? 'border-[#2b8bf2] text-[#14161c]'
              : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>
            {liveScope === 'tenant_accounts'
              ? `Tenant Directory (${profiles.length})`
              : 'My Profile'}
          </span>
        </button>

        {canProvisionAccounts && (
          <button
            type="button"
            onClick={() => setActiveTab('provision')}
            className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
              effectiveTab === 'provision'
                ? 'border-[#2b8bf2] text-[#14161c]'
                : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Provision &amp; Access Control</span>
          </button>
        )}

        {canProvisionAccounts && (
          <button
            type="button"
            onClick={() => setActiveTab('invitations')}
            className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
              effectiveTab === 'invitations'
                ? 'border-[#2b8bf2] text-[#14161c]'
                : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>Invitations</span>
          </button>
        )}

        {canViewAuditLogs && (
          <button
            type="button"
            onClick={() => setActiveTab('auditLogs')}
            className={`h-[40px] px-4 text-[13.5px] font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
              effectiveTab === 'auditLogs'
                ? 'border-[#2b8bf2] text-[#14161c]'
                : 'border-transparent text-[#7b7f8a] hover:text-[#14161c]'
            }`}
          >
            <ScrollText className="w-4 h-4" />
            <span>Audit Logs</span>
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

      {/* Tab 1: Trusted Account Provisioning (reuses existing Cloud Function flow) */}
      {effectiveTab === 'provision' && canProvisionAccounts && (
        <HrAccountManagementPanel callerProfile={userProfile} />
      )}

      {/* Tab 1b: Employee Invitations & Activation Lifecycle */}
      {effectiveTab === 'invitations' && canProvisionAccounts && (
        <InvitationManagementPanel callerProfile={userProfile} />
      )}

      {/* Tab 1c: Tenant Audit Log Viewer */}
      {effectiveTab === 'auditLogs' && canViewAuditLogs && (
        <LiveAuditLogsView callerProfile={userProfile} />
      )}

      {/* Tab 2: Account Security */}
      {effectiveTab === 'security' && <AccountSecurityPanel />}

      {/* Tab 3: Directory (Admin) OR Self Profile (Non-Admin) */}
      {effectiveTab === 'directory' && liveScope === 'tenant_accounts' && (
        <div className="space-y-5">
          {/* Honest Schema Separation Notice */}
          <div className="border border-[#cce2fc] bg-[#f2f7fe] px-4 py-3 text-[13px] text-[#374151] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <Database className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
              <span>
                Showing verified tenant <code className="text-[#14161c]">/users</code> records.{' '}
                <strong className="font-medium text-[#14161c]">Account Access Status</strong> is
                synchronized with Firebase Auth via{' '}
                <code className="text-[#14161c]">updateEmployeeAccountStatus</code>; extended HR{' '}
                <strong className="font-medium text-[#14161c]">Employment Status</strong>{' '}
                (<code className="text-[#14161c]">/employees</code>) remains locked until backend
                migration is approved.
              </span>
            </div>
          </div>

          {actionBanner && (
            <div
              role="status"
              className="border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 text-[13px] text-[#166534] flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803d]" />
                <span>{actionBanner}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setActionBanner(null)}
                className="text-[#166534] hover:text-[#14161c] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="border border-[#f5c2c7] bg-[#fff5f5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#991b1b]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="h-[34px] px-3.5 bg-[#14161c] hover:bg-[#2c303a] text-white text-[12.5px] font-medium cursor-pointer shrink-0 transition-colors"
              >
                Retry
              </button>
            </div>
          )}

          {/* Supported Field Search & Filters ONLY (displayName, email, employeeId, role, status) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search tenant employees"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by full name, company email, or employee ID..."
                className="w-full h-[42px] pl-9 pr-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div className="md:col-span-3">
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as RoleCode | 'ALL')}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="ALL">All Roles</option>
                {SUPPORTED_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                aria-label="Filter by account access status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as UserAccountStatus | 'ALL')}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="ALL">All Access Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="border border-[#e6e7ea] p-10 flex items-center justify-center gap-3 text-[14px] text-[#7b7f8a]">
              <Loader2 className="w-4 h-4 text-[#2b8bf2] animate-spin" />
              <span>Loading tenant directory for {userProfile.tenantId}...</span>
            </div>
          ) : filteredProfiles.length === 0 ? (
            <EmptyState
              message={
                profiles.length === 0
                  ? `No provisioned user profiles found for tenant ${userProfile.tenantId}.`
                  : 'No tenant accounts match the current search or filter criteria.'
              }
              actionLabel={profiles.length > 0 ? 'Clear Filters' : undefined}
              actionVariant="primary"
              onAction={
                profiles.length > 0
                  ? () => {
                      setQuery('');
                      setRoleFilter('ALL');
                      setStatusFilter('ALL');
                    }
                  : undefined
              }
            />
          ) : (
            <>
              {/* Mobile Stacked Cards */}
              <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
                {filteredProfiles.map((acc) => {
                  const st = accessStatusMeta(acc.status);
                  const isSelf = acc.uid === userProfile.uid;
                  return (
                    <button
                      key={acc.uid}
                      type="button"
                      onClick={() => openProfileDrawer(acc)}
                      className="w-full p-4 text-left hover:bg-[#f5f8fd] cursor-pointer space-y-2 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                            {acc.displayName}
                            {isSelf && (
                              <span className="ml-1.5 text-[11px] font-normal text-[#2b8bf2]">
                                (You)
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a] truncate">{acc.email}</div>
                        </div>
                        <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-[#7b7f8a] pt-2 border-t border-[#e6e7ea]">
                        <span className="tabular-nums text-[#14161c]">{acc.employeeId}</span>
                        <span>{ROLE_LABELS[acc.role]}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[760px]">
                  <thead>
                    <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Employee ID</th>
                      <th className="py-3 px-4">Assigned Role</th>
                      <th className="py-3 px-4">Account Access Status</th>
                      <th className="py-3 px-4">Employment Record</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6e7ea] text-[14px]">
                    {filteredProfiles.map((acc) => {
                      const st = accessStatusMeta(acc.status);
                      const isSelf = acc.uid === userProfile.uid;
                      return (
                        <tr
                          key={acc.uid}
                          onClick={() => openProfileDrawer(acc)}
                          className="hover:bg-[#f5f8fd] cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#14161c]">
                              {acc.displayName}
                              {isSelf && (
                                <span className="ml-2 text-[11.5px] font-normal text-[#2b8bf2]">
                                  (You)
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[#7b7f8a]">{acc.email}</div>
                          </td>
                          <td className="py-3 px-4 tabular-nums text-[#14161c]">{acc.employeeId}</td>
                          <td className="py-3 px-4">
                            <div className="text-[#14161c]">{ROLE_LABELS[acc.role]}</div>
                            <div className="text-[11.5px] text-[#7b7f8a]">{acc.role}</div>
                          </td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                          </td>
                          <td className="py-3 px-4 text-[12.5px] text-[#7b7f8a]">
                            Pending `/employees` migration
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {hasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="h-[38px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Load More Accounts</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Self-Service Profile View (for EMPLOYEE, MANAGER, PAYROLL_ADMIN, PAYROLL_REVIEWER) */}
      {effectiveTab === 'directory' && liveScope === 'self_only' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 border border-[#e6e7ea] bg-white">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                <h2 className="text-[15px] font-medium text-[#14161c] m-0">
                  My Verified Profile (`/users`)
                </h2>
              </div>
              <StatusLabel tone={accessStatusMeta(userProfile.status).tone}>
                Access: {userProfile.status}
              </StatusLabel>
            </div>

            <div className="p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px]">
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Full Name
                  </div>
                  <div className="font-medium text-[#14161c] mt-0.5">{userProfile.displayName}</div>
                </div>
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Company Email
                  </div>
                  <div className="font-medium text-[#14161c] mt-0.5 truncate">
                    {userProfile.email}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Employee ID
                  </div>
                  <div className="font-medium text-[#14161c] mt-0.5 tabular-nums">
                    {userProfile.employeeId}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Tenant ID (Immutable)
                  </div>
                  <div className="font-medium text-[#14161c] mt-0.5 tabular-nums">
                    {userProfile.tenantId}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Assigned Role (Immutable)
                  </div>
                  <div className="font-medium text-[#14161c] mt-0.5">
                    {ROLE_LABELS[userProfile.role]} ({userProfile.role})
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                    Employment Status (HR Record)
                  </div>
                  <div className="text-[#7b7f8a] mt-0.5">
                    Not yet connected (`/employees` locked)
                  </div>
                </div>
              </div>

              {/* Self-service displayName edit strictly matching firestore.rules */}
              <form
                onSubmit={(e) => void handleSaveSelfName(e)}
                className="pt-4 border-t border-[#e6e7ea] space-y-3"
              >
                <label
                  htmlFor="live-self-display-name"
                  className="block text-[12.5px] font-medium text-[#14161c]"
                >
                  Update My Display Name
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="live-self-display-name"
                    type="text"
                    required
                    maxLength={120}
                    value={selfNameInput}
                    onChange={(e) => setSelfNameInput(e.target.value)}
                    className="flex-1 h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={selfEditBusy || selfNameInput.trim() === userProfile.displayName}
                    className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-50 text-white text-[13.5px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {selfEditBusy ? 'Saving...' : 'Save Name'}
                  </button>
                </div>
                <p className="text-[12px] text-[#7b7f8a] m-0">
                  Role, tenant membership, employee ID, and account access status are protected by
                  Firestore Security Rules and can only be managed by authorized HR Administrators.
                </p>
                {selfEditError && (
                  <p role="alert" className="text-[12.5px] text-[#dc2626] m-0">
                    {selfEditError}
                  </p>
                )}
                {selfEditSuccess && (
                  <p role="status" className="text-[12.5px] text-[#15803d] m-0">
                    {selfEditSuccess}
                  </p>
                )}
              </form>
            </div>
          </div>

          <div className="xl:col-span-5 border border-[#e6e7ea] bg-[#fafbfc] p-5 space-y-3 h-fit">
            <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
              Directory &amp; Extended HR Scope
            </h3>
            <p className="text-[13px] text-[#4b5563] m-0 leading-relaxed">
              {userProfile.role === 'EMPLOYEE'
                ? 'Your Employee role is scoped strictly to your own profile and self-service records. Company directory administration and other employees’ profiles are restricted.'
                : 'Live `/users` listing is restricted to Tenant HR/Admin roles in Firestore Security Rules. Team and directory HR records (department, designation, manager hierarchy) will become available once the audited `/employees` backend collection is enabled.'}
            </p>
          </div>
        </div>
      )}

      {/* ================= LIVE PROFILE SLIDE-OVER DRAWER ================= */}
      <SlideOverDrawer
        open={Boolean(selectedProfile)}
        onClose={() => {
          setSelectedUid(null);
          setEditing(false);
          setEditError(null);
        }}
        title={selectedProfile?.displayName ?? ''}
        subtitle={
          selectedProfile
            ? `${ROLE_LABELS[selectedProfile.role]} · ${selectedProfile.employeeId}`
            : undefined
        }
      >
        {selectedProfile && (
          <div className="space-y-6">
            {/* Explicit Separation: Account Access Status vs Employment Status */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border border-[#e6e7ea] p-3.5 bg-[#fafbfc]">
                <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                  Account Access Status
                </div>
                <div className="mt-1">
                  <StatusLabel tone={accessStatusMeta(selectedProfile.status).tone}>
                    {selectedProfile.status}
                  </StatusLabel>
                </div>
                <div className="text-[11.5px] text-[#7b7f8a] mt-1">
                  Synchronized with Firebase Auth
                </div>
              </div>

              <div className="border border-[#e6e7ea] p-3.5 bg-[#fafbfc]">
                <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                  Employment Status (HR)
                </div>
                <div className="mt-1">
                  <StatusLabel tone="muted">Pending Backend</StatusLabel>
                </div>
                <div className="text-[11.5px] text-[#7b7f8a] mt-1">
                  `/employees` collection locked
                </div>
              </div>
            </div>

            {editError && (
              <div
                role="alert"
                className="border border-[#f5c2c7] bg-[#fff5f5] p-3.5 text-[13px] text-[#991b1b] flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            {/* Profile Details / Permitted Edit Form */}
            {!editing ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
                    Provisioned Identity Details
                  </h3>
                  {canEditSelectedProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(selectedProfile.displayName);
                        setEditEmployeeId(selectedProfile.employeeId);
                        setEditRole(selectedProfile.role);
                        setEditError(null);
                        setEditing(true);
                      }}
                      className="text-[12.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>
                        {selectedProfile.uid === userProfile.uid ? 'Edit Display Name' : 'Edit Profile'}
                      </span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 text-[13.5px]">
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Company Email</div>
                    <div className="font-medium text-[#14161c] truncate">
                      {selectedProfile.email}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Employee ID</div>
                    <div className="font-medium text-[#14161c] tabular-nums">
                      {selectedProfile.employeeId}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Tenant ID (Immutable)</div>
                    <div className="font-medium text-[#14161c] tabular-nums">
                      {selectedProfile.tenantId}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Assigned Role</div>
                    <div className="font-medium text-[#14161c]">
                      {ROLE_LABELS[selectedProfile.role]}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveSelectedEdit(e)} className="space-y-4">
                <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
                  {selectedProfile.uid === userProfile.uid
                    ? 'Edit My Display Name'
                    : 'Edit Permitted Profile Fields'}
                </h3>

                <div>
                  <label htmlFor="live-edit-name" className="block text-[12.5px] font-medium mb-1">
                    Full Name
                  </label>
                  <input
                    id="live-edit-name"
                    type="text"
                    required
                    maxLength={120}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                  />
                </div>

                {selectedProfile.uid !== userProfile.uid && (
                  <>
                    <div>
                      <label
                        htmlFor="live-edit-empid"
                        className="block text-[12.5px] font-medium mb-1"
                      >
                        Employee ID
                      </label>
                      <input
                        id="live-edit-empid"
                        type="text"
                        required
                        maxLength={64}
                        value={editEmployeeId}
                        onChange={(e) => setEditEmployeeId(e.target.value)}
                        className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="live-edit-role"
                        className="block text-[12.5px] font-medium mb-1"
                      >
                        Assigned Role (within your hierarchy)
                      </label>
                      <select
                        id="live-edit-role"
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as RoleCode)}
                        className="w-full h-[40px] px-3 border border-[#e6e7ea] bg-white text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                      >
                        {assignableRoles.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]} ({r})
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <p className="text-[12px] text-[#7b7f8a] m-0">
                  Tenant ID, email, and account access status cannot be altered by direct profile
                  edits.
                </p>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setEditError(null);
                    }}
                    className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#14161c] text-[13px] font-medium text-[#14161c] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editBusy}
                    className="h-[36px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-50 text-white text-[13px] font-medium cursor-pointer"
                  >
                    {editBusy ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}

            {/* Trusted Cloud Function Account Access Status Controls */}
            <div className="border-t border-[#e6e7ea] pt-5 space-y-3">
              <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
                Account Access Synchronization
              </h3>
              {canChangeSelectedAccessStatus ? (
                <div className="space-y-3">
                  <p className="text-[12.5px] text-[#7b7f8a] m-0">
                    Runs exclusively through the trusted{' '}
                    <code className="text-[#14161c]">updateEmployeeAccountStatus</code> Cloud
                    Function to keep Firebase Auth and Firestore synchronized.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectedProfile.status === 'ACTIVE' ? (
                      <>
                        <button
                          type="button"
                          disabled={statusBusyUid !== null}
                          onClick={() => void handleAccessStatusSync(selectedProfile, 'INACTIVE')}
                          className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5 text-[#b45309]" />
                          <span>
                            {statusBusyUid === selectedProfile.uid
                              ? 'Syncing...'
                              : 'Deactivate Access'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={statusBusyUid !== null}
                          onClick={() => void handleAccessStatusSync(selectedProfile, 'SUSPENDED')}
                          className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#dc2626] disabled:opacity-50 text-[12.5px] font-medium text-[#991b1b] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5 text-[#dc2626]" />
                          <span>Suspend Access</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={statusBusyUid !== null}
                        onClick={() => void handleAccessStatusSync(selectedProfile, 'ACTIVE')}
                        className="h-[36px] px-3.5 border border-[#e6e7ea] hover:border-[#15803d] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-[#15803d]" />
                        <span>
                          {statusBusyUid === selectedProfile.uid
                            ? 'Syncing...'
                            : 'Activate Access'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[12.5px] text-[#7b7f8a] m-0">
                  {selectedProfile.uid === userProfile.uid
                    ? 'Administrators cannot deactivate or suspend their own active session.'
                    : 'Account access status changes are restricted by role hierarchy.'}
                </p>
              )}
            </div>

            {/* Deferred Extended HR Fields Notice */}
            <div className="border-t border-[#e6e7ea] pt-5">
              <div className="p-3.5 border border-[#e6e7ea] bg-[#fafbfc] text-[12.5px] text-[#7b7f8a]">
                Extended HR employment details (department, designation, reporting manager,
                employment status, and compensation) are intentionally unavailable until the
                `/employees` Firestore schema and rules are approved and implemented.
              </div>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
