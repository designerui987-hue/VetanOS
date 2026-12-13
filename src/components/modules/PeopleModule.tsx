import React, { useMemo, useState } from 'react';
import { GitFork, Pencil, Plus, Search, ShieldCheck, Table2 } from 'lucide-react';
import {
  Employee,
  EmployeeStatus,
  HALDEN_ASSETS,
  LEGAL_ENTITIES,
  TaxRegime,
  calculateIndianPayroll,
  formatINR,
} from '../../data/vetanosSeed';
import { DEMO_DOCUMENTS } from '../../demo/demoSeedExpanded';
import { EmployeeProfileView } from '../EmployeeProfileView';
import { useRbac } from '../../hooks/useRbac';
import {
  filterDemoEmployees,
  resolveDemoPeopleScope,
  scopeDemoEmployeesForPrincipal,
} from '../../services/peopleDashboardService';
import { HrmsStore } from '../../state/useHrmsStore';
import {
  EmptyState,
  ModalDialog,
  PageHeader,
  SegmentedControl,
  SlideOverDrawer,
  StatusLabel,
} from '../ui';

interface PeopleModuleProps {
  store: HrmsStore;
}

const AVATAR_POS = ['0% 0%', '100% 0%', '0% 100%', '100% 100%'];

function employeeStatusMeta(status: Employee['status']) {
  if (status === 'ACTIVE') return { tone: 'ok' as const, label: 'Active' };
  if (status === 'PROBATION') return { tone: 'accent' as const, label: 'Probation' };
  return { tone: 'warn' as const, label: 'On Leave' };
}

