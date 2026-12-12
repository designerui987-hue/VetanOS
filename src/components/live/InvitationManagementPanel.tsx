import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { RoleCode } from '../../data/vetanosSeed';
import { getAssignableRoles } from '../../services/provisioningPolicy';
import {
  callInviteEmployee,
  callListInvitations,
  callResendInvitation,
  callRevokeInvitation,
  formatInvitationError,
  type InvitationDto,
  type InvitationStatus,
} from '../../services/invitationService';
import { ROLE_LABELS, type UserProfile } from '../../services/userProfileService';
import { EmptyState, StatusLabel } from '../ui';

interface InvitationManagementPanelProps {
  callerProfile: UserProfile;
}

function invitationStatusTone(status: InvitationStatus): 'ok' | 'warn' | 'danger' | 'muted' {
  if (status === 'ACCEPTED') return 'ok';
  if (status === 'INVITED') return 'warn';
  if (status === 'REVOKED' || status === 'FAILED') return 'danger';
  return 'muted';
}

export function InvitationManagementPanel({ callerProfile }: InvitationManagementPanelProps) {
  const assignableRoles = getAssignableRoles(callerProfile.role);
  const [employeeIdInput, setEmployeeIdInput] = useState('');
  const [selectedRole, setSelectedRole] = useState<RoleCode>(
    assignableRoles.includes('EMPLOYEE') ? 'EMPLOYEE' : (assignableRoles[0] ?? 'EMPLOYEE')
  );
  const [sending, setSending] = useState(false);

  const [invitations, setInvitations] = useState<InvitationDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<InvitationStatus | 'ALL'>('ALL');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await callListInvitations({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        pageSize: 25,
      });
      setInvitations(res.invitations);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setInvitations([]);
      setNextCursor(null);
      setErrorMessage(formatInvitationError(err, 'listing invitations'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const res = await callListInvitations({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        pageSize: 25,
        cursor: nextCursor,
      });
      setInvitations((prev) => {
        const seen = new Set(prev.map((i) => i.invitationId));
        return [...prev, ...res.invitations.filter((i) => !seen.has(i.invitationId))];
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMessage(formatInvitationError(err, 'loading more invitations'));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmployeeId = employeeIdInput.trim();
    if (!cleanEmployeeId || sending) return;
    setSending(true);
    setErrorMessage(null);
    setBannerMessage(null);
    try {
      const inv = await callInviteEmployee({
        employeeId: cleanEmployeeId,
        role: selectedRole,
      });
      setEmployeeIdInput('');
      setBannerMessage(
        inv.status === 'INVITED'
          ? `Invitation dispatched to ${inv.workEmail} (${inv.employeeId}).`
          : `Invitation record created for ${inv.employeeId}, but email delivery failed. You can retry from the list below.`
      );
      await loadInvitations();
    } catch (err) {
      setErrorMessage(formatInvitationError(err, 'sending invitation'));
    } finally {
      setSending(false);
    }
  };

  const handleResend = async (invitation: InvitationDto) => {
    if (busyInvitationId) return;
    setBusyInvitationId(invitation.invitationId);
    setErrorMessage(null);
    setBannerMessage(null);
    try {
      const inv = await callResendInvitation({ invitationId: invitation.invitationId });
      setBannerMessage(
        inv.status === 'INVITED'
          ? `Invitation re-sent to ${inv.workEmail} (attempt ${inv.attemptCount}).`
          : `Resend attempt recorded for ${inv.employeeId}, but email delivery failed.`
      );
      await loadInvitations();
    } catch (err) {
      setErrorMessage(formatInvitationError(err, 'resending invitation'));
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleRevoke = async (invitation: InvitationDto) => {
    if (busyInvitationId) return;
    setBusyInvitationId(invitation.invitationId);
    setErrorMessage(null);
    setBannerMessage(null);
    try {
      await callRevokeInvitation({
        invitationId: invitation.invitationId,
      });
      setBannerMessage(`Invitation for ${invitation.employeeId} (${invitation.workEmail}) revoked.`);
      await loadInvitations();
    } catch (err) {
      setErrorMessage(formatInvitationError(err, 'revoking invitation'));
    } finally {
      setBusyInvitationId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[16px] font-medium text-[#14161c] m-0">
              Invite Employee to Activate Account
            </h2>
            <p className="text-[13px] text-[#7b7f8a] m-0 mt-1">
              Dispatches a secure Firebase email-verification and password-setup invitation to an
              existing employee record&apos;s company work email.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSendInvite(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label
              htmlFor="invite-employee-id"
              className="block text-[12px] font-medium text-[#14161c] mb-1"
            >
              Employee ID
            </label>
            <input
              id="invite-employee-id"
              type="text"
              required
              placeholder="e.g. EMP-1042"
              value={employeeIdInput}
              onChange={(e) => setEmployeeIdInput(e.target.value)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[13.5px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="invite-role"
              className="block text-[12px] font-medium text-[#14161c] mb-1"
            >
              Assigned Role
            </label>
            <select
              id="invite-role"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value as RoleCode)}
              className="w-full h-[40px] px-3 border border-[#e6e7ea] bg-white text-[13.5px] focus:border-[#2b8bf2] focus:outline-none"
            >
              {assignableRoles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]} ({role})
                </option>
              ))}
            </select>
          </div>

          <div>
            <button
              type="submit"
              disabled={sending || !employeeIdInput.trim()}
              className="w-full sm:w-auto h-[40px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-50 text-white text-[13.5px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              <span>{sending ? 'Sending...' : 'Send Invitation'}</span>
            </button>
          </div>
        </form>
      </div>

      {bannerMessage && (
        <div
          role="status"
          className="border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[13px] text-[#166534] flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-3.5 text-[13px] text-[#991b1b] flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="border border-[#e6e7ea] bg-white">
        <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[14.5px] font-medium text-[#14161c]">
            Tenant Invitations ({invitations.length})
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter invitations by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as InvitationStatus | 'ALL')}
              className="h-[34px] px-2.5 border border-[#e6e7ea] bg-white text-[12.5px] text-[#14161c]"
            >
              <option value="ALL">All statuses</option>
              <option value="INVITED">INVITED</option>
              <option value="ACCEPTED">ACCEPTED</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="REVOKED">REVOKED</option>
              <option value="FAILED">FAILED</option>
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadInvitations()}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 bg-white text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-[13.5px] text-[#7b7f8a]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading invitations...</span>
          </div>
        ) : invitations.length === 0 ? (
          <div className="p-6">
            <EmptyState
              message="No invitations found. Send an invitation above to onboard an employee with email and password activation."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[760px]">
              <thead>
                <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                  <th className="py-3 px-4">Employee ID</th>
                  <th className="py-3 px-4">Work Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Attempts</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
                {invitations.map((inv) => {
                  const canResend =
                    inv.status === 'INVITED' || inv.status === 'EXPIRED' || inv.status === 'FAILED';
                  const canRevoke = inv.status === 'INVITED' || inv.status === 'FAILED';
                  const isBusy = busyInvitationId === inv.invitationId;
                  return (
                    <tr key={inv.invitationId} className="hover:bg-[#fafbfc]">
                      <td className="py-3 px-4 font-medium tabular-nums text-[#14161c]">
                        {inv.employeeId}
                      </td>
                      <td className="py-3 px-4 text-[#14161c]">{inv.workEmail}</td>
                      <td className="py-3 px-4 text-[#4b5563]">
                        {ROLE_LABELS[inv.role]} ({inv.role})
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel tone={invitationStatusTone(inv.status)}>
                          {inv.status}
                        </StatusLabel>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[#4b5563]">{inv.attemptCount}</td>
                      <td className="py-3 px-4 tabular-nums text-[#7b7f8a] text-[12.5px]">
                        {new Date(inv.expiresAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canResend && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResend(inv)}
                              className="h-[30px] px-2.5 border border-[#e6e7ea] hover:border-[#2b8bf2] disabled:opacity-50 text-[12px] font-medium text-[#14161c] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Resend</span>
                            </button>
                          )}
                          {canRevoke && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevoke(inv)}
                              className="h-[30px] px-2.5 border border-[#e6e7ea] hover:border-[#dc2626] disabled:opacity-50 text-[12px] font-medium text-[#991b1b] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor && (
          <div className="p-4 border-t border-[#e6e7ea] flex justify-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="h-[36px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Load More Invitations</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
