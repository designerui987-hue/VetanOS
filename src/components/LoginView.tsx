import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  FlaskConical,
  Loader2,
  LogOut,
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
    signingIn,
    firebaseUser,
    userProfile,
    authError,
    access,
    loginWithGoogle,
    logout,
    refreshProfile,
    clearAuthError,
  } = useAuth();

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

  const handleGoogleLogin = async () => {
    clearAuthError();
    await loginWithGoogle();
  };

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
                Firebase Authentication · Provisioned Tenant Access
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
                Workspace access requires a Google identity backed by an active, HR-provisioned
                VetanOS profile in Cloud Firestore. Roles and tenant boundaries are enforced
                strictly from your provisioned record.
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
                    <div className="text-[11.5px] text-[#7b7f8a]">Identity</div>
                    <div className="text-[15px] font-medium text-[#14161c]">Firebase Auth</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Profile Store</div>
                    <div className="text-[15px] font-medium text-[#14161c]">Firestore</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Provisioning</div>
                    <div className="text-[15px] font-medium text-[#14161c]">HR-Approved</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-[#e6e7ea] flex items-center justify-between text-[13px] text-[#7b7f8a]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                <span>Deny-by-default Firestore rules active</span>
              </span>
              <span>{activeFiscalYear}</span>
            </div>
          </div>

          {/* Right column: Real Firebase Authentication + Isolated Demo Preview */}
          <div className="lg:col-span-7 p-7 md:p-10 flex flex-col justify-between gap-8">
            {/* PRIMARY SECTION: REAL FIREBASE AUTHENTICATION */}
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
                        Checking Firebase Authentication and retrieving your provisioned HRMS
                        profile from Cloud Firestore...
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. AUTHENTICATED & ACTIVE PROFILE */}
              {access.liveStatus === 'authenticated_active' && userProfile && (
                <div className="border border-[#cce2fc] bg-[#f2f7fe] p-6 space-y-5">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[#2b8bf2] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-[18px] font-medium text-[#14161c] m-0">
                        Verified VetanOS Account
                      </h2>
                      <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1">
                        Signed in as <strong className="text-[#14161c]">{userProfile.displayName}</strong>{' '}
                        ({userProfile.email}) · Tenant{' '}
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

              {/* 3. ACCESS DENIED (MISSING / INACTIVE / SUSPENDED / INVALID PROFILE) */}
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
                      <span className="text-[#7b7f8a]">Signed-in Google account</span>
                      <span className="font-medium text-[#14161c] truncate">
                        {firebaseUser.email ?? 'No email available'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#e6e7ea]">
                      <span className="text-[#7b7f8a]">Firebase UID (for HR provisioning)</span>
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

                  <p className="text-[12.5px] text-[#7b7f8a] m-0">
                    Share your Firebase UID with your VetanOS HR or Tenant Administrator so they can
                    provision an <code className="text-[#14161c]">ACTIVE</code> profile under{' '}
                    <code className="text-[#14161c]">users/{firebaseUser.uid}</code>.
                  </p>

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

              {/* 4. AUTHENTICATION / PROFILE ERROR */}
              {access.liveStatus === 'auth_error' && (
                <div
                  role="alert"
                  className="border border-[#f5c2c7] bg-[#fff5f5] p-5 space-y-4 mb-5"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                        {access.denialTitle ?? 'Authentication Error'}
                      </h2>
                      <p className="text-[13.5px] text-[#4b5563] m-0 mt-1">
                        {authError ?? access.denialMessage}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {firebaseUser ? (
                      <>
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
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={clearAuthError}
                        className="h-[38px] px-3.5 bg-white border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[13px] font-medium cursor-pointer transition-colors"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 5. PRIMARY GOOGLE SIGN-IN CARD (when not signed in) */}
              {!firebaseUser && access.liveStatus !== 'loading' && (
                <div className="border border-[#e6e7ea] bg-white p-6 space-y-5">
                  <div>
                    <h2 className="text-[20px] font-medium text-[#14161c] m-0 mb-1.5">
                      Authenticate with your company Google account
                    </h2>
                    <p className="text-[14px] text-[#7b7f8a] m-0 leading-relaxed">
                      Sign in via Firebase Authentication. VetanOS will verify your provisioned
                      profile in Firestore before opening your tenant workspace.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleGoogleLogin()}
                    className="w-full sm:w-auto h-[46px] px-6 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[14.5px] font-medium inline-flex items-center justify-center gap-3 cursor-pointer transition-colors"
                  >
                    {signingIn ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Signing in with Google...</span>
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#ffffff"
                            d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.71 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.85s2.59-5.85 5.76-5.85c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.21 14.69 3.3 12.17 3.3 7.21 3.3 3.2 7.31 3.2 12.27s4.01 8.97 8.97 8.97c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.37z"
                          />
                        </svg>
                        <span>Continue with Google</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <div className="pt-3 border-t border-[#e6e7ea] text-[12.5px] text-[#7b7f8a] leading-relaxed">
                    Public self-registration is disabled. New employees must be provisioned by an HR
                    or Tenant Administrator in Firestore (<code className="text-[#14161c]">users/&#123;uid&#125;</code>)
                    before workspace access is granted.
                  </div>
                </div>
              )}
            </div>

            {/* SEPARATED SECONDARY SECTION: EXPLICIT DEMO PREVIEW MODE */}
            {!firebaseUser && (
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
