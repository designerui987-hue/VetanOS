import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { RoleCode } from '../data/vetanosSeed';
import { useRbac } from '../hooks/useRbac';
import {
  ProvisionEmployeeResponse,
  formatProvisioningError,
  provisionEmployeeViaCloudFunction,
  updateEmployeeAccountStatusViaCloudFunction,
} from '../services/accountProvisioningService';
import {
  getAssignableRoles,
  validatePasswordStrength,
} from '../services/provisioningPolicy';
import {
  ROLE_LABELS,
  UserAccountStatus,
  UserProfile,
  UserProfilePageCursor,
  listTenantUserProfiles,
} from '../services/userProfileService';

interface HrAccountManagementPanelProps {
  callerProfile: UserProfile;
}

export function HrAccountManagementPanel({ callerProfile }: HrAccountManagementPanelProps) {
  const { revalidateSession } = useAuth();
  const rbac = useRbac();
  const assignableRoles = getAssignableRoles(callerProfile.role);

  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [nextCursor, setNextCursor] = useState<UserProfilePageCursor | null>(null);
  const [hasMoreAccounts, setHasMoreAccounts] = useState(false);
  const [loadingMoreAccounts, setLoadingMoreAccounts] = useState(false);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [statusBusyUid, setStatusBusyUid] = useState<string | null>(null);
  const statusBusyRef = useRef<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [role, setRole] = useState<RoleCode>(assignableRoles[assignableRoles.length - 1] ?? 'EMPLOYEE');
  const [initialStatus, setInitialStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [autoGeneratePassword, setAutoGeneratePassword] = useState(true);
  const [customPassword, setCustomPassword] = useState('');
  const [showCustomPassword, setShowCustomPassword] = useState(false);

  const [provisioning, setProvisioning] = useState(false);
  const provisioningRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Ephemeral one-time credential confirmation (NEVER persisted to localStorage, Firestore, or logs)
  const [createdCredentials, setCreatedCredentials] = useState<ProvisionEmployeeResponse | null>(
    null
  );
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  const canViewUsers = rbac.can('administration.view_users', {
    tenantId: callerProfile.tenantId,
  });
  const canProvisionUsers =
    rbac.can('administration.provision_users', { tenantId: callerProfile.tenantId }) &&
    rbac.can('administration.assign_roles', { tenantId: callerProfile.tenantId }) &&
    assignableRoles.length > 0;

  const loadAccounts = useCallback(async () => {
    if (!canViewUsers) {
      setLoadingAccounts(false);
      return;
    }
    setLoadingAccounts(true);
    setListError(null);
    try {
      const page = await listTenantUserProfiles(callerProfile.tenantId, { pageSize: 30 });
      setAccounts(page.profiles);
      setNextCursor(page.nextCursor);
      setHasMoreAccounts(page.hasMore);
    } catch {
      setNextCursor(null);
      setHasMoreAccounts(false);
      setListError(
        'Unable to load tenant accounts from Firestore. Confirm Firestore rules are published for this database.'
      );
    } finally {
      setLoadingAccounts(false);
    }
  }, [callerProfile.tenantId, canViewUsers]);

  const handleLoadMoreAccounts = async () => {
    if (!nextCursor || loadingMoreAccounts || !canViewUsers) return;
    setLoadingMoreAccounts(true);
    try {
      const page = await listTenantUserProfiles(callerProfile.tenantId, {
        pageSize: 30,
        cursor: nextCursor,
      });
      setAccounts((prev) => {
        const seen = new Set(prev.map((a) => a.uid));
        return [...prev, ...page.profiles.filter((a) => !seen.has(a.uid))];
      });
      setNextCursor(page.nextCursor);
      setHasMoreAccounts(page.hasMore);
    } catch {
      setListError('Unable to load additional tenant accounts. Please retry.');
    } finally {
      setLoadingMoreAccounts(false);
    }
  };

  useEffect(() => {
    if (!canViewUsers) return;
    void loadAccounts();
  }, [canViewUsers, loadAccounts]);

  // Ensure one-time initial password is cleared if this component unmounts
  useEffect(() => {
    return () => {
      setCreatedCredentials(null);
    };
  }, []);

  // Defense-in-depth UI guard: render clean access-denied panel if unauthorized
  if (!canViewUsers && !canProvisionUsers) {
    return (
      <div
        role="alert"
        className="border border-[#f5c2c7] bg-[#fff5f5] p-5 flex items-start gap-3 text-[13.5px] text-[#991b1b]"
      >
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <div className="font-medium text-[#14161c]">
            Access Denied — Administration Permission Required
          </div>
          <p className="m-0 mt-1 text-[#4b5563]">
            Your verified role ({ROLE_LABELS[callerProfile.role]}) does not include permission to
            view or provision employee login accounts.
          </p>
        </div>
      </div>
    );
  }

  const handleProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (provisioningRef.current) return;

    setFormError(null);
    setCreatedCredentials(null);

    if (!autoGeneratePassword) {
      const pwError = validatePasswordStrength(customPassword);
      if (pwError) {
        setFormError(pwError);
        return;
      }
    }

    provisioningRef.current = true;
    setProvisioning(true);
    try {
      // Revalidate caller's own active status before privileged account provisioning
      const sessionValid = await revalidateSession();
      if (!sessionValid) {
        setFormError(
          'Your administrator session could not be verified as ACTIVE. Please refresh or sign in again.'
        );
        return;
      }

      const result = await provisionEmployeeViaCloudFunction({
        displayName: displayName.trim(),
        email: email.trim().toLowerCase(),
        employeeId: employeeId.trim(),
        role,
        tenantId: callerProfile.tenantId,
        status: initialStatus,
        initialPassword: autoGeneratePassword ? undefined : customPassword,
      });

      setCreatedCredentials(result);
      setDisplayName('');
      setEmail('');
      setEmployeeId('');
      setCustomPassword('');
      setCopiedCredentials(false);
      await loadAccounts();
    } catch (err) {
      setFormError(formatProvisioningError(err, 'provisionEmployeeAccount'));
    } finally {
      provisioningRef.current = false;
      setProvisioning(false);
    }
  };

  const handleStatusChange = async (target: UserProfile, nextStatus: UserAccountStatus) => {
    if (statusBusyRef.current) return;

    statusBusyRef.current = target.uid;
    setStatusBusyUid(target.uid);
    setListError(null);
    setStatusSuccess(null);

    try {
      // Revalidate caller's own active status before privileged account status change
      const sessionValid = await revalidateSession();
      if (!sessionValid) {
        setListError(
          'Your administrator session could not be verified as ACTIVE. Account status was not changed.'
        );
        return;
      }

      const result = await updateEmployeeAccountStatusViaCloudFunction({
        targetUid: target.uid,
        nextStatus,
      });

      const authSummary = result.authDisabled
        ? 'Firebase Authentication sign-in is now disabled.'
        : 'Firebase Authentication sign-in is now enabled.';
      setStatusSuccess(
        `${result.displayName} (${result.email}) status updated to ${result.status}. ${authSummary}`
      );
      await loadAccounts();
    } catch (err) {
      setListError(formatProvisioningError(err, 'updateEmployeeAccountStatus'));
    } finally {
      statusBusyRef.current = null;
      setStatusBusyUid(null);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return;
    try {
      const text = [
        `VetanOS Login Email: ${createdCredentials.email}`,
        `Initial Password: ${createdCredentials.initialPassword}`,
        `Tenant: ${createdCredentials.tenantId}`,
        `Role: ${ROLE_LABELS[createdCredentials.role]}`,
      ].join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedCredentials(true);
      setTimeout(() => setCopiedCredentials(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      {/* ONE-TIME INITIAL CREDENTIALS CONFIRMATION */}
      {createdCredentials && (
        <div role="status" className="border border-[#bbf7d0] bg-[#f0fdf4] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#15803d] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-[16px] font-medium text-[#14161c] m-0">
                  Employee Account Provisioned — Copy Initial Password Now
                </h3>
                <p className="text-[13px] text-[#374151] m-0 mt-1">
                  Share these credentials securely with{' '}
                  <strong className="text-[#14161c]">{createdCredentials.displayName}</strong>. For
                  security, this initial password is shown <strong>only once</strong> and is never
                  stored in Firestore or browser storage.
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss and clear initial password"
              onClick={() => setCreatedCredentials(null)}
              className="text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="border border-[#d1fae5] bg-white p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
            <div>
              <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                Company Login Email
              </div>
              <div className="font-medium text-[#14161c] mt-0.5">{createdCredentials.email}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                One-Time Initial Password
              </div>
              <code className="inline-block mt-0.5 px-2 py-0.5 bg-[#f7f8fa] border border-[#e6e7ea] text-[#14161c] text-[13px] font-medium">
                {createdCredentials.initialPassword}
              </code>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                Assigned Role &amp; Employee ID
              </div>
              <div className="text-[#14161c] mt-0.5">
                {ROLE_LABELS[createdCredentials.role]} · {createdCredentials.employeeId}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                Tenant &amp; Status
              </div>
              <div className="text-[#14161c] mt-0.5">
                {createdCredentials.tenantId} · {createdCredentials.status}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyCredentials()}
              className="h-[38px] px-4 bg-[#14161c] hover:bg-[#2c303a] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {copiedCredentials ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#4ade80]" />
                  <span>Credentials Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Login Credentials</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreatedCredentials(null)}
              className="h-[38px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13px] font-medium cursor-pointer transition-colors"
            >
              Dismiss &amp; Clear Password
            </button>
          </div>
        </div>
      )}

      {/* PROVISION NEW EMPLOYEE ACCOUNT FORM */}
      {canProvisionUsers && (
      <div className="border border-[#e6e7ea] bg-white">
        <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#2b8bf2]" />
            <h3 className="text-[14px] font-medium text-[#14161c] m-0">
              Provision Employee Login Account
            </h3>
          </div>
          <span className="text-[12px] text-[#7b7f8a]">
            Tenant locked to <code className="text-[#14161c]">{callerProfile.tenantId}</code>
          </span>
        </div>

        <form onSubmit={(e) => void handleProvisionSubmit(e)} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="hr-emp-name"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Employee full name
              </label>
              <input
                id="hr-emp-name"
                type="text"
                required
                placeholder="e.g. Priya Nair"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="hr-emp-email"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Company email
              </label>
              <input
                id="hr-emp-email"
                type="email"
                required
                placeholder="priya.nair@company.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="hr-emp-id"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Employee ID
              </label>
              <input
                id="hr-emp-id"
                type="text"
                required
                placeholder="emp-105"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="hr-emp-role"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Assigned role
              </label>
              <select
                id="hr-emp-role"
                value={role}
                onChange={(e) => setRole(e.target.value as RoleCode)}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] bg-white text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]} ({r})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="hr-emp-status"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Initial account status
              </label>
              <select
                id="hr-emp-status"
                value={initialStatus}
                onChange={(e) => setInitialStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                className="w-full h-[42px] px-3 border border-[#e6e7ea] bg-white text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="ACTIVE">ACTIVE (Ready after email verification)</option>
                <option value="INACTIVE">INACTIVE (Pending activation)</option>
              </select>
            </div>

            <div>
              <span className="block text-[12.5px] font-medium text-[#14161c] mb-1.5">
                Initial password mode
              </span>
              <div className="flex items-center gap-3 h-[42px] px-3 border border-[#e6e7ea] bg-[#fafbfc]">
                <label className="inline-flex items-center gap-2 text-[13px] text-[#14161c] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoGeneratePassword}
                    onChange={(e) => setAutoGeneratePassword(e.target.checked)}
                    className="accent-[#2b8bf2]"
                  />
                  <span>Generate secure password</span>
                </label>
              </div>
            </div>
          </div>

          {!autoGeneratePassword && (
            <div className="max-w-[360px]">
              <label
                htmlFor="hr-custom-pw"
                className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
              >
                Initial password (min 8 chars, letters + numbers)
              </label>
              <div className="relative">
                <input
                  id="hr-custom-pw"
                  type={showCustomPassword ? 'text' : 'password'}
                  required={!autoGeneratePassword}
                  value={customPassword}
                  onChange={(e) => setCustomPassword(e.target.value)}
                  className="w-full h-[42px] pl-3 pr-10 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showCustomPassword ? 'Hide initial password' : 'Show initial password'}
                  onClick={() => setShowCustomPassword((v) => !v)}
                  className="absolute right-0 top-0 h-[42px] w-[40px] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
                >
                  {showCustomPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="border border-[#f5c2c7] bg-[#fff5f5] px-4 py-3 text-[13px] text-[#991b1b] flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[12px] text-[#7b7f8a] m-0">
              Account creation runs on the trusted <code className="text-[#14161c]">provisionEmployeeAccount</code>{' '}
              Cloud Function. Passwords are never saved to Firestore.
            </p>
            <button
              type="submit"
              disabled={provisioning}
              className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
            >
              {provisioning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Provisioning Account...</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Provision Account</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
      )}

      {/* TENANT PROVISIONED ACCOUNTS DIRECTORY */}
      {canViewUsers && (
      <div className="border border-[#e6e7ea] bg-white">
        <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-medium text-[#14161c] m-0">
              Tenant User Accounts ({accounts.length})
            </h3>
            <p className="text-[12px] text-[#7b7f8a] m-0 mt-0.5">
              Status changes run through the trusted{' '}
              <code className="text-[#14161c]">updateEmployeeAccountStatus</code> Cloud Function to
              keep Firebase Authentication and Firestore strictly synchronized.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingAccounts || statusBusyUid !== null}
            onClick={() => void loadAccounts()}
            className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingAccounts ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {statusSuccess && (
          <div
            role="status"
            className="px-5 py-3 border-b border-[#bbf7d0] bg-[#f0fdf4] text-[13px] text-[#166534] flex items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803d]" />
              <span>{statusSuccess}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss status message"
              onClick={() => setStatusSuccess(null)}
              className="text-[#166534] hover:text-[#14161c] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {listError && (
          <div
            role="alert"
            className="px-5 py-3 border-b border-[#f5c2c7] bg-[#fff5f5] text-[13px] text-[#991b1b] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{listError}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[11.5px] uppercase tracking-[0.06em] text-[#7b7f8a]">
                <th className="py-2.5 px-4 font-medium">Employee</th>
                <th className="py-2.5 px-4 font-medium">Employee ID</th>
                <th className="py-2.5 px-4 font-medium">Assigned Role</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
              {loadingAccounts ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#7b7f8a]">
                    Loading tenant user accounts...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#7b7f8a]">
                    No user profiles returned for tenant {callerProfile.tenantId}.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const canManage = rbac.can('administration.update_user_status', {
                    tenantId: acc.tenantId,
                    targetUid: acc.uid,
                    targetRole: acc.role,
                    disallowSelf: true,
                  });
                  const isSelf = acc.uid === callerProfile.uid;
                  const rowBusy = statusBusyUid === acc.uid;
                  const anyBusy = statusBusyUid !== null;

                  return (
                    <tr key={acc.uid} className="hover:bg-[#fafbfc]">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#14161c]">
                          {acc.displayName}
                          {isSelf && (
                            <span className="ml-2 text-[11px] font-normal text-[#2b8bf2]">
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
                        <span
                          className={`text-[12px] font-medium ${
                            acc.status === 'ACTIVE'
                              ? 'text-[#15803d]'
                              : acc.status === 'SUSPENDED'
                                ? 'text-[#dc2626]'
                                : 'text-[#b45309]'
                          }`}
                        >
                          {acc.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canManage ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            {acc.status === 'ACTIVE' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={anyBusy}
                                  onClick={() => void handleStatusChange(acc, 'INACTIVE')}
                                  className="h-[32px] px-3 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  {rowBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7b7f8a]" />
                                  ) : (
                                    <UserX className="w-3.5 h-3.5 text-[#b45309]" />
                                  )}
                                  <span>{rowBusy ? 'Syncing...' : 'Deactivate'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={anyBusy}
                                  onClick={() => void handleStatusChange(acc, 'SUSPENDED')}
                                  className="h-[32px] px-3 border border-[#e6e7ea] hover:border-[#dc2626] disabled:opacity-50 text-[12px] font-medium text-[#991b1b] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  <Ban className="w-3.5 h-3.5 text-[#dc2626]" />
                                  <span>Suspend</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={anyBusy}
                                onClick={() => void handleStatusChange(acc, 'ACTIVE')}
                                className="h-[32px] px-3 border border-[#e6e7ea] hover:border-[#15803d] disabled:opacity-50 text-[12px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                {rowBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7b7f8a]" />
                                ) : (
                                  <UserCheck className="w-3.5 h-3.5 text-[#15803d]" />
                                )}
                                <span>{rowBusy ? 'Syncing...' : 'Activate'}</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[12px] text-[#7b7f8a]">
                            {isSelf ? 'Current session' : 'Restricted'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {hasMoreAccounts && (
          <div className="px-5 py-3.5 border-t border-[#e6e7ea] bg-[#fafbfc] flex justify-center">
            <button
              type="button"
              disabled={loadingMoreAccounts || statusBusyUid !== null}
              onClick={() => void handleLoadMoreAccounts()}
              className="h-[36px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              {loadingMoreAccounts && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Load More Accounts</span>
            </button>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
