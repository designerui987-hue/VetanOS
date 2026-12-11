/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { LiveWorkspacePlaceholder } from './components/LiveWorkspacePlaceholder';
import { LiveAttendanceView } from './components/live/LiveAttendanceView';
import { LiveDashboardView } from './components/live/LiveDashboardView';
import { LivePeopleView } from './components/live/LivePeopleView';
import { LoginView } from './components/LoginView';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AttendanceModule } from './components/modules/AttendanceModule';
import { DashboardModule } from './components/modules/DashboardModule';
import { LeaveModule } from './components/modules/LeaveModule';
import { PeopleModule } from './components/modules/PeopleModule';
import { PayrollModule } from './components/modules/PayrollModule';
import { useAuth } from './context/AuthContext';
import { WorkspaceModule, useHrmsStore } from './state/useHrmsStore';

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
    <WorkspaceShell
      store={store}
      onSignOut={() => void handleSignOut()}
      onExitDemo={handleExitDemo}
    >
      {auth.access.mode === 'live' && auth.userProfile ? (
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
          {store.activeModule !== 'dashboard' &&
            store.activeModule !== 'people' &&
            store.activeModule !== 'attendance' && (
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
        </>
      )}
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <WorkspaceErrorBoundary>
      <VetanOSAppContent />
    </WorkspaceErrorBoundary>
  );
}
