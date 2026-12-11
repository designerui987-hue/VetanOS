import React, { useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatAuthError } from '../services/authService';
import { validatePasswordStrength } from '../services/provisioningPolicy';

export function AccountSecurityPanel() {
  const { changePassword, userProfile } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const strengthErr = validatePasswordStrength(newPassword);
    if (strengthErr) {
      setError(strengthErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Your VetanOS password has been updated securely.');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code) {
        setError(formatAuthError(err));
      } else if (err instanceof Error && err.message) {
        setError(err.message);
      } else {
        setError('Unable to update password. Please verify your current password and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="border border-[#e6e7ea] bg-white">
      <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#2b8bf2]" />
          <h3 className="text-[14px] font-medium text-[#14161c] m-0">
            Account Security · Change Password
          </h3>
        </div>
        {userProfile && (
          <span className="text-[12px] text-[#7b7f8a] truncate">{userProfile.email}</span>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 max-w-[540px]">
        <p className="text-[13px] text-[#7b7f8a] m-0 leading-relaxed">
          Changing your password requires re-authenticating with your current password. Choose a
          strong password of at least 8 characters combining letters and numbers.
        </p>

        <div>
          <label
            htmlFor="sec-current-pw"
            className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
          >
            Current password
          </label>
          <div className="relative">
            <input
              id="sec-current-pw"
              type={showCurrent ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-[42px] pl-3 pr-10 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
            />
            <button
              type="button"
              aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
              onClick={() => setShowCurrent((v) => !v)}
              className="absolute right-0 top-0 h-[42px] w-[40px] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="sec-new-pw"
              className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
            >
              New password
            </label>
            <div className="relative">
              <input
                id="sec-new-pw"
                type={showNew ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-[42px] pl-3 pr-10 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-0 top-0 h-[42px] w-[40px] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="sec-confirm-pw"
              className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
            >
              Confirm new password
            </label>
            <input
              id="sec-confirm-pw"
              type={showNew ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[13.5px] text-[#14161c] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="border border-[#f5c2c7] bg-[#fff5f5] px-3.5 py-2.5 text-[13px] text-[#991b1b]">
            {error}
          </div>
        )}

        {success && (
          <div role="status" className="border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-[13px] text-[#166534] inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="h-[42px] px-5 bg-[#14161c] hover:bg-[#2c303a] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Updating Password...</span>
            </>
          ) : (
            <span>Update Password</span>
          )}
        </button>
      </form>
    </div>
  );
}
