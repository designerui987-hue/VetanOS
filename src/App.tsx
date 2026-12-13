/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { MotionConfig } from 'motion/react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { LoginView } from './components/LoginView';
import { useAuth } from './context/AuthContext';
import { useRbac } from './hooks/useRbac';
import { isWorkspaceModuleAuthorized } from './rbac/moduleAccess';
import { WorkspaceModule, useHrmsStore } from './state/useHrmsStore';

const WorkspaceShell = lazy(() =>
  import('./components/WorkspaceShell').then((m) => ({ default: m.WorkspaceShell }))
);
const LiveWorkspacePlaceholder = lazy(() =>
  import('./components/LiveWorkspacePlaceholder').then((m) => ({
    default: m.LiveWorkspacePlaceholder,
  }))
);
const LiveAttendanceView = lazy(() =>
  import('./components/live/LiveAttendanceView').then((m) => ({ default: m.LiveAttendanceView }))
);
const LiveDashboardView = lazy(() =>
  import('./components/live/LiveDashboardView').then((m) => ({ default: m.LiveDashboardView }))
);
const LivePeopleView = lazy(() =>
  import('./components/live/LivePeopleView').then((m) => ({ default: m.LivePeopleView }))
);
const LiveLeaveView = lazy(() =>
  import('./components/live/LiveLeaveView').then((m) => ({ default: m.LiveLeaveView }))
);
const LivePayrollView = lazy(() =>
  import('./components/live/LivePayrollView').then((m) => ({ default: m.LivePayrollView }))
);
const AttendanceModule = lazy(() =>
  import('./components/modules/AttendanceModule').then((m) => ({ default: m.AttendanceModule }))
);
const DashboardModule = lazy(() =>
  import('./components/modules/DashboardModule').then((m) => ({ default: m.DashboardModule }))
);
const LeaveModule = lazy(() =>
  import('./components/modules/LeaveModule').then((m) => ({ default: m.LeaveModule }))
);
const PeopleModule = lazy(() =>
  import('./components/modules/PeopleModule').then((m) => ({ default: m.PeopleModule }))
);
const PayrollModule = lazy(() =>
  import('./components/modules/PayrollModule').then((m) => ({ default: m.PayrollModule }))
);
const OrganizationModule = lazy(() =>
  import('./components/modules/OrganizationModule').then((m) => ({
    default: m.OrganizationModule,
  }))
);
const RecruitmentModule = lazy(() =>
  import('./components/modules/RecruitmentModule').then((m) => ({
    default: m.RecruitmentModule,
  }))
);
const OnboardingModule = lazy(() =>
  import('./components/modules/OnboardingModule').then((m) => ({
    default: m.OnboardingModule,
  }))
);
const PerformanceModule = lazy(() =>
  import('./components/modules/PerformanceModule').then((m) => ({
    default: m.PerformanceModule,
  }))
);
const ExpensesModule = lazy(() =>
  import('./components/modules/ExpensesModule').then((m) => ({
    default: m.ExpensesModule,
  }))
);
const AssetsModule = lazy(() =>
  import('./components/modules/AssetsModule').then((m) => ({ default: m.AssetsModule }))
);
const DocumentsModule = lazy(() =>
  import('./components/modules/DocumentsModule').then((m) => ({
    default: m.DocumentsModule,
  }))
);
const ReportsModule = lazy(() =>
  import('./components/modules/ReportsModule').then((m) => ({
    default: m.ReportsModule,
  }))
);
const SettingsModule = lazy(() =>
  import('./components/modules/SettingsModule').then((m) => ({
    default: m.SettingsModule,
  }))
);