export function PeopleModule({ store }: PeopleModuleProps) {
  const rbac = useRbac(store.isDemoPreview ? store.persona : null);
  const peopleScope = useMemo(() => resolveDemoPeopleScope(rbac.principal), [rbac.principal]);
  const isSelfOnly = peopleScope === 'self';
  const isTeamOnly = peopleScope === 'team';

  const canCreateEmployee = rbac.can('people.create', { tenantId: store.tenantId });
  const canUpdateEmployee = rbac.can('people.update', { tenantId: store.tenantId });

  const [subView, setSubView] = useState<'directory' | 'org'>('directory');
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<Employee['department'] | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<EmployeeStatus | 'ALL'>('ALL');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // Add Employee form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newDept, setNewDept] = useState<Employee['department']>('Platform Engineering');
  const [newDesig, setNewDesig] = useState('');
  const [newEntityId, setNewEntityId] = useState(store.tenantEntities[0]?.id ?? '');
  const [newManagerId, setNewManagerId] = useState<string>(store.allTenantEmployees[0]?.id ?? '');
  const [newCtc, setNewCtc] = useState('1800000');
  const [newRegime, setNewRegime] = useState<TaxRegime>('NEW');
  const [newShift, setNewShift] = useState<Employee['shift']>('General IST (09:30–18:30)');
  const [formError, setFormError] = useState('');

  // Edit Employee modal state (Demo Preview HR fields only; never alters tenant, role, or auth status)
  const [editEmp, setEditEmp] = useState<Employee | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesig, setEditDesig] = useState('');
  const [editDept, setEditDept] = useState<Employee['department']>('Platform Engineering');
  const [editStatus, setEditStatus] = useState<EmployeeStatus>('ACTIVE');
  const [editShift, setEditShift] = useState<Employee['shift']>('General IST (09:30–18:30)');
  const [editManagerId, setEditManagerId] = useState<string>('');
  const [editError, setEditError] = useState('');

  // Strictly scope employees by TASK 04.1 RBAC (organization vs team vs self)
  const scopedEmployees = useMemo(
    () =>
      scopeDemoEmployeesForPrincipal(rbac.principal, store.allTenantEmployees, store.employees),
    [rbac.principal, store.allTenantEmployees, store.employees]
  );

  const filtered = useMemo(
    () =>
      filterDemoEmployees(scopedEmployees, {
        query,
        department: deptFilter,
        employmentStatus: statusFilter,
      }),
    [deptFilter, query, scopedEmployees, statusFilter]
  );

  // Never allow selecting an employee outside the caller's authorized scope
  const selectedEmp = useMemo(
    () => scopedEmployees.find((e) => e.id === selectedEmpId) ?? null,
    [scopedEmployees, selectedEmpId]
  );

  const selectedProfileMeta = useMemo(() => {
    if (!selectedEmp) return null;
    const ent = LEGAL_ENTITIES.find((le) => le.id === selectedEmp.entityId);
    const manager = store.allTenantEmployees.find((e) => e.id === selectedEmp.managerId);
    const pay = calculateIndianPayroll(
      selectedEmp,
      ent,
      store.payrollRun.lopDaysByEmployee[selectedEmp.id] ?? 0
    );
    return { ent, manager, pay };
  }, [selectedEmp, store.allTenantEmployees, store.payrollRun.lopDaysByEmployee]);

  const openEditModal = (emp: Employee) => {
    setEditEmp(emp);
    setEditName(emp.name);
    setEditDesig(emp.designation);
    setEditDept(emp.department);
    setEditStatus(emp.status);
    setEditShift(emp.shift);
    setEditManagerId(emp.managerId ?? '');
    setEditError('');
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateEmployee) {
      setFormError('You do not have permission to onboard employees.');
      return;
    }
    if (!newName.trim() || !newDesig.trim()) {
      setFormError('Full name and designation are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      setFormError('Please enter a valid work email.');
      return;
    }
    const ctcNum = Number(newCtc);
    if (!Number.isFinite(ctcNum) || ctcNum < 180000) {
      setFormError('Annual CTC must be at least ₹1,80,000.');
      return;
    }
    setFormError('');
    store.addEmployee({
      name: newName,
      email: newEmail,
      department: newDept,
      designation: newDesig,
      entityId: newEntityId || store.tenantEntities[0].id,
      managerId: newManagerId || null,
      annualCtc: ctcNum,
      taxRegime: newRegime,
      shift: newShift,
    });
    setAddOpen(false);
    setNewName('');
    setNewEmail('');
    setNewDesig('');
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmp || !canUpdateEmployee) return;
    if (!editName.trim() || !editDesig.trim()) {
      setEditError('Full name and designation are required.');
      return;
    }
    const res = store.updateEmployee(editEmp.id, {
      name: editName,
      designation: editDesig,
      department: editDept,
      status: editStatus,
      shift: editShift,
      managerId: editManagerId || null,
    });
    if (!res.ok) {
      setEditError(res.detail || res.title);
      return;
    }
    setEditEmp(null);
    setEditError('');
  };

  // Recursive org tree renderer
  const renderOrgBranch = (managerId: string | null, depth = 0): React.ReactNode => {
    const children = filtered.filter((e) => e.managerId === managerId);
    if (children.length === 0) return null;
    return (
      <div
        className={
          depth === 0 ? 'space-y-4' : 'mt-3 pl-5 sm:pl-6 border-l border-[#e6e7ea] space-y-3'
        }
      >
        {children.map((emp) => {
          const directReports = filtered.filter((c) => c.managerId === emp.id).length;
          const ent = LEGAL_ENTITIES.find((le) => le.id === emp.entityId);
          return (
            <div key={emp.id}>
              <button
                type="button"
                onClick={() => setSelectedEmpId(emp.id)}
                className="w-full max-w-[460px] p-3.5 border border-[#e6e7ea] hover:border-[#2b8bf2] bg-white text-left flex items-center justify-between gap-3 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
                    style={{
                      backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                      backgroundSize: '200% 200%',
                      backgroundPosition: AVATAR_POS[emp.avatarIndex],
                    }}
                  />
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                      {emp.name}{' '}
                      <span className="text-[12px] font-normal text-[#7b7f8a] tabular-nums">
                        {emp.code}
                      </span>
                    </div>
                    <div className="text-[12.5px] text-[#7b7f8a] truncate">
                      {emp.designation} · {emp.department}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[12px] font-medium text-[#2b8bf2]">{ent?.code}</div>
                  {directReports > 0 && (
                    <div className="text-[11.5px] text-[#7b7f8a] tabular-nums">
                      {directReports} report{directReports > 1 ? 's' : ''}
                    </div>
                  )}
                </div>
              </button>
              {renderOrgBranch(emp.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  const filteredIds = new Set(filtered.map((e) => e.id));
  const orgRoots = filtered.filter((e) => !e.managerId || !filteredIds.has(e.managerId));
  const effectiveSubView: 'directory' | 'org' = isSelfOnly ? 'directory' : subView;

  if (isSelfOnly) {
    const selfEmp = scopedEmployees[0] ?? null;
    if (!selfEmp) {
      return <EmptyState message="No employee record is linked to your current scope." />;
    }
    const entity = LEGAL_ENTITIES.find((le) => le.id === selfEmp.entityId);
    const manager = selfEmp.managerId
      ? store.allTenantEmployees.find((m) => m.id === selfEmp.managerId)
      : null;
    const extras = store.selfProfileExtras;
    const selfDocs = DEMO_DOCUMENTS.filter(
      (d) => d.ownerName === selfEmp.name || d.category === 'POLICY'
    ).map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category,
      updatedDate: d.updatedDate,
      verified: d.verified,
    }));

    return (
      <EmployeeProfileView
        mode="demo"
        profile={{
          employeeId: selfEmp.code,
          fullName: selfEmp.name,
          preferredName: extras.preferredName ?? null,
          jobTitle: selfEmp.designation,
          department: selfEmp.department,
          employmentStatus: selfEmp.status,
          employmentType: 'Full-Time',
          joiningDate: selfEmp.joinDate,
          managerName: manager?.name ?? 'HR Operations',
          workLocation: selfEmp.location,
          legalEntity: entity?.name ?? selfEmp.entityId,
          workEmail: selfEmp.email,
          personalEmail: extras.personalEmail ?? null,
          phone: extras.phone ?? null,
          address: extras.address ?? null,
          emergencyContact: extras.emergencyContact ?? null,
          avatarDataUrl: extras.avatarDataUrl ?? null,
        }}
        documents={selfDocs}
        onSavePersonalInfo={(patch) => store.updateSelfPersonalProfile(patch)}
        onSavePhotoDemo={(avatarDataUrl) => store.updateSelfPersonalProfile({ avatarDataUrl })}
        onOpenPayslips={() => store.setActiveModule('payroll')}
        onOpenDocuments={() => store.setActiveModule('documents')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          isSelfOnly
            ? 'Core HR · Employee Self-Service Profile'
            : isTeamOnly
              ? `Core HR · My Reporting Team (${scopedEmployees.length} in scope)`
              : `Core HR · ${scopedEmployees.length} employees in scope`
        }
        title={
          isSelfOnly
            ? 'My Employee Profile'
            : isTeamOnly
              ? 'My Team Directory'
              : 'People Directory & Org Chart'
        }
        actions={
          <>
            {!isSelfOnly && (
              <SegmentedControl
                ariaLabel="People view mode"
                value={effectiveSubView}
                onChange={setSubView}
                options={[
                  { value: 'directory', label: 'Directory', icon: <Table2 className="w-3.5 h-3.5" /> },
                  { value: 'org', label: 'Org Chart', icon: <GitFork className="w-3.5 h-3.5" /> },
                ]}
              />
            )}
            {canCreateEmployee && (
              <button
                type="button"
                onClick={() => {
                  setNewEntityId(store.tenantEntities[0]?.id ?? '');
                  setNewManagerId(store.allTenantEmployees[0]?.id ?? '');
                  setFormError('');
                  setAddOpen(true);
                }}
                className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Employee</span>
              </button>
            )}
          </>
        }
      />

      {isSelfOnly && (
        <div className="border border-[#cce2fc] bg-[#f2f7fe] px-4 py-3 text-[13px] text-[#374151] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
          <span>
            Employee Self-Service Scope: Showing strictly your own employee profile. Directory
            records for other employees are restricted by VetanOS RBAC policy.
          </span>
        </div>
      )}

      {/* Filters Toolbar (hidden for self-only single-profile view) */}
      {!isSelfOnly && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search employees"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, employee code, designation, or city..."
              className="w-full h-[42px] pl-9 pr-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value as Employee['department'] | 'ALL')}
              className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
            >
              <option value="ALL">All Departments</option>
              <option value="Platform Engineering">Platform Engineering</option>
              <option value="Product & Design">Product &amp; Design</option>
              <option value="People & Culture">People &amp; Culture</option>
              <option value="Finance & Payroll">Finance &amp; Payroll</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filter by employment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as EmployeeStatus | 'ALL')}
              className="w-full h-[42px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
            >
              <option value="ALL">All Employment Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="PROBATION">Probation</option>
              <option value="ON_LEAVE">On Leave</option>
            </select>
          </div>
        </div>
      )}

      {/* Content */}
      {filtered.length === 0 ? (
        <EmptyState
          message={
            scopedEmployees.length === 0
              ? 'No employee record is linked to your current scope.'
              : 'No employees match the current search or department filters.'
          }
          actionLabel={scopedEmployees.length > 0 ? 'Clear Filters' : undefined}
          actionVariant="primary"
          onAction={
            scopedEmployees.length > 0
              ? () => {
                  setQuery('');
                  setDeptFilter('ALL');
                  setStatusFilter('ALL');
                }
              : undefined
          }
        />
      ) : effectiveSubView === 'directory' ? (
        <>
          {/* Mobile Stacked Cards */}
          <div className="md:hidden border border-[#e6e7ea] divide-y divide-[#e6e7ea]">
            {filtered.map((emp) => {
              const ent = LEGAL_ENTITIES.find((le) => le.id === emp.entityId);
              const st = employeeStatusMeta(emp.status);
              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setSelectedEmpId(emp.id)}
                  className="w-full p-4 text-left hover:bg-[#f5f8fd] transition-colors cursor-pointer space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
                        style={{
                          backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                          backgroundSize: '200% 200%',
                          backgroundPosition: AVATAR_POS[emp.avatarIndex],
                        }}
                      />
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-medium text-[#14161c] truncate">
                          {emp.name}
                        </div>
                        <div className="text-[12px] text-[#7b7f8a] truncate">
                          {emp.designation}
                        </div>
                      </div>
                    </div>
                    <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#e6e7ea] text-[12.5px]">
                    <div>
                      <div className="text-[#7b7f8a]">{emp.department}</div>
                      <div className="text-[#14161c] tabular-nums">
                        {emp.code} · {ent?.code}
                      </div>
                    </div>
                    <div className="text-right">
                      {store.canViewCompensation(emp.id) ? (
                        <>
                          <div className="font-medium text-[#14161c] tabular-nums">
                            {formatINR(emp.annualCtc)}
                          </div>
                          <div className="text-[#7b7f8a]">
                            {emp.taxRegime === 'NEW' ? 'New Regime' : 'Old Regime'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[#7b7f8a]">Compensation</div>
                          <div className="text-[#7b7f8a]">Restricted</div>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop Hairline Table */}
          <div className="hidden md:block border border-[#e6e7ea] overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[780px]">
              <thead>
                <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Department &amp; Role</th>
                  <th className="py-3 px-4">Legal Entity</th>
                  <th className="py-3 px-4">Tax Regime</th>
                  <th className="py-3 px-4 text-right">Annual CTC</th>
                  <th className="py-3 px-4">Employment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e7ea] text-[14px]">
                {filtered.map((emp) => {
                  const ent = LEGAL_ENTITIES.find((le) => le.id === emp.entityId);
                  const st = employeeStatusMeta(emp.status);
                  return (
                    <tr
                      key={emp.id}
                      onClick={() => setSelectedEmpId(emp.id)}
                      className="hover:bg-[#f5f8fd] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <span
                            className="w-8 h-8 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
                            style={{
                              backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                              backgroundSize: '200% 200%',
                              backgroundPosition: AVATAR_POS[emp.avatarIndex],
                            }}
                          />
                          <div>
                            <div className="font-medium text-[#14161c]">{emp.name}</div>
                            <div className="text-[12px] text-[#7b7f8a] tabular-nums">
                              {emp.code} · {emp.location}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[#14161c]">{emp.designation}</div>
                        <div className="text-[12px] text-[#7b7f8a]">{emp.department}</div>
                      </td>
                      <td className="py-3 px-4 text-[13px] text-[#14161c]">
                        <div>{ent?.code}</div>
                        <div className="text-[12px] text-[#7b7f8a]">{ent?.ptState}</div>
                      </td>
                      <td className="py-3 px-4 text-[13px] text-[#14161c]">
                        {store.canViewCompensation(emp.id)
                          ? emp.taxRegime === 'NEW'
                            ? 'New Regime'
                            : 'Old Regime'
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-medium tabular-nums text-[#14161c]">
                        {store.canViewCompensation(emp.id) ? (
                          formatINR(emp.annualCtc)
                        ) : (
                          <span className="font-normal text-[#7b7f8a]">Restricted</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel tone={st.tone}>{st.label}</StatusLabel>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="border border-[#e6e7ea] p-5 sm:p-6 bg-[#fafbfc] space-y-5">
          <div className="text-[13px] text-[#7b7f8a]">
            Click any node to inspect Indian statutory profile, employment status, and leave
            balances.
          </div>
          {orgRoots.map((root) => {
            const ent = LEGAL_ENTITIES.find((le) => le.id === root.entityId);
            return (
              <div key={root.id}>
                <button
                  type="button"
                  onClick={() => setSelectedEmpId(root.id)}
                  className="w-full max-w-[460px] p-4 border-2 border-[#2b8bf2] bg-white text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-10 h-10 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
                      style={{
                        backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                        backgroundSize: '200% 200%',
                        backgroundPosition: AVATAR_POS[root.avatarIndex],
                      }}
                    />
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium text-[#14161c] truncate">
                        {root.name}{' '}
                        <span className="text-[12px] font-normal text-[#7b7f8a] tabular-nums">
                          {root.code}
                        </span>
                      </div>
                      <div className="text-[13px] text-[#7b7f8a] truncate">
                        {root.designation} · {root.department}
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] font-medium text-[#2b8bf2] shrink-0">
                    {ent?.code}
                  </span>
                </button>
                {renderOrgBranch(root.id, 1)}
              </div>
            );
          })}
        </div>
      )}

      {/* ================= EMPLOYEE PROFILE SLIDE-OVER ================= */}
      <SlideOverDrawer
        open={Boolean(selectedEmp && selectedProfileMeta)}
        onClose={() => setSelectedEmpId(null)}
        title={selectedEmp?.name ?? ''}
        subtitle={selectedEmp ? `${selectedEmp.designation} · ${selectedEmp.code}` : undefined}
        leading={
          selectedEmp ? (
            <span
              className="w-12 h-12 rounded-full shrink-0 bg-no-repeat border border-[#e6e7ea]"
              style={{
                backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                backgroundSize: '200% 200%',
                backgroundPosition: AVATAR_POS[selectedEmp.avatarIndex],
              }}
            />
          ) : undefined
        }
        footer={
          selectedEmp && store.canViewCompensation(selectedEmp.id) ? (
            <button
              type="button"
              onClick={() => {
                setSelectedEmpId(null);
                store.setActiveModule('payroll');
              }}
              className="w-full h-[44px] bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium cursor-pointer transition-colors"
            >
              Inspect Full Payslip in Payroll
            </button>
          ) : undefined
        }
      >
        {selectedEmp &&
          selectedProfileMeta &&
          (() => {
            const canSeeComp = store.canViewCompensation(selectedEmp.id);
            const hasRegimeRolePermission =
              store.canMakePayroll ||
              store.canManagePeople ||
              selectedEmp.id === store.persona.employeeId;
            const canToggleRegime = store.payrollInputsEditable && hasRegimeRolePermission;
            const empSt = employeeStatusMeta(selectedEmp.status);

            return (
              <>
                {/* Separate Employment Status vs Account Access Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                  <div className="border border-[#e6e7ea] p-3 bg-[#fafbfc]">
                    <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                      Employment Status
                    </div>
                    <div className="mt-1">
                      <StatusLabel tone={empSt.tone}>{empSt.label}</StatusLabel>
                    </div>
                  </div>
                  <div className="border border-[#e6e7ea] p-3 bg-[#fafbfc]">
                    <div className="text-[11px] uppercase tracking-[0.08em] text-[#7b7f8a]">
                      Account Access Status
                    </div>
                    <div className="mt-1">
                      <StatusLabel tone="muted">Demo Preview (Separate)</StatusLabel>
                    </div>
                  </div>
                </div>

                {canUpdateEmployee && (
                  <div className="mb-4 flex justify-end">
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedEmp)}
                      className="h-[34px] px-3.5 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Employee Profile</span>
                    </button>
                  </div>
                )}

                {/* Employment Metadata */}
                <div className="grid grid-cols-2 gap-y-4 gap-x-4 text-[13.5px]">
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Legal Entity</div>
                    <div className="font-medium text-[#14161c]">
                      {selectedProfileMeta.ent?.name}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Department</div>
                    <div className="font-medium text-[#14161c]">{selectedEmp.department}</div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Reporting Manager</div>
                    <div className="font-medium text-[#14161c]">
                      {selectedProfileMeta.manager?.name ?? 'Board / Top Level'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#7b7f8a]">Joined</div>
                    <div className="font-medium text-[#14161c] tabular-nums">
                      {selectedEmp.joinDate}
                    </div>
                  </div>
                  {canSeeComp ? (
                    <>
                      <div>
                        <div className="text-[12px] text-[#7b7f8a]">PAN (Statutory)</div>
                        <div className="font-medium text-[#14161c] tabular-nums">
                          {selectedEmp.pan}
                        </div>
                      </div>
                      <div>
                        <div className="text-[12px] text-[#7b7f8a]">EPF UAN</div>
                        <div className="font-medium text-[#14161c] tabular-nums">
                          {selectedEmp.uan}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <div className="text-[12px] text-[#7b7f8a]">Work Email</div>
                        <div className="font-medium text-[#14161c] truncate">
                          {selectedEmp.email}
                        </div>
                      </div>
                      <div>
                        <div className="text-[12px] text-[#7b7f8a]">Location</div>
                        <div className="font-medium text-[#14161c]">{selectedEmp.location}</div>
                      </div>
                    </>
                  )}
                </div>

                {canSeeComp ? (
                  <>
                    {/* Compensation & Tax Regime */}
                    <div className="border-t border-[#e6e7ea] pt-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
                          Monthly INR Breakdown
                        </h3>
                        {canToggleRegime ? (
                          <button
                            type="button"
                            onClick={() => store.toggleEmployeeTaxRegime(selectedEmp.id)}
                            className="text-[12.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] cursor-pointer"
                          >
                            Switch to {selectedEmp.taxRegime === 'NEW' ? 'Old' : 'New'} Regime
                          </button>
                        ) : hasRegimeRolePermission && !store.payrollInputsEditable ? (
                          <span className="text-[12px] text-[#7b7f8a]">
                            Regime read-only ({store.payrollRun.stage} cycle)
                          </span>
                        ) : null}
                      </div>
                      <div className="border border-[#e6e7ea] divide-y divide-[#e6e7ea] text-[13.5px]">
                        <div className="px-3.5 py-2.5 flex justify-between">
                          <span className="text-[#7b7f8a]">Annual CTC</span>
                          <span className="font-medium tabular-nums">
                            {formatINR(selectedEmp.annualCtc)}
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex justify-between">
                          <span className="text-[#7b7f8a]">Monthly Gross</span>
                          <span className="tabular-nums">
                            {formatINR(selectedProfileMeta.pay.grossMonthly)}
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex justify-between">
                          <span className="text-[#7b7f8a]">
                            EPF + PT ({selectedProfileMeta.ent?.ptState}) + ESIC
                          </span>
                          <span className="tabular-nums">
                            −
                            {formatINR(
                              selectedProfileMeta.pay.epfEmployee +
                                selectedProfileMeta.pay.professionalTax +
                                selectedProfileMeta.pay.esicEmployee
                            )}
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex justify-between">
                          <span className="text-[#7b7f8a]">
                            Monthly TDS ({selectedEmp.taxRegime})
                          </span>
                          <span className="tabular-nums">
                            −{formatINR(selectedProfileMeta.pay.tdsMonthly)}
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex justify-between bg-[#fafbfc] font-medium">
                          <span>Estimated Monthly Net</span>
                          <span className="text-[#2b8bf2] tabular-nums">
                            {formatINR(selectedProfileMeta.pay.netPay)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Leave Balances */}
                    <div className="border-t border-[#e6e7ea] pt-5">
                      <h3 className="text-[14.5px] font-medium text-[#14161c] m-0 mb-3">
                        Leave Balances (Days)
                      </h3>
                      <div className="grid grid-cols-4 border-t border-l border-[#e6e7ea] text-center">
                        {(
                          [
                            ['PL', selectedEmp.leaveBalance.PL],
                            ['CL', selectedEmp.leaveBalance.CL],
                            ['SL', selectedEmp.leaveBalance.SL],
                            ['CO', selectedEmp.leaveBalance.CO],
                          ] as const
                        ).map(([code, val]) => (
                          <div key={code} className="p-3 border-r border-b border-[#e6e7ea]">
                            <div className="text-[11.5px] text-[#7b7f8a]">{code}</div>
                            <div className="text-[18px] font-medium text-[#14161c] tabular-nums">
                              {val}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="border-t border-[#e6e7ea] pt-5">
                    <div className="p-4 border border-[#e6e7ea] bg-[#fafbfc] text-[13px] text-[#7b7f8a]">
                      Compensation, statutory IDs (PAN/UAN), and leave balances are restricted to HR
                      Admin, Payroll roles, direct managers, or the employee&apos;s own profile.
                    </div>
                  </div>
                )}
              </>
            );
          })()}
      </SlideOverDrawer>

      {/* ================= EDIT EMPLOYEE MODAL (DEMO PREVIEW) ================= */}
      <ModalDialog
        open={Boolean(editEmp)}
        onClose={() => setEditEmp(null)}
        title={`Edit Employee — ${editEmp?.code ?? ''}`}
        subtitle="Employment status updates do not modify Firebase authentication access status."
        maxWidthClass="max-w-[520px]"
      >
        <form onSubmit={handleEditSubmit} className="space-y-3.5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-emp-name" className="block text-[12.5px] font-medium mb-1">
                Full name
              </label>
              <input
                id="edit-emp-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="edit-emp-desig" className="block text-[12.5px] font-medium mb-1">
                Designation
              </label>
              <input
                id="edit-emp-desig"
                type="text"
                value={editDesig}
                onChange={(e) => setEditDesig(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-emp-dept" className="block text-[12.5px] font-medium mb-1">
                Department
              </label>
              <select
                id="edit-emp-dept"
                value={editDept}
                onChange={(e) => setEditDept(e.target.value as Employee['department'])}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="Platform Engineering">Platform Engineering</option>
                <option value="Product & Design">Product &amp; Design</option>
                <option value="People & Culture">People &amp; Culture</option>
                <option value="Finance & Payroll">Finance &amp; Payroll</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-emp-status" className="block text-[12.5px] font-medium mb-1">
                Employment Status
              </label>
              <select
                id="edit-emp-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as EmployeeStatus)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="ACTIVE">Active</option>
                <option value="PROBATION">Probation</option>
                <option value="ON_LEAVE">On Leave</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="edit-emp-mgr" className="block text-[12.5px] font-medium mb-1">
                Reporting Manager
              </label>
              <select
                id="edit-emp-mgr"
                value={editManagerId}
                onChange={(e) => setEditManagerId(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="">Board / Top Level</option>
                {store.allTenantEmployees
                  .filter((e) => e.id !== editEmp?.id)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.code})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="edit-emp-shift" className="block text-[12.5px] font-medium mb-1">
                Shift
              </label>
              <select
                id="edit-emp-shift"
                value={editShift}
                onChange={(e) => setEditShift(e.target.value as Employee['shift'])}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="General IST (09:30–18:30)">General IST</option>
                <option value="Hybrid Flex (10:00–19:00)">Hybrid Flex</option>
                <option value="Product Core (09:00–18:00)">Product Core</option>
              </select>
            </div>
          </div>

          {editError && <p className="text-[13px] text-[#dc2626] m-0">{editError}</p>}

          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditEmp(null)}
              className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] font-medium text-[#14161c] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-[42px] px-6 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium cursor-pointer transition-colors"
            >
              Save Profile
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================= ADD EMPLOYEE MODAL ================= */}
      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add New Employee (Demo Preview)"
        subtitle="Creates a local Demo Preview employee record only (does not create a Firebase Auth account)."
        maxWidthClass="max-w-[520px]"
      >
        <form onSubmit={handleAddSubmit} className="space-y-3.5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="emp-name" className="block text-[12.5px] font-medium mb-1">
                Full name
              </label>
              <input
                id="emp-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ishaan Verma"
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="emp-email" className="block text-[12.5px] font-medium mb-1">
                Work email
              </label>
              <input
                id="emp-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="ishaan@meridiancloud.in"
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="emp-desig" className="block text-[12.5px] font-medium mb-1">
                Designation
              </label>
              <input
                id="emp-desig"
                type="text"
                value={newDesig}
                onChange={(e) => setNewDesig(e.target.value)}
                placeholder="Senior Frontend Engineer"
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="emp-dept" className="block text-[12.5px] font-medium mb-1">
                Department
              </label>
              <select
                id="emp-dept"
                value={newDept}
                onChange={(e) => setNewDept(e.target.value as Employee['department'])}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="Platform Engineering">Platform Engineering</option>
                <option value="Product & Design">Product &amp; Design</option>
                <option value="People & Culture">People &amp; Culture</option>
                <option value="Finance & Payroll">Finance &amp; Payroll</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="emp-entity" className="block text-[12.5px] font-medium mb-1">
                Legal Entity
              </label>
              <select
                id="emp-entity"
                value={newEntityId}
                onChange={(e) => setNewEntityId(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                {store.tenantEntities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.code} · {ent.ptState}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="emp-mgr" className="block text-[12.5px] font-medium mb-1">
                Reporting Manager
              </label>
              <select
                id="emp-mgr"
                value={newManagerId}
                onChange={(e) => setNewManagerId(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                {store.allTenantEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="emp-ctc" className="block text-[12.5px] font-medium mb-1">
                Annual CTC (₹)
              </label>
              <input
                id="emp-ctc"
                type="number"
                min={180000}
                step={50000}
                value={newCtc}
                onChange={(e) => setNewCtc(e.target.value)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] tabular-nums focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="emp-regime" className="block text-[12.5px] font-medium mb-1">
                Tax Regime
              </label>
              <select
                id="emp-regime"
                value={newRegime}
                onChange={(e) => setNewRegime(e.target.value as TaxRegime)}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="NEW">New Regime</option>
                <option value="OLD">Old Regime</option>
              </select>
            </div>
            <div>
              <label htmlFor="emp-shift" className="block text-[12.5px] font-medium mb-1">
                Shift
              </label>
              <select
                id="emp-shift"
                value={newShift}
                onChange={(e) => setNewShift(e.target.value as Employee['shift'])}
                className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[14px] bg-white focus:border-[#2b8bf2] focus:outline-none"
              >
                <option value="General IST (09:30–18:30)">General IST</option>
                <option value="Hybrid Flex (10:00–19:00)">Hybrid Flex</option>
                <option value="Product Core (09:00–18:00)">Product Core</option>
              </select>
            </div>
          </div>

          {formError && <p className="text-[13px] text-[#dc2626] m-0">{formError}</p>}

          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="h-[42px] px-4 border border-[#e6e7ea] hover:border-[#14161c] text-[14px] font-medium text-[#14161c] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-[42px] px-6 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14px] font-medium cursor-pointer transition-colors"
            >
              Onboard Employee
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
