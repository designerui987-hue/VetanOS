/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LandingPage } from './components/LandingPage';
import { LoginView } from './components/LoginView';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AttendanceModule } from './components/modules/AttendanceModule';
import { DashboardModule } from './components/modules/DashboardModule';
import { LeaveModule } from './components/modules/LeaveModule';
import { PeopleModule } from './components/modules/PeopleModule';
import { PayrollModule } from './components/modules/PayrollModule';
import { useHrmsStore } from './state/useHrmsStore';

export default function App() {
  const store = useHrmsStore();

  if (store.view === 'landing') {
    return (
      <LandingPage
        onOpenLogin={() => store.setView('login')}
        onOpenWorkspace={(mod) => store.openWorkspaceModule(mod ?? 'dashboard')}
      />
    );
  }

  if (store.view === 'login') {
    return (
      <LoginView
        onBackToLanding={() => store.setView('landing')}
        onSignIn={(personaId) => store.signInAs(personaId, 'dashboard')}
      />
    );
  }

  return (
    <WorkspaceShell store={store}>
      {store.activeModule === 'dashboard' && <DashboardModule store={store} />}
      {store.activeModule === 'people' && <PeopleModule store={store} />}
      {store.activeModule === 'attendance' && <AttendanceModule store={store} />}
      {store.activeModule === 'leave' && <LeaveModule store={store} />}
      {store.activeModule === 'payroll' && <PayrollModule store={store} />}
    </WorkspaceShell>
  );
}
