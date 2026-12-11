import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HALDEN_ASSETS, PERSONAS } from '../data/vetanosSeed';
import { currentFiscalYearLabelIst, currentMonthLabelIst } from '../utils/istDate';

interface LoginViewProps {
  onBackToLanding: () => void;
  onEnterWorkspace: () => void;
  onEnterDemoPreview: (personaId: string) => void;
}

export function LoginView({
  onBackToLanding,
  onEnterWorkspace,
  onEnterDemoPreview,
}: LoginViewProps) {
  const {
    authReady,
    signingIn,
    firebaseUser,
    userProfile,
    authError,
    access,
    loginWithEmailPassword,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerificationStatus,
    logout,
    refreshProfile,
    clearAuthError,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  const [copiedUid, setCopiedUid] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const activePayrollMonth = currentMonthLabelIst();
  const activeFiscalYear = currentFiscalYearLabelIst();

  const handleCopyUid = async () => {
    if (!firebaseUser?.uid) return;
    try {
      await navigator.clipboard.writeText(firebaseUser.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // ignore clipboard unavailability
    }
  };

  const handleRefreshProfile = async () => {
    setRefreshing(true);
    try {
      await refreshProfile();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    const ok = await loginWithEmailPassword(email, password);
    if (ok) {
      // Immediately clear plaintext password from component memory after authentication
      setPassword('');
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetBusy(true);
    setResetFeedback(null);
    try {
      const res = await sendPasswordReset(resetEmail);
      setResetFeedback(res);
    } finally {
      setResetBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setVerificationBusy(true);
    setVerificationNotice(null);
    try {
      await resendVerificationEmail();
      setVerificationNotice(
        'Verification email sent. Check your company inbox and spam folder, then click "Check Verification Status".'
      );
    } catch {
      setVerificationNotice(
        'Unable to send a new verification email right now. Please wait a minute and try again.'
      );
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    setVerificationBusy(true);
    setVerificationNotice(null);
    try {
      const verified = await refreshVerificationStatus();
      if (!verified) {
        setVerificationNotice(
          'Your email is still marked unverified. Open the link in your inbox, then click Check Verification Status again.'
        );
      }
    } finally {
      setVerificationBusy(false);
    }
  };

  const canShowDemoPreview = authReady && !firebaseUser;

  return (
    <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex flex-col">
      <div className="max-w-[1480px] w-full mx-auto bg-white flex-1 flex flex-col">
        {/* Top bar */}
        <header className="h-[60px] px-5 md:px-8 border-b border-[#e6e7ea] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <svg className="w-[18px] h-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M3 17C3 9.268 9.268 3 17 3"
                stroke="#14161c"
                strokeWidth="2.6"
                strokeLinecap="square"
              />
              <path
                d="M8.5 17C8.5 12.305 12.305 8.5 17 8.5"
                stroke="#14161c"
                strokeWidth="2.1"
                strokeLinecap="square"
              />
            </svg>
            <span className="text-[20px] font-medium tracking-[-0.03em] text-[#14161c]">
              VetanOS
            </span>
            <span className="hidden sm:inline text-[13px] text-[#7b7f8a]">· Enterprise HRMS</span>
          </div>

          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-2 text-[14px] font-medium text-[#7b7f8a] hover:text-[#14161c] cursor-pointer whitespace-nowrap transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to landing</span>
          </button>
        </header>

        {/* Two-column editorial layout */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12">
          {/* Left column: Visual & Security Context */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#e6e7ea] flex flex-col justify-between p-7 md:p-10 bg-[#fafbfc]">
            <div>
              <p className="text-[12.5px] font-medium text-[#2b8bf2] mb-3">
                HR-Provisioned Email &amp; Password Access
              </p>
              <h1
                className="font-serif-editorial text-[#14161c] m-0 mb-4"
                style={{
                  fontSize: 'clamp(34px, 3.2vw, 48px)',
                  lineHeight: 0.98,
                  letterSpacing: '-0.04em',
                }}
              >
                Sign in to your
                <br />
                VetanOS workspace
              </h1>
              <p className="text-[15px] text-[#7b7f8a] max-w-[38ch] mb-8">
                Employee accounts are provisioned exclusively by your HR or Tenant Administrator.
                Use your company email and password to authenticate against your tenant-scoped
                VetanOS profile.
              </p>

              {/* Editorial preview strip */}
              <div className="border border-[#e6e7ea] bg-white overflow-hidden">
                <div className="relative h-[168px] overflow-hidden bg-[#2f7bd8]">
                  <img
                    src={HALDEN_ASSETS.statues}
                    alt="VetanOS architectural visual"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#14161c]/70 via-[#14161c]/15 to-transparent" />
                  <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between text-white">
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.12em] text-white/80">
                        Active Payroll Cycle
                      </div>
                      <div className="font-serif-editorial text-[24px] leading-tight">
                        {activePayrollMonth}
                      </div>
                    </div>
                    <div className="text-right tabular-nums text-[12.5px] text-white/90">
                      <div>EPF · ESIC · State PT</div>
                      <div>New &amp; Old TDS</div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 divide-x divide-[#e6e7ea] text-left">
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Sign-In Method</div>
                    <div className="text-[15px] font-medium text-[#14161c]">Email &amp; Password</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Profile Store</div>
                    <div className="text-[15px] font-medium text-[#14161c]">Firestore</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Provisioning</div>
                    <div className="text-[15px] font-medium text-[#14161c]">HR-Only</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-[#e6e7ea] flex items-center justify-between text-[13px] text-[#7b7f8a]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                <span>No public self-registration · Tenant-isolated RBAC</span>
              </span>
              <span>{activeFiscalYear}</span>
            </div>
          </div>

          {/* Right column: Email/Password Authentication + Isolated Demo Preview */}
          <div className="lg:col-span-7 p-7 md:p-10 flex flex-col justify-between gap-8">
            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <span className="text-[11.5px] font-medium uppercase tracking-[0.12em] text-[#2b8bf2]">
                  Workspace Sign-In
                </span>
                {firebaseUser && (
                  <span className="text-[12px] text-[#7b7f8a] truncate">
                    {firebaseUser.email ?? firebaseUser.uid}
                  </span>
                )}
              </div>

              {/* 1. LOADING / RESTORING SESSION */}
              {access.liveStatus === 'loading' && (
                <div className="border border-[#e6e7ea] bg-[#fafbfc] p-6 space-y-3">
                  <div className="flex items-center gap-3 text-[#14161c]">
                    <Loader2 className="w-5 h-5 text-[#2b8bf2] animate-spin shrink-0" />
                    <div>
                      <div className="text-[16px] font-medium">
                        Verifying VetanOS session &amp; profile
                      </div>
                      <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-0.5">
                        Checking Firebase Authentication session and retrieving your provisioned
                        HRMS profile...
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. EMAIL VERIFICATION PENDING SCREEN */}
              {access.liveStatus === 'email_unverified' && firebaseUser && (
                <div
                  role="alert"
                  className="border border-[#f3d19e] bg-[#fff9eb] p-6 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <MailCheck className="w-5 h-5 text-[#b45309] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-[18px] font-medium text-[#14161c] m-0">
                        Verify your company email address
                      </h2>
                      <p className="text-[14px] text-[#4b5563] m-0 mt-1.5 leading-relaxed">
                        Workspace access requires a verified company email address. Please open the
                        verification link sent to{' '}
                        <strong className="text-[#14161c]">
                          {firebaseUser.email ?? 'your account'}
                        </strong>
                        , then check verification status below.
                      </p>
                    </div>
                  </div>

                  {verificationNotice && (
                    <div className="border border-[#e6e7ea] bg-white px-4 py-3 text-[13px] text-[#14161c]">
                      {verificationNotice}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={verificationBusy}
                      onClick={() => void handleCheckVerification()}
                      className="h-[42px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <RefreshCw className={`w-4 h-4 ${verificationBusy ? 'animate-spin' : ''}`} />
                      <span>Check Verification Status</span>
                    </button>
                    <button
                      type="button"
                      disabled={verificationBusy}
                      onClick={() => void handleResendVerification()}
                      className="h-[42px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-60 text-[#14161c] text-[13.5px] font-medium cursor-pointer transition-colors"
                    >
                      Resend Verification Email
                    </button>
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="h-[42px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 3. AUTHENTICATED & ACTIVE PROFILE */}
              {access.liveStatus === 'authenticated_active' && userProfile && (
                <div className="border border-[#cce2fc] bg-[#f2f7fe] p-6 space-y-5">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[#2b8bf2] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-[18px] font-medium text-[#14161c] m-0">
                        Verified VetanOS Account
                      </h2>
                      <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1">
                        Signed in as{' '}
                        <strong className="text-[#14161c]">{userProfile.displayName}</strong> (
                        {userProfile.email}) · Tenant{' '}
                        <code className="text-[12.5px] text-[#14161c]">{userProfile.tenantId}</code>{' '}
                        · Role <strong className="text-[#14161c]">{userProfile.role}</strong>.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onEnterWorkspace}
                      className="h-[44px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>Continue to Workspace</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="h-[44px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 4. ACCESS DENIED (MISSING / INACTIVE / SUSPENDED / INVALID PROFILE) */}
              {access.liveStatus === 'access_denied' && firebaseUser && (
                <div
                  role="alert"
                  className="border border-[#f5c2c7] bg-[#fff5f5] p-6 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <h2 className="text-[18px] font-medium text-[#14161c] m-0">
                        {access.denialTitle ?? 'Workspace Access Denied'}
                      </h2>
                      <p className="text-[14px] text-[#4b5563] m-0 mt-1.5 leading-relaxed">
                        {access.denialMessage ??
                          'Your account is awaiting HR administrator activation.'}
                      </p>
                    </div>
                  </div>

                  <div className="border border-[#e6e7ea] bg-white p-4 space-y-2 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#7b7f8a]">Signed-in company account</span>
                      <span className="font-medium text-[#14161c] truncate">
                        {firebaseUser.email ?? 'No email available'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#e6e7ea]">
                      <span className="text-[#7b7f8a]">Firebase UID (for HR administrator)</span>
                      <div className="flex items-center gap-2 min-w-0">
                        <code className="text-[12px] text-[#14161c] bg-[#f7f8fa] px-2 py-0.5 border border-[#e6e7ea] truncate max-w-[220px]">
                          {firebaseUser.uid}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyUid()}
                          className="h-[28px] px-2 border border-[#e6e7ea] hover:border-[#14161c] text-[12px] text-[#14161c] inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                        >
                          {copiedUid ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#16a34a]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={() => void handleRefreshProfile()}
                      className="h-[42px] px-4 bg-[#14161c] hover:bg-[#2c303a] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                      <span>{refreshing ? 'Checking Profile...' : 'Check Access Again'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="h-[42px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 5. AUTHENTICATION / PROFILE ERROR BANNER */}
              {access.liveStatus === 'auth_error' && (
                <div
                  role="alert"
                  className="border border-[#f5c2c7] bg-[#fff5f5] p-5 space-y-4 mb-5"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                        {access.denialTitle ?? 'Sign-In Error'}
                      </h2>
                      <p className="text-[13.5px] text-[#4b5563] m-0 mt-1">
                        {authError ?? access.denialMessage}
                      </p>
                    </div>
                  </div>
                  {firebaseUser && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={refreshing}
                        onClick={() => void handleRefreshProfile()}
                        className="h-[40px] px-4 bg-[#14161c] hover:bg-[#2c303a] text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                        <span>Retry Profile Load</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void logout()}
                        className="h-[40px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 6. EMAIL & PASSWORD SIGN-IN OR PASSWORD RECOVERY (when signed out) */}
              {!firebaseUser && access.liveStatus !== 'loading' && (
                <div className="border border-[#e6e7ea] bg-white p-6 space-y-5">
                  {!resetMode ? (
                    <>
                      <div>
                        <h2 className="text-[20px] font-medium text-[#14161c] m-0 mb-1.5">
                          Sign in with your company credentials
                        </h2>
                        <p className="text-[14px] text-[#7b7f8a] m-0 leading-relaxed">
                          Enter the company email address and password provided by your HR
                          administrator.
                        </p>
                      </div>

                      <form onSubmit={(e) => void handleSignInSubmit(e)} className="space-y-4">
                        <div>
                          <label
                            htmlFor="vetanos-email"
                            className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
                          >
                            Company email
                          </label>
                          <input
                            id="vetanos-email"
                            type="email"
                            required
                            autoComplete="username"
                            placeholder="name@company.in"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full h-[44px] px-3.5 border border-[#e6e7ea] text-[14px] text-[#14161c] placeholder:text-[#9ca3af] focus:border-[#2b8bf2] focus:outline-none"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label
                              htmlFor="vetanos-password"
                              className="block text-[12.5px] font-medium text-[#14161c]"
                            >
                              Password
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                clearAuthError();
                                setResetEmail(email);
                                setResetFeedback(null);
                                setResetMode(true);
                              }}
                              className="text-[12.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
                            >
                              Forgot Password?
                            </button>
                          </div>
                          <div className="relative">
                            <input
                              id="vetanos-password"
                              type={showPassword ? 'text' : 'password'}
                              required
                              autoComplete="current-password"
                              placeholder="Enter your password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="w-full h-[44px] pl-3.5 pr-11 border border-[#e6e7ea] text-[14px] text-[#14161c] placeholder:text-[#9ca3af] focus:border-[#2b8bf2] focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              onClick={() => setShowPassword((prev) => !prev)}
                              className="absolute right-0 top-0 h-[44px] w-[42px] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
                            >
                              {showPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="pt-1 flex flex-wrap items-center gap-3">
                          <button
                            type="submit"
                            disabled={signingIn}
                            className="w-full sm:w-auto h-[46px] px-6 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[14.5px] font-medium inline-flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
                          >
                            {signingIn ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Signing In...</span>
                              </>
                            ) : (
                              <>
                                <span>Sign In</span>
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>
                        </div>
                      </form>

                      <div className="pt-3 border-t border-[#e6e7ea] text-[12.5px] text-[#7b7f8a] leading-relaxed">
                        Public self-registration is disabled. New employee accounts, roles, and
                        tenant assignments are provisioned exclusively by HR or Tenant
                        Administrators.
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#2b8bf2] mb-1">
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Password Recovery</span>
                          </div>
                          <h2 className="text-[19px] font-medium text-[#14161c] m-0">
                            Reset your VetanOS password
                          </h2>
                          <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1">
                            Enter your company email address. If an active VetanOS account exists,
                            Firebase will email you a password reset link.
                          </p>
                        </div>
                      </div>

                      <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
                        <div>
                          <label
                            htmlFor="vetanos-reset-email"
                            className="block text-[12.5px] font-medium text-[#14161c] mb-1.5"
                          >
                            Company email
                          </label>
                          <input
                            id="vetanos-reset-email"
                            type="email"
                            required
                            autoComplete="username"
                            placeholder="name@company.in"
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            className="w-full h-[44px] px-3.5 border border-[#e6e7ea] text-[14px] text-[#14161c] placeholder:text-[#9ca3af] focus:border-[#2b8bf2] focus:outline-none"
                          />
                        </div>

                        {resetFeedback && (
                          <div
                            role="status"
                            className={`px-4 py-3 text-[13px] border ${
                              resetFeedback.ok
                                ? 'border-[#cce2fc] bg-[#f2f7fe] text-[#14161c]'
                                : 'border-[#f5c2c7] bg-[#fff5f5] text-[#991b1b]'
                            }`}
                          >
                            {resetFeedback.message}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="submit"
                            disabled={resetBusy}
                            className="h-[44px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            {resetBusy ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Sending Reset Link...</span>
                              </>
                            ) : (
                              <span>Send Reset Link</span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetMode(false);
                              setResetFeedback(null);
                            }}
                            className="h-[44px] px-4 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13.5px] font-medium cursor-pointer transition-colors"
                          >
                            Back to Sign In
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* SEPARATED SECONDARY SECTION: EXPLICIT DEMO PREVIEW MODE */}
            {/* Strictly unavailable until Firebase auth restoration completes and confirms no signed-in user */}
            {canShowDemoPreview && (
              <div className="pt-6 border-t border-[#e6e7ea]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="inline-flex items-center gap-2">
                    <FlaskConical className="w-4 h-4 text-[#7b7f8a]" />
                    <h2 className="text-[15.5px] font-medium text-[#14161c] m-0">
                      Demo Preview Mode (Offline Local Sandbox)
                    </h2>
                  </div>
                  <span className="text-[11px] uppercase tracking-[0.1em] px-2 py-0.5 border border-[#e6e7ea] bg-[#fafbfc] text-[#7b7f8a]">
                    Sample Data Only · No Firestore Access
                  </span>
                </div>
                <p className="text-[13px] text-[#7b7f8a] mb-4 leading-relaxed">
                  Explore VetanOS workflows using seeded local sample records in browser{' '}
                  <code className="text-[12px] text-[#14161c]">localStorage</code>. Demo Preview is
                  completely isolated from Firebase Authentication and never represents a real
                  employee account.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-l border-[#e6e7ea]">
                  {PERSONAS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onEnterDemoPreview(p.id)}
                      className="group p-3.5 border-r border-b border-[#e6e7ea] text-left bg-[#fafbfc] hover:bg-[#f2f7fe] transition-colors cursor-pointer flex flex-col justify-between gap-1.5"
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium text-[#14161c] group-hover:text-[#2b8bf2] transition-colors truncate">
                            {p.roleLabel}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a] truncate">
                            {p.name} · Sample Persona
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-[#7b7f8a] group-hover:text-[#2b8bf2] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
                      </div>
                      <div className="text-[11.5px] text-[#7b7f8a] inline-flex items-center gap-1.5">
                        <Building2 className="w-3 h-3 text-[#2b8bf2] shrink-0" />
                        <span className="truncate">{p.tenantName}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