function ModuleLoadingFallback() {
  return (
    <div className="min-h-[260px] flex items-center justify-center gap-3 text-[13.5px] text-[#7b7f8a]">
      <Loader2 className="w-4 h-4 animate-spin text-[#2b8bf2]" />
      <span>Loading VetanOS module...</span>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
          <div className="max-w-[520px] w-full bg-white border border-[#e6e7ea] p-8 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              <div>
                <h1 className="text-[18px] font-medium text-[#14161c] m-0">
                  Workspace Recovery Required
                </h1>
                <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1.5 leading-relaxed">
                  {this.state.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium cursor-pointer transition-colors"
            >
              Reload VetanOS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function VetanOSAppContent() {
  const auth = useAuth();
  const store = useHrmsStore({
    mode: auth.access.mode,
    authenticatedPersona: auth.authenticatedPersona,
  });
  const rbac = useRbac(store.isDemoPreview ? store.persona : null);
  const activeModuleAuthorized = isWorkspaceModuleAuthorized(
    store.activeModule,
    store.isDemoPreview,
    rbac.canAccessModule,
    rbac.principal?.role ?? store.persona.role
  );

  // Automatically enter the workspace once a live Firebase sign-in resolves to an ACTIVE profile
  const prevLiveStatusRef = useRef(auth.access.liveStatus);
  useEffect(() => {
    const prev = prevLiveStatusRef.current;
    prevLiveStatusRef.current = auth.access.liveStatus;
    if (
      store.view === 'login' &&
      auth.access.liveStatus === 'authenticated_active' &&
      prev !== 'authenticated_active'
    ) {
      store.openWorkspaceModule('dashboard');
    }
  }, [auth.access.liveStatus, store]);

  const handleOpenWorkspaceFromLanding = (mod?: WorkspaceModule) => {
    const target = mod ?? 'dashboard';
    if (auth.access.canEnterWorkspace) {
      store.openWorkspaceModule(target);
      return;
    }
    store.setActiveModule(target);
    store.setView('login');
  };

  const handleEnterDemoPreview = (personaId: string) => {
    const resolvedId = auth.enterDemoPreview(personaId);
    if (!resolvedId) return;
    store.signInAs(resolvedId, store.activeModule || 'dashboard');
  };

  const handleExitDemo = () => {
    auth.exitDemoPreview();
    store.setView('login');
  };

  const handleSignOut = async () => {
    await auth.logout();
    store.setView('login');
  };

  if (store.view === 'landing') {
    return (
      <LandingPage
        onOpenLogin={() => store.setView('login')}
        onOpenWorkspace={handleOpenWorkspaceFromLanding}
      />
    );
  }

  if (store.view === 'login') {
    return (
      <LoginView
        onBackToLanding={() => store.setView('landing')}
        onEnterWorkspace={() => store.openWorkspaceModule('dashboard')}
        onEnterDemoPreview={handleEnterDemoPreview}
      />
    );
  }

  // Workspace view: strictly gated by Firebase Auth + ACTIVE Firestore profile (or explicit Demo Preview)
  if (auth.access.liveStatus === 'loading' && !auth.access.canEnterWorkspace) {
    return (
      <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
        <div className="max-w-[460px] w-full bg-white border border-[#e6e7ea] p-8 flex items-center gap-3.5">
          <Loader2 className="w-5 h-5 text-[#2b8bf2] animate-spin shrink-0" />
          <div>
            <div className="text-[15.5px] font-medium text-[#14161c]">
              Restoring VetanOS session
            </div>
            <div className="text-[13px] text-[#7b7f8a] mt-0.5">
              Verifying Firebase Authentication and Firestore user profile...
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.access.canEnterWorkspace) {
    return (
      <LoginView
        onBackToLanding={() => store.setView('landing')}
        onEnterWorkspace={() => store.openWorkspaceModule('dashboard')}
        onEnterDemoPreview={handleEnterDemoPreview}
      />
    );
  }

  return (
    <Suspense fallback={<ModuleLoadingFallback />}>
      <WorkspaceShell
        store={store}
        onSignOut={() => void handleSignOut()}
        onExitDemo={handleExitDemo}
      >
        <Suspense fallback={<ModuleLoadingFallback />}>
          {!activeModuleAuthorized ? null : auth.access.mode === 'live' && auth.userProfile ? (
            <>
              {store.activeModule === 'dashboard' && (
                <LiveDashboardView
                  userProfile={auth.userProfile}
                  onNavigate={store.setActiveModule}
                />
              )}
              {store.activeModule === 'people' && (
                <LivePeopleView
                  userProfile={auth.userProfile}
                  onNavigate={store.setActiveModule}
                />
              )}
              {store.activeModule === 'attendance' && (
                <LiveAttendanceView userProfile={auth.userProfile} />
              )}
              {store.activeModule === 'leave' && (
                <LiveLeaveView userProfile={auth.userProfile} />
              )}
              {store.activeModule === 'payroll' && (
                <LivePayrollView userProfile={auth.userProfile} />
              )}
              {store.activeModule !== 'dashboard' &&
                store.activeModule !== 'people' &&
                store.activeModule !== 'attendance' &&
                store.activeModule !== 'leave' &&
                store.activeModule !== 'payroll' && (
                  <LiveWorkspacePlaceholder
                    activeModule={store.activeModule}
                    userProfile={auth.userProfile}
                  />
                )}
            </>
          ) : (
            <>
              {store.activeModule === 'dashboard' && <DashboardModule store={store} />}
              {store.activeModule === 'people' && <PeopleModule store={store} />}
              {store.activeModule === 'attendance' && <AttendanceModule store={store} />}
              {store.activeModule === 'leave' && <LeaveModule store={store} />}
              {store.activeModule === 'payroll' && <PayrollModule store={store} />}
              {store.activeModule === 'organization' && <OrganizationModule store={store} />}
              {store.activeModule === 'recruitment' && <RecruitmentModule store={store} />}
              {store.activeModule === 'onboarding' && <OnboardingModule store={store} />}
              {store.activeModule === 'performance' && <PerformanceModule store={store} />}
              {store.activeModule === 'expenses' && <ExpensesModule store={store} />}
              {store.activeModule === 'assets' && <AssetsModule store={store} />}
              {store.activeModule === 'documents' && <DocumentsModule store={store} />}
              {store.activeModule === 'reports' && <ReportsModule store={store} />}
              {store.activeModule === 'settings' && <SettingsModule store={store} />}
            </>
          )}
        </Suspense>
      </WorkspaceShell>
    </Suspense>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <WorkspaceErrorBoundary>
        <VetanOSAppContent />
      </WorkspaceErrorBoundary>
    </MotionConfig>
  );
}
